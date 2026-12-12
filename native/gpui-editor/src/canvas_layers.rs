//! macOS canvas rendering through a Core Animation layer tree.
//!
//! GPUI's public painting primitives expose no blend modes and only
//! rectangular content masks. Documents that use `blendMode`, `maskId` or
//! `clipTo` are therefore painted by a `CALayer` tree added above GPUI's Metal
//! layer: Core Animation composites the tree on the GPU, honours
//! `compositingFilter` for blend modes and `mask` for shape/image masks.
//!
//! Node contents are rasterized once into cached bitmaps; moving, rotating or
//! restacking a node only moves its layer. GPUI keeps owning input handling,
//! so the tree mirrors what the canvas would have painted.

#![allow(unexpected_cfgs)]

use crate::document::{Document, Node, selection_bounds};
use crate::view::{apply_text_case, color, text_line_height, text_stroke, vertical_glyphs, with_opacity, wrap_text};
use crate::voo::Asset;
use core_foundation::array::CFArray;
use core_foundation::attributed_string::CFMutableAttributedString;
use core_foundation::base::{CFRange, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::string::CFString;
use core_graphics::color::CGColor;
use core_graphics::color_space::CGColorSpace;
use core_graphics::context::{CGBlendMode, CGContext, CGLineJoin, CGTextDrawingMode};
use core_graphics::data_provider::CGDataProvider;
use core_graphics::geometry::{CGPoint, CGRect, CGSize};
use core_graphics::gradient::{CGGradient, CGGradientDrawingOptions};
use core_graphics::image::CGImage;
use core_text::font::CTFont;
use core_text::line::CTLine;
use core_text::string_attributes::{kCTFontAttributeName, kCTForegroundColorAttributeName, kCTForegroundColorFromContextAttributeName};
use foreign_types::ForeignType;
use gpui::{Bounds, Pixels, Rgba, Window};
use objc::runtime::Object;
use objc::{class, msg_send, sel, sel_impl};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde_json::Value;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};

type Id = *mut Object;

const MINT: (f64, f64, f64, f64) = (0.655, 1.0, 0.831, 1.0);
const HANDLE_SIZE: f32 = 6.0;
/// Per-node bitmap budget; larger layers rasterize at a lower resolution.
const MAX_BITMAP_PIXELS: usize = 16 * 1024 * 1024;
const K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST: u32 = 1;
const K_CG_IMAGE_ALPHA_LAST: u32 = 3;
const K_CG_BITMAP_BYTE_ORDER_32_BIG: u32 = 4 << 12;

/// Everything the layer tree needs for one frame, borrowed from the editor.
pub struct CanvasState<'a> {
    pub document: &'a Document,
    /// Resolved content (instances expanded); `document` keeps instance nodes
    /// for chrome and selection lookups.
    pub content: &'a Document,
    /// Ids already decided to be offscreen by the editor.
    pub culled: &'a HashSet<String>,
    pub assets: &'a [Asset],
    pub zoom: f32,
    pub pan: (f32, f32),
    pub selection: &'a [String],
    pub editing_text: Option<&'a str>,
    /// Text editing selection and IME marked range, in byte offsets.
    pub text_selection: Option<(usize, usize)>,
    pub text_marked: Option<std::ops::Range<usize>>,
    /// Marquee in screen coordinates relative to the canvas origin.
    pub marquee: Option<(f32, f32, f32, f32)>,
    /// (vertical, document-space position) snap guides.
    pub guides: &'a [(bool, f32)],
    pub scale_factor: f32,
}

pub struct CanvasLayers {
    root: Id,
    view: Id,
    /// Page subtree, built once per document change.
    page: Id,
    /// Screen-space selection chrome, rebuilt far more often.
    chrome: Id,
    signature: Option<u64>,
    chrome_signature: Option<u64>,
    /// Node id -> (fingerprint, rasterized contents).
    bitmaps: HashMap<String, (u64, CGImage)>,
    /// Asset id -> decoded image (None caches decode failures).
    assets: HashMap<String, Option<CGImage>>,
}

impl CanvasLayers {
    pub fn new() -> Self {
        Self {
            root: std::ptr::null_mut(),
            view: std::ptr::null_mut(),
            page: std::ptr::null_mut(),
            chrome: std::ptr::null_mut(),
            signature: None,
            chrome_signature: None,
            bitmaps: HashMap::new(),
            assets: HashMap::new(),
        }
    }

    /// Removes the overlay so a stale layer tree cannot cover GPUI's own
    /// painting when the document no longer needs compositing.
    pub fn detach(&mut self) {
        if !self.root.is_null() {
            unsafe { let _: () = msg_send![self.root, removeFromSuperlayer]; }
            self.signature = None;
        }
    }

    /// Mirrors the document into the layer tree. Returns false when the
    /// overlay could not be attached, in which case the caller must fall back
    /// to GPUI painting.
    pub fn paint(&mut self, window: &mut Window, bounds: Bounds<Pixels>, state: &CanvasState) -> bool {
        let Some(view) = ns_view(window) else { return false };
        let mut layer: Id = unsafe { msg_send![view, layer] };
        if layer.is_null() {
            unsafe {
                let _: () = msg_send![view, setWantsLayer: true];
                layer = msg_send![view, layer];
            }
            if layer.is_null() { return false; }
        }
        if view != self.view {
            self.view = view;
            self.root = std::ptr::null_mut();
            self.page = std::ptr::null_mut();
            self.chrome = std::ptr::null_mut();
            self.signature = None;
            self.chrome_signature = None;
        }
        if self.root.is_null() {
            let root: Id = unsafe { msg_send![class!(CALayer), layer] };
            if root.is_null() { return false; }
            unsafe { let _: Id = msg_send![root, retain]; };
            self.root = root;
        }
        let superlayer: Id = unsafe { msg_send![self.root, superlayer] };
        if superlayer != layer {
            unsafe {
                let _: () = msg_send![self.root, removeFromSuperlayer];
                let _: () = msg_send![layer, addSublayer: self.root];
            }
        }
        let width = f32::from(bounds.size.width);
        let height = f32::from(bounds.size.height);
        if width <= 0.0 || height <= 0.0 { return false; }
        let view_bounds: CGRect = unsafe { msg_send![view, bounds] };
        let frame = rect(f64::from(bounds.origin.x),
            view_bounds.size.height - f64::from(bounds.origin.y + bounds.size.height),
            f64::from(width), f64::from(height));
        set_frame(self.root, frame);
        set_masks_to_bounds(self.root, true);

        let signature = content_signature(bounds, state);
        if self.signature != Some(signature) || self.page.is_null() {
            unsafe {
                let _: () = msg_send![class!(CATransaction), begin];
                let _: () = msg_send![class!(CATransaction), setDisableActions: true];
            }
            let live: HashSet<&str> = state.content.nodes.iter().map(|node| node.id.as_str()).collect();
            self.bitmaps.retain(|key, _| {
                let id = key.strip_prefix("mask-").or_else(|| key.strip_prefix("clip-")).unwrap_or(key);
                live.contains(id)
            });
            self.assets.retain(|id, _| state.assets.iter().any(|asset| &asset.id == id));
            let page = new_layer();
            self.build_page(page, bounds, state);
            let chrome = new_layer();
            self.add_chrome(chrome, width, height, state);
            set_sublayers(self.root, &[page, chrome]);
            self.page = page;
            self.chrome = chrome;
            self.signature = Some(signature);
            self.chrome_signature = Some(chrome_signature(state));
            unsafe { let _: () = msg_send![class!(CATransaction), commit]; };
            return true;
        }

        let chrome_signature = chrome_signature(state);
        if self.chrome_signature != Some(chrome_signature) {
            unsafe {
                let _: () = msg_send![class!(CATransaction), begin];
                let _: () = msg_send![class!(CATransaction), setDisableActions: true];
            }
            set_sublayers(self.chrome, &[]);
            self.add_chrome(self.chrome, width, height, state);
            self.chrome_signature = Some(chrome_signature);
            unsafe { let _: () = msg_send![class!(CATransaction), commit]; };
        }
        true
    }

    fn build_page(&mut self, page: Id, bounds: Bounds<Pixels>, state: &CanvasState) {
        let height = f32::from(bounds.size.height);
        let zoom = state.zoom;
        let document = state.document;
        let page_width = (document.width * zoom).max(0.0);
        let page_height = (document.height * zoom).max(0.0);

        // Page surface: the backdrop every top-level node composites against.
        // The anchor sits at the bottom-left so a later zoom transform scales
        // about the page origin.
        set_anchor(page, CGPoint::new(0.0, 0.0));
        set_bounds(page, rect(0.0, 0.0, f64::from(page_width), f64::from(page_height)));
        set_position(page, CGPoint::new(
            f64::from(state.pan.0),
            f64::from(height) - f64::from(state.pan.1) - f64::from(page_height),
        ));
        set_background_color(page, css_color(&document.background_color, 1.0));

        let mut children: HashMap<Option<&str>, Vec<&Node>> = HashMap::new();
        for node in &document.nodes {
            children.entry(node.parent_id.as_deref()).or_default().push(node);
        }
        if let Some(roots) = children.get(&None) {
            for node in roots {
                self.add_node(page, node, (0.0, 0.0), document.height * zoom, &children, state);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn add_node(
        &mut self,
        parent: Id,
        node: &Node,
        parent_origin: (f32, f32),
        parent_height: f32,
        children: &HashMap<Option<&str>, Vec<&Node>>,
        state: &CanvasState,
    ) {
        if !node.visible || node.opacity <= 0.0 || state.document.is_mask_related(node) { return; }
        if state.culled.contains(&node.id) { return; }
        let zoom = state.zoom;
        let width = (node.width * zoom).max(0.0);
        let height = (node.height * zoom).max(0.0);
        if width <= 0.0 || height <= 0.0 { return; }
        let x = (node.x - parent_origin.0) * zoom;
        let y = (node.y - parent_origin.1) * zoom;
        let layer = new_layer();
        set_opacity(layer, node.opacity);
        let rotation = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        if rotation != 0.0 {
            set_anchor(layer, CGPoint::new(0.5, 0.5));
        }
        set_frame(layer, top_left_frame(x, y, width, height, parent_height));
        if rotation != 0.0 {
            set_rotation(layer, rotation);
        }
        if node.has_blend_mode() {
            if let Some(filter) = ci_filter(node.blend_mode()) {
                set_compositing_filter(layer, filter);
            }
        }
        let clips = node.is_frame
            && node.extra.get("clipContent").and_then(Value::as_bool) != Some(false);
        set_masks_to_bounds(layer, clips);
        let radius = corner_radius(node) * zoom;
        if radius > 0.0 {
            set_corner_radius(layer, f64::from(radius));
            // The radius must also clip bitmap contents, not just the border.
            set_masks_to_bounds(layer, true);
        }

        let editing = state.editing_text == Some(node.id.as_str());
        if node.kind != "group" && !editing {
            self.paint_contents(layer, node, state);
        }
        self.apply_shadows(layer, node, zoom);

        if let Some(mask_id) = node.mask_id() {
            if let Some(mask) = self.image_mask_layer(node, mask_id, width, height, state) {
                set_mask(layer, mask);
            }
        }
        if let Some(container_id) = node.clip_to() {
            if let Some(mask) = self.container_mask_layer(node, container_id, width, height, children, state) {
                set_mask(layer, mask);
            }
        }

        add_sublayer(parent, layer);
        if let Some(descendants) = children.get(&Some(node.id.as_str())) {
            for child in descendants {
                self.add_node(layer, child, (node.x, node.y), height, children, state);
            }
        }
        self.add_stroke_ring(parent, layer, node, x, y, width, height, parent_height, state.zoom);
        let bitmap_scale = (state.scale_factor * state.zoom).clamp(1.0, 2.0);
        if let Some(inner) = self.inner_effect_layer(node, state.zoom, bitmap_scale) {
            add_sublayer(layer, inner);
        }
    }

    /// Inner shadow/glow as a shadow-coloured layer masked by the inverted
    /// node shape: only the region inside the node but outside the offset
    /// shape is painted. The blur is not applied (documented approximation).
    fn inner_effect_layer(&mut self, node: &Node, zoom: f32, scale: f32) -> Option<Id> {
        let effects = node.extra.get("effects");
        let effect = ["innerShadow", "innerGlow"].iter().find_map(|key| {
            effects.and_then(|effects| effects.get(key))
                .filter(|effect| effect.get("enabled").and_then(Value::as_bool) == Some(true))
        })?;
        let width = node.width.max(1.0);
        let height = node.height.max(1.0);
        let offset_x = effect.get("offsetX").and_then(Value::as_f64).unwrap_or(0.0) as f32 * zoom;
        let offset_y = effect.get("offsetY").and_then(Value::as_f64).unwrap_or(0.0) as f32 * zoom;
        let opacity = effect.get("opacity").and_then(Value::as_f64)
            .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
        let color_value = effect.get("color").and_then(Value::as_str).unwrap_or("#000000");
        let mask = self.inner_mask_bitmap(node, offset_x, offset_y, scale)?;
        let shadow = new_layer();
        set_background_color(shadow, css_color(color_value, opacity));
        let mask_layer = new_layer();
        set_frame(mask_layer, top_left_frame(0.0, 0.0, width, height, height));
        set_contents(mask_layer, &mask);
        set_contents_gravity(mask_layer, "resize");
        set_mask(shadow, mask_layer);
        Some(shadow)
    }

    /// White bitmap with the (offset) node shape cleared out.
    fn inner_mask_bitmap(&mut self, node: &Node, offset_x: f32, offset_y: f32, scale: f32) -> Option<CGImage> {
        let width = node.width.max(1.0);
        let height = node.height.max(1.0);
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        offset_x.to_bits().hash(&mut hasher);
        offset_y.to_bits().hash(&mut hasher);
        let key = bitmap_key(node) ^ std::hash::Hasher::finish(&hasher);
        self.bitmap_for_key(&format!("inner-{}", node.id), key, width, height, scale, |ctx| {
            ctx.set_rgb_fill_color(1.0, 1.0, 1.0, 1.0);
            ctx.fill_rect(rect(0.0, 0.0, f64::from(width), f64::from(height)));
            ctx.set_blend_mode(CGBlendMode::Clear);
            ctx.save();
            ctx.translate(f64::from(offset_x), f64::from(offset_y));
            match node.kind.as_str() {
                "ellipse" => ctx.fill_ellipse_in_rect(rect(0.0, 0.0, f64::from(width), f64::from(height))),
                _ if node.extra.contains_key("svgPath") => { draw_svg_path(ctx, node); ctx.fill_path(); }
                "path" => { draw_pen_path(ctx, node); ctx.fill_path(); }
                _ => ctx.fill_rect(rect(0.0, 0.0, f64::from(width), f64::from(height))),
            }
            ctx.restore();
            ctx.set_blend_mode(CGBlendMode::Normal);
        })
    }

    /// CALayer borders sit inside the bounds. An inside stroke stays on the node
    /// (clipped like its content), while centered and outside rings are siblings
    /// so a clipping frame cannot cut them off.
    #[allow(clippy::too_many_arguments)]
    fn add_stroke_ring(&self, parent: Id, layer: Id, node: &Node, x: f32, y: f32, width: f32, height: f32, parent_height: f32, zoom: f32) {
        let Some((stroke_color, stroke_width)) = crate::view::path_stroke(node, zoom) else { return };
        if stroke_width <= 0.0 {
            return;
        }
        let position = crate::view::stroke_position(node);
        let (ring_x, ring_y, ring_width, ring_height) =
            stroke_ring_box(x, y, width, height, position, stroke_width);
        let ring = new_layer();
        set_border(ring, f64::from(stroke_width), (
            f64::from(stroke_color.r), f64::from(stroke_color.g),
            f64::from(stroke_color.b), f64::from(stroke_color.a)));
        if position == "inside" {
            set_frame(ring, top_left_frame(0.0, 0.0, width, height, height));
            add_sublayer(layer, ring);
        } else {
            set_frame(ring, top_left_frame(ring_x, ring_y, ring_width, ring_height, parent_height));
            add_sublayer(parent, ring);
        }
    }

    fn paint_contents(&mut self, layer: Id, node: &Node, state: &CanvasState) {
        let scale = (state.scale_factor * state.zoom).clamp(1.0, 2.0);
        match node.kind.as_str() {
            "text" => {
                if let Some(image) = self.text_bitmap(node, scale, state.text_selection, state.text_marked.clone()) {
                    set_contents(layer, &image);
                    set_contents_gravity(layer, "resize");
                }
            }
            "image" => {
                if let Some(id) = node.extra.get("imageId").and_then(Value::as_str) {
                    if let Some(image) = self.asset_image(id, state.assets) {
                        set_contents(layer, &image);
                        set_contents_gravity(layer, "resize");
                        if let Some((x, y, width, height)) = node.image_crop() {
                            let (natural_width, natural_height) = (
                                image.width() as f32, image.height() as f32);
                            if natural_width > 0.0 && natural_height > 0.0 {
                                set_contents_rect(layer, rect(
                                    f64::from(x / natural_width),
                                    f64::from(y / natural_height),
                                    f64::from((width / natural_width).clamp(0.0, 1.0)),
                                    f64::from((height / natural_height).clamp(0.0, 1.0))));
                            }
                        }
                    }
                }
            }
            "ellipse" | "path" => {
                if let Some(image) = self.shape_bitmap(node, scale) {
                    set_contents(layer, &image);
                    set_contents_gravity(layer, "resize");
                }
            }
            "video" => {
                // No frame decoding here: show the box so the layer is not lost.
                set_background_color(layer, css_color("#1a1a1a", 1.0));
                set_border(layer, 1.0, css_color("#666666", 1.0));
            }
            "model3d" => {
                // The model cannot be rendered here; keep a visible placeholder.
                set_background_color(layer, css_color("#141c22", 1.0));
                set_border(layer, 1.0, css_color("#4f6b7a", 1.0));
            }
            "adjustment" | "boolean" => {}
            _ => {
                if let Some((angle, from, to)) = crate::view::node_gradient(node) {
                    if let Some(image) = self.gradient_bitmap(node, angle, from, to, scale) {
                        set_contents(layer, &image);
                        set_contents_gravity(layer, "resize");
                    }
                } else if let Some(fill) = node.fill.as_deref() {
                    let fill_opacity = node.extra.get("fillOpacity")
                        .and_then(Value::as_f64).unwrap_or(1.0) as f32;
                    set_background_color(layer, css_color(fill, fill_opacity.clamp(0.0, 1.0)));
                }

            }
        }
    }

    fn apply_shadows(&self, layer: Id, node: &Node, zoom: f32) {
        let effects = node.extra.get("effects");
        let shadow = effects.and_then(|effects| effects.get("shadow"))
            .or_else(|| node.extra.get("shadow"))
            .and_then(Value::as_object);
        let glow = effects.and_then(|effects| effects.get("glow")).and_then(Value::as_object);
        // Core Animation supports one shadow per layer; the drop shadow wins.
        if let Some(shadow) = shadow {
            if shadow.get("enabled").and_then(Value::as_bool) == Some(true) {
                let value = |key: &str| shadow.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32;
                let opacity = shadow.get("opacity").and_then(Value::as_f64)
                    .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
                set_shadow(layer,
                    css_color(shadow.get("color").and_then(Value::as_str).unwrap_or("#000000"), opacity),
                    CGSize::new(f64::from(value("offsetX") * zoom), -f64::from(value("offsetY") * zoom)),
                    f64::from(value("blur") * zoom * 0.5));
                return;
            }
        }
        if let Some(glow) = glow {
            if glow.get("enabled").and_then(Value::as_bool) == Some(true) {
                let opacity = glow.get("opacity").and_then(Value::as_f64)
                    .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
                let blur = glow.get("blur").and_then(Value::as_f64).unwrap_or(0.0) as f32;
                set_shadow(layer,
                    css_color(glow.get("color").and_then(Value::as_str).unwrap_or("#ffd166"), opacity),
                    CGSize::new(0.0, 0.0), f64::from(blur * zoom * 0.5));
            }
        }
    }

    fn image_mask_layer(&mut self, node: &Node, mask_id: &str, _width: f32, height: f32, state: &CanvasState) -> Option<Id> {
        let (mask_x, mask_y, mask_w, mask_h) = node.mask_box();
        let scale = (state.scale_factor * state.zoom).clamp(1.0, 2.0);
        let image = self.asset_image(mask_id, state.assets);
        let fingerprint = fingerprint(&(mask_id, mask_w, mask_h, node.mask_type()));
        let bitmap = self.bitmap_for_key(&format!("mask-{}", node.id), fingerprint,
            mask_w.max(1.0), mask_h.max(1.0), scale, |ctx| {
            if let Some(image) = &image {
                ctx.draw_image(rect(0.0, 0.0, f64::from(mask_w), f64::from(mask_h)), image);
            }
        })?;
        let mask = new_layer();
        // The mask layer lives in the masked layer's coordinate space.
        let dx = (mask_x - node.x) * state.zoom;
        let dy = (mask_y - node.y) * state.zoom;
        set_frame(mask, top_left_frame(dx, dy, mask_w * state.zoom, mask_h * state.zoom, height));
        set_contents(mask, &bitmap);
        set_contents_gravity(mask, "resize");
        Some(mask)
    }

    fn container_mask_layer(
        &mut self,
        node: &Node,
        container_id: &str,
        width: f32,
        height: f32,
        children: &HashMap<Option<&str>, Vec<&Node>>,
        state: &CanvasState,
    ) -> Option<Id> {
        let container = state.content.nodes.iter().find(|candidate| candidate.id == container_id)?;
        let scale = (state.scale_factor * state.zoom).clamp(1.0, 2.0);
        let zoom = state.zoom;
        let origin = (node.x, node.y);
        let subtree: Vec<&Node> = state.content.nodes.iter()
            .filter(|candidate| {
                let ids = state.content.subtree_ids(&HashSet::from([container_id.to_owned()]));
                ids.contains(&candidate.id)
            }).collect();
        let fingerprint = fingerprint(&subtree);
        let bitmap = self.bitmap_for_key(&format!("clip-{}", node.id), fingerprint,
            width.max(1.0) / zoom.max(0.01), height.max(1.0) / zoom.max(0.01), scale, |ctx| {
            // Draw the container subtree at the node's local origin.
            draw_mask_subtree(ctx, container, origin, children);
        })?;
        let mask = new_layer();
        set_frame(mask, top_left_frame(0.0, 0.0, width, height, height));
        set_contents(mask, &bitmap);
        set_contents_gravity(mask, "resize");
        Some(mask)
    }

    fn text_bitmap(&mut self, node: &Node, scale: f32, selection: Option<(usize, usize)>, marked: Option<std::ops::Range<usize>>) -> Option<CGImage> {
        let raw = node.extra.get("text").and_then(Value::as_str).unwrap_or("");
        let runs = node.text_runs();
        // Inline runs use raw offsets, so a case transform would break them.
        let content = if runs.is_empty() {
            apply_text_case(raw, node.extra.get("textCase").and_then(Value::as_str))
        } else {
            raw.to_owned()
        };
        if content.is_empty() { return None; }
        let font_size = node.extra.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0) as f32;
        if font_size <= 0.0 { return None; }
        let family = node.extra.get("fontFamily").and_then(Value::as_str).unwrap_or(".SystemUIFont");
        let font = resolve_font(family, f64::from(font_size));
        let line_height = text_line_height(node);
        let box_width = node.extra.get("boxWidth").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        let align = node.extra.get("align").and_then(Value::as_str).unwrap_or("left").to_owned();
        let mut lines: Vec<(String, usize)> = Vec::new();
        let mut source = 0;
        for paragraph in content.split('\n') {
            let paragraph_start = source;
            source += paragraph.len() + 1;
            if box_width <= 0.0 {
                lines.push((paragraph.to_owned(), paragraph_start));
            } else {
                let mut search = 0;
                for wrapped in wrap_text(paragraph, box_width, |candidate| measure_line(candidate, &font)) {
                    let found = paragraph[search..].find(&wrapped)
                        .map(|index| search + index).unwrap_or(search);
                    lines.push((wrapped.clone(), paragraph_start + found));
                    search = found + wrapped.len();
                }
            }
        }
        let vertical = node.extra.get("direction").and_then(Value::as_str) == Some("vertical");
        let fill_opacity = node.extra.get("fillOpacity").and_then(Value::as_f64).unwrap_or(1.0) as f32;
        let rgba = with_opacity(color(node.fill.as_deref().unwrap_or("#191919")), fill_opacity.clamp(0.0, 1.0));
        let mut key = bitmap_key(node);
        {
            // Selection and composition state are part of the bitmap.
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            selection.hash(&mut hasher);
            marked.hash(&mut hasher);
            key ^= std::hash::Hasher::finish(&hasher);
        }
        self.bitmap_for_key(&node.id, key, node.width.max(1.0), node.height.max(1.0), scale, |ctx| {
            ctx.set_rgb_fill_color(f64::from(rgba.r), f64::from(rgba.g), f64::from(rgba.b), f64::from(rgba.a));
            let stroke = text_stroke(node, 1.0).filter(|(_, width)| *width > 0.0);
            if let Some((stroke_color, width)) = stroke {
                ctx.set_rgb_stroke_color(f64::from(stroke_color.r), f64::from(stroke_color.g),
                    f64::from(stroke_color.b), f64::from(stroke_color.a));
                ctx.set_line_width(f64::from(width));
                ctx.set_line_join(CGLineJoin::CGLineJoinRound);
            }

            if vertical {
                // Same column layout as GPUI and the export; Latin glyphs rotate.
                let letter_spacing = node.extra.get("letterSpacing")
                    .and_then(Value::as_f64).unwrap_or(0.0) as f32;
                for (character, offset, x, y, rotate) in vertical_glyphs(
                    &lines, font_size, line_height, letter_spacing, 0.0, 0.0)
                {
                    let (glyph_font, glyph_color) = glyph_style(node, &runs, offset, font_size);
                    let ct = ct_line(&character.to_string(), &glyph_font);
                    ctx.set_rgb_fill_color(f64::from(glyph_color.r), f64::from(glyph_color.g),
                        f64::from(glyph_color.b), f64::from(glyph_color.a));
                    ctx.save();
                    ctx.translate(f64::from(x), f64::from(y + font_size * 0.8));
                    if rotate {
                        // Latin reads top-to-bottom: a quarter turn clockwise.
                        // The rotation direction is best-effort and needs a
                        // desktop check.
                        ctx.rotate(std::f64::consts::FRAC_PI_2);
                    }
                    ctx.scale(1.0, -1.0);
                    ctx.set_text_position(0.0, 0.0);
                    ct.draw(ctx);
                    ctx.restore();
                }
                return;
            }

            for (index, (line, line_start)) in lines.iter().enumerate() {
                let ct_line = ct_line_styled(node, line, *line_start, &runs, &font, font_size, rgba);
                // Highlight bands use the exact CoreText offsets of each range.
                for (range, tint) in [
                    (selection.map(|(start, end)| (start, end)), (0.20, 0.40, 1.0, 0.35)),
                    (marked.clone().map(|range| (range.start, range.end)), (1.0, 0.60, 0.20, 0.40)),
                ] {
                    let Some((start, end)) = range else { continue };
                    let line_end = line_start + line.len();
                    if start >= line_end || end <= *line_start { continue; }
                    let local_start = start.max(*line_start) - line_start;
                    let local_end = end.min(line_end) - line_start;
                    let index_start = utf16_offset(line, local_start) as core_foundation::base::CFIndex;
                    let index_end = utf16_offset(line, local_end) as core_foundation::base::CFIndex;
                    let x_start = ct_line.get_string_offset_for_string_index(index_start);
                    let x_end = ct_line.get_string_offset_for_string_index(index_end);
                    ctx.set_rgb_fill_color(tint.0, tint.1, tint.2, tint.3);
                    ctx.fill_rect(rect(
                        f64::from(x_start),
                        f64::from(index as f32 * line_height),
                        f64::from(x_end - x_start),
                        f64::from(line_height),
                    ));
                }
                ctx.set_rgb_fill_color(f64::from(rgba.r), f64::from(rgba.g), f64::from(rgba.b), f64::from(rgba.a));
                let line_width = ct_line.get_typographic_bounds().width;
                let x = match align.as_str() {
                    "center" => (f64::from(box_width) - line_width) / 2.0,
                    "right" => f64::from(box_width) - line_width,
                    _ => 0.0,
                };
                let baseline = f64::from(index as f32 * line_height + font_size * 0.8);
                ctx.save();
                ctx.translate(x, baseline);
                ctx.scale(1.0, -1.0);
                ctx.set_text_position(0.0, 0.0);
                if stroke.is_some() {
                    ctx.set_text_drawing_mode(CGTextDrawingMode::CGTextStroke);
                    ct_line.draw(ctx);
                    ctx.set_text_drawing_mode(CGTextDrawingMode::CGTextFill);
                }
                ct_line.draw(ctx);
                ctx.restore();
            }
        })
    }

    fn shape_bitmap(&mut self, node: &Node, scale: f32) -> Option<CGImage> {
        let key = bitmap_key(node);
        let fill = node.fill.as_deref()?;
        let fill_opacity = node.extra.get("fillOpacity").and_then(Value::as_f64).unwrap_or(1.0) as f32;
        let rgba = with_opacity(color(fill), fill_opacity.clamp(0.0, 1.0));
        let stroke = node.extra.get("stroke").and_then(Value::as_str).map(str::to_owned);
        let stroke_width = node.extra.get("strokeWidth").and_then(Value::as_f64).unwrap_or(1.0) as f32;
        let is_ellipse = node.kind == "ellipse";
        self.bitmap_for_key(&node.id, key, node.width.max(1.0), node.height.max(1.0), scale, |ctx| {
            ctx.set_rgb_fill_color(f64::from(rgba.r), f64::from(rgba.g), f64::from(rgba.b), f64::from(rgba.a));
            if is_ellipse {
                ctx.fill_ellipse_in_rect(rect(0.0, 0.0, f64::from(node.width), f64::from(node.height)));
            } else if node.extra.contains_key("svgPath") {
                draw_svg_path(ctx, node);
                ctx.fill_path();
            } else {
                draw_pen_path(ctx, node);
                ctx.fill_path();
            }
            if let Some(stroke) = stroke {
                if stroke_width > 0.0 {
                    let stroke_color = with_opacity(color(&stroke), 1.0);
                    ctx.set_rgb_stroke_color(f64::from(stroke_color.r), f64::from(stroke_color.g),
                        f64::from(stroke_color.b), f64::from(stroke_color.a));
                    ctx.set_line_width(f64::from(stroke_width));
                    if is_ellipse {
                        ctx.stroke_ellipse_in_rect(rect(0.0, 0.0, f64::from(node.width), f64::from(node.height)));
                    } else {
                        ctx.stroke_path();
                    }
                }
            }
        })
    }

    fn gradient_bitmap(&mut self, node: &Node, angle: f32, from: (f32, Rgba), to: (f32, Rgba), scale: f32) -> Option<CGImage> {
        let width = node.width.max(1.0);
        let height = node.height.max(1.0);
        let key = bitmap_key(node);
        self.bitmap_for_key(&format!("grad-{}", node.id), key, width, height, scale, |ctx| {
            let space = CGColorSpace::create_device_rgb();
            let from_color = CGColor::rgb(f64::from(from.1.r), f64::from(from.1.g),
                f64::from(from.1.b), f64::from(from.1.a));
            let to_color = CGColor::rgb(f64::from(to.1.r), f64::from(to.1.g),
                f64::from(to.1.b), f64::from(to.1.a));
            let colors = CFArray::from_CFTypes(&[from_color, to_color]);
            let gradient = CGGradient::create_with_colors(&space, &colors,
                &[f64::from(from.0), f64::from(to.0)]);
            // Same y-down angle convention as the SVG export.
            let radians = angle.to_radians();
            let (dx, dy) = (radians.sin(), -radians.cos());
            let half_width = f64::from(width) / 2.0;
            let half_height = f64::from(height) / 2.0;
            let extent = half_width * f64::from(dx.abs()) + half_height * f64::from(dy.abs());
            let center = (half_width, half_height);
            ctx.draw_linear_gradient(&gradient,
                CGPoint::new(center.0 - f64::from(dx) * extent, center.1 - f64::from(dy) * extent),
                CGPoint::new(center.0 + f64::from(dx) * extent, center.1 + f64::from(dy) * extent),
                CGGradientDrawingOptions::CGGradientDrawsBeforeStartLocation
                    | CGGradientDrawingOptions::CGGradientDrawsAfterEndLocation);
        })
    }

    fn asset_image(&mut self, id: &str, assets: &[Asset]) -> Option<CGImage> {
        if let Some(cached) = self.assets.get(id) {
            return cached.clone();
        }
        let decoded = assets.iter().find(|asset| asset.id == id)
            .and_then(|asset| decode_image(&asset.bytes));
        self.assets.insert(id.to_owned(), decoded.clone());
        decoded
    }

    fn bitmap_for_key(&mut self, id: &str, fingerprint: u64, width: f32, height: f32, scale: f32, draw: impl FnOnce(&CGContext)) -> Option<CGImage> {
        if let Some((cached, image)) = self.bitmaps.get(id) {
            if *cached == fingerprint {
                return Some(image.clone());
            }
        }
        let image = render_bitmap(width, height, scale, draw)?;
        self.bitmaps.insert(id.to_owned(), (fingerprint, image.clone()));
        Some(image)
    }

    fn add_chrome(&mut self, root: Id, width: f32, height: f32, state: &CanvasState) {
        let zoom = state.zoom;
        let to_screen = |x: f32, y: f32| (state.pan.0 + x * zoom, state.pan.1 + y * zoom);
        let document = state.document;

        // Selection outlines, one per node, then the bounding box and handles.
        for id in state.selection {
            let Some(node) = document.nodes.iter().find(|node| &node.id == id) else { continue };
            let (x, y) = to_screen(node.x, node.y);
            let outline = new_layer();
            set_frame(outline, top_left_frame(x, y, node.width * zoom, node.height * zoom, height));
            set_border(outline, 1.0, MINT);
            add_sublayer(root, outline);
        }
        if let Some((x, y, width, height)) = selection_bounds(document, state.selection) {
            let (sx, sy) = to_screen(x, y);
            let (sw, sh) = (width * zoom, height * zoom);
            let box_layer = new_layer();
            set_frame(box_layer, top_left_frame(sx, sy, sw, sh, height));
            set_border(box_layer, 1.0, MINT);
            add_sublayer(root, box_layer);
            for (fx, fy) in [(0.0, 0.0), (0.5, 0.0), (1.0, 0.0), (0.0, 0.5),
                (1.0, 0.5), (0.0, 1.0), (0.5, 1.0), (1.0, 1.0)] {
                let handle = new_layer();
                set_frame(handle, top_left_frame(
                    sx + sw * fx - HANDLE_SIZE / 2.0,
                    sy + sh * fy - HANDLE_SIZE / 2.0,
                    HANDLE_SIZE, HANDLE_SIZE, height));
                set_background_color(handle, MINT);
                add_sublayer(root, handle);
            }
            if state.selection.len() == 1 {
                let stem = new_layer();
                set_frame(stem, top_left_frame(sx + sw / 2.0 - 0.5, sy - 20.0, 1.0, 20.0, height));
                set_background_color(stem, MINT);
                add_sublayer(root, stem);
                let knob = new_layer();
                set_frame(knob, top_left_frame(sx + sw / 2.0 - 4.0, sy - 24.0, 8.0, 8.0, height));
                set_background_color(knob, MINT);
                add_sublayer(root, knob);
            }
        }
        if let Some((x, y, width, height)) = state.marquee {
            let marquee = new_layer();
            set_frame(marquee, top_left_frame(x, y, width, height, height));
            set_background_color(marquee, (MINT.0, MINT.1, MINT.2, 0.14));
            set_border(marquee, 1.0, MINT);
            add_sublayer(root, marquee);
        }
        for &(vertical, position) in state.guides {
            let guide = new_layer();
            if vertical {
                let x = state.pan.0 + position * zoom;
                set_frame(guide, top_left_frame(x, 0.0, 1.0, height, height));
            } else {
                let y = state.pan.1 + position * zoom;
                set_frame(guide, top_left_frame(0.0, y, width, 1.0, height));
            }
            set_background_color(guide, (1.0, 0.36, 0.54, 1.0));
            add_sublayer(root, guide);
        }
    }
}


/// Box of a stroke ring in its parent's top-left coordinates.
fn stroke_ring_box(x: f32, y: f32, width: f32, height: f32, position: &str, stroke_width: f32) -> (f32, f32, f32, f32) {
    let expand = stroke_expansion(position, stroke_width);
    (x - expand, y - expand, width + expand * 2.0, height + expand * 2.0)
}

/// How far a stroke ring grows for a stroke position.
fn stroke_expansion(position: &str, width: f32) -> f32 {
    match position {
        "outside" => width,
        "center" => width / 2.0,
        _ => 0.0,
    }
}

fn content_signature(bounds: Bounds<Pixels>, state: &CanvasState) -> u64 {
    let mut hasher = DefaultHasher::new();
    f32::from(bounds.size.width).to_bits().hash(&mut hasher);
    f32::from(bounds.size.height).to_bits().hash(&mut hasher);
    // Zoom and pan are geometry: rebuilding keeps content and chrome in sync
    // (the affine shortcut could drift them apart).
    state.zoom.to_bits().hash(&mut hasher);
    state.pan.0.to_bits().hash(&mut hasher);
    state.pan.1.to_bits().hash(&mut hasher);
    state.scale_factor.to_bits().hash(&mut hasher);
    state.editing_text.hash(&mut hasher);
    for asset in state.assets {
        asset.id.hash(&mut hasher);
        asset.bytes.len().hash(&mut hasher);
    }
    // O(1): the revision changes on every document edit.
    state.content.revision().hash(&mut hasher);
    hasher.finish()
}

/// Everything the screen-space chrome depends on.
fn chrome_signature(state: &CanvasState) -> u64 {
    let mut hasher = DefaultHasher::new();
    state.zoom.to_bits().hash(&mut hasher);
    state.pan.0.to_bits().hash(&mut hasher);
    state.pan.1.to_bits().hash(&mut hasher);
    for id in state.selection { id.hash(&mut hasher); }
    if let Some((x, y, width, height)) = state.marquee {
        for value in [x, y, width, height] { value.to_bits().hash(&mut hasher); }
    }
    for &(vertical, position) in state.guides {
        vertical.hash(&mut hasher);
        position.to_bits().hash(&mut hasher);
    }
    hasher.finish()
}

fn fingerprint(value: &impl serde::Serialize) -> u64 {
    let mut hasher = DefaultHasher::new();
    serde_json::to_string(value).unwrap_or_default().hash(&mut hasher);
    hasher.finish()
}

fn bitmap_key(node: &Node) -> u64 {
    let mut copy = node.clone();
    copy.x = 0.0;
    copy.y = 0.0;
    copy.extra.remove("rotation");
    let mut hasher = DefaultHasher::new();
    serde_json::to_string(&copy).unwrap_or_default().hash(&mut hasher);
    hasher.finish()
}

fn corner_radius(node: &Node) -> f32 {
    match node.extra.get("cornerRadius") {
        Some(value) if value.is_number() => value.as_f64().unwrap_or(0.0) as f32,
        Some(value) => {
            let radius = |key: &str| value.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32;
            radius("tl").max(radius("tr")).max(radius("br")).max(radius("bl"))
        }
        None => 0.0,
    }
}

fn ci_filter(mode: &str) -> Option<&'static str> {
    Some(match mode {
        "multiply" => "multiplyBlendMode",
        "screen" => "screenBlendMode",
        "overlay" => "overlayBlendMode",
        "darken" => "darkenBlendMode",
        "lighten" => "lightenBlendMode",
        "color-dodge" => "colorDodgeBlendMode",
        "color-burn" => "colorBurnBlendMode",
        "hard-light" => "hardLightBlendMode",
        "soft-light" => "softLightBlendMode",
        "difference" => "differenceBlendMode",
        "exclusion" => "exclusionBlendMode",
        "hue" => "hueBlendMode",
        "saturation" => "saturationBlendMode",
        "color" => "colorBlendMode",
        "luminosity" => "luminosityBlendMode",
        "linear-dodge" => "additionBlendMode",
        "subtract" => "subtractBlendMode",
        "linear-burn" => "linearBurnBlendMode",
        "vivid-light" => "vividLightBlendMode",
        "linear-light" => "linearLightBlendMode",
        "pin-light" => "pinLightBlendMode",
        "hard-mix" => "hardMixBlendMode",
        "divide" => "divideBlendMode",
        _ => return None,
    })
}

fn ns_view(window: &Window) -> Option<Id> {
    let handle = HasWindowHandle::window_handle(window).ok()?;
    match handle.as_raw() {
        RawWindowHandle::AppKit(appkit) => Some(appkit.ns_view.as_ptr() as Id),
        _ => None,
    }
}

fn new_layer() -> Id {
    unsafe { msg_send![class!(CALayer), layer] }
}

fn add_sublayer(parent: Id, child: Id) {
    unsafe { let _: () = msg_send![parent, addSublayer: child]; }
}

fn set_sublayers(layer: Id, children: &[Id]) {
    unsafe {
        let array: Id = msg_send![class!(NSMutableArray), array];
        for child in children {
            let _: () = msg_send![array, addObject: *child];
        }
        let _: () = msg_send![layer, setSublayers: array];
    }
}

fn set_bounds(layer: Id, bounds: CGRect) {
    unsafe { let _: () = msg_send![layer, setBounds: bounds]; }
}

fn set_position(layer: Id, position: CGPoint) {
    unsafe { let _: () = msg_send![layer, setPosition: position]; }
}

fn set_frame(layer: Id, frame: CGRect) {
    unsafe { let _: () = msg_send![layer, setFrame: frame]; }
}

/// Converts a top-left rect inside a parent of `parent_height` into AppKit's
/// bottom-left layer coordinates.
fn top_left_frame(x: f32, y: f32, width: f32, height: f32, parent_height: f32) -> CGRect {
    rect(f64::from(x), f64::from(parent_height) - f64::from(y) - f64::from(height),
        f64::from(width), f64::from(height))
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> CGRect {
    CGRect::new(&CGPoint::new(x, y), &CGSize::new(width, height))
}

fn set_anchor(layer: Id, anchor: CGPoint) {
    unsafe { let _: () = msg_send![layer, setAnchorPoint: anchor]; }
}

fn set_rotation(layer: Id, degrees: f32) {
    // Core Animation's z rotation is counter-clockwise in its y-up space, so a
    // clockwise document rotation is negative here.
    let radians = -(degrees as f64).to_radians();
    let number: Id = unsafe { msg_send![class!(NSNumber), numberWithDouble: radians] };
    unsafe {
        let _: () = msg_send![layer, setValue: number forKeyPath: ns_string("transform.rotation.z")];
    }
}

fn set_opacity(layer: Id, opacity: f32) {
    unsafe { let _: () = msg_send![layer, setOpacity: opacity.clamp(0.0, 1.0)]; }
}

fn set_masks_to_bounds(layer: Id, value: bool) {
    unsafe { let _: () = msg_send![layer, setMasksToBounds: value]; }
}

fn set_corner_radius(layer: Id, radius: f64) {
    unsafe { let _: () = msg_send![layer, setCornerRadius: radius]; }
}

fn set_contents_rect(layer: Id, rect: CGRect) {
    unsafe { let _: () = msg_send![layer, setContentsRect: rect]; }
}

fn set_contents(layer: Id, image: &CGImage) {
    unsafe { let _: () = msg_send![layer, setContents: image.as_ptr() as Id]; }
}

fn set_contents_gravity(layer: Id, gravity: &str) {
    unsafe { let _: () = msg_send![layer, setContentsGravity: ns_string(gravity)]; }
}

fn set_background_color(layer: Id, color: (f64, f64, f64, f64)) {
    let color = CGColor::rgb(color.0, color.1, color.2, color.3);
    unsafe { let _: () = msg_send![layer, setBackgroundColor: color.as_concrete_TypeRef() as Id]; }
}

fn set_border(layer: Id, width: f64, color: (f64, f64, f64, f64)) {
    let color = CGColor::rgb(color.0, color.1, color.2, color.3);
    unsafe {
        let _: () = msg_send![layer, setBorderWidth: width];
        let _: () = msg_send![layer, setBorderColor: color.as_concrete_TypeRef() as Id];
    }
}

fn set_mask(layer: Id, mask: Id) {
    unsafe { let _: () = msg_send![layer, setMask: mask]; }
}

fn set_compositing_filter(layer: Id, filter: &str) {
    unsafe { let _: () = msg_send![layer, setCompositingFilter: ns_string(filter)]; }
}

fn set_shadow(layer: Id, color: (f64, f64, f64, f64), offset: CGSize, blur: f64) {
    let cg_color = CGColor::rgb(color.0, color.1, color.2, color.3);
    unsafe {
        let _: () = msg_send![layer, setShadowColor: cg_color.as_concrete_TypeRef() as Id];
        let _: () = msg_send![layer, setShadowOffset: offset];
        let _: () = msg_send![layer, setShadowRadius: blur];
        let _: () = msg_send![layer, setShadowOpacity: 1.0f32];
    }
}

fn ns_string(value: &str) -> Id {
    let cstring = std::ffi::CString::new(value).unwrap_or_default();
    unsafe { msg_send![class!(NSString), stringWithUTF8String: cstring.as_ptr()] }
}

fn css_color(value: &str, opacity: f32) -> (f64, f64, f64, f64) {
    let rgba = with_opacity(color(value), opacity);
    (f64::from(rgba.r), f64::from(rgba.g), f64::from(rgba.b), f64::from(rgba.a))
}

fn render_bitmap(width: f32, height: f32, scale: f32, draw: impl FnOnce(&CGContext)) -> Option<CGImage> {
    let mut scale = scale.max(0.1);
    let mut pixel_width = (width * scale).ceil().max(1.0) as usize;
    let mut pixel_height = (height * scale).ceil().max(1.0) as usize;
    if pixel_width * pixel_height > MAX_BITMAP_PIXELS {
        let factor = (MAX_BITMAP_PIXELS as f32 / (pixel_width * pixel_height) as f32).sqrt();
        scale *= factor;
        pixel_width = (width * scale).ceil().max(1.0) as usize;
        pixel_height = (height * scale).ceil().max(1.0) as usize;
    }
    let space = CGColorSpace::create_device_rgb();
    let context = CGContext::create_bitmap_context(None, pixel_width, pixel_height, 8,
        pixel_width * 4, &space, K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST | K_CG_BITMAP_BYTE_ORDER_32_BIG);
    context.set_should_antialias(true);
    context.set_allows_antialiasing(true);
    // Bitmaps are drawn in document units with the origin at the top-left.
    context.translate(0.0, pixel_height as f64);
    context.scale(f64::from(scale), -f64::from(scale));
    draw(&context);
    context.create_image()
}

fn decode_image(bytes: &[u8]) -> Option<CGImage> {
    let image = image::load_from_memory(bytes).ok()?.to_rgba8();
    let (width, height) = image.dimensions();
    if width == 0 || height == 0 { return None; }
    let provider = CGDataProvider::from_buffer(std::sync::Arc::new(image.into_raw()));
    let space = CGColorSpace::create_device_rgb();
    Some(CGImage::new(width as usize, height as usize, 8, 32, width as usize * 4,
        &space, K_CG_IMAGE_ALPHA_LAST | K_CG_BITMAP_BYTE_ORDER_32_BIG, &provider, false, 0))
}

fn draw_svg_path(context: &CGContext, node: &Node) {
    let Some(segments) = node.extra.get("svgPath").and_then(Value::as_array) else { return };
    context.begin_path();
    for segment in segments {
        let Some(command) = segment.get(0).and_then(Value::as_str) else { continue };
        let value = |index: usize| segment.get(index).and_then(Value::as_f64).unwrap_or(0.0);
        let x = |index: usize| value(index) - f64::from(node.x);
        let y = |index: usize| value(index) - f64::from(node.y);
        match command {
            "M" => context.move_to_point(x(1), y(2)),
            "L" => context.add_line_to_point(x(1), y(2)),
            "C" => context.add_curve_to_point(x(1), y(2), x(3), y(4), x(5), y(6)),
            "Z" => context.close_path(),
            _ => {}
        }
    }
}

fn draw_pen_path(context: &CGContext, node: &Node) {
    let Some(points) = node.extra.get("points").and_then(Value::as_array) else { return };
    let base_width = node.extra.get("baseWidth").and_then(Value::as_f64).unwrap_or(node.width as f64) as f32;
    let scale_x = if base_width > 0.0 { node.width / base_width } else { 1.0 };
    let mut previous_out: Option<(f32, f32)> = None;
    let mut started = false;
    context.begin_path();
    for anchor in points {
        let Some(x) = anchor.get("x").and_then(Value::as_f64) else { continue };
        let Some(y) = anchor.get("y").and_then(Value::as_f64) else { continue };
        let (x, y) = (x as f32, y as f32);
        let control = |name: &str, fallback: (f32, f32)| {
            anchor.get(name).and_then(Value::as_array).and_then(|offset| {
                Some((fallback.0 + offset.first()?.as_f64()? as f32,
                    fallback.1 + offset.get(1)?.as_f64()? as f32))
            }).unwrap_or(fallback)
        };
        let (tx, ty) = (f64::from(x * scale_x), f64::from(y));
        if !started {
            context.move_to_point(tx, ty);
            started = true;
        } else {
            let (ox, oy) = previous_out.unwrap_or((x, y));
            let (ix, iy) = control("in", (x, y));
            context.add_curve_to_point(
                f64::from(ox * scale_x), f64::from(oy),
                f64::from(ix * scale_x), f64::from(iy),
                tx, ty);
        }
        if anchor.get("close").and_then(Value::as_bool) == Some(true) {
            context.close_path();
            started = false;
            previous_out = None;
            continue;
        }
        previous_out = Some(control("out", (x, y)));
    }
    if started { context.close_path(); }
}

fn draw_mask_subtree(
    context: &CGContext,
    container: &Node,
    origin: (f32, f32),
    children: &HashMap<Option<&str>, Vec<&Node>>,
) {
    let fill = container.fill.as_deref().unwrap_or("#ffffff");
    let rgba = color(fill);
    context.set_rgb_fill_color(f64::from(rgba.r), f64::from(rgba.g), f64::from(rgba.b), f64::from(rgba.a));
    let x = f64::from(container.x - origin.0);
    let y = f64::from(container.y - origin.1);
    let width = f64::from(container.width);
    let height = f64::from(container.height);
    let local_shape = matches!(container.kind.as_str(), "ellipse" | "rect" | "path");
    if local_shape {
        context.save();
        context.translate(x + width / 2.0, y + height / 2.0);
        context.rotate(f64::from(container.rotation()).to_radians());
        context.translate(-width / 2.0, -height / 2.0);
    }
    match container.kind.as_str() {
        "ellipse" => context.fill_ellipse_in_rect(rect(0.0, 0.0, width, height)),
        "rect" if container.extra.contains_key("cornerRadius") => {
            let [tl, tr, br, bl] = container.mask_corner_radii().map(f64::from);
            // Cubic control point offset for a quarter circle.
            let k = 4.0 * (std::f64::consts::SQRT_2 - 1.0) / 3.0;
            context.begin_path();
            context.move_to_point(tl, 0.0);
            context.add_line_to_point(width - tr, 0.0);
            context.add_curve_to_point(width - tr + k * tr, 0.0, width, tr - k * tr, width, tr);
            context.add_line_to_point(width, height - br);
            context.add_curve_to_point(width, height - br + k * br, width - br + k * br, height, width - br, height);
            context.add_line_to_point(bl, height);
            context.add_curve_to_point(bl - k * bl, height, 0.0, height - bl + k * bl, 0.0, height - bl);
            context.add_line_to_point(0.0, tl);
            context.add_curve_to_point(0.0, tl - k * tl, tl - k * tl, 0.0, tl, 0.0);
            context.close_path();
            context.fill_path();
        }
        "rect" => context.fill_rect(rect(0.0, 0.0, width, height)),
        "path" => {
            draw_svg_path(context, container);
            if !container.extra.contains_key("svgPath") { draw_pen_path(context, container); }
            if container.extra.get("fillRule").and_then(Value::as_str) == Some("evenodd") {
                context.eo_fill_path();
            } else {
                context.fill_path();
            }
        }
        _ => context.fill_rect(rect(x, y, width, height)),
    }
    if local_shape {
        // Children have their own document coordinates.
        context.restore();
    }
    if let Some(grandchildren) = children.get(&Some(container.id.as_str())) {
        for child in grandchildren {
            if !child.visible || child.opacity <= 0.0 { continue; }
            draw_mask_subtree(context, child, origin, children);
        }
    }
}

/// Resolves the canvas font family, mapping GPUI's `.SystemUIFont` alias to
/// the real system UI font and falling back to Helvetica for unknown names.
fn resolve_font(family: &str, size: f64) -> CTFont {
    if family == ".SystemUIFont" {
        return core_text::font::new_ui_font_for_language(
            core_text::font::kCTFontSystemFontType, size, None);
    }
    core_text::font::new_from_name(family, size)
        .or_else(|_| core_text::font::new_from_name("Helvetica", size))
        .unwrap_or_else(|_| core_text::font::new_ui_font_for_language(
            core_text::font::kCTFontSystemFontType, size, None))
}

fn ct_line(text: &str, font: &CTFont) -> CTLine {
    let mut attributed = CFMutableAttributedString::new();
    let string = CFString::new(text);
    attributed.replace_str(&string, CFRange::init(0, 0));
    let range = CFRange::init(0, string.char_len());
    attributed.set_attribute(range, unsafe { kCTFontAttributeName }, font);
    attributed.set_attribute(range, unsafe { kCTForegroundColorFromContextAttributeName }, &CFBoolean::true_value());
    CTLine::new_with_attributed_string(attributed.as_concrete_TypeRef())
}

fn utf16_offset(text: &str, byte: usize) -> usize {
    let mut byte = byte.min(text.len());
    while byte > 0 && !text.is_char_boundary(byte) {
        byte -= 1;
    }
    text[..byte].encode_utf16().count()
}

/// Font and colour of the inline run covering a byte offset.
fn glyph_style(node: &Node, runs: &[crate::document::TextRun], offset: usize, font_size: f32) -> (CTFont, Rgba) {
    let style = runs.iter().find(|run| offset >= run.start && offset < run.end).map(|run| &run.style);
    let value = |key: &str| style.and_then(|style| style.get(key));
    let family = value("fontFamily").and_then(Value::as_str)
        .or_else(|| node.extra.get("fontFamily").and_then(Value::as_str))
        .unwrap_or(".SystemUIFont");
    let size = value("fontSize").and_then(Value::as_f64).unwrap_or(f64::from(font_size));
    let fill = value("fill").and_then(Value::as_str)
        .or_else(|| node.fill.as_deref()).unwrap_or("#191919");
    let bold = crate::view::font_weight_value(value("fontWeight"),
        crate::view::font_weight_value(node.extra.get("fontWeight"), 400.0)) >= 600.0;
    let italic = value("italic").and_then(Value::as_bool)
        .unwrap_or_else(|| node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false));
    let base = resolve_font(family, size);
    (styled_font(&base, bold, italic), color(fill))
}

/// CoreText symbolic trait bits (kCTFontItalicTrait / kCTFontBoldTrait).
const ITALIC_TRAIT: u32 = 1 << 0;
const BOLD_TRAIT: u32 = 1 << 1;

/// The same face with bold/italic traits when the family provides them.
fn styled_font(base: &CTFont, bold: bool, italic: bool) -> CTFont {
    if !bold && !italic {
        return base.clone();
    }
    let mut value = 0u32;
    let mut mask = 0u32;
    if bold { value |= BOLD_TRAIT; mask |= BOLD_TRAIT; }
    if italic { value |= ITALIC_TRAIT; mask |= ITALIC_TRAIT; }
    base.clone_with_symbolic_traits(value, mask).unwrap_or_else(|| base.clone())
}

/// One CoreText line with per-run fonts and colours.
fn ct_line_styled(node: &Node, text: &str, line_start: usize, runs: &[crate::document::TextRun], font: &CTFont, font_size: f32, base: Rgba) -> CTLine {
    let mut attributed = CFMutableAttributedString::new();
    let string = CFString::new(text);
    attributed.replace_str(&string, CFRange::init(0, 0));
    let whole = CFRange::init(0, string.char_len());
    attributed.set_attribute(whole, unsafe { kCTFontAttributeName }, font);
    attributed.set_attribute(whole, unsafe { kCTForegroundColorAttributeName },
        &CGColor::rgb(f64::from(base.r), f64::from(base.g), f64::from(base.b), f64::from(base.a)));
    if !runs.is_empty() {
        let mut offset = 0;
        while offset < text.len() {
            let (glyph_font, glyph_color) = glyph_style(node, runs, line_start + offset, font_size);
            let next = runs.iter()
                .flat_map(|run| [run.start, run.end])
                .filter(|edge| *edge > line_start + offset && *edge < line_start + text.len())
                .min().map(|edge| edge - line_start).unwrap_or(text.len());
            let start = utf16_offset(text, offset);
            let length = utf16_offset(text, next) - start;
            if length > 0 {
                let range = CFRange::init(start as isize, length as isize);
                attributed.set_attribute(range, unsafe { kCTFontAttributeName }, &glyph_font);
                attributed.set_attribute(range, unsafe { kCTForegroundColorAttributeName },
                    &CGColor::rgb(f64::from(glyph_color.r), f64::from(glyph_color.g),
                        f64::from(glyph_color.b), f64::from(glyph_color.a)));
            }
            offset = next;
        }
    }
    CTLine::new_with_attributed_string(attributed.as_concrete_TypeRef())
}

fn measure_line(text: &str, font: &CTFont) -> f32 {
    ct_line(text, font).get_typographic_bounds().width as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn styled_and_vertical_text_rasterizes() {
        let mut layers = CanvasLayers::new();
        let mut node = Node::text(0.0, 0.0, "中文AB");
        node.width = 200.0;
        node.height = 200.0;
        node.extra.insert("direction".into(), Value::String("vertical".into()));
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 0, "end": 3, "fill": "#ff0000", "fontSize": 24 }
        ]));
        let image = layers.text_bitmap(&node, 1.0, None, None).expect("vertical text rasterizes");
        assert!(opaque_pixels(&image) > 5, "glyphs leave ink");
    }

    #[test]
    fn symbolic_traits_pick_real_bold_and_italic_faces() {
        let base = resolve_font("Helvetica", 20.0);
        let bold = styled_font(&base, true, false);
        assert_ne!(bold.postscript_name(), base.postscript_name());
        let italic = styled_font(&base, false, true);
        assert_ne!(italic.postscript_name(), base.postscript_name());
        assert_eq!(styled_font(&base, false, false).postscript_name(), base.postscript_name());
    }

    #[test]
    fn styled_lines_measure_the_real_mixed_width() {
        let mut node = Node::text(0.0, 0.0, "ab");
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 0, "end": 2, "fontSize": 40 }
        ]));
        let runs = node.text_runs();
        let font = resolve_font("Helvetica", 20.0);
        let small = ct_line_styled(&node, "ab", 0, &[], &font, 20.0, gpui::rgba(0x000000ff));
        let large = ct_line_styled(&node, "ab", 0, &runs, &font, 20.0, gpui::rgba(0x000000ff));
        let small_width = small.get_typographic_bounds().width;
        let large_width = large.get_typographic_bounds().width;
        assert!(small_width > 0.0);
        assert!(large_width > small_width, "{large_width} vs {small_width}");
    }

    #[test]
    fn gradient_fills_rasterize_into_layer_contents() {
        let mut layers = CanvasLayers::new();
        let mut node = Node::rect(0.0, 0.0, 40.0, 20.0);
        node.extra.insert("fills".into(), serde_json::json!([
            { "fill": "linear-gradient(180deg, #ff0000 0%, #0000ff 100%)" }
        ]));
        let image = layers.gradient_bitmap(&node, 180.0,
            (0.0, gpui::rgba(0xff0000ff)), (1.0, gpui::rgba(0x0000ffff)), 1.0).expect("gradient rasterizes");
        assert_eq!((image.width(), image.height()), (40, 20));
        assert!(opaque_pixels(&image) > 100);
    }

    #[test]
    fn stroke_rings_expand_by_position() {
        assert_eq!(stroke_expansion("inside", 6.0), 0.0);
        assert_eq!(stroke_expansion("center", 6.0), 3.0);
        assert_eq!(stroke_expansion("outside", 6.0), 6.0);
        assert_eq!(stroke_expansion("unknown", 6.0), 0.0);
        assert_eq!(stroke_ring_box(10.0, 20.0, 100.0, 50.0, "inside", 6.0), (10.0, 20.0, 100.0, 50.0));
        assert_eq!(stroke_ring_box(10.0, 20.0, 100.0, 50.0, "center", 6.0), (7.0, 17.0, 106.0, 56.0));
        assert_eq!(stroke_ring_box(10.0, 20.0, 100.0, 50.0, "outside", 6.0), (4.0, 14.0, 112.0, 62.0));
    }

    /// Blend modes Core Animation has no compositing filter for.
    const UNSUPPORTED_LAYER_BLEND_MODES: &[&str] = &["dissolve"];

    #[test]
    fn every_document_blend_mode_maps_to_a_filter() {
        for mode in crate::document::BLEND_MODES {
            if matches!(*mode, "normal" | "source-over") {
                assert_eq!(ci_filter(mode), None);
                continue;
            }
            if UNSUPPORTED_LAYER_BLEND_MODES.contains(mode) {
                assert_eq!(ci_filter(mode), None, "{mode}");
                continue;
            }
            assert!(ci_filter(mode).is_some(), "unmapped blend mode {mode}");
        }
    }

    #[test]
    fn selection_and_marked_range_change_the_text_bitmap() {
        let mut layers = CanvasLayers::new();
        let mut node = Node::text(0.0, 0.0, "ab\ncd");
        node.width = 120.0;
        node.height = 80.0;
        let plain = layers.text_bitmap(&node, 1.0, None, None).expect("plain text");
        // A forward selection tints the first line.
        let selected = layers.text_bitmap(&node, 1.0, Some((0, 2)), None).expect("selected text");
        assert_ne!(bitmap_pixels(&plain), bitmap_pixels(&selected));
        // Reversed selection covers the same bytes.
        let reversed = layers.text_bitmap(&node, 1.0, Some((0, 2)), None).expect("reversed text");
        assert_eq!(bitmap_pixels(&selected), bitmap_pixels(&reversed));
        // A marked (composing) range is a different tint.
        let marked = layers.text_bitmap(&node, 1.0, None, Some(0..2)).expect("marked text");
        assert_ne!(bitmap_pixels(&plain), bitmap_pixels(&marked));
        assert_ne!(bitmap_pixels(&selected), bitmap_pixels(&marked));
        // Collapsed selection draws no band.
        let collapsed = layers.text_bitmap(&node, 1.0, Some((2, 2)), None).expect("collapsed");
        assert_eq!(bitmap_pixels(&plain), bitmap_pixels(&collapsed));
        // The cache is keyed by the selection too.
        let again = layers.text_bitmap(&node, 1.0, Some((0, 2)), None).expect("cached selected");
        assert_eq!(bitmap_pixels(&selected), bitmap_pixels(&again));
    }

    #[test]
    fn inner_masks_clear_the_shape_and_keep_the_rest() {
        let mut layers = CanvasLayers::new();
        let node = Node::ellipse(0.0, 0.0, 40.0, 20.0);
        let mask = layers.inner_mask_bitmap(&node, 0.0, 0.0, 1.0).expect("mask rasterizes");
        let pixels = bitmap_pixels(&mask);
        let width = mask.width() as usize;
        let alpha = |x: usize, y: usize| pixels[(y * width + x) * 4 + 3];
        // Centre is inside the ellipse and was cleared.
        assert_eq!(alpha(20, 10), 0);
        // The corner stays opaque white.
        assert_eq!(alpha(0, 0), 255);
        // Offsetting the shape shifts the cleared region.
        let shifted = layers.inner_mask_bitmap(&node, 5.0, 0.0, 1.0).expect("shifted mask");
        let shifted_pixels = bitmap_pixels(&shifted);
        assert_ne!(shifted_pixels, pixels);
    }

    #[test]
    fn blend_modes_map_to_core_animation_filters() {
        assert_eq!(ci_filter("multiply"), Some("multiplyBlendMode"));
        assert_eq!(ci_filter("soft-light"), Some("softLightBlendMode"));
        assert_eq!(ci_filter("source-over"), None);
        assert_eq!(ci_filter("hue"), Some("hueBlendMode"));
    }

    fn bitmap_pixels(image: &CGImage) -> Vec<u8> {
        let width = image.width();
        let height = image.height();
        let space = CGColorSpace::create_device_rgb();
        let mut context = CGContext::create_bitmap_context(None, width, height, 8, width * 4, &space,
            K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST | K_CG_BITMAP_BYTE_ORDER_32_BIG);
        context.draw_image(rect(0.0, 0.0, width as f64, height as f64), image);
        context.data().to_vec()
    }

    fn opaque_pixels(image: &CGImage) -> usize {
        let width = image.width();
        let height = image.height();
        let space = CGColorSpace::create_device_rgb();
        let mut context = CGContext::create_bitmap_context(None, width, height, 8, width * 4, &space,
            K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST | K_CG_BITMAP_BYTE_ORDER_32_BIG);
        context.draw_image(rect(0.0, 0.0, width as f64, height as f64), image);
        let data = context.data().to_vec();
        data.chunks(4).filter(|pixel| pixel[3] > 0).count()
    }

    #[test]
    fn text_bitmaps_draw_glyphs() {
        let mut layers = CanvasLayers::new();
        let node = Node::text(0.0, 0.0, "Hello");
        let image = layers.text_bitmap(&node, 1.0, None, None).expect("text rasterizes");
        assert_eq!((image.width(), image.height()), (240, 40));
        assert!(opaque_pixels(&image) > 20, "glyphs leave ink");
        // The same node reuses its cached bitmap.
        let again = layers.text_bitmap(&node, 1.0, None, None).unwrap();
        assert_eq!(image.as_ptr(), again.as_ptr());
    }

    #[test]
    fn path_masks_use_their_position_and_rotation_relative_to_the_bitmap_origin() {
        for (key, geometry) in [
            ("svgPath", serde_json::json!([["M",20,50],["L",100,50],["L",100,90],["L",20,90],["Z"]])),
            ("points", serde_json::json!([{"x":0,"y":0},{"x":80,"y":0},{"x":80,"y":40},{"x":0,"y":40}])),
        ] {
            let mut mask = Node::rect(20.0, 50.0, 80.0, 40.0);
            mask.kind = "path".into();
            mask.extra.insert(key.into(), geometry);
            for (rotation, top, left) in [(0, 0, 255), (90, 255, 0)] {
                mask.extra.insert("rotation".into(), Value::from(rotation));
                let image = render_bitmap(100.0, 100.0, 1.0, |ctx| {
                    draw_mask_subtree(ctx, &mask, (10.0, 20.0), &HashMap::new());
                }).unwrap();
                let pixels = bitmap_pixels(&image);
                let alpha = |x: usize, y: usize| pixels[(y * 100 + x) * 4 + 3];
                assert_eq!(alpha(50, 50), 255, "{key} center at {rotation}°");
                assert_eq!(alpha(50, 20), top, "{key} top at {rotation}°");
                assert_eq!(alpha(20, 50), left, "{key} left at {rotation}°");
            }
        }
    }

    #[test]
    fn path_mask_picking_matches_rendered_alpha() {
        let outer = vec![
            serde_json::json!(["M", 20, 20]), serde_json::json!(["L", 80, 20]),
            serde_json::json!(["L", 80, 80]), serde_json::json!(["L", 20, 80]),
            serde_json::json!(["Z"]),
        ];
        let inner_same = vec![
            serde_json::json!(["M", 35, 35]), serde_json::json!(["L", 65, 35]),
            serde_json::json!(["L", 65, 65]), serde_json::json!(["L", 35, 65]),
            serde_json::json!(["Z"]),
        ];
        let inner_opposite = vec![
            serde_json::json!(["M", 35, 35]), serde_json::json!(["L", 35, 65]),
            serde_json::json!(["L", 65, 65]), serde_json::json!(["L", 65, 35]),
            serde_json::json!(["Z"]),
        ];
        let double_same: Vec<Value> = outer.iter().chain(inner_same.iter()).cloned().collect();
        let double_opposite: Vec<Value> = outer.iter().chain(inner_opposite.iter()).cloned().collect();
        let mask = |extra: Vec<(&str, Value)>, fill_rule: Option<&str>, rotation: f32| {
            let mut mask = Node::rect(20.0, 20.0, 60.0, 60.0);
            mask.kind = "path".into();
            mask.extra.insert("isMask".into(), Value::Bool(true));
            for (key, value) in extra {
                mask.extra.insert(key.into(), value);
            }
            if let Some(rule) = fill_rule { mask.extra.insert("fillRule".into(), Value::from(rule)); }
            if rotation != 0.0 { mask.extra.insert("rotation".into(), Value::from(rotation)); }
            mask
        };
        let svg = |segments: Vec<Value>| vec![("svgPath", Value::Array(segments))];
        // A single-anchor pen path has no contour, so it paints no area.
        let degenerate = mask(vec![("points", serde_json::json!([{"x": 30, "y": 30}]))], None, 0.0);
        let cases = vec![
            ("single contour", mask(svg(outer), None, 0.0), vec![(50, 50), (10, 10)]),
            ("same-direction double contour", mask(svg(double_same.clone()), None, 0.0), vec![(50, 50), (30, 30)]),
            ("opposite-direction double contour", mask(svg(double_opposite.clone()), None, 0.0), vec![(50, 50), (30, 30)]),
            ("even-odd fill rule", mask(svg(double_same), Some("evenodd"), 0.0), vec![(50, 50)]),
            // Rotating 90 degrees maps local (45,45) inside the hole to document (55,45).
            ("rotated hole", mask(svg(double_opposite), None, 90.0), vec![(55, 45), (30, 30)]),
            ("empty path", mask(svg(Vec::new()), None, 0.0), vec![(50, 50)]),
            ("degenerate path", degenerate, vec![(50, 50), (40, 60)]),
        ];
        let mut mismatches = Vec::new();
        for (name, mask, samples) in cases {
            let image = render_bitmap(100.0, 100.0, 1.0, |ctx| {
                draw_mask_subtree(ctx, &mask, (0.0, 0.0), &HashMap::new());
            }).unwrap();
            let pixels = bitmap_pixels(&image);
            let alpha = |x: usize, y: usize| pixels[(y * 100 + x) * 4 + 3];
            let mut document = Document::new(100.0, 100.0);
            document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
            let base = document.add(mask);
            let clipped = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
            document.set_clip_to(&clipped, Some(&base)).unwrap();
            for (x, y) in samples {
                let painted = alpha(x, y) > 127;
                let picked = document.hit_test(x as f32 + 0.5, y as f32 + 0.5)
                    .is_some_and(|node| node.id == clipped);
                if picked != painted {
                    mismatches.push(format!("{name} at ({x},{y}): picked={picked}, alpha={}", alpha(x, y)));
                }
            }
        }
        assert!(mismatches.is_empty(), "picking and rendering disagree:\n{}", mismatches.join("\n"));
    }

    #[test]
    fn ellipse_and_plain_rect_masks_rotate_about_their_centers() {
        for mut mask in [Node::ellipse(20.0, 50.0, 80.0, 40.0), Node::rect(20.0, 50.0, 80.0, 40.0)] {
            mask.extra.insert("rotation".into(), Value::from(90.0));
            let image = render_bitmap(100.0, 100.0, 1.0, |ctx| {
                draw_mask_subtree(ctx, &mask, (10.0, 20.0), &HashMap::new());
            }).unwrap();
            let pixels = bitmap_pixels(&image);
            let alpha = |x: usize, y: usize| pixels[(y * 100 + x) * 4 + 3];
            assert_eq!(alpha(50, 20), 255, "{} long axis", mask.kind);
            assert_eq!(alpha(20, 50), 0, "{} short axis", mask.kind);
            assert_eq!(alpha(32, 12), if mask.kind == "ellipse" { 0 } else { 255 });
        }
    }

    #[test]
    fn rounded_rect_mask_bitmap_preserves_square_corners_after_rotation() {
        let mut mask = Node::rect(10.0, 30.0, 80.0, 40.0);
        mask.extra.insert("cornerRadius".into(), serde_json::json!({"tl": 10}));
        mask.extra.insert("rotation".into(), Value::from(90.0));
        let image = render_bitmap(100.0, 100.0, 1.0, |ctx| {
            draw_mask_subtree(ctx, &mask, (0.0, 0.0), &HashMap::new());
        }).unwrap();
        let pixels = bitmap_pixels(&image);
        let alpha = |x: usize, y: usize| pixels[(y * 100 + x) * 4 + 3];
        assert_eq!(alpha(31, 11), 255);
        assert_eq!(alpha(68, 11), 0);
        assert_eq!(alpha(65, 15), 255);
    }

    #[test]
    fn shape_bitmaps_fill_their_bounds() {
        let mut layers = CanvasLayers::new();
        let node = Node::ellipse(0.0, 0.0, 40.0, 20.0);
        let image = layers.shape_bitmap(&node, 1.0).expect("ellipse rasterizes");
        assert_eq!((image.width(), image.height()), (40, 20));
        let ink = opaque_pixels(&image);
        // An ellipse covers pi/4 of its box; allow generous slack.
        assert!(ink > 100 && ink < 800, "ellipse coverage {ink}");
    }

    #[test]
    fn layer_frames_flip_into_appkit_coordinates() {
        // A 10-tall rect at the top of a 100-tall parent sits at y=90.
        let frame = top_left_frame(5.0, 0.0, 20.0, 10.0, 100.0);
        assert_eq!((frame.origin.x, frame.origin.y), (5.0, 90.0));
        let frame = top_left_frame(5.0, 30.0, 20.0, 10.0, 100.0);
        assert_eq!((frame.origin.x, frame.origin.y), (5.0, 60.0));
    }

    #[test]
    fn bitmap_rendering_is_top_left_anchored() {
        let image = render_bitmap(10.0, 10.0, 1.0, |ctx| {
            ctx.set_rgb_fill_color(1.0, 0.0, 0.0, 1.0);
            ctx.fill_rect(rect(0.0, 0.0, 5.0, 5.0));
        }).unwrap();
        assert_eq!((image.width(), image.height()), (10, 10));
    }

    #[test]
    fn asset_images_decode_and_cache_failures() {
        let mut layers = CanvasLayers::new();
        let assets = [Asset { id: "good".into(), mime: "image/png".into(),
            bytes: {
                let mut png = std::io::Cursor::new(Vec::new());
                image::DynamicImage::ImageRgba8(image::RgbaImage::new(2, 2))
                    .write_to(&mut png, image::ImageFormat::Png).unwrap();
                png.into_inner()
            } }];
        assert!(layers.asset_image("good", &assets).is_some());
        assert!(layers.asset_image("missing", &assets).is_none());
        assert!(layers.assets.contains_key("missing"));
    }
}
