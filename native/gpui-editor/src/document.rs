use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

const DEFAULT_BACKGROUND: &str = "#525252";
const DEFAULT_FILL: &str = "#3366ff";

pub const DEFAULT_BLEND_MODE: &str = "source-over";

/// Blend modes the JS editor understands. The first sixteen map onto canvas
/// composite operations; the rest are PSD modes the JS renderer composites
/// per pixel (see `blend_math.js`).
/// Alignment edges accepted by `align_nodes`.
pub const ALIGN_EDGES: &[&str] = &["left", "right", "top", "bottom", "center", "middle"];

pub(crate) const BLEND_MODES: &[&str] = &[
    "source-over", "multiply", "screen", "overlay", "darken", "lighten",
    "color-dodge", "color-burn", "hard-light", "soft-light", "difference",
    "exclusion", "hue", "saturation", "color", "luminosity",
    "dissolve", "linear-burn", "linear-dodge", "vivid-light", "linear-light",
    "pin-light", "hard-mix", "subtract", "divide",
];

fn default_background() -> String { DEFAULT_BACKGROUND.into() }
fn default_opacity() -> f32 { 1.0 }
fn default_visible() -> bool { true }

/// The JavaScript editor's flat, bottom-first node representation. Unknown
/// fields stay attached so a native round trip does not discard newer data.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub y: f32,
    #[serde(default)]
    pub width: f32,
    #[serde(default)]
    pub height: f32,
    #[serde(default)]
    pub fill: Option<String>,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub is_frame: bool,
    #[serde(default = "default_opacity")]
    pub opacity: f32,
    #[serde(default = "default_visible")]
    pub visible: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Node {
    pub fn rect(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            id: new_id("rect"),
            kind: "rect".into(),
            x,
            y,
            width,
            height,
            fill: Some(DEFAULT_FILL.into()),
            parent_id: None,
            is_frame: false,
            opacity: 1.0,
            visible: true,
            extra: Map::new(),
        }
    }

    pub fn ellipse(x: f32, y: f32, width: f32, height: f32) -> Self {
        let mut node = Self::rect(x, y, width, height);
        node.kind = "ellipse".into();
        node
    }

    pub fn text(x: f32, y: f32, text: &str) -> Self {
        let mut node = Self::rect(x, y, 240.0, 40.0);
        node.kind = "text".into();
        node.fill = Some("#191919".into());
        node.extra.insert("text".into(), Value::String(text.into()));
        node.extra.insert("fontSize".into(), Value::from(24.0));
        node
    }

    pub fn frame(x: f32, y: f32, width: f32, height: f32) -> Self {
        let mut node = Self {
            id: new_id("frame"),
            kind: "group".into(),
            x,
            y,
            width,
            height,
            fill: Some("#ffffff".into()),
            parent_id: None,
            is_frame: true,
            opacity: 1.0,
            visible: true,
            extra: Map::new(),
        };
        node.extra.insert("clipContent".into(), Value::Bool(true));
        node
    }

    /// Fully locked: the layer cannot be selected on the canvas or edited,
    /// deleted or reordered. A folder's lock reaches every child.
    pub fn locked(&self) -> bool {
        self.extra.get("locked").and_then(Value::as_bool) == Some(true)
    }

    /// Position locked: geometry (position, size, rotation) is frozen, but the
    /// layer still selects, deletes, duplicates and reorders like the web editor.
    pub fn lock_position(&self) -> bool {
        self.extra.get("lockPosition").and_then(Value::as_bool) == Some(true)
    }

    /// Canvas blend mode, normalized to the JS editor's spelling. Unknown
    /// values degrade to the default rather than failing a paint.
    pub fn blend_mode(&self) -> &str {
        match self.extra.get("blendMode").and_then(Value::as_str) {
            Some("normal") | None => DEFAULT_BLEND_MODE,
            Some(mode) if BLEND_MODES.contains(&mode) => mode,
            Some(_) => DEFAULT_BLEND_MODE,
        }
    }

    /// True when the node composites against its backdrop with a non-normal mode.
    pub fn has_blend_mode(&self) -> bool {
        self.blend_mode() != DEFAULT_BLEND_MODE
    }

    /// Image asset used as this node's alpha mask.
    pub fn mask_id(&self) -> Option<&str> {
        self.extra.get("maskId").and_then(Value::as_str).filter(|id| !id.is_empty())
    }

    /// Mask placement in document space; defaults to the node's own box.
    pub fn mask_box(&self) -> (f32, f32, f32, f32) {
        let mask = self.extra.get("maskBox").and_then(Value::as_object);
        let value = |key: &str, fallback: f32| mask
            .and_then(|mask| mask.get(key))
            .and_then(Value::as_f64)
            .map(|value| value as f32)
            .unwrap_or(fallback);
        (self.x + value("dx", 0.0), self.y + value("dy", 0.0),
            value("width", self.width), value("height", self.height))
    }

    /// How the mask image's coverage is read: opaque alpha by default, or
    /// luminance for PSD-derived masks.
    pub fn mask_type(&self) -> &str {
        match self.extra.get("maskType").and_then(Value::as_str) {
            Some("luminance") => "luminance",
            _ => "alpha",
        }
    }

    /// Container node this node is clipped to, if any.
    pub fn clip_to(&self) -> Option<&str> {
        self.extra.get("clipTo").and_then(Value::as_str).filter(|id| !id.is_empty())
    }

    /// True when painting needs a compositing step the direct quad/path
    /// primitives cannot express.
    pub fn needs_compositing(&self) -> bool {
        self.has_blend_mode() || self.mask_id().is_some() || self.clip_to().is_some()
    }

    /// Inline style runs over this text node, in byte offsets. Each run is
    /// `{ start, end, ...style }` where the style fields override the node's.
    pub fn text_runs(&self) -> Vec<TextRun> {
        let Some(runs) = self.extra.get("textRuns").and_then(Value::as_array) else {
            return Vec::new();
        };
        let text = self.extra.get("text").and_then(Value::as_str).unwrap_or("");
        let length = text.len();
        // Run offsets come from other editors: snap them to character boundaries.
        let snap = |offset: usize| {
            let mut offset = offset.min(length);
            while offset > 0 && !text.is_char_boundary(offset) { offset -= 1; }
            offset
        };
        let mut parsed: Vec<TextRun> = runs.iter().filter_map(|run| {
            let object = run.as_object()?;
            let start = snap(object.get("start").and_then(Value::as_u64)? as usize);
            let end = snap(object.get("end").and_then(Value::as_u64)? as usize);
            if start >= end { return None; }
            let mut style = object.clone();
            style.remove("start");
            style.remove("end");
            Some(TextRun { start, end, style })
        }).collect();
        parsed.sort_by_key(|run| run.start);
        parsed
    }

    /// Pen anchors of a path node: position plus in/out tangent offsets.
    pub fn pen_anchors(&self) -> Vec<PenAnchor> {
        let Some(points) = self.extra.get("points").and_then(Value::as_array) else {
            return Vec::new();
        };
        let offset = |anchor: &Value, key: &str| -> (f32, f32) {
            anchor.get(key).and_then(Value::as_array).map(|offset| (
                offset.first().and_then(Value::as_f64).unwrap_or(0.0) as f32,
                offset.get(1).and_then(Value::as_f64).unwrap_or(0.0) as f32,
            )).unwrap_or((0.0, 0.0))
        };
        points.iter().filter_map(|anchor| Some(PenAnchor {
            x: anchor.get("x").and_then(Value::as_f64)? as f32,
            y: anchor.get("y").and_then(Value::as_f64)? as f32,
            in_handle: offset(anchor, "in"),
            out_handle: offset(anchor, "out"),
            close: anchor.get("close").and_then(Value::as_bool).unwrap_or(false),
        })).collect()
    }

    /// Source-pixel crop of an image layer: `crop: {x, y, width, height}`.
    pub fn image_crop(&self) -> Option<(f32, f32, f32, f32)> {
        let crop = self.extra.get("crop")?.as_object()?;
        let value = |key: &str| crop.get(key).and_then(Value::as_f64).map(|value| value as f32);
        let (x, y, width, height) = (value("x")?, value("y")?, value("width")?, value("height")?);
        if !x.is_finite() || !y.is_finite() || x < 0.0 || y < 0.0 || width <= 0.0 || height <= 0.0 {
            return None;
        }
        Some((x, y, width, height))
    }

    /// Asset or URL backing a video layer.
    #[allow(dead_code)] // read by tests and by future playback
    pub fn video_asset(&self) -> Option<&str> {
        self.extra.get("assetId").and_then(Value::as_str)
            .or_else(|| self.extra.get("src").and_then(Value::as_str))
    }

    /// Clip length in seconds: the media out point minus its in point.
    pub fn video_duration(&self) -> f32 {
        let media = self.extra.get("media");
        let in_point = media.and_then(|media| media.get("inPoint"))
            .and_then(Value::as_f64).unwrap_or(0.0);
        media.and_then(|media| media.get("outPoint")).and_then(Value::as_f64)
            .map(|out| (out - in_point).max(0.0) as f32)
            .unwrap_or(0.0)
    }

    /// Asset or URL backing a 3D layer.
    #[allow(dead_code)] // read by tests and by future playback
    pub fn model3d_asset(&self) -> Option<&str> {
        self.extra.get("assetId").and_then(Value::as_str)
            .or_else(|| self.extra.get("src").and_then(Value::as_str))
    }

    pub fn model3d_format(&self) -> &str {
        self.extra.get("model").and_then(|model| model.get("format"))
            .and_then(Value::as_str).unwrap_or("glb")
    }

    /// Vertex and face counts when the importer recorded them.
    pub fn model3d_stats(&self) -> (Option<u64>, Option<u64>) {
        let model = self.extra.get("model");
        let read = |key: &str| model.and_then(|model| model.get(key)).and_then(Value::as_u64);
        (read("vertices"), read("faces"))
    }

    /// A helper node that only defines coverage for `clipTo`: it is never painted.
    pub fn is_mask(&self) -> bool {
        self.extra.get("isMask").and_then(Value::as_bool) == Some(true)
    }

    /// Rotation in degrees about the node centre, as stored by `set_rotation`.
    pub fn rotation(&self) -> f32 {
        self.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32
    }

    /// The axis-aligned box this node paints, in document coordinates. A
    /// rotated layer occupies its rotated footprint, not its stored rect, so
    /// anything that lines up what the eye sees (alignment, distribution)
    /// measures this box. Untransformed nodes keep their stored box exactly.
    pub fn visual_box(&self) -> (f32, f32, f32, f32) {
        let (width, height) = (self.width.max(0.0), self.height.max(0.0));
        let rotation = self.rotation();
        if rotation == 0.0 { return (self.x, self.y, width, height); }
        let (sin, cos) = rotation.to_radians().sin_cos();
        let box_width = (width * cos).abs() + (height * sin).abs();
        let box_height = (width * sin).abs() + (height * cos).abs();
        (self.x + (width - box_width) / 2.0, self.y + (height - box_height) / 2.0,
            box_width, box_height)
    }

    /// Map a document point into the node's unrotated space. Rotation happens
    /// about the node center, so hit testing and marquee tests share this.
    fn to_local(&self, x: f32, y: f32) -> (f32, f32) {
        let rotation = self.rotation();
        if rotation == 0.0 {
            return (x, y);
        }
        self.local_transform(rotation)(x, y)
    }

    fn local_transform(&self, rotation: f32) -> impl Fn(f32, f32) -> (f32, f32) {
        let center_x = self.x + self.width / 2.0;
        let center_y = self.y + self.height / 2.0;
        let (sin, cos) = (-rotation).to_radians().sin_cos();
        move |x, y| {
            let (dx, dy) = (x - center_x, y - center_y);
            (center_x + dx * cos - dy * sin, center_y + dx * sin + dy * cos)
        }
    }

    /// Clockwise from top left. Keep each arc within its quadrant.
    pub fn mask_corner_radii(&self) -> [f32; 4] {
        let Some(value) = self.extra.get("cornerRadius") else { return [0.0; 4] };
        let limit = self.width.min(self.height).max(0.0) / 2.0;
        ["tl", "tr", "br", "bl"].map(|key| {
            let radius = value.as_f64().or_else(|| value.get(key)?.as_f64()).unwrap_or(0.0);
            (radius as f32).clamp(0.0, limit)
        })
    }

    fn inside_rect_mask(&self, x: f32, y: f32) -> bool {
        let (px, py) = self.to_local(x, y);
        let (u, v) = (px - self.x, py - self.y);
        let [tl, tr, br, bl] = self.mask_corner_radii();
        let radius = match (u < self.width / 2.0, v < self.height / 2.0) {
            (true, true) => tl,
            (false, true) => tr,
            (false, false) => br,
            (true, false) => bl,
        };
        let dx = (radius - u.min(self.width - u)).max(0.0);
        let dy = (radius - v.min(self.height - v)).max(0.0);
        dx * dx + dy * dy <= radius * radius
    }

    fn contains(&self, x: f32, y: f32) -> bool {
        if !self.visible || self.opacity <= 0.0 {
            return false;
        }
        let (px, py) = self.to_local(x, y);
        px >= self.x && py >= self.y && px <= self.x + self.width && py <= self.y + self.height
    }

    /// True when the (possibly rotated) node box overlaps an axis-aligned
    /// rect. The marquee stays in document space while the node is tested in
    /// its own unrotated space, so a rotated layer is caught where it paints
    /// rather than by its larger axis-aligned bounds.
    fn intersects_rect(&self, left: f32, top: f32, right: f32, bottom: f32) -> bool {
        if !self.visible || self.opacity <= 0.0 {
            return false;
        }
        let rotation = self.rotation();
        if rotation == 0.0 {
            return self.x <= right && self.x + self.width >= left
                && self.y <= bottom && self.y + self.height >= top;
        }
        // Map the marquee into the node's unrotated space and compare boxes,
        // like the web editor's `nodeIntersectsMarquee`: the marquee becomes a
        // quadrilateral there, so its bounding box is a conservative overlap.
        let local = self.local_transform(rotation);
        let corners = [local(left, top), local(right, top), local(right, bottom), local(left, bottom)];
        let min_x = corners.iter().map(|(x, _)| *x).fold(f32::INFINITY, f32::min);
        let max_x = corners.iter().map(|(x, _)| *x).fold(f32::NEG_INFINITY, f32::max);
        let min_y = corners.iter().map(|(_, y)| *y).fold(f32::INFINITY, f32::min);
        let max_y = corners.iter().map(|(_, y)| *y).fold(f32::NEG_INFINITY, f32::max);
        max_x >= self.x && min_x <= self.x + self.width
            && max_y >= self.y && min_y <= self.y + self.height
    }

}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    #[serde(default)]
    pub width: f32,
    #[serde(default)]
    pub height: f32,
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default = "default_background")]
    pub background_color: String,
    #[serde(default)]
    pub is_canvas_root: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
    /// Monotonic change counter for derived caches. Never serialized: a loaded
    /// document receives a fresh value when it enters a History.
    #[serde(skip)]
    revision: u64,
}

/// The union of the selection's painted boxes: a rotated layer covers more
/// than its stored rect, so a frame drawn from x/y/width/height would clip its
/// corners. Nodes that are not in the document are skipped.
pub fn selection_bounds(document: &Document, selection: &[String]) -> Option<(f32, f32, f32, f32)> {
    let mut left = f32::INFINITY;
    let mut top = f32::INFINITY;
    let mut right = f32::NEG_INFINITY;
    let mut bottom = f32::NEG_INFINITY;
    let mut found = false;
    for id in selection {
        if let Some(node) = document.nodes.iter().find(|node| &node.id == id) {
            found = true;
            let (x, y, width, height) = node.visual_box();
            left = left.min(x);
            top = top.min(y);
            right = right.max(x + width);
            bottom = bottom.max(y + height);
        }
    }
    found.then(|| (left, top, right - left, bottom - top))
}

impl Document {
    pub fn new(width: f32, height: f32) -> Self {
        Self {
            width,
            height,
            nodes: Vec::new(),
            background_color: DEFAULT_BACKGROUND.into(),
            is_canvas_root: true,
            extra: Map::new(),
            revision: next_revision(),
        }
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Mark a change so revision-keyed caches invalidate. Values come from one
    /// process-wide counter, so they never repeat across documents.
    pub fn touch(&mut self) {
        self.revision = next_revision();
    }

    pub fn add(&mut self, node: Node) -> String {
        let id = node.id.clone();
        self.nodes.push(node);
        id
    }

    pub fn add_to(&mut self, mut node: Node, parent_id: &str) -> Result<String, String> {
        if !self.nodes.iter().any(|node| node.id == parent_id) {
            return Err(format!("missing parent {parent_id}"));
        }
        node.parent_id = Some(parent_id.into());
        Ok(self.add(node))
    }

    pub fn validate(&self) -> Result<(), String> {
        let mut ids = HashSet::new();
        for (index, node) in self.nodes.iter().enumerate() {
            if node.id.is_empty() || !ids.insert(&node.id) {
                return Err(format!("empty or duplicate node id at {index}"));
            }
            if let Some(parent) = &node.parent_id {
                let parent_index = self.nodes.iter().position(|candidate| candidate.id == *parent)
                    .ok_or_else(|| format!("missing parent {parent}"))?;
                if parent_index >= index {
                    return Err(format!("parent {parent} does not precede {}", node.id));
                }
            }
        }
        Ok(())
    }

    pub fn subtree_ids(&self, roots: &HashSet<String>) -> HashSet<String> {
        let parents: HashMap<_, _> = self.nodes.iter()
            .map(|node| (node.id.as_str(), node.parent_id.as_deref()))
            .collect();
        self.nodes.iter().filter_map(|node| {
            let mut current = Some(node.id.as_str());
            let mut visited = HashSet::new();
            while let Some(id) = current {
                if roots.contains(id) { return Some(node.id.clone()); }
                if !visited.insert(id) { return None; }
                current = parents.get(id).copied().flatten();
            }
            None
        }).collect()
    }

    /// Move a subtree so it sits immediately before `target`, adopting the
    /// target's parent. Refuses to move a node into its own subtree.
    #[allow(dead_code)] // kept for callers that only need "before"
    pub fn move_subtree_before(&mut self, root: &str, target: &str) -> Result<bool, String> {
        if root == target { return Ok(false); }
        let block_ids = self.subtree_ids(&HashSet::from([root.to_owned()]));
        if block_ids.contains(target) {
            return Err("cannot move a node into its own subtree".into());
        }
        let parent = self.nodes.iter().find(|node| node.id == target)
            .ok_or_else(|| format!("missing node {target}"))?
            .parent_id.clone();
        let mut block = Vec::new();
        let mut rest = Vec::new();
        for node in self.nodes.drain(..) {
            if block_ids.contains(&node.id) { block.push(node); } else { rest.push(node); }
        }
        let target_index = rest.iter().position(|node| node.id == target)
            .ok_or_else(|| format!("missing node {target}"))?;
        for node in &mut block {
            if node.id == root { node.parent_id = parent.clone(); }
        }
        rest.splice(target_index..target_index, block);
        self.nodes = rest;
        Ok(true)
    }

    /// Every variant axis of a component group and its values.
    pub fn variant_axes(&self, component: &str) -> Vec<(String, Vec<String>)> {
        let mut axes: Vec<(String, Vec<String>)> = Vec::new();
        for (_, name) in self.variant_group(component) {
            let Some(parsed) = parse_variant_name(&name) else { continue };
            for (key, value) in parsed {
                match axes.iter_mut().find(|(existing, _)| *existing == key) {
                    Some((_, values)) => {
                        if !values.contains(&value) { values.push(value); }
                    }
                    None => axes.push((key, vec![value])),
                }
            }
        }
        axes
    }

    /// Variant properties currently displayed by an instance.
    pub fn instance_variant_properties(&self, instance: &str) -> Vec<(String, String)> {
        let Some(node) = self.nodes.iter().find(|node| node.id == instance) else { return Vec::new() };
        let Some(source) = node.extra.get("sourceCanvasId").and_then(Value::as_str) else { return Vec::new() };
        self.variant_name(source).and_then(parse_variant_name).unwrap_or_default()
    }

    /// Whether an axis is a two-state toggle or an enum cycle.
    pub fn axis_control(values: &[String]) -> &'static str {
        let lower: Vec<String> = values.iter().map(|value| value.to_lowercase()).collect();
        let boolean = lower.len() == 2 && lower.iter().all(|value| {
            matches!(value.as_str(), "true" | "false" | "on" | "off" | "yes" | "no")
        });
        if boolean { "boolean" } else { "enum" }
    }

    /// Axes of nested instances inside a component, merged with its own axes.
    pub fn nested_variant_axes(&self, component: &str) -> Vec<(String, Vec<String>)> {
        self.nested_variant_axes_inner(component, &mut HashSet::new())
    }

    fn nested_variant_axes_inner(&self, component: &str, visited: &mut HashSet<String>) -> Vec<(String, Vec<String>)> {
        if !visited.insert(component.to_owned()) { return Vec::new(); }
        let mut axes = self.variant_axes(component);
        let Some((_, _, nodes)) = self.component(component) else { return axes };
        for node in &nodes {
            if node.kind != "canvasInstance" { continue; }
            let Some(source) = node.extra.get("sourceCanvasId").and_then(Value::as_str) else { continue };
            for (key, values) in self.nested_variant_axes_inner(source, visited) {
                match axes.iter_mut().find(|(existing, _)| *existing == key) {
                    Some((_, current)) => {
                        for value in values {
                            if !current.contains(&value) { current.push(value); }
                        }
                    }
                    None => axes.push((key, values)),
                }
            }
        }
        axes
    }

    /// The value an axis cycles to from `current`.
    pub fn next_variant_value(&self, component: &str, axis: &str, current: Option<&str>) -> Option<String> {
        let (_, values) = self.variant_axes(component).into_iter().find(|(key, _)| key == axis)?;
        let index = current.and_then(|current| values.iter().position(|value| value == current))
            .map(|index| (index + 1) % values.len())
            .unwrap_or(0);
        values.get(index).cloned()
    }

    /// The display name of a component's variant, when it has one.
    pub fn variant_name(&self, component: &str) -> Option<&str> {
        self.extra.get("components")?.get(component)?.get("variantName")?.as_str()
    }

    /// Every component in the same variant group, as (id, variant name).
    /// A component without a group returns just itself.
    pub fn variant_group(&self, component: &str) -> Vec<(String, String)> {
        let Some(components) = self.extra.get("components").and_then(Value::as_object) else {
            return Vec::new();
        };
        let group = components.get(component)
            .and_then(|document| document.get("variantGroupId")).and_then(Value::as_str);
        components.iter().filter(|(_, document)| match group {
            Some(group) => document.get("variantGroupId").and_then(Value::as_str) == Some(group),
            None => false,
        }).map(|(id, document)| (
            id.clone(),
            document.get("variantName").and_then(Value::as_str).unwrap_or("").to_owned(),
        )).collect()
    }

    /// The first variant whose name contains all given `Key=Value` properties.
    pub fn match_variant(&self, component: &str, properties: &Map<String, Value>) -> Option<String> {
        if properties.is_empty() { return None; }
        self.variant_group(component).into_iter().find_map(|(id, name)| {
            let parsed = parse_variant_name(&name)?;
            let matched = properties.iter().all(|(key, value)| {
                let Some(value) = value.as_str() else { return false };
                parsed.iter().any(|(candidate, candidate_value)| candidate == key && candidate_value == value)
            });
            matched.then_some(id)
        })
    }

    /// Point an instance at the variant matching the given properties.
    pub fn set_instance_variant(&mut self, instance: &str, properties: &Map<String, Value>) -> Result<(), String> {
        let source = self.instance_node(instance)?
            .extra.get("sourceCanvasId").and_then(Value::as_str).map(str::to_owned)
            .ok_or_else(|| "instance has no source".to_string())?;
        let target = self.match_variant(&source, properties)
            .ok_or_else(|| "no variant matches those properties".to_string())?;
        self.swap_instance_source(instance, &target)
    }

    /// Layers of an instance's source component as (id, label, overridden).
    pub fn component_layers(&self, instance: &str) -> Vec<(String, String, bool)> {
        let Some(node) = self.nodes.iter().find(|node| node.id == instance) else { return Vec::new() };
        let Some(source) = node.extra.get("sourceCanvasId").and_then(Value::as_str) else { return Vec::new() };
        let Some((_, _, nodes)) = self.component(source) else { return Vec::new() };
        let overrides = self.instance_overrides(instance);
        nodes.iter().map(|node| {
            let label = node.extra.get("name").and_then(Value::as_str).map(str::to_owned)
                .unwrap_or_else(|| format!("{} · {}", node.kind, &node.id[..6.min(node.id.len())]));
            (node.id.clone(), label, overrides.contains_key(&node.id))
        }).collect()
    }

    /// One source layer with the instance overrides applied, for the inspector.
    pub fn instance_layer(&self, instance: &str, layer: &str) -> Option<Node> {
        let node = self.nodes.iter().find(|node| node.id == instance)?;
        let source = node.extra.get("sourceCanvasId").and_then(Value::as_str)?;
        let (_, _, nodes) = self.component(source)?;
        let layer_node = nodes.into_iter().find(|node| node.id == layer)?;
        let override_value = self.instance_overrides(instance).get(layer).cloned();
        Some(apply_instance_override(&layer_node, override_value.as_ref()))
    }

    pub fn has_component(&self, id: &str) -> bool {
        self.extra.get("components").and_then(|components| components.get(id)).is_some()
    }

    fn instance_node(&self, id: &str) -> Result<&Node, String> {
        let node = self.nodes.iter().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        if node.kind != "canvasInstance" {
            return Err(format!("{id} is not an instance"));
        }
        Ok(node)
    }

    /// Per-layer overrides stored on an instance. Nested instances live inside
    /// component definitions, so both the page and the components are searched.
    pub fn instance_overrides(&self, id: &str) -> Map<String, Value> {
        let from_instance = |instance: &Value| instance.get("overrides")
            .and_then(|overrides| overrides.get("nodes"))
            .and_then(Value::as_object).cloned().unwrap_or_default();
        if let Some(node) = self.nodes.iter().find(|node| node.id == id) {
            return from_instance(node.extra.get("instance").unwrap_or(&Value::Null));
        }
        self.extra.get("components").and_then(Value::as_object)
            .and_then(|components| components.values().find_map(|component| {
                component.get("nodes").and_then(Value::as_array)?.iter()
                    .find(|node| node.get("id").and_then(Value::as_str) == Some(id))
                    .and_then(|node| node.get("instance"))
            }))
            .map(from_instance)
            .unwrap_or_default()
    }

    pub fn instance_override_count(&self, id: &str) -> usize {
        self.instance_overrides(id).len()
    }

    /// Merge a patch into one layer's override object. The layer must exist in
    /// the instance's source component.
    pub fn set_instance_override(&mut self, id: &str, layer: &str, patch: Map<String, Value>) -> Result<(), String> {
        let source_id = self.instance_node(id)?
            .extra.get("sourceCanvasId").and_then(Value::as_str).map(str::to_owned)
            .ok_or_else(|| "instance has no source".to_string())?;
        let (_, _, source_nodes) = self.component(&source_id)
            .ok_or_else(|| format!("missing component {source_id}"))?;
        if !source_nodes.iter().any(|node| node.id == layer) {
            return Err(format!("component has no layer {layer}"));
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let instance = node.extra.entry("instance").or_insert_with(|| Value::Object(Map::new()));
        let Some(instance) = instance.as_object_mut() else { return Err("invalid instance data".into()) };
        let overrides = instance.entry("overrides").or_insert_with(|| Value::Object(Map::new()));
        let Some(overrides) = overrides.as_object_mut() else { return Err("invalid overrides".into()) };
        let nodes = overrides.entry("nodes").or_insert_with(|| Value::Object(Map::new()));
        let Some(nodes) = nodes.as_object_mut() else { return Err("invalid override nodes".into()) };
        let entry = nodes.entry(layer.to_owned()).or_insert_with(|| Value::Object(Map::new()));
        let Some(entry) = entry.as_object_mut() else { return Err("invalid override entry".into()) };
        for (key, value) in patch { entry.insert(key, value); }
        Ok(())
    }

    /// Remove one layer's overrides. Returns whether anything was removed.
    pub fn clear_instance_layer_override(&mut self, id: &str, layer: &str) -> Result<bool, String> {
        self.instance_node(id)?;
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let mut removed = false;
        if let Some(overrides) = node.extra.get_mut("instance")
            .and_then(Value::as_object_mut)
            .and_then(|instance| instance.get_mut("overrides"))
            .and_then(Value::as_object_mut)
            .and_then(|overrides| overrides.get_mut("nodes"))
            .and_then(Value::as_object_mut)
        {
            removed = overrides.remove(layer).is_some();
        }
        Ok(removed)
    }

    pub fn clear_instance_overrides(&mut self, id: &str) -> Result<(), String> {
        self.instance_node(id)?;
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        if let Some(instance) = node.extra.get_mut("instance").and_then(Value::as_object_mut) {
            instance.insert("overrides".into(), Value::Object(Map::new()));
        }
        Ok(())
    }

    /// Point an instance at another component, keeping overrides whose layer
    /// still exists there. Returns the dropped layer ids.
    pub fn swap_instance_source_mapped(&mut self, id: &str, source: &str) -> Result<Vec<String>, String> {
        if !self.has_component(source) {
            return Err(format!("unknown component {source}"));
        }
        self.instance_node(id)?;
        let (_, _, new_nodes) = self.component(source)
            .ok_or_else(|| format!("missing component {source}"))?;
        let new_ids: HashSet<String> = new_nodes.iter().map(|node| node.id.clone()).collect();
        let mut kept = Map::new();
        let mut dropped = Vec::new();
        for (layer, patch) in self.instance_overrides(id) {
            if new_ids.contains(&layer) {
                kept.insert(layer, patch);
            } else {
                dropped.push(layer);
            }
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("sourceCanvasId".into(), Value::String(source.to_owned()));
        let instance = node.extra.entry("instance").or_insert_with(|| Value::Object(Map::new()));
        if let Some(instance) = instance.as_object_mut() {
            instance.insert("overrides".into(), serde_json::json!({ "nodes": kept }));
        }
        Ok(dropped)
    }

    /// Swap the source, discarding the report of unmappable overrides.
    pub fn swap_instance_source(&mut self, id: &str, source: &str) -> Result<(), String> {
        self.swap_instance_source_mapped(id, source).map(|_| ())
    }

    /// Turn the selected roots into a component and replace them with one
    /// instance. Returns the instance id, or None for an empty selection.
    pub fn create_component(&mut self, ids: &HashSet<String>) -> Result<Option<String>, String> {
        let roots = self.selection_roots(ids);
        if roots.is_empty() { return Ok(None); }
        let subtree = self.subtree_ids(&roots);
        let (left, top, right, bottom) = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .fold((f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY),
                |(left, top, right, bottom), node| (
                    left.min(node.x), top.min(node.y),
                    right.max(node.x + node.width), bottom.max(node.y + node.height)));
        let width = (right - left).max(1.0);
        let height = (bottom - top).max(1.0);

        let mut component_nodes: Vec<Node> = self.nodes.iter()
            .filter(|node| subtree.contains(&node.id)).cloned().collect();
        for node in &mut component_nodes {
            node.x -= left;
            node.y -= top;
            if node.parent_id.as_ref().is_some_and(|parent| !subtree.contains(parent)) {
                node.parent_id = None;
            }
        }
        let canvas_id = format!("component-{}", uuid::Uuid::new_v4().simple());
        let component = serde_json::json!({
            "canvasId": canvas_id,
            "name": "Component",
            "width": width,
            "height": height,
            "nodes": component_nodes,
        });
        let components = self.extra.entry("components").or_insert_with(|| Value::Object(Map::new()));
        if let Some(map) = components.as_object_mut() {
            map.insert(canvas_id.clone(), component);
        }

        let mut common_parent: Option<Option<String>> = None;
        for node in self.nodes.iter().filter(|node| roots.contains(&node.id)) {
            let parent = node.parent_id.clone();
            common_parent = match common_parent {
                None => Some(parent),
                Some(current) if current == parent => Some(current),
                _ => Some(None),
            };
        }
        let mut instance = Node::frame(left, top, width, height);
        instance.kind = "canvasInstance".into();
        instance.is_frame = false;
        instance.fill = None;
        instance.parent_id = common_parent.flatten();
        instance.extra.remove("clipContent");
        instance.extra.insert("sourceCanvasId".into(), Value::String(canvas_id));
        let instance_id = instance.id.clone();

        let insert_at = self.nodes.iter().position(|node| roots.contains(&node.id))
            .unwrap_or(self.nodes.len());
        let mut result = Vec::with_capacity(self.nodes.len() - subtree.len() + 1);
        for (index, node) in self.nodes.iter().enumerate() {
            if index == insert_at { result.push(instance.clone()); }
            if !subtree.contains(&node.id) { result.push(node.clone()); }
        }
        if insert_at >= self.nodes.len() { result.push(instance); }
        self.nodes = result;
        Ok(Some(instance_id))
    }

    /// Replace an instance with the real layers it painted. Returns their ids.
    pub fn detach_instance(&mut self, id: &str) -> Result<Vec<String>, String> {
        let index = self.nodes.iter().position(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        if self.nodes[index].kind != "canvasInstance" {
            return Err("only instances can be detached".into());
        }
        let instance = self.nodes[index].clone();
        let resolved = self.resolve(&[instance]);
        if resolved.len() == 1 && resolved[0].kind == "canvasInstance" {
            return Err("the instance source is not available".into());
        }
        let ids: Vec<String> = resolved.iter().map(|node| node.id.clone()).collect();
        self.nodes.splice(index..=index, resolved);
        Ok(ids)
    }

    /// Whether any instance node needs resolving before painting or export.
    pub fn has_instances(&self) -> bool {
        self.nodes.iter().any(|node| node.kind == "canvasInstance")
    }

    /// A copy of the document with every `canvasInstance` replaced by the
    /// nodes of its source component (overrides applied, fitted to the
    /// instance box). Unresolvable or cyclic instances stay as they are.
    pub fn expanded(&self) -> Document {
        let mut document = self.clone();
        document.nodes = self.resolve(&self.nodes);
        document
    }

    /// Expand instances and apply their overrides, deepest first so an outer
    /// explicit override lands last and wins:
    /// outer defaults < inner defaults < inner explicit < outer explicit.
    fn resolve(&self, nodes: &[Node]) -> Vec<Node> {
        let mut lineage: HashMap<String, Vec<String>> = HashMap::new();
        // (depth, instance id, layer id, patch)
        let mut pending: Vec<(usize, String, String, Value)> = Vec::new();
        let mut cache = HashMap::new();
        let mut resolved = self.expand_nodes(nodes, &mut Vec::new(), &mut cache, 0,
            &mut lineage, &mut pending);
        pending.sort_by(|left, right| right.0.cmp(&left.0));
        for (_, instance, layer, patch) in pending {
            for (id, chain) in &lineage {
                if !chain.contains(&instance) || !chain.contains(&layer) { continue; }
                if let Some(node) = resolved.iter_mut().find(|node| &node.id == id) {
                    apply_patch(node, &patch);
                }
            }
        }
        resolved
    }

    #[allow(clippy::too_many_arguments)]
    fn expand_nodes(&self,
        nodes: &[Node],
        stack: &mut Vec<String>,
        cache: &mut HashMap<String, Option<(f32, f32, Vec<Node>)>>,
        depth: usize,
        lineage: &mut HashMap<String, Vec<String>>,
        pending: &mut Vec<(usize, String, String, Value)>,
    ) -> Vec<Node> {
        let mut out = Vec::with_capacity(nodes.len());
        for node in nodes {
            let source_id = if node.kind == "canvasInstance" && node.visible {
                node.extra.get("sourceCanvasId").and_then(Value::as_str)
                    .filter(|source| !stack.iter().any(|seen| seen == source))
            } else {
                None
            };
            let Some(source_id) = source_id else {
                lineage.insert(node.id.clone(), vec![node.id.clone()]);
                out.push(node.clone());
                continue;
            };
            let entry = cache.entry(source_id.to_owned())
                .or_insert_with(|| self.component(source_id)).clone();
            let Some((source_width, source_height, source_nodes)) = entry else {
                lineage.insert(node.id.clone(), vec![node.id.clone()]);
                out.push(node.clone());
                continue;
            };
            for (layer, patch) in self.instance_overrides(&node.id) {
                pending.push((depth, node.id.clone(), layer, patch));
            }
            stack.push(source_id.to_owned());
            let resolved = self.expand_nodes(&source_nodes, stack, cache, depth + 1, lineage, pending);
            stack.pop();

            let (scale_x, scale_y, left, top) = instance_fit(node, source_width, source_height);
            let (origin_x, origin_y) = (node.x + left, node.y + top);
            let id_map: HashMap<String, String> = resolved.iter()
                .map(|source| (source.id.clone(), new_id(&source.kind)))
                .collect();
            for source in resolved {
                let chain = lineage.get(&source.id).cloned().unwrap_or_default();
                let mut copy = source.clone();
                copy.id = id_map[&source.id].clone();
                copy.x = origin_x + source.x * scale_x;
                copy.y = origin_y + source.y * scale_y;
                copy.width *= scale_x;
                copy.height *= scale_y;
                copy.parent_id = match source.parent_id.as_ref().and_then(|parent| id_map.get(parent)) {
                    Some(mapped) => Some(mapped.clone()),
                    None => node.parent_id.clone(),
                };
                for key in ["maskId", "clipTo"] {
                    let remapped = copy.extra.get(key).and_then(Value::as_str)
                        .and_then(|target| id_map.get(target)).cloned();
                    if let Some(target) = remapped {
                        copy.extra.insert(key.into(), Value::String(target));
                    }
                }
                // Every clone remembers the instance chain that produced it.
                let mut chain_with_instance = chain;
                chain_with_instance.insert(0, node.id.clone());
                lineage.insert(copy.id.clone(), chain_with_instance);
                out.push(copy);
            }
        }
        out
    }

    /// Width, height and nodes of a component document stored under
    /// `components[canvasId]`, accepting either a flat scene or a `sceneDoc`.
    fn component(&self, id: &str) -> Option<(f32, f32, Vec<Node>)> {
        let component = self.extra.get("components")?.get(id)?;
        let scene = component.get("sceneDoc").unwrap_or(component);
        let nodes: Vec<Node> = serde_json::from_value(scene.get("nodes")?.clone()).ok()?;
        let bounds = |axis: fn(&Node) -> f32| nodes.iter().map(axis).fold(0.0f32, f32::max);
        let width = scene.get("width").and_then(Value::as_f64).map(|value| value as f32)
            .unwrap_or_else(|| bounds(|node| node.x + node.width));
        let height = scene.get("height").and_then(Value::as_f64).map(|value| value as f32)
            .unwrap_or_else(|| bounds(|node| node.y + node.height));
        Some((width, height, nodes))
    }

    /// Combine selected roots with a boolean operation. The bottom-most root
    /// is the base; the result replaces them with one editable path node.
    pub fn boolean_selection(&mut self, ids: &HashSet<String>, operation: &str) -> Result<Option<String>, String> {
        let operation = match operation {
            "union" => crate::boolean::BoolOp::Union,
            "subtract" => crate::boolean::BoolOp::Subtract,
            "intersect" => crate::boolean::BoolOp::Intersect,
            "exclude" => crate::boolean::BoolOp::Exclude,
            other => return Err(format!("unknown boolean operation {other}")),
        };
        let roots = self.selection_roots(ids);
        if roots.len() < 2 { return Ok(None); }
        let operands: Vec<(String, Vec<Vec<crate::boolean::Point>>)> = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .map(|node| (node.id.clone(), node_polygons(node)))
            .collect();
        let mut result = operands[0].1.clone();
        for (_, polygons) in &operands[1..] {
            result = crate::boolean::boolean(&result, polygons, operation);
        }
        if result.is_empty() {
            return Err("the boolean operation produced an empty result".into());
        }
        let mut segments: Vec<Value> = Vec::new();
        let (mut left, mut top) = (f32::INFINITY, f32::INFINITY);
        let (mut right, mut bottom) = (f32::NEG_INFINITY, f32::NEG_INFINITY);
        for polygon in &result {
            for (index, (x, y)) in polygon.iter().enumerate() {
                left = left.min(*x);
                top = top.min(*y);
                right = right.max(*x);
                bottom = bottom.max(*y);
                segments.push(if index == 0 { serde_json::json!(["M", x, y]) } else { serde_json::json!(["L", x, y]) });
            }
            segments.push(serde_json::json!(["Z"]));
        }
        let base = self.nodes.iter().find(|node| node.id == operands[0].0);
        let fill = base.and_then(|node| node.fill.clone());
        let parent = base.and_then(|node| node.parent_id.clone());
        let mut result_node = Node::rect(left, top, (right - left).max(1.0), (bottom - top).max(1.0));
        result_node.kind = "path".into();
        result_node.fill = fill;
        result_node.parent_id = parent;
        result_node.extra.insert("svgPath".into(), Value::Array(segments));
        result_node.extra.insert("fillRule".into(), Value::String("evenodd".into()));
        let id = result_node.id.clone();
        let insert_at = self.nodes.iter().position(|node| roots.contains(&node.id))
            .unwrap_or(self.nodes.len());
        let mut kept = Vec::with_capacity(self.nodes.len());
        for (index, node) in self.nodes.iter().enumerate() {
            if index == insert_at { kept.push(result_node.clone()); }
            if !roots.contains(&node.id) { kept.push(node.clone()); }
        }
        if insert_at >= self.nodes.len() { kept.push(result_node); }
        self.nodes = kept;
        Ok(Some(id))
    }

    /// Append a corner anchor to a path node and grow its box.
    pub fn pen_add_anchor(&mut self, id: &str, x: f32, y: f32) -> Result<usize, String> {
        if !x.is_finite() || !y.is_finite() {
            return Err("anchor must be finite".into());
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        if node.kind != "path" {
            return Err(format!("{id} is not a path"));
        }
        let mut anchors = node.pen_anchors();
        anchors.push(PenAnchor { x, y, in_handle: (0.0, 0.0), out_handle: (0.0, 0.0), close: false });
        write_anchors(node, &anchors);
        Ok(anchors.len() - 1)
    }

    pub fn pen_move_anchor(&mut self, id: &str, index: usize, dx: f32, dy: f32) -> Result<(), String> {
        if !dx.is_finite() || !dy.is_finite() {
            return Err("movement must be finite".into());
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let mut anchors = node.pen_anchors();
        let anchor = anchors.get_mut(index).ok_or_else(|| format!("missing anchor {index}"))?;
        anchor.x += dx;
        anchor.y += dy;
        write_anchors(node, &anchors);
        Ok(())
    }

    /// Move one tangent handle. `mirror` keeps the opposite handle opposite.
    pub fn pen_set_handle(&mut self, id: &str, index: usize, outgoing: bool, dx: f32, dy: f32, mirror: bool) -> Result<(), String> {
        if !dx.is_finite() || !dy.is_finite() {
            return Err("handle must be finite".into());
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let mut anchors = node.pen_anchors();
        let anchor = anchors.get_mut(index).ok_or_else(|| format!("missing anchor {index}"))?;
        if outgoing {
            anchor.out_handle = (dx, dy);
            if mirror { anchor.in_handle = (-dx, -dy); }
        } else {
            anchor.in_handle = (dx, dy);
            if mirror { anchor.out_handle = (-dx, -dy); }
        }
        write_anchors(node, &anchors);
        Ok(())
    }

    pub fn pen_remove_anchor(&mut self, id: &str, index: usize) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let mut anchors = node.pen_anchors();
        if index >= anchors.len() {
            return Err(format!("missing anchor {index}"));
        }
        anchors.remove(index);
        write_anchors(node, &anchors);
        Ok(())
    }

    pub fn pen_set_closed(&mut self, id: &str, closed: bool) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        let mut anchors = node.pen_anchors();
        let Some(last) = anchors.last_mut() else { return Err("path has no anchors".into()) };
        last.close = closed;
        write_anchors(node, &anchors);
        Ok(())
    }

    /// Reflow every frame that opts into Auto Layout, mirroring the canvas
    /// renderer: a bottom-up measuring pass resolves hug sizes, then a top-down
    /// arrange pass assigns fill/stretch sizes and places children.
    pub fn reflow(&mut self) {
        let frames: Vec<String> = self.nodes.iter()
            .filter(|node| node.is_frame && node.extra.contains_key("autoLayout"))
            .map(|node| node.id.clone())
            .collect();
        let mut measured = HashSet::new();
        for id in &frames {
            self.measure_auto_layout(id, &mut measured);
        }
        let mut arranged = HashSet::new();
        for id in &frames {
            if !self.has_auto_layout_ancestor(id) {
                self.arrange_auto_layout(id, false, false, &mut arranged);
            }
        }
    }

    fn has_auto_layout_ancestor(&self, id: &str) -> bool {
        let mut parent = self.nodes.iter().find(|node| node.id == id).and_then(|node| node.parent_id.clone());
        let mut visited = HashSet::new();
        while let Some(current) = parent {
            if !visited.insert(current.clone()) { break; }
            let Some(node) = self.nodes.iter().find(|node| node.id == current) else { break };
            if node.is_frame && node.extra.contains_key("autoLayout") { return true; }
            parent = node.parent_id.clone();
        }
        false
    }

    fn auto_layout(&self, id: &str) -> Option<Map<String, Value>> {
        self.nodes.iter().find(|node| node.id == id)?
            .extra.get("autoLayout").and_then(Value::as_object).cloned()
    }

    fn auto_layout_children(&self, id: &str) -> Vec<LayoutChild> {
        self.nodes.iter()
            .filter(|node| {
                node.parent_id.as_deref() == Some(id) && node.visible &&
                    node.extra.get("layoutPosition").and_then(Value::as_str) != Some("absolute")
            })
            .map(|node| LayoutChild {
                id: node.id.clone(),
                width: node.width.max(0.0),
                height: node.height.max(0.0),
                original_width: node.width,
                original_height: node.height,
                origin_x: node.x,
                origin_y: node.y,
                rotation: node.rotation(),
                layout_width: node.extra.get("layoutWidth").and_then(Value::as_str).map(str::to_owned),
                layout_height: node.extra.get("layoutHeight").and_then(Value::as_str).map(str::to_owned),
                auto_layout: node.is_frame && node.extra.contains_key("autoLayout"),
                pinned_main: false,
                pinned_cross: false,
                target_x: node.x,
                target_y: node.y,
            })
            .collect()
    }

    /// Bottom-up: resolve hug sizes so a parent measures its children last.
    fn measure_auto_layout(&mut self, id: &str, measured: &mut HashSet<String>) {
        if measured.contains(id) { return; }
        let nested: Vec<String> = self.nodes.iter()
            .filter(|node| node.parent_id.as_deref() == Some(id) && node.is_frame
                && node.extra.contains_key("autoLayout"))
            .map(|node| node.id.clone())
            .collect();
        for child in nested {
            self.measure_auto_layout(&child, measured);
        }
        let Some(layout) = self.auto_layout(id) else { measured.insert(id.to_owned()); return };
        let horizontal = layout.direction(&layout) != "vertical";
        let gap = layout.number("gap").max(0.0);
        let (top, right, bottom, left) = layout.padding();
        let (main_leading, main_trailing, cross_leading, cross_trailing) = if horizontal {
            (left, right, top, bottom)
        } else {
            (top, bottom, left, right)
        };
        let wrap = layout.get("wrap").and_then(Value::as_bool).unwrap_or(false);
        let cross_gap = layout.get("crossGap").and_then(Value::as_f64).map(|value| value as f32).unwrap_or(gap);
        let main_hug = if horizontal { layout.mode("widthMode") == "hug" } else { layout.mode("heightMode") == "hug" };
        let cross_hug = if horizontal { layout.mode("heightMode") == "hug" } else { layout.mode("widthMode") == "hug" };
        let children = self.auto_layout_children(id);
        let (mut width, mut height) = self.nodes.iter().find(|node| node.id == id)
            .map(|node| (node.width, node.height)).unwrap_or((0.0, 0.0));

        let extent: f32 = children.iter().map(|child| child.extent(horizontal)).sum::<f32>()
            + gap * children.len().saturating_sub(1) as f32;
        let mut main_size = if main_hug { extent + main_leading + main_trailing }
            else if horizontal { width } else { height };
        main_size = clamp_axis(main_size,
            layout.get(if horizontal { "minWidth" } else { "minHeight" }),
            layout.get(if horizontal { "maxWidth" } else { "maxHeight" }));
        if horizontal { width = main_size } else { height = main_size };

        let inner_main = (main_size - main_leading - main_trailing).max(0.0);
        let lines = layout_lines(&children, horizontal, inner_main, gap, wrap);
        let line_crosses = line_crosses(&children, &lines, horizontal);
        let cross_content = line_crosses.iter().sum::<f32>()
            + if wrap { cross_gap * lines.len().saturating_sub(1) as f32 } else { 0.0 };
        let mut cross_size = if cross_hug { cross_content + cross_leading + cross_trailing }
            else if horizontal { height } else { width };
        cross_size = clamp_axis(cross_size,
            layout.get(if horizontal { "minHeight" } else { "minWidth" }),
            layout.get(if horizontal { "maxHeight" } else { "maxWidth" }));
        if horizontal { height = cross_size } else { width = cross_size };

        if let Some(node) = self.nodes.iter_mut().find(|node| node.id == id) {
            node.width = width.max(0.0);
            node.height = height.max(0.0);
        }
        measured.insert(id.to_owned());
    }

    /// Top-down: share fill space, place lines and children, then recurse.
    fn arrange_auto_layout(&mut self, id: &str, pinned_main: bool, pinned_cross: bool, arranged: &mut HashSet<String>) {
        if arranged.contains(id) { return; }
        arranged.insert(id.to_owned());
        let Some(layout) = self.auto_layout(id) else { return };
        let horizontal = layout.direction(&layout) != "vertical";
        let gap = layout.number("gap").max(0.0);
        let (top, right, bottom, left) = layout.padding();
        let (main_leading, main_trailing, cross_leading, cross_trailing) = if horizontal {
            (left, right, top, bottom)
        } else {
            (top, bottom, left, right)
        };
        let wrap = layout.get("wrap").and_then(Value::as_bool).unwrap_or(false);
        let cross_gap = layout.get("crossGap").and_then(Value::as_f64).map(|value| value as f32).unwrap_or(gap);
        let justify = layout.mode_or("justifyContent", "start");
        let align = layout.mode_or("alignItems", "start");
        let align_content = layout.mode_or("alignContent", "start");
        let main_hug = (if horizontal { layout.mode("widthMode") == "hug" } else { layout.mode("heightMode") == "hug" })
            && !pinned_main;
        let cross_hug = (if horizontal { layout.mode("heightMode") == "hug" } else { layout.mode("widthMode") == "hug" })
            && !pinned_cross;

        let mut children = self.auto_layout_children(id);
        if children.is_empty() { return; }
        let (frame_x, frame_y) = self.nodes.iter().find(|node| node.id == id)
            .map(|node| (node.x, node.y)).unwrap_or((0.0, 0.0));
        let (mut width, mut height) = self.nodes.iter().find(|node| node.id == id)
            .map(|node| (node.width, node.height)).unwrap_or((0.0, 0.0));
        width = clamp_axis(width, layout.get("minWidth"), layout.get("maxWidth"));
        height = clamp_axis(height, layout.get("minHeight"), layout.get("maxHeight"));

        let inner_main = (if horizontal { width } else { height } - main_leading - main_trailing).max(0.0);
        let lines = layout_lines(&children, horizontal, inner_main, gap, wrap);
        let line_crosses = line_crosses(&children, &lines, horizontal);
        let cross_content = line_crosses.iter().sum::<f32>()
            + if wrap { cross_gap * lines.len().saturating_sub(1) as f32 } else { 0.0 };

        // A wrapped hug frame re-derives its cross size from the final lines.
        if cross_hug {
            let cross_size = clamp_axis(cross_content + cross_leading + cross_trailing,
                layout.get(if horizontal { "minHeight" } else { "minWidth" }),
                layout.get(if horizontal { "maxHeight" } else { "maxWidth" }));
            if horizontal { height = cross_size } else { width = cross_size };
        }
        let inner_cross = (if horizontal { height } else { width } - cross_leading - cross_trailing).max(0.0);

        // Main-axis fill: only a bounded, non-wrapped axis shares free space.
        if !main_hug && !wrap {
            let fills: Vec<usize> = children.iter().enumerate()
                .filter(|(_, child)| child.main_mode(horizontal) == Some("fill"))
                .map(|(index, _)| index).collect();
            if !fills.is_empty() {
                let fixed: f32 = children.iter().enumerate()
                    .filter(|(index, _)| !fills.contains(index))
                    .map(|(_, child)| child.extent(horizontal)).sum();
                let remaining = (inner_main - fixed - gap * children.len().saturating_sub(1) as f32).max(0.0);
                let share = remaining / fills.len() as f32;
                for index in fills {
                    let (min, max) = self.child_limits(&children[index], horizontal);
                    let value = clamp_limits(share, min, max);
                    children[index].set_main(horizontal, value);
                    children[index].pinned_main = true;
                }
            }
        }

        // Stretch and cross-axis fill.
        if !cross_hug {
            if align == "stretch" {
                if wrap {
                    for (line_index, line) in lines.iter().enumerate() {
                        for &index in line {
                            children[index].set_cross(horizontal, line_crosses[line_index]);
                            children[index].pinned_cross = true;
                        }
                    }
                } else {
                    for child in &mut children {
                        child.set_cross(horizontal, inner_cross);
                        child.pinned_cross = true;
                    }
                }
            }
            if wrap {
                for (line_index, line) in lines.iter().enumerate() {
                    for &index in line {
                        if children[index].cross_mode(horizontal) == Some("fill") {
                            children[index].set_cross(horizontal, line_crosses[line_index]);
                            children[index].pinned_cross = true;
                        }
                    }
                }
            } else {
                for child in &mut children {
                    if child.cross_mode(horizontal) == Some("fill") {
                        child.set_cross(horizontal, inner_cross);
                        child.pinned_cross = true;
                    }
                }
            }
        }

        let cross_free = if wrap { (inner_cross - cross_content).max(0.0) } else { 0.0 };
        let (cross_offset, cross_extra) = distribution(align_content, cross_free, lines.len());
        let mut line_cursor = cross_leading + cross_offset;
        for (line_index, line) in lines.iter().enumerate() {
            let line_main: f32 = line.iter().map(|&index| children[index].extent(horizontal)).sum::<f32>()
                + gap * line.len().saturating_sub(1) as f32;
            let main_free = (inner_main - line_main).max(0.0);
            let (main_offset, main_extra) = distribution(justify, main_free, line.len());
            let mut cursor = main_leading + main_offset;
            for &index in line {
                let child_cross = children[index].cross_extent(horizontal);
                let child_main = children[index].extent(horizontal);
                let cross = if wrap {
                    let free = (line_crosses[line_index] - child_cross).max(0.0);
                    line_cursor + match align { "center" => free / 2.0, "end" => free, _ => 0.0 }
                } else {
                    let free = (inner_cross - child_cross).max(0.0);
                    cross_leading + match align { "center" => free / 2.0, "end" => free, _ => 0.0 }
                };
                let x = frame_x + if horizontal { cursor } else { cross };
                let y = frame_y + if horizontal { cross } else { cursor };
                children[index].target_x = x;
                children[index].target_y = y;
                cursor += child_main + gap + main_extra;
            }
            line_cursor += line_crosses[line_index] + cross_gap + cross_extra;
        }

        for child in &children {
            if (child.width - child.original_width).abs() > 0.001
                || (child.height - child.original_height).abs() > 0.001
            {
                if let Some(node) = self.nodes.iter_mut().find(|node| node.id == child.id) {
                    let resized_width = (child.width - child.original_width).abs() > 0.001;
                    node.width = child.width.max(0.0);
                    node.height = child.height.max(0.0);
                    if resized_width && node.kind == "text" {
                        node.extra.insert("boxWidth".into(), Value::from(child.width));
                    }
                }
            }
            let (box_x, box_y) = child.visual_origin();
            let (dx, dy) = (child.target_x - box_x, child.target_y - box_y);
            let _ = self.move_nodes(&HashSet::from([child.id.clone()]), dx, dy);
        }

        for child in &children {
            if child.auto_layout {
                self.arrange_auto_layout(&child.id, child.pinned_main, child.pinned_cross, arranged);
            }
        }
    }

    /// The child's own Auto Layout min/max, used when a parent assigns a size.
    fn child_limits(&self, child: &LayoutChild, horizontal: bool) -> (Option<f32>, Option<f32>) {
        if !child.auto_layout { return (None, None); }
        let Some(layout) = self.auto_layout(&child.id) else { return (None, None) };
        if horizontal {
            (layout.get("minWidth").and_then(Value::as_f64).map(|value| value as f32),
                layout.get("maxWidth").and_then(Value::as_f64).map(|value| value as f32))
        } else {
            (layout.get("minHeight").and_then(Value::as_f64).map(|value| value as f32),
                layout.get("maxHeight").and_then(Value::as_f64).map(|value| value as f32))
        }
    }

    /// Sentinel returned by no-op edit closures so History records nothing.
    pub const NO_CHANGE: &'static str = "no change";

    /// Move subtrees relative to a target: before it, after its subtree, or
    /// into it as children. Returns false when the target is already inside
    /// the moved set and errors when it would create a cycle.
    pub fn move_subtrees(&mut self, roots: &HashSet<String>, target: &str, position: DropPosition) -> Result<bool, String> {
        self.refuse_locked(roots, false)?;
        let roots: HashSet<String> = roots.iter()
            .filter(|id| self.nodes.iter().any(|node| &node.id == *id))
            .cloned().collect();
        if roots.is_empty() || roots.contains(target) { return Ok(false); }
        let block = self.subtree_ids(&roots);
        if block.contains(target) {
            return Err("cannot move a node into its own subtree".into());
        }
        let target_subtree = self.subtree_ids(&HashSet::from([target.to_owned()]));
        let parent = match position {
            DropPosition::Into => Some(target.to_owned()),
            _ => self.nodes.iter().find(|node| node.id == target)
                .and_then(|node| node.parent_id.clone()),
        };
        let mut block_nodes = Vec::new();
        let mut rest = Vec::new();
        for node in self.nodes.drain(..) {
            if block.contains(&node.id) { block_nodes.push(node); } else { rest.push(node); }
        }
        for node in &mut block_nodes {
            if roots.contains(&node.id) { node.parent_id = parent.clone(); }
        }
        let insert_at = match position {
            DropPosition::Before => rest.iter().position(|node| node.id == target),
            DropPosition::After | DropPosition::Into =>
                rest.iter().rposition(|node| target_subtree.contains(&node.id)).map(|last| last + 1),
        }.ok_or_else(|| format!("missing node {target}"))?;
        rest.splice(insert_at..insert_at, block_nodes);
        self.nodes = rest;
        Ok(true)
    }

    /// Move one subtree relative to a target (see move_subtrees).
    #[allow(dead_code)] // kept as the single-root convenience API
    pub fn move_subtree(&mut self, root: &str, target: &str, position: DropPosition) -> Result<bool, String> {
        self.move_subtrees(&HashSet::from([root.to_owned()]), target, position)
    }

    /// Keep only the selected ids that have no ancestor among the selected ids.
    /// Group edits then never apply twice to a nested node.
    pub fn selection_roots(&self, ids: &HashSet<String>) -> HashSet<String> {
        let parents: HashMap<&str, Option<&str>> = self.nodes.iter()
            .map(|node| (node.id.as_str(), node.parent_id.as_deref()))
            .collect();
        ids.iter().filter(|id| {
            let mut parent = parents.get(id.as_str()).copied().flatten();
            let mut visited = HashSet::new();
            while let Some(current) = parent {
                if ids.contains(current) { return false; }
                if !visited.insert(current) { return false; }
                parent = parents.get(current).copied().flatten();
            }
            true
        }).cloned().collect()
    }

    pub fn move_nodes(&mut self, roots: &HashSet<String>, dx: f32, dy: f32) -> Result<(), String> {
        if !dx.is_finite() || !dy.is_finite() {
            return Err("movement must be finite".into());
        }
        if roots.iter().any(|id| !self.nodes.iter().any(|node| &node.id == id)) {
            return Err("cannot move a missing node".into());
        }
        let ids = self.subtree_ids(roots);
        if roots.iter().any(|id| !ids.contains(id)) {
            return Err("cannot move a cyclic node".into());
        }
        self.refuse_locked(&ids, true)?;
        for node in &mut self.nodes {
            if ids.contains(&node.id) {
                node.x += dx;
                node.y += dy;
            }
        }
        Ok(())
    }

    pub fn resize_subtree(&mut self, root: &str, x: f32, y: f32, width: f32, height: f32) -> Result<(), String> {
        if !x.is_finite() || !y.is_finite() || !width.is_finite() || !height.is_finite() || width < 1.0 || height < 1.0 {
            return Err("resize requires finite bounds of at least one pixel".into());
        }
        let target = self.nodes.iter().find(|node| node.id == root)
            .ok_or_else(|| format!("missing node {root}"))?;
        let (old_x, old_y, old_width, old_height) = (target.x, target.y, target.width, target.height);
        if old_width <= 0.0 || old_height <= 0.0 {
            return Err("cannot resize a zero-sized node".into());
        }
        let scale_x = width / old_width;
        let scale_y = height / old_height;
        let auto_layout = target.is_frame && target.extra.contains_key("autoLayout");
        let ids = self.subtree_ids(&HashSet::from([root.to_owned()]));
        self.refuse_locked(&ids, true)?;
        if auto_layout {
            // An Auto Layout frame owns its children's geometry: resizing the
            // frame pins its axes and reflows them instead of scaling them.
            if let Some(node) = self.nodes.iter_mut().find(|node| node.id == root) {
                node.x = x;
                node.y = y;
                node.width = width;
                node.height = height;
                if let Some(layout) = node.extra.get_mut("autoLayout").and_then(Value::as_object_mut) {
                    layout.insert("widthMode".into(), Value::from("fixed"));
                    layout.insert("heightMode".into(), Value::from("fixed"));
                }
            }
            self.reflow();
            return Ok(());
        }
        for node in &mut self.nodes {
            if !ids.contains(&node.id) { continue; }
            node.x = x + (node.x - old_x) * scale_x;
            node.y = y + (node.y - old_y) * scale_y;
            node.width *= scale_x;
            node.height *= scale_y;
            if let Some(font_size) = node.extra.get_mut("fontSize") {
                if let Some(value) = font_size.as_f64() {
                    *font_size = Value::from(value * f64::from(scale_y));
                }
            }
        }
        Ok(())
    }

    #[allow(dead_code)] // kept as the single-root convenience API
    /// Scale every selected root so the selection's bounding box becomes the
    /// given rect. Each subtree keeps its internal proportions.
    pub fn resize_selection(&mut self, ids: &HashSet<String>, x: f32, y: f32, width: f32, height: f32) -> Result<(), String> {
        if !x.is_finite() || !y.is_finite() || !width.is_finite() || !height.is_finite() || width < 1.0 || height < 1.0 {
            return Err("resize requires finite bounds of at least one pixel".into());
        }
        let roots = self.selection_roots(ids);
        if roots.is_empty() { return Err("nothing selected".into()); }
        let bounds: Vec<(String, f32, f32, f32, f32)> = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .map(|node| (node.id.clone(), node.x, node.y, node.width, node.height))
            .collect();
        let left = bounds.iter().map(|node| node.1).fold(f32::INFINITY, f32::min);
        let top = bounds.iter().map(|node| node.2).fold(f32::INFINITY, f32::min);
        let right = bounds.iter().map(|node| node.1 + node.3).fold(f32::NEG_INFINITY, f32::max);
        let bottom = bounds.iter().map(|node| node.2 + node.4).fold(f32::NEG_INFINITY, f32::max);
        let old_width = right - left;
        let old_height = bottom - top;
        if old_width <= 0.0 || old_height <= 0.0 {
            return Err("cannot resize a zero-sized selection".into());
        }
        let scale_x = width / old_width;
        let scale_y = height / old_height;
        for (id, node_x, node_y, node_width, node_height) in bounds {
            self.resize_subtree(&id,
                x + (node_x - left) * scale_x,
                y + (node_y - top) * scale_y,
                (node_width * scale_x).max(1.0),
                (node_height * scale_y).max(1.0))?;
        }
        Ok(())
    }

    #[allow(dead_code)] // kept as the single-root convenience API
    pub fn remove_subtree(&mut self, root: &str) -> Result<(), String> {
        if !self.nodes.iter().any(|node| node.id == root) {
            return Err(format!("missing node {root}"));
        }
        let ids = self.subtree_ids(&HashSet::from([root.to_owned()]));
        self.nodes.retain(|node| !ids.contains(&node.id));
        Ok(())
    }

    pub fn remove_subtrees(&mut self, roots: &HashSet<String>) -> Result<(), String> {
        if roots.iter().any(|id| !self.nodes.iter().any(|node| &node.id == id)) {
            return Err("cannot remove a missing node".into());
        }
        let ids = self.subtree_ids(roots);
        self.refuse_locked(&ids, false)?;
        self.nodes.retain(|node| !ids.contains(&node.id));
        Ok(())
    }

    /// Clone the subtrees of `roots`, assigning fresh ids while keeping
    /// structure: parents inside the selection point at their clone, ancestors
    /// outside it stay shared. Returns the ids of the cloned roots.
    pub fn duplicate_subtrees(&mut self, roots: &HashSet<String>) -> Result<HashSet<String>, String> {
        if roots.is_empty() { return Ok(HashSet::new()); }
        if roots.iter().any(|id| !self.nodes.iter().any(|node| &node.id == id)) {
            return Err("cannot duplicate a missing node".into());
        }
        self.refuse_locked(roots, false)?;
        let ids = self.subtree_ids(roots);
        let mut mapping: HashMap<String, String> = HashMap::new();
        let mut clones = Vec::new();
        for node in &self.nodes {
            if !ids.contains(&node.id) { continue; }
            let mut clone = node.clone();
            clone.id = new_id(&node.kind);
            mapping.insert(node.id.clone(), clone.id.clone());
            clones.push(clone);
        }
        for clone in &mut clones {
            if let Some(parent) = clone.parent_id.as_ref().and_then(|parent| mapping.get(parent)) {
                clone.parent_id = Some(parent.clone());
            }
        }
        let duplicated_roots = roots.iter().filter_map(|id| mapping.get(id).cloned()).collect();
        self.nodes.extend(clones);
        Ok(duplicated_roots)
    }

    /// Move a node one step within its sibling stack. Flat lists are
    /// bottom-first, so `forward` paints the node above its next sibling.
    /// The whole subtree moves with it and stays after its parent.
    /// Returns whether the order changed.
    /// (id, name) for every page in a v2 project, in stored order.
    pub fn pages(&self) -> Vec<(String, String)> {
        self.extra.get("pages").and_then(Value::as_array).map(|pages| {
            pages.iter().filter_map(|page| {
                let id = page.get("id").and_then(Value::as_str)?;
                let name = page.get("name").and_then(Value::as_str).unwrap_or(id);
                Some((id.to_owned(), name.to_owned()))
            }).collect()
        }).unwrap_or_default()
    }

    pub fn active_page_id(&self) -> Option<String> {
        self.extra.get("editingNodeId").and_then(Value::as_str).map(str::to_owned)
            .or_else(|| self.pages().first().map(|(id, _)| id.clone()))
    }

    /// Copy the live scene back into its page entry before switching or saving.
    pub fn synchronize_page(&mut self) {
        let Some(active) = self.active_page_id() else { return };
        let scene = serde_json::json!({
            "width": self.width,
            "height": self.height,
            "backgroundColor": self.background_color,
            "isCanvasRoot": self.is_canvas_root,
            "nodes": self.nodes,
        });
        let Some(pages) = self.extra.get_mut("pages").and_then(Value::as_array_mut) else { return };
        let index = pages.iter()
            .position(|page| page.get("id").and_then(Value::as_str) == Some(active.as_str()))
            .unwrap_or(0);
        if let Some(page) = pages.get_mut(index).and_then(Value::as_object_mut) {
            page.insert("sceneDoc".into(), scene);
        }
    }

    /// Make another page the live scene, saving the current one first.
    pub fn activate_page(&mut self, id: &str) -> bool {
        if !self.pages().iter().any(|(page, _)| page == id) { return false; }
        self.synchronize_page();
        let scene = self.extra.get("pages").and_then(Value::as_array)
            .and_then(|pages| pages.iter()
                .find(|page| page.get("id").and_then(Value::as_str) == Some(id)))
            .and_then(|page| page.get("sceneDoc")).cloned();
        let Some(Value::Object(scene)) = scene else { return false };
        let mut value = match serde_json::to_value(&*self) { Ok(value) => value, Err(_) => return false };
        let Some(object) = value.as_object_mut() else { return false };
        for key in ["width", "height", "backgroundColor", "isCanvasRoot", "nodes"] {
            if let Some(field) = scene.get(key) { object.insert(key.into(), field.clone()); }
        }
        object.insert("editingNodeId".into(), Value::String(id.to_owned()));
        match serde_json::from_value::<Document>(value) {
            Ok(document) => { *self = document; true }
            Err(_) => false,
        }
    }

    pub fn set_font_size(&mut self, id: &str, size: f32) -> Result<(), String> {
        if !size.is_finite() || size <= 0.0 {
            return Err("font size must be positive".into());
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("fontSize".into(), Value::from(size));
        Ok(())
    }

    pub fn set_font_weight(&mut self, id: &str, weight: &str) -> Result<(), String> {
        let weight = weight.trim();
        let value = match weight {
            "bold" | "normal" | "medium" | "semibold" => Value::String(weight.to_owned()),
            other => {
                let number: f32 = other.parse().map_err(|_| "weight must be a number or bold/normal".to_string())?;
                if !(1.0..=1000.0).contains(&number) {
                    return Err("weight must be between 1 and 1000".into());
                }
                Value::from(number)
            }
        };
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("fontWeight".into(), value);
        Ok(())
    }

    pub fn set_text_align(&mut self, id: &str, align: &str) -> Result<(), String> {
        if !matches!(align, "left" | "center" | "right") {
            return Err(format!("unknown alignment {align}"));
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("align".into(), Value::String(align.to_owned()));
        Ok(())
    }

    pub fn set_italic(&mut self, id: &str, italic: bool) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("italic".into(), Value::Bool(italic));
        Ok(())
    }

    pub fn set_rotation(&mut self, id: &str, degrees: f32) -> Result<(), String> {
        if !degrees.is_finite() { return Err("rotation must be finite".into()); }
        self.refuse_locked(&HashSet::from([id.to_owned()]), true)?;
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("rotation".into(), Value::from(((degrees % 360.0) + 360.0) % 360.0));
        Ok(())
    }

    pub fn set_fill(&mut self, id: &str, fill: &str) -> Result<(), String> {
        let fill = fill.trim();
        if fill.is_empty() { return Err("fill cannot be empty".into()); }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.fill = Some(fill.to_owned());
        Ok(())
    }

    pub fn set_opacity(&mut self, id: &str, opacity: f32) -> Result<(), String> {
        if !opacity.is_finite() { return Err("opacity must be finite".into()); }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.opacity = opacity.clamp(0.0, 1.0);
        Ok(())
    }

    pub fn set_name(&mut self, id: &str, name: &str) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("name".into(), Value::String(name.to_owned()));
        Ok(())
    }

    /// Lock or unlock a layer. This setter bypasses the lock it writes, so a
    /// locked layer can always be unlocked from the layer tree.
    pub fn set_locked(&mut self, id: &str, locked: bool) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("locked".into(), Value::Bool(locked));
        Ok(())
    }

    /// Freeze only a layer's geometry, keeping it selectable and deletable.
    pub fn set_lock_position(&mut self, id: &str, locked: bool) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("lockPosition".into(), Value::Bool(locked));
        Ok(())
    }

    pub fn set_visible(&mut self, id: &str, visible: bool) -> Result<(), String> {
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.visible = visible;
        Ok(())
    }

    #[allow(dead_code)] // mutation API for the inspector and agent
    pub fn set_blend_mode(&mut self, id: &str, blend: &str) -> Result<(), String> {
        let blend = if blend == "normal" { DEFAULT_BLEND_MODE } else { blend };
        if !BLEND_MODES.contains(&blend) {
            return Err(format!("unknown blend mode {blend}"));
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        node.extra.insert("blendMode".into(), Value::String(blend.to_owned()));
        Ok(())
    }

    /// Attach or clear an image mask. Clearing also drops its placement.
    #[allow(dead_code)] // mutation API for the inspector and agent
    pub fn set_mask_id(&mut self, id: &str, mask: Option<&str>) -> Result<(), String> {
        if mask == Some("") {
            return Err("mask id cannot be empty".into());
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        match mask {
            Some(mask) => { node.extra.insert("maskId".into(), Value::String(mask.to_owned())); }
            None => { node.extra.remove("maskId"); node.extra.remove("maskBox"); node.extra.remove("maskType"); }
        }
        Ok(())
    }

    /// Clip a node to another node's rendered coverage. The container must
    /// exist and the link must not close a cycle.
    #[allow(dead_code)] // mutation API for the inspector and agent
    pub fn set_clip_to(&mut self, id: &str, container: Option<&str>) -> Result<(), String> {
        if !self.nodes.iter().any(|node| node.id == id) {
            return Err(format!("missing node {id}"));
        }
        if let Some(container) = container {
            if container == id {
                return Err("cannot clip a node to itself".into());
            }
            let mut current = Some(container);
            let mut visited = HashSet::new();
            while let Some(candidate) = current {
                if candidate == id {
                    return Err("clip chain would form a cycle".into());
                }
                if !visited.insert(candidate) { break; }
                let Some(node) = self.nodes.iter().find(|node| node.id == candidate) else {
                    return Err(format!("missing container {candidate}"));
                };
                current = node.clip_to();
            }
        }
        let node = self.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing node {id}"))?;
        match container {
            Some(container) => { node.extra.insert("clipTo".into(), Value::String(container.to_owned())); }
            None => { node.extra.remove("clipTo"); }
        }
        Ok(())
    }

    pub fn rotate_node(&mut self, root: &str, degrees: f32) -> Result<(), String> {
        if !degrees.is_finite() { return Err("rotation must be finite".into()); }
        let node = self.nodes.iter_mut().find(|node| node.id == root)
            .ok_or_else(|| format!("missing node {root}"))?;
        let current = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0);
        node.extra.insert("rotation".into(), Value::from((current + f64::from(degrees) + 360.0) % 360.0));
        Ok(())
    }

    /// Rotate every selected root by `degrees` about the selection centre.
    ///
    /// Mirrors the web editor's multi-rotate: each root's centre orbits the
    /// shared centre and its own rotation gains the same delta. Descendants
    /// keep their local geometry untouched — the root's own origin/rotation
    /// carries them, exactly as a group frame does in the web model. A single
    /// selection rotates in place, matching `rotate_node`.
    #[allow(dead_code)] // exercised through the multi-select rotate drag
    pub fn rotate_selection(&mut self, ids: &HashSet<String>, degrees: f32) -> Result<(), String> {
        if !degrees.is_finite() { return Err("rotation must be finite".into()); }
        let roots = self.selection_roots(ids);
        if roots.is_empty() { return Err("nothing selected".into()); }
        self.refuse_locked(&roots, true)?;
        let bounds: Vec<(String, f32, f32, f32, f32)> = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .map(|node| (node.id.clone(), node.x, node.y, node.width, node.height))
            .collect();
        if bounds.is_empty() { return Err("nothing selected".into()); }
        let left = bounds.iter().map(|node| node.1).fold(f32::INFINITY, f32::min);
        let top = bounds.iter().map(|node| node.2).fold(f32::INFINITY, f32::min);
        let right = bounds.iter().map(|node| node.1 + node.3).fold(f32::NEG_INFINITY, f32::max);
        let bottom = bounds.iter().map(|node| node.2 + node.4).fold(f32::NEG_INFINITY, f32::max);
        let center_x = (left + right) / 2.0;
        let center_y = (top + bottom) / 2.0;
        let (sin, cos) = degrees.to_radians().sin_cos();
        // Normalize the accumulated rotation into [0, 360) like set_rotation.
        let wrap = |angle: f64| ((angle % 360.0) + 360.0) % 360.0;
        for (id, x, y, width, height) in bounds {
            let node = self.nodes.iter_mut().find(|node| node.id == id)
                .ok_or_else(|| format!("missing node {id}"))?;
            let dx = (x + width / 2.0) - center_x;
            let dy = (y + height / 2.0) - center_y;
            let new_cx = center_x + dx * cos - dy * sin;
            let new_cy = center_y + dx * sin + dy * cos;
            node.x = new_cx - width / 2.0;
            node.y = new_cy - height / 2.0;
            let current = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0);
            node.extra.insert("rotation".into(), Value::from(wrap(current + f64::from(degrees))));
        }
        Ok(())
    }

    pub fn align_nodes(&mut self, ids: &HashSet<String>, edge: &str) -> Result<(), String> {
        let roots = self.selection_roots(ids);
        self.refuse_locked(&roots, true)?;
        // Measured by the painted box: a rotated layer's stored rect is
        // invisible, so aligning it would line up something the user cannot see.
        let bounds: Vec<(String, f32, f32, f32, f32)> = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .map(|node| { let (x, y, width, height) = node.visual_box(); (node.id.clone(), x, y, width, height) })
            .collect();
        if bounds.len() < 2 { return Ok(()); }
        let left = bounds.iter().map(|node| node.1).fold(f32::INFINITY, f32::min);
        let top = bounds.iter().map(|node| node.2).fold(f32::INFINITY, f32::min);
        let right = bounds.iter().map(|node| node.1 + node.3).fold(f32::NEG_INFINITY, f32::max);
        let bottom = bounds.iter().map(|node| node.2 + node.4).fold(f32::NEG_INFINITY, f32::max);
        let shifts: HashMap<String, (f32, f32)> = bounds.into_iter().map(|(id, x, y, width, height)| {
            let shift = match edge {
                "left" => (left - x, 0.0),
                "right" => (right - (x + width), 0.0),
                "top" => (0.0, top - y),
                "bottom" => (0.0, bottom - (y + height)),
                "center" => ((left + right) / 2.0 - (x + width / 2.0), 0.0),
                "middle" => (0.0, (top + bottom) / 2.0 - (y + height / 2.0)),
                _ => (f32::NAN, f32::NAN),
            };
            (id, shift)
        }).collect();
        if !ALIGN_EDGES.contains(&edge) {
            return Err(format!("unknown alignment {edge}"));
        }
        let parents: HashMap<String, Option<String>> = self.nodes.iter()
            .map(|node| (node.id.clone(), node.parent_id.clone()))
            .collect();
        for node in &mut self.nodes {
            let mut current = Some(node.id.clone());
            let mut visited = HashSet::new();
            let mut shift = None;
            while let Some(id) = current {
                if let Some(found) = shifts.get(&id) { shift = Some(*found); break; }
                if !visited.insert(id.clone()) { break; }
                current = parents.get(&id).and_then(|parent| parent.clone());
            }
            if let Some((dx, dy)) = shift {
                node.x += dx;
                node.y += dy;
            }
        }
        Ok(())
    }

    pub fn reorder(&mut self, root: &str, forward: bool) -> Result<bool, String> {
        let index = self.nodes.iter().position(|node| node.id == root)
            .ok_or_else(|| format!("missing node {root}"))?;
        self.refuse_locked(&HashSet::from([root.to_owned()]), false)?;
        let parent = self.nodes[index].parent_id.clone();
        let siblings: Vec<String> = self.nodes.iter()
            .filter(|node| node.parent_id == parent)
            .map(|node| node.id.clone())
            .collect();
        let position = siblings.iter().position(|id| id == root).expect("root is its own sibling");
        let target = if forward { position + 1 } else { position.wrapping_sub(1) };
        if target >= siblings.len() { return Ok(false); }
        let other = siblings[target].clone();
        let first = self.subtree_ids(&HashSet::from([root.to_owned()]));
        let second = self.subtree_ids(&HashSet::from([other]));
        let mut first_block = Vec::new();
        let mut second_block = Vec::new();
        let mut rest = Vec::with_capacity(self.nodes.len());
        let mut insert_at = None;
        for node in self.nodes.drain(..) {
            if first.contains(&node.id) {
                insert_at.get_or_insert(rest.len());
                first_block.push(node);
            } else if second.contains(&node.id) {
                insert_at.get_or_insert(rest.len());
                second_block.push(node);
            } else {
                rest.push(node);
            }
        }
        let insert_at = insert_at.unwrap_or(rest.len());
        let (before, after) = rest.split_at(insert_at);
        let mut nodes = Vec::with_capacity(before.len() + first_block.len() + second_block.len() + after.len());
        nodes.extend_from_slice(before);
        if forward {
            nodes.extend(second_block);
            nodes.extend(first_block);
        } else {
            nodes.extend(first_block);
            nodes.extend(second_block);
        }
        nodes.extend_from_slice(after);
        self.nodes = nodes;
        Ok(true)
    }

    /// Ids of visible nodes whose painted box intersects the given rect.
    pub fn nodes_in_rect(&self, x0: f32, y0: f32, x1: f32, y1: f32) -> Vec<String> {
        let (left, right) = (x0.min(x1), x0.max(x1));
        let (top, bottom) = (y0.min(y1), y0.max(y1));
        let mut eligible = self.hit_eligibility(None);
        self.nodes.iter().filter(|node| {
            node.opacity > 0.0 && node.intersects_rect(left, top, right, bottom) && eligible(node)
        }).map(|node| node.id.clone()).collect()
    }

    /// Snap a pending move to nearby node edges and centers. Returns the
    /// adjusted delta plus the guide lines that produced it.
    pub fn snap_move(&self, moving: &HashSet<String>, dx: f32, dy: f32, threshold: f32) -> Snap {
        let roots: HashSet<String> = self.selection_roots(moving).into_iter()
            .filter(|id| self.nodes.iter().any(|node| &node.id == id))
            .collect();
        if roots.is_empty() { return Snap::default(); }
        let subtree = self.subtree_ids(&roots);
        let bounds: Vec<&Node> = self.nodes.iter().filter(|node| roots.contains(&node.id)).collect();
        // Snap the painted box: a rotated layer's stored rect is not what the
        // user sees or aims at.
        let boxes: Vec<(f32, f32, f32, f32)> = bounds.iter().map(|node| node.visual_box()).collect();
        let left = boxes.iter().map(|b| b.0).fold(f32::INFINITY, f32::min);
        let top = boxes.iter().map(|b| b.1).fold(f32::INFINITY, f32::min);
        let right = boxes.iter().map(|b| b.0 + b.2).fold(f32::NEG_INFINITY, f32::max);
        let bottom = boxes.iter().map(|b| b.1 + b.3).fold(f32::NEG_INFINITY, f32::max);
        let mut targets_x = vec![0.0, self.width / 2.0, self.width];
        let mut targets_y = vec![0.0, self.height / 2.0, self.height];
        // Spans along each axis, used for equal-spacing detection.
        let mut spans_x: Vec<(f32, f32)> = vec![(0.0, self.width)];
        let mut spans_y: Vec<(f32, f32)> = vec![(0.0, self.height)];
        for node in &self.nodes {
            if !node.visible || node.opacity <= 0.0 || subtree.contains(&node.id) { continue; }
            let (x, y, width, height) = node.visual_box();
            targets_x.extend([x, x + width / 2.0, x + width]);
            targets_y.extend([y, y + height / 2.0, y + height]);
            spans_x.push((x, x + width));
            spans_y.push((y, y + height));
        }
        // (distance, adjustment, snapped target line)
        let best_edge = |edges: [f32; 3], targets: &[f32]| -> Option<(f32, f32, f32)> {
            let mut best: Option<(f32, f32, f32)> = None;
            for edge in edges {
                for target in targets {
                    let diff = target - edge;
                    if diff.abs() <= threshold && best.is_none_or(|(distance, _, _)| diff.abs() < distance) {
                        best = Some((diff.abs(), diff, *target));
                    }
                }
            }
            best
        };
        // Equal gaps between the nearest neighbours on both sides.
        let best_spacing = |edges: [f32; 3], delta: f32, spans: &[(f32, f32)]| -> Option<(f32, f32, f32, f32)> {
            let (start, end) = (edges[0] + delta, edges[2] + delta);
            let left_neighbour = spans.iter().filter(|(_, span_end)| *span_end <= start + threshold)
                .max_by(|a, b| a.1.total_cmp(&b.1))?;
            let right_neighbour = spans.iter().filter(|(span_start, _)| *span_start >= end - threshold)
                .min_by(|a, b| a.0.total_cmp(&b.0))?;
            let gap = ((right_neighbour.0 - left_neighbour.1) - (end - start)) / 2.0;
            if gap < 0.0 { return None; }
            let adjust = left_neighbour.1 + gap - start;
            if adjust.abs() > threshold { return None; }
            Some((adjust, gap, left_neighbour.1, right_neighbour.0))
        };

        let mut guides = Vec::new();
        let mut spacings = Vec::new();
        let edge_x = best_edge([left + dx, (left + right) / 2.0 + dx, right + dx], &targets_x);
        let space_x = best_spacing([left, (left + right) / 2.0, right], dx, &spans_x);
        let mut snap_dx = dx;
        match (space_x, edge_x) {
            (Some((adjust, gap, from, to)), best) if best.is_none_or(|(distance, _, _)| adjust.abs() <= distance) => {
                snap_dx = dx + adjust;
                spacings.push(SpacingGuide { horizontal: true, start: from, end: (from + gap), gap });
                spacings.push(SpacingGuide { horizontal: true, start: (to - gap), end: to, gap });
            }
            (_, Some((_, adjust, target))) => {
                snap_dx = dx + adjust;
                guides.push(SnapGuide { vertical: true, position: target });
            }
            _ => {}
        }
        let edge_y = best_edge([top + dy, (top + bottom) / 2.0 + dy, bottom + dy], &targets_y);
        let space_y = best_spacing([top, (top + bottom) / 2.0, bottom], dy, &spans_y);
        let mut snap_dy = dy;
        match (space_y, edge_y) {
            (Some((adjust, gap, from, to)), best) if best.is_none_or(|(distance, _, _)| adjust.abs() <= distance) => {
                snap_dy = dy + adjust;
                spacings.push(SpacingGuide { horizontal: false, start: from, end: (from + gap), gap });
                spacings.push(SpacingGuide { horizontal: false, start: (to - gap), end: to, gap });
            }
            (_, Some((_, adjust, target))) => {
                snap_dy = dy + adjust;
                guides.push(SnapGuide { vertical: false, position: target });
            }
            _ => {}
        }
        Snap { dx: snap_dx, dy: snap_dy, guides, spacings }
    }

    /// Like [`Document::snap_move`], but fills an axis that no edge or spacing
    /// snap claimed with the page grid. Both box edges and the centre are
    /// candidates (as in the web editor's rectangular grid snapping); the
    /// nearest grid line within `threshold` wins. A non-positive or
    /// non-finite `grid` disables the fallback.
    pub fn snap_move_to_grid(&self, moving: &HashSet<String>, dx: f32, dy: f32, threshold: f32, grid: f32) -> Snap {
        let mut snap = self.snap_move(moving, dx, dy, threshold);
        if !(grid.is_finite() && grid > 0.0) { return snap; }
        let roots: HashSet<String> = self.selection_roots(moving).into_iter()
            .filter(|id| self.nodes.iter().any(|node| &node.id == id))
            .collect();
        if roots.is_empty() { return snap; }
        let bounds: Vec<&Node> = self.nodes.iter().filter(|node| roots.contains(&node.id)).collect();
        let boxes: Vec<(f32, f32, f32, f32)> = bounds.iter().map(|node| node.visual_box()).collect();
        let left = boxes.iter().map(|b| b.0).fold(f32::INFINITY, f32::min);
        let top = boxes.iter().map(|b| b.1).fold(f32::INFINITY, f32::min);
        let right = boxes.iter().map(|b| b.0 + b.2).fold(f32::NEG_INFINITY, f32::max);
        let bottom = boxes.iter().map(|b| b.1 + b.3).fold(f32::NEG_INFINITY, f32::max);
        let grid_adjust = |edges: [f32; 3]| -> Option<f32> {
            let mut best: Option<(f32, f32)> = None;
            for edge in edges {
                let near = (edge / grid).round() * grid;
                let distance = (near - edge).abs();
                if distance <= threshold && best.is_none_or(|(best_distance, _)| distance < best_distance) {
                    best = Some((distance, near - edge));
                }
            }
            best.map(|(_, adjust)| adjust)
        };
        let x_claimed = snap.guides.iter().any(|guide| guide.vertical)
            || snap.spacings.iter().any(|spacing| spacing.horizontal);
        if !x_claimed {
            if let Some(adjust) = grid_adjust([left + dx, (left + right) / 2.0 + dx, right + dx]) {
                snap.dx += adjust;
            }
        }
        let y_claimed = snap.guides.iter().any(|guide| !guide.vertical)
            || snap.spacings.iter().any(|spacing| !spacing.horizontal);
        if !y_claimed {
            if let Some(adjust) = grid_adjust([top + dy, (top + bottom) / 2.0 + dy, bottom + dy]) {
                snap.dy += adjust;
            }
        }
        snap
    }

    /// Equalize the gaps between selected roots along one axis. The first and
    /// last keep their positions, middle nodes are redistributed.
    pub fn distribute_nodes(&mut self, ids: &HashSet<String>, horizontal: bool) -> Result<(), String> {
        let roots = self.selection_roots(ids);
        let mut bounds: Vec<(String, f32, f32, f32, f32)> = self.nodes.iter()
            .filter(|node| roots.contains(&node.id))
            .map(|node| { let (x, y, width, height) = node.visual_box(); (node.id.clone(), x, y, width, height) })
            .collect();
        if bounds.len() < 3 { return Ok(()); }
        bounds.sort_by(|a, b| if horizontal { a.1.total_cmp(&b.1) } else { a.2.total_cmp(&b.2) });
        let (first, last) = (bounds.first().unwrap(), bounds.last().unwrap());
        let span = if horizontal { (last.1 + last.3) - first.1 } else { (last.2 + last.4) - first.2 };
        let total: f32 = bounds.iter().map(|node| if horizontal { node.3 } else { node.4 }).sum();
        let gap = (span - total) / (bounds.len() as f32 - 1.0);
        let mut cursor = if horizontal { first.1 } else { first.2 };
        for (id, x, y, width, height) in bounds {
            let (dx, dy) = if horizontal { (cursor - x, 0.0) } else { (0.0, cursor - y) };
            let _ = self.move_nodes(&HashSet::from([id]), dx, dy);
            cursor += (if horizontal { width } else { height }) + gap;
        }
        Ok(())
    }

    /// Wrap several selected roots in a plain group. Returns the group id.
    /// The group is inserted before its children so the flat list stays
    /// parent-first, and it never clips: children keep painting normally.
    pub fn group(&mut self, ids: &HashSet<String>) -> Result<Option<String>, String> {
        let roots = self.selection_roots(ids);
        if roots.len() < 2 { return Ok(None); }
        let mut first_index = usize::MAX;
        let mut left = f32::INFINITY;
        let mut top = f32::INFINITY;
        let mut right = f32::NEG_INFINITY;
        let mut bottom = f32::NEG_INFINITY;
        let mut common_parent: Option<Option<String>> = None;
        for (index, node) in self.nodes.iter().enumerate() {
            if !roots.contains(&node.id) { continue; }
            first_index = first_index.min(index);
            left = left.min(node.x);
            top = top.min(node.y);
            right = right.max(node.x + node.width);
            bottom = bottom.max(node.y + node.height);
            let parent = node.parent_id.clone();
            common_parent = match common_parent {
                None => Some(parent),
                Some(current) if current == parent => Some(current),
                _ => Some(None),
            };
        }
        let mut group = Node::frame(left, top, right - left, bottom - top);
        group.kind = "group".into();
        group.is_frame = false;
        group.fill = None;
        group.parent_id = common_parent.flatten();
        group.extra.remove("clipContent");
        let id = group.id.clone();
        self.nodes.insert(first_index, group);
        for node in &mut self.nodes {
            if roots.contains(&node.id) { node.parent_id = Some(id.clone()); }
        }
        Ok(Some(id))
    }

    /// Dissolve a plain group, returning its former children to its parent.
    pub fn ungroup(&mut self, root: &str) -> Result<Vec<String>, String> {
        let index = self.nodes.iter().position(|node| node.id == root)
            .ok_or_else(|| format!("missing node {root}"))?;
        let (kind, is_frame, parent) = {
            let node = &self.nodes[index];
            (node.kind.clone(), node.is_frame, node.parent_id.clone())
        };
        if kind != "group" || is_frame {
            return Err("only plain groups can be ungrouped".into());
        }
        let mut children = Vec::new();
        for node in &mut self.nodes {
            if node.parent_id.as_deref() == Some(root) {
                node.parent_id = parent.clone();
                children.push(node.id.clone());
            }
        }
        self.nodes.remove(index);
        Ok(children)
    }

    /// True for a mask helper or anything inside one: neither is painted.
    pub fn is_mask_related(&self, node: &Node) -> bool {
        if node.is_mask() {
            return true;
        }
        let mut parent = node.parent_id.as_deref();
        let mut visited = HashSet::new();
        while let Some(id) = parent {
            if !visited.insert(id) { break; }
            let Some(candidate) = self.nodes.iter().find(|candidate| candidate.id == id) else { break };
            if candidate.is_mask() { return true; }
            parent = candidate.parent_id.as_deref();
        }
        false
    }

    pub fn hit_test(&self, x: f32, y: f32) -> Option<&Node> {
        let mut eligible = self.hit_eligibility(Some((x, y)));
        self.nodes.iter().rev().find(|node| {
            node.kind != "group" && node.contains(x, y) && eligible(node)
        }).or_else(|| self.nodes.iter().rev().find(|node| {
            node.is_frame && node.contains(x, y) && eligible(node)
        }))
    }

    /// Every pickable layer under the point, topmost first. Leaves come before
    /// frames, matching `hit_test`: a frame is the empty-space target, not a
    /// sibling of its children. The first entry is always what `hit_test`
    /// returns.
    pub fn hit_stack(&self, x: f32, y: f32) -> Vec<String> {
        let mut eligible = self.hit_eligibility(Some((x, y)));
        let mut pickable = |node: &Node| node.contains(x, y) && eligible(node);
        let mut stack: Vec<String> = self.nodes.iter().rev()
            .filter(|node| node.kind != "group" && pickable(node))
            .map(|node| node.id.clone())
            .collect();
        stack.extend(self.nodes.iter().rev()
            .filter(|node| node.is_frame && pickable(node))
            .map(|node| node.id.clone()));
        stack
    }

    /// True when the node or any ancestor is locked: a folder's lock reaches
    /// its children, exactly like the web editor's `isLockedByGroup`.
    pub fn is_locked(&self, node: &Node) -> bool {
        if node.locked() { return true; }
        let mut parent = node.parent_id.as_deref();
        let mut visited = HashSet::new();
        while let Some(id) = parent {
            if !visited.insert(id) { break; }
            let Some(candidate) = self.nodes.iter().find(|candidate| candidate.id == id) else { break };
            if candidate.locked() { return true; }
            parent = candidate.parent_id.as_deref();
        }
        false
    }

    fn refuse_locked(&self, ids: &HashSet<String>, geometry: bool) -> Result<(), String> {
        for node in &self.nodes {
            if !ids.contains(&node.id) { continue; }
            if self.is_locked(node) {
                return Err(format!("{} is locked", node.id));
            }
            if geometry && node.lock_position() {
                return Err(format!("{} is position locked", node.id));
            }
        }
        Ok(())
    }

    /// Run only after geometry matches. Marquee selection inherits locks only,
    /// while point picks also respect masks, ancestor visibility, frame clips
    /// and the base a layer is clipped into.
    fn hit_eligibility(&self, point: Option<(f32, f32)>) -> impl FnMut(&Node) -> bool + '_ {
        // Avoid indexing the document for misses and sparse picks. When many
        // overlapping children qualify, bound the number of linear parent scans.
        // The index borrows this query's nodes and cannot survive an edit.
        let mut scans = 0;
        let mut index = None;
        move |node| {
            #[cfg(test)]
            hit_tests::candidate();
            if node.locked() || (point.is_some() && node.is_mask()) { return false; }
            match point {
                Some((x, y)) => self.covers_at(node, x, y, &mut HashSet::new(), &mut scans, &mut index),
                None => {
                    let mut visited = HashSet::new();
                    let mut parent = node.parent_id.as_deref();
                    while let Some(id) = parent {
                        // Missing and cyclic ancestry fails point visibility,
                        // but ends the lock walk for a marquee, matching is_locked.
                        if !visited.insert(id) { return true; }
                        let Some(ancestor) = self.ancestor(id, &mut scans, &mut index) else {
                            return true;
                        };
                        if ancestor.locked() { return false; }
                        parent = ancestor.parent_id.as_deref();
                    }
                    true
                }
            }
        }
    }

    /// Look one ancestor up. Small queries stay linear; a busy query builds a
    /// first-match index once, so duplicate ids keep their original result.
    fn ancestor<'a>(&'a self, id: &str, scans: &mut usize,
                    index: &mut Option<HashMap<&'a str, &'a Node>>) -> Option<&'a Node> {
        if *scans < 16 {
            *scans += 1;
            return self.nodes.iter().find(|node| node.id == id);
        }
        index.get_or_insert_with(|| {
            self.nodes.iter().rev().map(|node| (node.id.as_str(), node)).collect::<HashMap<_, _>>()
        }).get(id).copied()
    }

    /// Whether `node` paints at the point for the purpose of clipping coverage:
    /// its own box holds it, its clipping ancestors and frames do, and the base
    /// it is clipped into covers the point too. Recursion follows `clipTo`, the
    /// way nested clipping masks do.
    fn covers_at<'a>(&'a self, node: &Node, x: f32, y: f32, seen: &mut HashSet<String>,
                     scans: &mut usize, index: &mut Option<HashMap<&'a str, &'a Node>>) -> bool {
        if !node.visible || node.opacity <= 0.0 { return false; }
        if !node.contains(x, y) { return false; }
        // Only recursive clipTo bases need shape coverage. Direct picks keep
        // the editor's usual bounding-box selection.
        if !seen.is_empty() && node.kind == "rect" && node.extra.contains_key("cornerRadius")
            && !node.inside_rect_mask(x, y) { return false; }
        if !seen.is_empty() && node.kind == "ellipse" {
            if node.width <= 0.0 || node.height <= 0.0 { return false; }
            let (px, py) = node.to_local(x, y);
            let dx = 2.0 * (px - node.x) / node.width - 1.0;
            let dy = 2.0 * (py - node.y) / node.height - 1.0;
            if dx * dx + dy * dy > 1.0 { return false; }
        }
        if !seen.is_empty() && node.kind == "path" {
            let (px, py) = node.to_local(x, y);
            let polygons = node_polygons(node);
            let inside = if node.extra.get("fillRule").and_then(Value::as_str) == Some("evenodd") {
                crate::boolean::point_in_polygons((px, py), &polygons)
            } else {
                crate::boolean::point_in_polygons_nonzero((px, py), &polygons)
            };
            if !inside { return false; }
        }
        if !seen.insert(node.id.clone()) { return false; }
        // Each mask can share ancestors with the clipped layer. Only clipTo
        // visits carry over between calls.
        let mut ancestors = HashSet::new();
        let mut parent_id = node.parent_id.as_deref();
        while let Some(id) = parent_id {
            if !ancestors.insert(id) { return false; }
            let Some(parent) = self.ancestor(id, scans, index) else { return false; };
            if parent.locked() || parent.is_mask() { return false; }
            if !parent.visible || parent.opacity <= 0.0 { return false; }
            let clips = parent.is_frame
                && parent.extra.get("clipContent").and_then(Value::as_bool) != Some(false);
            if clips && !parent.contains(x, y) { return false; }
            parent_id = parent.parent_id.as_deref();
        }
        match node.clip_to() {
            Some(container) => self.ancestor(container, scans, index)
                .is_some_and(|base| self.covers_at(base, x, y, seen, scans, index)),
            None => true,
        }
    }
}

/// One alignment guide produced by a snap, in document coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SnapGuide {
    pub vertical: bool,
    pub position: f32,
}

#[derive(Clone, Debug, Default)]
pub struct Snap {
    pub dx: f32,
    pub dy: f32,
    pub guides: Vec<SnapGuide>,
    pub spacings: Vec<SpacingGuide>,
}

/// An equal-gap hint: a bar from `start` to `end` on one axis with the gap size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SpacingGuide {
    /// True for a horizontal bar (measuring a horizontal gap).
    pub horizontal: bool,
    pub start: f32,
    pub end: f32,
    pub gap: f32,
}

/// One Alt measurement readout between two boxes, in document coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeasureGuide {
    /// True when the gap is measured along x (a horizontal line).
    pub horizontal: bool,
    /// Start and end of the measured gap along its axis.
    pub from: f32,
    pub to: f32,
    /// Position on the other axis where the line is drawn.
    pub cross: f32,
    pub gap: f32,
}

/// Gaps between an inner box and the box that contains it.
fn measure_inside(inner: (f32, f32, f32, f32), outer: (f32, f32, f32, f32)) -> Vec<MeasureGuide> {
    let (ix, iy, iw, ih) = inner;
    let (ox, oy, ow, oh) = outer;
    let (mid_x, mid_y) = (ix + iw / 2.0, iy + ih / 2.0);
    let mut guides = Vec::new();
    let top = iy - oy;
    if top > 0.5 { guides.push(MeasureGuide { horizontal: false, from: oy, to: iy, cross: mid_x, gap: top }); }
    let bottom = oy + oh - (iy + ih);
    if bottom > 0.5 { guides.push(MeasureGuide { horizontal: false, from: iy + ih, to: oy + oh, cross: mid_x, gap: bottom }); }
    let left = ix - ox;
    if left > 0.5 { guides.push(MeasureGuide { horizontal: true, from: ox, to: ix, cross: mid_y, gap: left }); }
    let right = ox + ow - (ix + iw);
    if right > 0.5 { guides.push(MeasureGuide { horizontal: true, from: ix + iw, to: ox + ow, cross: mid_y, gap: right }); }
    guides
}

/// Figma-style distance readouts between two boxes `(x, y, width, height)`.
/// Containment is measured edge by edge; separate boxes measure the gap on
/// each axis where they do not overlap.
pub fn measure_gaps(a: (f32, f32, f32, f32), b: (f32, f32, f32, f32)) -> Vec<MeasureGuide> {
    let (ax, ay, aw, ah) = a;
    let (bx, by, bw, bh) = b;
    if aw <= 0.0 || ah <= 0.0 || bw <= 0.0 || bh <= 0.0 { return Vec::new(); }
    let (ar, ab, br, bb) = (ax + aw, ay + ah, bx + bw, by + bh);
    if ax >= bx - 1.0 && ay >= by - 1.0 && ar <= br + 1.0 && ab <= bb + 1.0 {
        return measure_inside(a, b);
    }
    if bx >= ax - 1.0 && by >= ay - 1.0 && br <= ar + 1.0 && bb <= ab + 1.0 {
        return measure_inside(b, a);
    }
    let mut guides = Vec::new();
    let overlap_y = (ay.max(by), ab.min(bb));
    let cross_y = if overlap_y.0 <= overlap_y.1 { (overlap_y.0 + overlap_y.1) / 2.0 } else { (ay + by) / 2.0 };
    if ar < bx {
        guides.push(MeasureGuide { horizontal: true, from: ar, to: bx, cross: cross_y, gap: bx - ar });
    } else if br < ax {
        guides.push(MeasureGuide { horizontal: true, from: br, to: ax, cross: cross_y, gap: ax - br });
    }
    let overlap_x = (ax.max(bx), ar.min(br));
    let cross_x = if overlap_x.0 <= overlap_x.1 { (overlap_x.0 + overlap_x.1) / 2.0 } else { (ax + bx) / 2.0 };
    if ab < by {
        guides.push(MeasureGuide { horizontal: false, from: ab, to: by, cross: cross_x, gap: by - ab });
    } else if bb < ay {
        guides.push(MeasureGuide { horizontal: false, from: bb, to: ay, cross: cross_x, gap: ay - bb });
    }
    guides
}

/// An in-memory clipboard of copied nodes, keeping the flat order intact.
#[derive(Clone, Debug, Default)]
pub struct Clipboard {
    nodes: Vec<Node>,
    roots: Vec<String>,
}

impl Clipboard {
    pub fn copy_from(&mut self, document: &Document, ids: &HashSet<String>) {
        let roots = document.selection_roots(ids);
        let subtree = document.subtree_ids(&roots);
        self.nodes = document.nodes.iter().filter(|node| subtree.contains(&node.id)).cloned().collect();
        self.roots = document.nodes.iter().filter(|node| roots.contains(&node.id)).map(|node| node.id.clone()).collect();
    }

    pub fn is_empty(&self) -> bool { self.nodes.is_empty() }

    /// Insert the copied nodes with fresh ids and return the new root ids.
    pub fn paste_into(&self, document: &mut Document, dx: f32, dy: f32) -> HashSet<String> {
        if self.nodes.is_empty() { return HashSet::new(); }
        let existing: HashSet<&str> = document.nodes.iter().map(|node| node.id.as_str()).collect();
        let mut mapping: HashMap<String, String> = HashMap::new();
        let mut pasted = Vec::with_capacity(self.nodes.len());
        for node in &self.nodes {
            let mut clone = node.clone();
            clone.id = new_id(&node.kind);
            mapping.insert(node.id.clone(), clone.id.clone());
            pasted.push(clone);
        }
        for node in &mut pasted {
            node.parent_id = node.parent_id.clone().and_then(|parent| {
                if let Some(mapped) = mapping.get(&parent) { Some(mapped.clone()) }
                else if existing.contains(parent.as_str()) { Some(parent) }
                else { None }
            });
            node.x += dx;
            node.y += dy;
        }
        let roots = self.roots.iter().filter_map(|id| mapping.get(id).cloned()).collect();
        document.nodes.extend(pasted);
        roots
    }
}

/// Undo entries kept; older snapshots are dropped to bound memory.
pub const HISTORY_LIMIT: usize = 200;

struct HistoryEntry {
    document: Document,
    // Move transactions own their selection on both sides of the edit. Other
    // edits retain the existing behavior of pruning deleted IDs only.
    selection: Option<(Vec<String>, Vec<String>)>,
}

pub struct History {
    document: Document,
    undo: Vec<HistoryEntry>,
    redo: Vec<HistoryEntry>,
}

impl History {
    pub fn new(mut document: Document) -> Self {
        document.touch();
        Self { document, undo: Vec::new(), redo: Vec::new() }
    }

    pub fn document(&self) -> &Document { &self.document }
    pub fn document_mut(&mut self) -> &mut Document {
        self.document.touch();
        &mut self.document
    }

    pub fn commit(&mut self, edit: impl FnOnce(&mut Document) -> Result<(), String>) -> Result<(), String> {
        let previous = self.document.clone();
        edit(&mut self.document)?;
        self.commit_snapshot(previous);
        Ok(())
    }

    /// Check the full effect of reflow before changing either history stack.
    pub fn commit_verified(&mut self, mut candidate: Document, verify: impl FnOnce(&Document, &Document) -> Result<(), String>) -> Result<(), String> {
        candidate.reflow();
        verify(&self.document, &candidate)?;
        let previous = std::mem::replace(&mut self.document, candidate);
        self.record(HistoryEntry { document: previous, selection: None });
        Ok(())
    }

    pub fn commit_snapshot(&mut self, previous: Document) {
        self.record(HistoryEntry { document: previous, selection: None });
    }

    pub fn commit_move(&mut self, previous: Document, source: Vec<String>, result: &[String]) {
        self.record(HistoryEntry { document: previous, selection: Some((source, result.to_vec())) });
    }

    fn record(&mut self, entry: HistoryEntry) {
        self.document.reflow();
        self.document.touch();
        self.undo.push(entry);
        if self.undo.len() > HISTORY_LIMIT {
            self.undo.remove(0);
        }
        self.redo.clear();
    }

    fn step(&mut self, redo: bool, selected: Option<&mut Vec<String>>) -> bool {
        let (from, to) = if redo { (&mut self.redo, &mut self.undo) } else { (&mut self.undo, &mut self.redo) };
        let Some(mut entry) = from.pop() else { return false };
        std::mem::swap(&mut self.document, &mut entry.document);
        self.document.touch();
        if let Some(ids) = selected {
            if let Some((before, after)) = &entry.selection {
                ids.clone_from(if redo { after } else { before });
            } else {
                let existing: HashSet<_> = self.document.nodes.iter().map(|node| &node.id).collect();
                ids.retain(|id| existing.contains(id));
            }
        }
        to.push(entry);
        true
    }

    pub fn undo_selected(&mut self, selected: &mut Vec<String>) -> bool { self.step(false, Some(selected)) }
    pub fn redo_selected(&mut self, selected: &mut Vec<String>) -> bool { self.step(true, Some(selected)) }
    pub fn undo(&mut self) -> bool { self.step(false, None) }
    pub fn redo(&mut self) -> bool { self.step(true, None) }

    /// Whether a committed edit exists (a live preview records nothing).
    pub fn can_undo(&self) -> bool { !self.undo.is_empty() }
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4().simple())
}

/// One flow child while a frame is being laid out.
struct LayoutChild {
    id: String,
    width: f32,
    height: f32,
    original_width: f32,
    original_height: f32,
    /// Stored box origin, kept so placement can cancel a rotated child's AABB
    /// overhang (the stored x/y is the unrotated box, not its visual top-left).
    origin_x: f32,
    origin_y: f32,
    /// Rotation about the box centre, in degrees.
    rotation: f32,
    layout_width: Option<String>,
    layout_height: Option<String>,
    auto_layout: bool,
    pinned_main: bool,
    pinned_cross: bool,
    target_x: f32,
    target_y: f32,
}

impl LayoutChild {
    /// The box auto layout reserves for this child: a rotated child occupies
    /// its axis-aligned visual bounds, like the web reflow's `layoutBox`.
    fn visual_size(&self) -> (f32, f32) {
        let (width, height) = (self.width.max(0.0), self.height.max(0.0));
        if self.rotation == 0.0 { return (width, height); }
        let (sin, cos) = self.rotation.to_radians().sin_cos();
        ((width * cos).abs() + (height * sin).abs(),
            (width * sin).abs() + (height * cos).abs())
    }

    /// Top-left of that visual box, relative to the stored box centre.
    fn visual_origin(&self) -> (f32, f32) {
        let (width, height) = self.visual_size();
        (self.origin_x + (self.width - width) / 2.0,
            self.origin_y + (self.height - height) / 2.0)
    }

    fn extent(&self, horizontal: bool) -> f32 {
        let (width, height) = self.visual_size();
        if horizontal { width } else { height }
    }

    fn cross_extent(&self, horizontal: bool) -> f32 {
        let (width, height) = self.visual_size();
        if horizontal { height } else { width }
    }

    fn main_mode(&self, horizontal: bool) -> Option<&str> {
        if horizontal { self.layout_width.as_deref() } else { self.layout_height.as_deref() }
    }

    fn cross_mode(&self, horizontal: bool) -> Option<&str> {
        if horizontal { self.layout_height.as_deref() } else { self.layout_width.as_deref() }
    }

    fn set_main(&mut self, horizontal: bool, value: f32) {
        if horizontal { self.width = value } else { self.height = value }
    }

    fn set_cross(&mut self, horizontal: bool, value: f32) {
        if horizontal { self.height = value } else { self.width = value }
    }
}

trait LayoutMap {
    fn number(&self, key: &str) -> f32;
    fn mode(&self, key: &str) -> &str;
    fn mode_or<'a>(&'a self, key: &str, fallback: &'a str) -> &'a str;
    fn direction<'a>(&'a self, _layout: &'a Map<String, Value>) -> &'a str;
    fn padding(&self) -> (f32, f32, f32, f32);
}

impl LayoutMap for Map<String, Value> {
    fn number(&self, key: &str) -> f32 {
        self.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32
    }

    fn mode(&self, key: &str) -> &str {
        self.get(key).and_then(Value::as_str).unwrap_or("fixed")
    }

    fn mode_or<'a>(&'a self, key: &str, fallback: &'a str) -> &'a str {
        self.get(key).and_then(Value::as_str).unwrap_or(fallback)
    }

    fn direction<'a>(&'a self, layout: &'a Map<String, Value>) -> &'a str {
        layout.get("direction").and_then(Value::as_str).unwrap_or("horizontal")
    }

    fn padding(&self) -> (f32, f32, f32, f32) {
        let pad = |key: &str| self.get("padding").and_then(|value| value.get(key))
            .and_then(Value::as_f64).unwrap_or(0.0) as f32;
        (pad("top"), pad("right"), pad("bottom"), pad("left"))
    }
}

fn clamp_axis(value: f32, min: Option<&Value>, max: Option<&Value>) -> f32 {
    let mut size = value.max(0.0);
    if let Some(max) = max.and_then(Value::as_f64) { size = size.min(max as f32); }
    if let Some(min) = min.and_then(Value::as_f64) { size = size.max(min as f32); }
    size
}

fn clamp_limits(value: f32, min: Option<f32>, max: Option<f32>) -> f32 {
    let mut size = value.max(0.0);
    if let Some(max) = max { size = size.min(max); }
    if let Some(min) = min { size = size.max(min); }
    size
}

fn distribution(mode: &str, free: f32, count: usize) -> (f32, f32) {
    let free = free.max(0.0);
    let count = count as f32;
    match mode {
        "center" => (free / 2.0, 0.0),
        "end" => (free, 0.0),
        "space-between" if count > 1.0 => (0.0, free / (count - 1.0)),
        "space-around" if count > 0.0 => (free / (2.0 * count), free / count),
        "space-evenly" if count > 0.0 => (free / (count + 1.0), free / (count + 1.0)),
        _ => (0.0, 0.0),
    }
}

fn layout_lines(children: &[LayoutChild], horizontal: bool, inner_main: f32, gap: f32, wrap: bool) -> Vec<Vec<usize>> {
    if children.is_empty() { return Vec::new(); }
    if !wrap { return vec![(0..children.len()).collect()]; }
    let mut lines = Vec::new();
    let mut line: Vec<usize> = Vec::new();
    let mut used = 0.0;
    for (index, child) in children.iter().enumerate() {
        let size = child.extent(horizontal);
        let addition = if line.is_empty() { size } else { gap + size };
        if !line.is_empty() && used + addition > inner_main + 1e-6 {
            lines.push(std::mem::take(&mut line));
            line.push(index);
            used = size;
        } else {
            line.push(index);
            used += addition;
        }
    }
    if !line.is_empty() { lines.push(line); }
    lines
}

fn line_crosses(children: &[LayoutChild], lines: &[Vec<usize>], horizontal: bool) -> Vec<f32> {
    lines.iter().map(|line| line.iter()
        .map(|&index| children[index].cross_extent(horizontal)).fold(0.0, f32::max)).collect()
}

/// Merge an override object into a node's fields in place.
fn apply_patch(node: &mut Node, patch: &Value) {
    let Some(patch) = patch.as_object() else { return };
    let Ok(mut value) = serde_json::to_value(&*node) else { return };
    let Some(target) = value.as_object_mut() else { return };
    for (key, entry) in patch {
        target.insert(key.clone(), entry.clone());
    }
    if let Ok(updated) = serde_json::from_value::<Node>(value) {
        *node = updated;
    }
}

/// Merge an instance override object into a source layer, keeping every
/// field the override does not mention.
fn apply_instance_override(node: &Node, override_value: Option<&Value>) -> Node {
    let Some(Value::Object(map)) = override_value else { return node.clone() };
    let Ok(mut value) = serde_json::to_value(node) else { return node.clone() };
    let Some(target) = value.as_object_mut() else { return node.clone() };
    for (key, entry) in map {
        target.insert(key.clone(), entry.clone());
    }
    serde_json::from_value(value).unwrap_or_else(|_| node.clone())
}

/// Scale and centering that maps a component page into an instance box.
fn instance_fit(instance: &Node, source_width: f32, source_height: f32) -> (f32, f32, f32, f32) {
    let source_width = source_width.max(1.0);
    let source_height = source_height.max(1.0);
    let scale_x = instance.width / source_width;
    let scale_y = instance.height / source_height;
    let fill = instance.extra.get("instance")
        .and_then(|instance| instance.get("layoutMode")).and_then(Value::as_str) == Some("fill");
    if fill {
        return (scale_x, scale_y, 0.0, 0.0);
    }
    let scale = scale_x.min(scale_y);
    (
        scale,
        scale,
        (instance.width - source_width * scale) / 2.0,
        (instance.height - source_height * scale) / 2.0,
    )
}

/// Parse "State=Hover, Size=Large" into ordered pairs. Duplicate or empty
/// keys/values make the name invalid, matching the canvas model.
pub fn parse_variant_name(name: &str) -> Option<Vec<(String, String)>> {
    let mut result: Vec<(String, String)> = Vec::new();
    for part in name.split(',') {
        let part = part.trim();
        let index = part.find('=')?;
        if index < 1 { return None; }
        let key = part[..index].trim();
        let value = part[index + 1..].trim();
        if key.is_empty() || value.is_empty() { return None; }
        if result.iter().any(|(existing, _)| existing == key) { return None; }
        result.push((key.to_owned(), value.to_owned()));
    }
    if result.is_empty() { return None; }
    Some(result)
}

const CURVE_STEPS: usize = 12;

fn cubic_point(p0: Point, p1: Point, p2: Point, p3: Point, t: f32) -> (f32, f32) {
    let u = 1.0 - t;
    (
        u * u * u * p0.0 + 3.0 * u * u * t * p1.0 + 3.0 * u * t * t * p2.0 + t * t * t * p3.0,
        u * u * u * p0.1 + 3.0 * u * u * t * p1.1 + 3.0 * u * t * t * p2.1 + t * t * t * p3.1,
    )
}

type Point = (f32, f32);

/// Flatten a node into closed polygons in document coordinates.
fn node_polygons(node: &Node) -> Vec<Vec<Point>> {
    if node.kind == "path" {
        if let Some(segments) = node.extra.get("svgPath").and_then(Value::as_array) {
            let polygons = flatten_svg_segments(segments);
            if !polygons.is_empty() { return polygons; }
        }
        if let Some(points) = node.extra.get("points").and_then(Value::as_array) {
            let polygons = flatten_pen_points(node, points);
            if !polygons.is_empty() { return polygons; }
        }
        // A path with no usable geometry paints nothing; its box is not a fill.
        return Vec::new();
    }
    if node.kind == "ellipse" {
        let (center_x, center_y) = (node.x + node.width / 2.0, node.y + node.height / 2.0);
        let (rx, ry) = (node.width / 2.0, node.height / 2.0);
        return vec![(0..64).map(|step| {
            let angle = step as f32 / 64.0 * std::f32::consts::TAU;
            (center_x + rx * angle.cos(), center_y + ry * angle.sin())
        }).collect()];
    }
    vec![vec![
        (node.x, node.y),
        (node.x + node.width, node.y),
        (node.x + node.width, node.y + node.height),
        (node.x, node.y + node.height),
    ]]
}

fn flatten_svg_segments(segments: &[Value]) -> Vec<Vec<Point>> {
    let value = |segment: &Value, index: usize| segment.get(index).and_then(Value::as_f64).unwrap_or(0.0) as f32;
    let mut polygons = Vec::new();
    let mut current: Vec<Point> = Vec::new();
    let mut cursor = (0.0f32, 0.0f32);
    for segment in segments {
        let Some(command) = segment.get(0).and_then(Value::as_str) else { continue };
        match command {
            "M" => {
                if current.len() >= 3 { polygons.push(std::mem::take(&mut current)); } else { current.clear(); }
                cursor = (value(segment, 1), value(segment, 2));
                current.push(cursor);
            }
            "L" => {
                cursor = (value(segment, 1), value(segment, 2));
                current.push(cursor);
            }
            "C" => {
                let first = (value(segment, 1), value(segment, 2));
                let second = (value(segment, 3), value(segment, 4));
                let target = (value(segment, 5), value(segment, 6));
                for step in 1..=CURVE_STEPS {
                    current.push(cubic_point(cursor, first, second, target, step as f32 / CURVE_STEPS as f32));
                }
                cursor = target;
            }
            "Z" => {
                if current.len() >= 3 { polygons.push(std::mem::take(&mut current)); } else { current.clear(); }
            }
            _ => {}
        }
    }
    if current.len() >= 3 { polygons.push(current); }
    polygons
}

fn flatten_pen_points(node: &Node, points: &[Value]) -> Vec<Vec<Point>> {
    let base_width = node.extra.get("baseWidth").and_then(Value::as_f64).unwrap_or(node.width as f64) as f32;
    let scale_x = if base_width > 0.0 { node.width / base_width } else { 1.0 };
    let mut polygons = Vec::new();
    let mut current: Vec<Point> = Vec::new();
    let mut previous_out: Option<(f32, f32)> = None;
    let mut previous: Option<Point> = None;
    for anchor in points {
        let Some(x) = anchor.get("x").and_then(Value::as_f64) else { continue };
        let Some(y) = anchor.get("y").and_then(Value::as_f64) else { continue };
        let (x, y) = (x as f32, y as f32);
        let target = (node.x + x * scale_x, node.y + y);
        let control = |name: &str, fallback: (f32, f32)| {
            anchor.get(name).and_then(Value::as_array).and_then(|offset| {
                Some((fallback.0 + offset.first()?.as_f64()? as f32,
                    fallback.1 + offset.get(1)?.as_f64()? as f32))
            }).unwrap_or(fallback)
        };
        match previous {
            None => current.push(target),
            Some(start) => {
                let outgoing = previous_out.unwrap_or((x, y));
                let incoming = control("in", (x, y));
                let first = (node.x + outgoing.0 * scale_x, node.y + outgoing.1);
                let second = (node.x + incoming.0 * scale_x, node.y + incoming.1);
                for step in 1..=CURVE_STEPS {
                    current.push(cubic_point(start, first, second, target, step as f32 / CURVE_STEPS as f32));
                }
            }
        }
        previous = Some(target);
        if anchor.get("close").and_then(Value::as_bool) == Some(true) {
            if current.len() >= 3 { polygons.push(std::mem::take(&mut current)); } else { current.clear(); }
            previous = None;
            previous_out = None;
            continue;
        }
        previous_out = Some(control("out", (x, y)));
    }
    if current.len() >= 3 { polygons.push(current); }
    polygons
}

/// One inline style run over a text node.
#[derive(Clone, Debug, PartialEq)]
pub struct TextRun {
    pub start: usize,
    pub end: usize,
    pub style: Map<String, Value>,
}

/// Split a line's byte range at run boundaries. Segments are contiguous and
/// carry the run style that covers their start (or None for the base style).
pub fn text_segments(runs: &[TextRun], line_start: usize, line_end: usize) -> Vec<(usize, usize, Option<Map<String, Value>>)> {
    if line_end <= line_start {
        return Vec::new();
    }
    let mut boundaries = vec![line_start, line_end];
    for run in runs {
        for edge in [run.start, run.end] {
            if edge > line_start && edge < line_end {
                boundaries.push(edge);
            }
        }
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    boundaries.windows(2).filter(|pair| pair[1] > pair[0]).map(|pair| {
        let style = runs.iter()
            .find(|run| pair[0] >= run.start && pair[0] < run.end)
            .map(|run| run.style.clone());
        (pair[0], pair[1], style)
    }).collect()
}

/// Where a dragged layer lands relative to its drop target.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DropPosition {
    Before,
    After,
    Into,
}

/// One anchor of an editable pen path, in node-local coordinates.
#[derive(Clone, Debug, PartialEq)]
pub struct PenAnchor {
    pub x: f32,
    pub y: f32,
    pub in_handle: (f32, f32),
    pub out_handle: (f32, f32),
    pub close: bool,
}

/// Store anchors back on the node and resize its box to contain them.
fn write_anchors(node: &mut Node, anchors: &[PenAnchor]) {
    let points: Vec<Value> = anchors.iter().map(|anchor| {
        let mut value = serde_json::Map::new();
        value.insert("x".into(), Value::from(anchor.x));
        value.insert("y".into(), Value::from(anchor.y));
        if anchor.in_handle != (0.0, 0.0) {
            value.insert("in".into(), serde_json::json!([anchor.in_handle.0, anchor.in_handle.1]));
        }
        if anchor.out_handle != (0.0, 0.0) {
            value.insert("out".into(), serde_json::json!([anchor.out_handle.0, anchor.out_handle.1]));
        }
        if anchor.close {
            value.insert("close".into(), Value::Bool(true));
        }
        Value::Object(value)
    }).collect();
    node.extra.insert("points".into(), Value::Array(points));
    let right = anchors.iter().map(|anchor| anchor.x + anchor.in_handle.0.abs().max(anchor.out_handle.0.abs()))
        .fold(0.0f32, f32::max);
    let bottom = anchors.iter().map(|anchor| anchor.y + anchor.in_handle.1.abs().max(anchor.out_handle.1.abs()))
        .fold(0.0f32, f32::max);
    node.width = right.max(1.0);
    node.height = bottom.max(1.0);
    node.extra.insert("baseWidth".into(), Value::from(node.width));
    node.extra.insert("baseHeight".into(), Value::from(node.height));
}

static NEXT_REVISION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn next_revision() -> u64 {
    NEXT_REVISION.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

/// One-entry cache invalidated by a document revision.
pub struct RevisionCache<T> {
    entry: std::cell::RefCell<Option<(u64, T)>>,
}

impl<T> Default for RevisionCache<T> {
    fn default() -> Self {
        Self { entry: std::cell::RefCell::new(None) }
    }
}

impl<T: Clone> RevisionCache<T> {
    /// The value cached for `revision`, rebuilt when the revision changed.
    pub fn get_or_insert(&self, revision: u64, build: impl FnOnce() -> T) -> T {
        let mut entry = self.entry.borrow_mut();
        if entry.as_ref().map(|(cached, _)| *cached) != Some(revision) {
            *entry = Some((revision, build()));
        }
        entry.as_ref().map(|(_, value)| value.clone()).expect("inserted above")
    }
}

#[cfg(test)]
mod hit_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moving_a_frame_moves_its_descendants_and_undo_restores_them() {
        let mut history = History::new(Document::new(800.0, 600.0));
        let frame = history.document_mut().add(Node::frame(20.0, 30.0, 200.0, 150.0));
        let child = history.document_mut().add_to(Node::rect(40.0, 50.0, 60.0, 40.0), &frame).unwrap();
        history.commit(|doc| doc.move_nodes(&HashSet::from([frame.clone()]), 15.0, -5.0)).unwrap();
        let positions = |document: &Document| document.nodes.iter()
            .map(|node| (node.id.clone(), node.x, node.y)).collect::<Vec<_>>();
        assert_eq!(positions(history.document())[0].1, 35.0);
        assert_eq!(positions(history.document())[1].1, 55.0);
        assert_eq!(positions(history.document())[1].2, 45.0);
        assert!(history.undo());
        assert_eq!(positions(history.document())[0].1, 20.0);
        assert_eq!(positions(history.document())[1].1, 40.0);
        assert!(history.redo());
        assert_eq!(positions(history.document())[1].1, 55.0);
        assert!(history.document.validate().is_ok());
        assert!(history.document.hit_test(56.0, 46.0).is_some());
        assert!(history.document.nodes.iter().any(|node| node.id == child));
    }

    #[test]
    fn resizing_a_frame_scales_its_children_and_text_size() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(100.0, 100.0, 200.0, 100.0));
        let mut text = Node::rect(150.0, 125.0, 50.0, 25.0);
        text.kind = "text".into();
        text.extra.insert("fontSize".into(), Value::from(20.0));
        let text = document.add_to(text, &frame).unwrap();
        document.resize_subtree(&frame, 50.0, 80.0, 400.0, 200.0).unwrap();
        let frame_node = document.nodes.iter().find(|node| node.id == frame).unwrap();
        assert_eq!((frame_node.x, frame_node.y, frame_node.width, frame_node.height), (50.0, 80.0, 400.0, 200.0));
        let text_node = document.nodes.iter().find(|node| node.id == text).unwrap();
        assert_eq!((text_node.x, text_node.y, text_node.width, text_node.height), (150.0, 130.0, 100.0, 50.0));
        assert_eq!(text_node.extra["fontSize"], 40.0);
    }

    #[test]
    fn moving_several_selected_roots_moves_shared_descendants_once() {
        let mut document = Document::new(800.0, 600.0);
        let outer = document.add(Node::frame(0.0, 0.0, 400.0, 400.0));
        let inner = document.add_to(Node::frame(50.0, 50.0, 100.0, 100.0), &outer).unwrap();
        let leaf = document.add_to(Node::rect(60.0, 60.0, 20.0, 20.0), &inner).unwrap();
        let sibling = document.add(Node::rect(500.0, 500.0, 50.0, 50.0));
        let roots = document.selection_roots(&HashSet::from([
            outer.clone(), inner.clone(), sibling.clone(),
        ]));
        assert_eq!(roots, HashSet::from([outer.clone(), sibling.clone()]));
        document.move_nodes(&roots, 10.0, 20.0).unwrap();
        let position = |document: &Document, id: &str| {
            let node = document.nodes.iter().find(|node| node.id == id).unwrap();
            (node.x, node.y)
        };
        assert_eq!(position(&document, &outer), (10.0, 20.0));
        assert_eq!(position(&document, &inner), (60.0, 70.0));
        assert_eq!(position(&document, &leaf), (70.0, 80.0));
        assert_eq!(position(&document, &sibling), (510.0, 520.0));
    }

    #[test]
    fn removing_selected_roots_drops_their_subtrees_and_rejects_missing_ids() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 200.0, 200.0));
        let child = document.add_to(Node::rect(10.0, 10.0, 20.0, 20.0), &frame).unwrap();
        let keep = document.add(Node::rect(300.0, 300.0, 40.0, 40.0));
        document.remove_subtrees(&HashSet::from([frame.clone(), child.clone()])).unwrap();
        assert_eq!(document.nodes.len(), 1);
        assert_eq!(document.nodes[0].id, keep);
        assert!(document.remove_subtrees(&HashSet::from([frame])).is_err());
    }

    #[test]
    fn duplicating_a_frame_clones_its_children_with_fresh_ids() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 200.0, 200.0));
        let child = document.add_to(Node::rect(10.0, 10.0, 20.0, 20.0), &frame).unwrap();
        let copies = document.duplicate_subtrees(&HashSet::from([frame.clone()])).unwrap();
        assert_eq!(copies.len(), 1);
        assert_eq!(document.nodes.len(), 4);
        let copy = copies.iter().next().unwrap();
        assert_ne!(copy, &frame);
        let copied_child = document.nodes.iter().find(|node| {
            node.parent_id.as_deref() == Some(copy.as_str()) && node.id != frame
        }).unwrap();
        assert_ne!(copied_child.id, child);
        assert_eq!(copied_child.width, 20.0);
        assert!(document.validate().is_ok());
        document.move_nodes(&HashSet::from([copy.clone()]), 5.0, 5.0).unwrap();
        let original = document.nodes.iter().find(|node| node.id == child).unwrap();
        assert_eq!((original.x, original.y), (10.0, 10.0));
    }

    #[test]
    fn reordering_moves_the_subtree_past_its_sibling() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let a_child = document.add_to(Node::rect(10.0, 10.0, 20.0, 20.0), &a).unwrap();
        let b = document.add(Node::rect(200.0, 0.0, 50.0, 50.0));
        assert!(document.reorder(&a, true).unwrap());
        let order: Vec<&str> = document.nodes.iter().map(|node| node.id.as_str()).collect();
        assert_eq!(order, vec![b.as_str(), a.as_str(), a_child.as_str()]);
        assert!(document.validate().is_ok());
        assert!(!document.reorder(&a, true).unwrap());
        assert!(document.reorder(&a, false).unwrap());
        assert_eq!(document.nodes.first().unwrap().id, a);
    }

    #[test]
    fn nodes_in_rect_only_returns_intersecting_visible_nodes() {
        let mut document = Document::new(800.0, 600.0);
        let inside = document.add(Node::rect(20.0, 20.0, 40.0, 40.0));
        let outside = document.add(Node::rect(300.0, 300.0, 10.0, 10.0));
        let mut hidden = Node::rect(30.0, 30.0, 10.0, 10.0);
        hidden.visible = false;
        document.add(hidden);
        let found = document.nodes_in_rect(0.0, 0.0, 100.0, 100.0);
        assert_eq!(found, vec![inside]);
        assert!(!found.contains(&outside));
    }

    #[test]
    fn marquee_selection_uses_the_rotated_box_not_the_axis_aligned_one() {
        let mut document = Document::new(200.0, 200.0);
        // A 100x20 bar centred on (50, 50), rotated upright: it now spans
        // x 40..60, y -40..60, exactly like hit_testing_respects_node_rotation.
        let id = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&id, 90.0).unwrap();
        // A marquee far above the unrotated box still touches the rotated one.
        assert_eq!(document.nodes_in_rect(40.0, -30.0, 60.0, -10.0), vec![id.clone()]);
        // A marquee over a corner of the unrotated box misses the rotated one.
        assert!(document.nodes_in_rect(0.0, 0.0, 20.0, 15.0).is_empty());
    }

    #[test]
    fn rotation_and_alignment_update_selected_roots() {
        let mut document = Document::new(800.0, 600.0);
        let left = document.add(Node::rect(10.0, 40.0, 20.0, 20.0));
        let right = document.add(Node::rect(100.0, 10.0, 30.0, 10.0));
        document.rotate_node(&left, 450.0).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == left).unwrap().extra["rotation"], 90.0);
        document.align_nodes(&HashSet::from([left.clone(), right.clone()]), "top").unwrap();
        let left_node = document.nodes.iter().find(|node| node.id == left).unwrap();
        let right_node = document.nodes.iter().find(|node| node.id == right).unwrap();
        assert_eq!(left_node.y, 10.0);
        assert_eq!(right_node.y, 10.0);
    }

    #[test]
    fn grouping_inserts_a_parent_before_children_and_ungroup_restores_them() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(10.0, 10.0, 20.0, 20.0));
        let b = document.add(Node::rect(60.0, 40.0, 30.0, 10.0));
        let group = document.group(&HashSet::from([a.clone(), b.clone()])).unwrap().unwrap();
        assert!(document.validate().is_ok());
        let group_node = document.nodes.iter().find(|node| node.id == group).unwrap();
        assert_eq!((group_node.x, group_node.y, group_node.width, group_node.height), (10.0, 10.0, 80.0, 40.0));
        assert!(document.nodes.iter().filter(|node| node.parent_id.as_deref() == Some(group.as_str())).count() == 2);
        let children = document.ungroup(&group).unwrap();
        assert_eq!(children.len(), 2);
        assert!(document.nodes.iter().all(|node| node.parent_id.is_none()));
        assert!(!document.nodes.iter().any(|node| node.id == group));
    }

    #[test]
    fn clipboard_paste_offsets_and_remaps_ids_but_keeps_shared_parents() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let child = document.add_to(Node::rect(10.0, 10.0, 20.0, 20.0), &frame).unwrap();
        let mut clipboard = Clipboard::default();
        clipboard.copy_from(&document, &HashSet::from([child.clone()]));
        let pasted = clipboard.paste_into(&mut document, 5.0, 7.0);
        assert_eq!(pasted.len(), 1);
        let copy_id = pasted.iter().next().unwrap();
        let copy = document.nodes.iter().find(|node| &node.id == copy_id).unwrap();
        assert_ne!(copy.id, child);
        assert_eq!((copy.x, copy.y), (15.0, 17.0));
        assert_eq!(copy.parent_id.as_deref(), Some(frame.as_str()));
        assert_eq!(document.nodes.len(), 3);
    }

    #[test]
    fn snapping_aligns_a_moving_node_to_a_sibling_edge_and_reports_a_guide() {
        let mut document = Document::new(800.0, 600.0);
        let fixed = document.add(Node::rect(100.0, 100.0, 50.0, 50.0));
        let moving = document.add(Node::rect(300.0, 300.0, 20.0, 20.0));
        let snap = document.snap_move(&HashSet::from([moving.clone()]), -197.0, 0.0, 6.0);
        assert!((snap.dx - (-197.0)).abs() <= 6.0);
        let edges = [300.0 + snap.dx, 310.0 + snap.dx, 320.0 + snap.dx];
        let targets = [100.0, 125.0, 150.0, 0.0, 400.0, 800.0];
        assert!(edges.iter().any(|edge| targets.iter().any(|target| (edge - target).abs() < 0.001)));
        let desired = [100.0, 125.0, 150.0, 0.0, 400.0, 800.0];
        assert!(snap.guides.iter().any(|guide| guide.vertical && desired.iter().any(|target| (guide.position - target).abs() < 0.001)));
        assert_eq!(snap.dy, 0.0);
        let far = document.snap_move(&HashSet::from([moving]), -100.0, 0.0, 6.0);
        assert_eq!(far.dx, -100.0);
        assert!(!far.guides.iter().any(|guide| guide.vertical));
        assert!(document.nodes.iter().any(|node| node.id == fixed));
    }

    #[test]
    fn grid_snapping_fills_an_axis_that_no_edge_snap_claimed() {
        let mut document = Document::new(800.0, 600.0);
        document.add(Node::rect(100.0, 100.0, 50.0, 50.0));
        let moving = document.add(Node::rect(300.0, 500.0, 20.0, 20.0));
        let ids = HashSet::from([moving]);
        let plain = document.snap_move(&ids, -197.0, 3.0, 6.0);
        let grid = document.snap_move_to_grid(&ids, -197.0, 3.0, 6.0, 8.0);
        // x is already claimed by the sibling's 125 edge; the grid must not override it.
        assert!((grid.dx - plain.dx).abs() < 0.001);
        assert!(grid.guides.iter().any(|guide| guide.vertical));
        // y has no target nearby: 503/513/523 snap to the nearest grid lines, 504 winning.
        assert_eq!(plain.dy, 3.0);
        assert!((grid.dy - 4.0).abs() < 0.001);
    }

    #[test]
    fn grid_snapping_is_off_for_a_non_positive_step() {
        let mut document = Document::new(800.0, 600.0);
        let moving = document.add(Node::rect(103.0, 51.0, 20.0, 20.0));
        let ids = HashSet::from([moving]);
        let plain = document.snap_move(&ids, 4.0, 6.0, 6.0);
        let grid = document.snap_move_to_grid(&ids, 4.0, 6.0, 6.0, 0.0);
        assert_eq!(grid.dx, plain.dx);
        assert_eq!(grid.dy, plain.dy);
    }

    #[test]
    fn selection_bounds_frame_the_box_a_rotated_layer_paints() {
        let mut document = Document::new(800.0, 600.0);
        let rotated = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&rotated, 90.0).unwrap();
        // A quarter turn keeps the centre (50, 10) and paints 20 wide by 100
        // tall around it; the stored rect would frame 0..100 by 0..20.
        let (x, y, width, height) = selection_bounds(&document, &[rotated]).expect("bounds");
        assert!((x - 40.0).abs() < 0.001, "{x}");
        assert!((y - (-40.0)).abs() < 0.001, "{y}");
        assert!((width - 20.0).abs() < 0.001, "{width}");
        assert!((height - 100.0).abs() < 0.001, "{height}");
    }

    #[test]
    fn snapping_uses_the_box_a_rotated_layer_paints() {
        let mut document = Document::new(800.0, 600.0);
        let rotated = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&rotated, 90.0).unwrap();
        document.add(Node::rect(60.0, 0.0, 10.0, 10.0));
        // The layer paints x 40..60, so its right edge already meets the
        // sibling at 60. Its stored rect (0..100) must not claim the page edge.
        let snap = document.snap_move(&HashSet::from([rotated]), 0.0, 0.0, 6.0);
        assert!(snap.guides.iter().any(|guide| guide.vertical
            && (guide.position - 60.0).abs() < 0.001), "{:?}", snap.guides);
        assert!(!snap.guides.iter().any(|guide| guide.vertical
            && (guide.position - 0.0).abs() < 0.001), "{:?}", snap.guides);
    }

    #[test]
    fn grid_snapping_measures_a_rotated_layer_by_its_painted_box() {
        let mut document = Document::new(800.0, 600.0);
        let rotated = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&rotated, 45.0).unwrap();
        // The painted box starts at 7.57, whose left edge is 0.57 from the
        // grid line at 7. The stored rect starts at 0 and would hide that.
        let snap = document.snap_move_to_grid(&HashSet::from([rotated]), 0.0, 0.0, 1.0, 7.0);
        assert!((snap.dx - (-0.574)).abs() < 0.01, "{:?}", snap.dx);
    }

    #[test]
    fn ellipse_and_text_constructors_set_their_document_fields() {
        let mut document = Document::new(800.0, 600.0);
        let ellipse = document.add(Node::ellipse(10.0, 20.0, 30.0, 40.0));
        let text = document.add(Node::text(5.0, 6.0, "Hello"));
        let ellipse_node = document.nodes.iter().find(|node| node.id == ellipse).unwrap();
        let text_node = document.nodes.iter().find(|node| node.id == text).unwrap();
        assert_eq!(ellipse_node.kind, "ellipse");
        assert_eq!((ellipse_node.width, ellipse_node.height), (30.0, 40.0));
        assert_eq!(text_node.kind, "text");
        assert_eq!(text_node.extra["text"], "Hello");
        assert_eq!(text_node.extra["fontSize"], 24.0);
    }

    #[test]
    fn visibility_toggles_are_document_edits() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        document.set_visible(&id, false).unwrap();
        assert!(!document.nodes[0].visible);
        assert!(document.hit_test(5.0, 5.0).is_none());
        document.set_visible(&id, true).unwrap();
        assert!(document.hit_test(5.0, 5.0).is_some());
        assert!(document.set_visible("missing", true).is_err());
    }

    #[test]
    fn style_setters_clamp_and_validate() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        document.set_fill(&id, "#123456").unwrap();
        document.set_opacity(&id, 1.5).unwrap();
        document.set_rotation(&id, -90.0).unwrap();
        let node = document.nodes.iter().find(|node| node.id == id).unwrap();
        assert_eq!(node.fill.as_deref(), Some("#123456"));
        assert_eq!(node.opacity, 1.0);
        assert_eq!(node.extra["rotation"], 270.0);
        assert!(document.set_fill(&id, "  ").is_err());
        assert!(document.set_opacity(&id, f32::NAN).is_err());
    }

    #[test]
    fn rotating_a_multi_selection_orbits_roots_about_the_selection_center() {
        let mut document = Document::new(800.0, 600.0);
        // Two 20x20 boxes whose union is (10,10,110,20): centre (65,20).
        let left_id = document.add(Node::rect(10.0, 10.0, 20.0, 20.0));
        let right_id = document.add(Node::rect(100.0, 10.0, 20.0, 20.0));
        // Rotating +90 degrees about (65,20) moves the right box's centre
        // (110,20) to (65,65), so its origin becomes (55,55) with a 90 degree
        // rotation; the left box's centre (20,20) lands at (65,-25) -> (55,-35).
        document.rotate_selection(&HashSet::from([left_id.clone(), right_id.clone()]), 90.0).unwrap();
        let node = |id: &str| document.nodes.iter().find(|node| node.id == id).unwrap().clone();
        let left = node(&left_id);
        let right = node(&right_id);
        let approx = |a: f32, b: f32| (a - b).abs() < 0.001;
        assert!(approx(right.x, 55.0) && approx(right.y, 55.0), "right box at ({}, {})", right.x, right.y);
        assert!(approx(left.x, 55.0) && approx(left.y, -35.0), "left box at ({}, {})", left.x, left.y);
        assert_eq!(right.extra["rotation"], 90.0);
        assert_eq!(left.extra["rotation"], 90.0);
        // A rotation of 360 degrees is a no-op position-wise.
        let mut fresh = Document::new(800.0, 600.0);
        let a = fresh.add(Node::rect(10.0, 10.0, 20.0, 20.0));
        let b = fresh.add(Node::rect(100.0, 10.0, 20.0, 20.0));
        fresh.rotate_selection(&HashSet::from([a.clone(), b.clone()]), 360.0).unwrap();
        let na = fresh.nodes.iter().find(|node| node.id == a).unwrap();
        let nb = fresh.nodes.iter().find(|node| node.id == b).unwrap();
        assert!(approx(na.x, 10.0) && approx(na.y, 10.0) && approx(nb.x, 100.0) && approx(nb.y, 10.0));
        // Missing ids and non-finite angles are rejected without edits.
        assert!(document.rotate_selection(&HashSet::from(["missing".to_string()]), 45.0).is_err());
        assert!(document.rotate_selection(&HashSet::from([left_id]), f32::NAN).is_err());
    }

    #[test]
    fn rotating_a_selection_keeps_nested_children_inside_their_root() {
        let mut document = Document::new(800.0, 600.0);
        let frame_id = document.add(Node::frame(0.0, 0.0, 110.0, 20.0));
        let child_id = document.add_to(Node::rect(10.0, 10.0, 20.0, 20.0), &frame_id).unwrap();
        let before = document.nodes.iter().find(|node| node.id == child_id).unwrap().clone();
        document.rotate_selection(&HashSet::from([frame_id.clone()]), 90.0).unwrap();
        let frame = document.nodes.iter().find(|node| node.id == frame_id).unwrap();
        let child = document.nodes.iter().find(|node| node.id == child_id).unwrap();
        // The frame root orbits its own centre (55,10) in place; its rotation
        // is set, and the child keeps its local geometry: only the root
        // origin/rotation change, descendants are carried by the root.
        let approx = |a: f32, b: f32| (a - b).abs() < 0.001;
        assert!(approx(frame.x, 0.0) && approx(frame.y, 0.0));
        assert_eq!(frame.extra["rotation"], 90.0);
        assert!(approx(child.x, before.x) && approx(child.y, before.y));
        assert!(child.extra.get("rotation").is_none());
    }

    #[test]
    fn hit_testing_respects_node_rotation() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&id, 90.0).unwrap();
        // Rotated 90 degrees about (50, 10) the box now spans x 40..60, y -40..60.
        assert!(document.hit_test(50.0, -30.0).is_some());
        // Inside the unrotated box but outside the rotated one.
        assert!(document.hit_test(10.0, 10.0).is_none());
    }

    #[test]
    fn switching_pages_synchronizes_the_scene_in_both_directions() {
        let value = serde_json::json!({
            "width": 100, "height": 100, "editingNodeId": "page-1",
            "nodes": [{"id": "a", "kind": "rect", "x": 0, "y": 0, "width": 10, "height": 10}],
            "pages": [
                { "id": "page-1", "name": "One", "sceneDoc": {
                    "width": 100, "height": 100,
                    "nodes": [{ "id": "a", "kind": "rect", "x": 0, "y": 0, "width": 10, "height": 10 }] } },
                { "id": "page-2", "name": "Two", "sceneDoc": {
                    "width": 200, "height": 200,
                    "nodes": [{ "id": "b", "kind": "rect", "x": 5, "y": 5, "width": 20, "height": 20 }] } }
            ]
        });
        let mut document: Document = serde_json::from_value(value).unwrap();
        assert_eq!(document.pages().len(), 2);
        assert!(document.activate_page("page-2"));
        assert_eq!((document.width, document.height), (200.0, 200.0));
        assert_eq!(document.nodes[0].id, "b");
        document.move_nodes(&HashSet::from(["b".to_string()]), 10.0, 0.0).unwrap();
        assert!(document.activate_page("page-1"));
        assert_eq!(document.width, 100.0);
        assert_eq!(document.nodes[0].id, "a");
        let pages = document.extra["pages"].as_array().unwrap();
        let page_two = pages.iter().find(|page| page["id"] == "page-2").unwrap();
        assert_eq!(page_two["sceneDoc"]["nodes"][0]["x"], 15.0);
        assert!(!document.activate_page("missing"));
    }

    #[test]
    fn moving_a_subtree_before_a_target_reparents_it() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let a = document.add(Node::rect(10.0, 10.0, 10.0, 10.0));
        let b = document.add_to(Node::rect(20.0, 20.0, 10.0, 10.0), &frame).unwrap();
        assert!(document.move_subtree_before(&a, &b).unwrap());
        assert!(document.validate().is_ok());
        assert_eq!(document.nodes.iter().find(|node| node.id == a).unwrap().parent_id.as_deref(), Some(frame.as_str()));
        let a_index = document.nodes.iter().position(|node| node.id == a).unwrap();
        let b_index = document.nodes.iter().position(|node| node.id == b).unwrap();
        assert!(a_index < b_index);
        assert!(document.move_subtree_before(&frame, &b).is_err());
    }

    #[test]
    fn resizing_a_selection_scales_every_root_proportionally() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(0.0, 0.0, 50.0, 50.0));
        let b = document.add(Node::rect(100.0, 0.0, 50.0, 100.0));
        document.resize_selection(&HashSet::from([a.clone(), b.clone()]), 0.0, 0.0, 300.0, 200.0).unwrap();
        let a_node = document.nodes.iter().find(|node| node.id == a).unwrap();
        let b_node = document.nodes.iter().find(|node| node.id == b).unwrap();
        assert_eq!((a_node.x, a_node.y, a_node.width, a_node.height), (0.0, 0.0, 100.0, 100.0));
        assert_eq!((b_node.x, b_node.y, b_node.width, b_node.height), (200.0, 0.0, 100.0, 200.0));
        assert!(document.resize_selection(&HashSet::new(), 0.0, 0.0, 10.0, 10.0).is_err());
    }

    #[test]
    fn blend_modes_normalize_and_validate() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let node = &document.nodes[0];
        assert_eq!(node.blend_mode(), "source-over");
        assert!(!node.has_blend_mode());
        assert!(!node.needs_compositing());

        document.set_blend_mode(&id, "multiply").unwrap();
        assert!(document.nodes[0].has_blend_mode());
        assert!(document.nodes[0].needs_compositing());
        document.set_blend_mode(&id, "normal").unwrap();
        assert_eq!(document.nodes[0].blend_mode(), "source-over");
        assert!(document.set_blend_mode(&id, "glitter").is_err());
        assert!(document.set_blend_mode("missing", "multiply").is_err());

        // An unknown stored value degrades to the default instead of failing.
        document.nodes[0].extra.insert("blendMode".into(), Value::String("future-mode".into()));
        assert_eq!(document.nodes[0].blend_mode(), "source-over");
    }

    #[test]
    fn mask_ids_and_boxes_round_trip_through_extra() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(20.0, 30.0, 100.0, 50.0));
        assert_eq!(document.nodes[0].mask_id(), None);
        assert_eq!(document.nodes[0].mask_box(), (20.0, 30.0, 100.0, 50.0));

        document.set_mask_id(&id, Some("asset-mask")).unwrap();
        let node = &mut document.nodes[0];
        assert_eq!(node.mask_id(), Some("asset-mask"));
        assert_eq!(node.mask_type(), "alpha");
        node.extra.insert("maskBox".into(), serde_json::json!({"dx": 5, "dy": -5, "width": 40, "height": 20}));
        node.extra.insert("maskType".into(), Value::String("luminance".into()));
        assert_eq!(node.mask_box(), (25.0, 25.0, 40.0, 20.0));
        assert_eq!(node.mask_type(), "luminance");

        document.set_mask_id(&id, None).unwrap();
        let node = &document.nodes[0];
        assert_eq!(node.mask_id(), None);
        assert!(!node.extra.contains_key("maskBox"));
        assert_eq!(node.mask_type(), "alpha");
        assert!(document.set_mask_id(&id, Some("")).is_err());
    }

    #[test]
    fn clip_to_links_existing_nodes_without_cycles() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let b = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        document.set_clip_to(&a, Some(&b)).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == a).unwrap().clip_to(), Some(b.as_str()));
        assert!(document.set_clip_to(&b, Some(&a)).is_err());
        assert!(document.set_clip_to(&a, Some(&a)).is_err());
        assert!(document.set_clip_to(&a, Some("missing")).is_err());
        document.set_clip_to(&a, None).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == a).unwrap().clip_to(), None);
    }

    #[test]
    fn text_style_setters_validate_and_store() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::text(0.0, 0.0, "Hi"));
        document.set_font_size(&id, 32.0).unwrap();
        document.set_font_weight(&id, "bold").unwrap();
        document.set_text_align(&id, "center").unwrap();
        document.set_italic(&id, true).unwrap();
        let node = document.nodes.iter().find(|node| node.id == id).unwrap();
        assert_eq!(node.extra["fontSize"], 32.0);
        assert_eq!(node.extra["fontWeight"], "bold");
        assert_eq!(node.extra["align"], "center");
        assert_eq!(node.extra["italic"], true);
        document.set_font_weight(&id, "550").unwrap();
        assert_eq!(document.nodes[0].extra["fontWeight"], 550.0);
        assert!(document.set_font_size(&id, 0.0).is_err());
        assert!(document.set_font_weight(&id, "glitter").is_err());
        assert!(document.set_text_align(&id, "justify").is_err());
        assert!(document.set_italic("missing", true).is_err());
    }

    #[test]
    fn reflow_stacks_flow_children_with_gap_and_padding() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(100.0, 100.0, 200.0, 200.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "vertical",
            "gap": 10,
            "padding": { "top": 5, "right": 8, "bottom": 5, "left": 8 },
            "justifyContent": "start",
            "alignItems": "start"
        }));
        let frame_id = document.add(frame);
        let first = document.add_to(Node::rect(0.0, 0.0, 50.0, 20.0), &frame_id).unwrap();
        let second = document.add_to(Node::rect(0.0, 0.0, 60.0, 30.0), &frame_id).unwrap();
        document.reflow();
        let position = |document: &Document, id: &str| {
            let node = document.nodes.iter().find(|node| node.id == id).unwrap();
            (node.x, node.y)
        };
        assert_eq!(position(&document, &first), (108.0, 105.0));
        assert_eq!(position(&document, &second), (108.0, 135.0));
    }

    #[test]
    fn reflow_centers_and_stretches_across_the_cross_axis() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(0.0, 0.0, 200.0, 100.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 0,
            "alignItems": "stretch", "justifyContent": "center"
        }));
        let frame_id = document.add(frame);
        let child = document.add_to(Node::rect(0.0, 0.0, 20.0, 10.0), &frame_id).unwrap();
        document.reflow();
        let node = document.nodes.iter().find(|node| node.id == child).unwrap();
        assert_eq!(node.height, 100.0);
        assert_eq!(node.x, 90.0);
        assert_eq!(node.y, 0.0);
    }

    #[test]
    fn reflow_wraps_lines_and_spaces_them_across_the_cross_axis() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(0.0, 0.0, 100.0, 200.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "wrap": true, "gap": 5, "crossGap": 7,
            "alignItems": "start", "alignContent": "start"
        }));
        let frame_id = document.add(frame);
        let first = document.add_to(Node::rect(0.0, 0.0, 40.0, 10.0), &frame_id).unwrap();
        let second = document.add_to(Node::rect(0.0, 0.0, 40.0, 10.0), &frame_id).unwrap();
        let third = document.add_to(Node::rect(0.0, 0.0, 40.0, 10.0), &frame_id).unwrap();
        document.reflow();
        let position = |document: &Document, id: &str| {
            let node = document.nodes.iter().find(|node| node.id == id).unwrap();
            (node.x, node.y)
        };
        assert_eq!(position(&document, &first), (0.0, 0.0));
        assert_eq!(position(&document, &second), (45.0, 0.0));
        // Third child does not fit (85 + 5 + 40 > 100) so it starts a line.
        assert_eq!(position(&document, &third), (0.0, 17.0));
    }

    #[test]
    fn reflow_shares_main_axis_space_between_fill_children() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(0.0, 0.0, 200.0, 100.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 10, "alignItems": "start"
        }));
        let frame_id = document.add(frame);
        let fixed = document.add_to(Node::rect(0.0, 0.0, 30.0, 20.0), &frame_id).unwrap();
        let mut fill_a = Node::rect(0.0, 0.0, 10.0, 20.0);
        fill_a.extra.insert("layoutWidth".into(), Value::String("fill".into()));
        let fill_a = document.add_to(fill_a, &frame_id).unwrap();
        let mut fill_b = Node::rect(0.0, 0.0, 10.0, 20.0);
        fill_b.extra.insert("layoutWidth".into(), Value::String("fill".into()));
        let fill_b = document.add_to(fill_b, &frame_id).unwrap();
        document.reflow();
        let width = |id: &str| document.nodes.iter().find(|node| node.id == id).unwrap().width;
        let x = |id: &str| document.nodes.iter().find(|node| node.id == id).unwrap().x;
        assert_eq!(width(&fixed), 30.0);
        // Inner 200 - fixed 30 - gaps 20 = 150 shared by two.
        assert_eq!(width(&fill_a), 75.0);
        assert_eq!(width(&fill_b), 75.0);
        assert_eq!(x(&fixed), 0.0);
        assert_eq!(x(&fill_a), 40.0);
        assert_eq!(x(&fill_b), 125.0);
    }

    #[test]
    fn reflow_hugs_content_on_both_axes() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(10.0, 10.0, 500.0, 500.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 4,
            "padding": { "top": 2, "right": 3, "bottom": 5, "left": 7 },
            "widthMode": "hug", "heightMode": "hug"
        }));
        let frame_id = document.add(frame);
        document.add_to(Node::rect(0.0, 0.0, 40.0, 10.0), &frame_id).unwrap();
        document.add_to(Node::rect(0.0, 0.0, 30.0, 25.0), &frame_id).unwrap();
        document.reflow();
        let node = document.nodes.iter().find(|node| node.id == frame_id).unwrap();
        assert_eq!(node.width, 40.0 + 4.0 + 30.0 + 7.0 + 3.0);
        assert_eq!(node.height, 25.0 + 2.0 + 5.0);
    }

    #[test]
    fn reflow_reserves_a_rotated_childs_visual_bounds() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(40.0, 30.0, 0.0, 0.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 10,
            "padding": { "top": 10, "right": 10, "bottom": 10, "left": 10 },
            "alignItems": "center", "justifyContent": "start",
            "widthMode": "hug", "heightMode": "hug"
        }));
        let frame_id = document.add(frame);
        document.add_to(Node::rect(0.0, 0.0, 100.0, 50.0), &frame_id).unwrap();
        let rotated = document.add_to(Node::rect(0.0, 0.0, 100.0, 50.0), &frame_id).unwrap();
        document.set_rotation(&rotated, 90.0).unwrap();
        document.reflow();
        // Web auto-layout-reflow.js::layoutBox reserves the rotated child's AABB:
        // 10 + 100 + 10 + 50 (rotated width) + 10 wide, 10 + 100 + 10 tall.
        let node = document.nodes.iter().find(|node| node.id == frame_id).unwrap();
        assert_eq!((node.x, node.y, node.width, node.height), (40.0, 30.0, 180.0, 120.0));
        // The stored box is still 100x50; only its visual footprint is 50x100.
        let child = document.nodes.iter().find(|node| node.id == rotated).unwrap();
        assert_eq!((child.width, child.height), (100.0, 50.0));
        // Placed by its visual top-left: the AABB overhang is cancelled.
        assert_eq!(child.x + 25.0, 160.0);
        assert_eq!(child.y - 25.0, 40.0);
    }

    #[test]
    fn reflow_wraps_on_rotated_visual_widths() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(0.0, 0.0, 200.0, 0.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "wrap": true, "gap": 10, "crossGap": 10,
            "alignItems": "start", "justifyContent": "start", "alignContent": "start",
            "widthMode": "fixed", "heightMode": "hug"
        }));
        let frame_id = document.add(frame);
        let first = document.add_to(Node::rect(0.0, 0.0, 100.0, 50.0), &frame_id).unwrap();
        let rotated = document.add_to(Node::rect(0.0, 0.0, 100.0, 50.0), &frame_id).unwrap();
        document.set_rotation(&rotated, 90.0).unwrap();
        let third = document.add_to(Node::rect(0.0, 0.0, 100.0, 50.0), &frame_id).unwrap();
        document.reflow();
        let position = |document: &Document, id: &str| {
            let node = document.nodes.iter().find(|node| node.id == id).unwrap();
            (node.x, node.y)
        };
        // a (100) + gap (10) + b's visual width (50) fits in 200; c wraps.
        assert_eq!(position(&document, &first), (0.0, 0.0));
        let child = document.nodes.iter().find(|node| node.id == rotated).unwrap();
        assert_eq!(child.x + 25.0, 110.0);
        assert_eq!(child.y - 25.0, 0.0);
        assert_eq!(position(&document, &third), (0.0, 110.0));
        let frame = document.nodes.iter().find(|node| node.id == frame_id).unwrap();
        assert_eq!(frame.height, 160.0);
    }

    #[test]
    fn resizing_an_auto_layout_frame_pins_its_axes_and_leaves_children_alone() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(10.0, 10.0, 200.0, 100.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 0, "padding": 0,
            "widthMode": "hug", "heightMode": "hug"
        }));
        let frame_id = document.add(frame);
        let child = document.add_to(Node::rect(0.0, 0.0, 50.0, 40.0), &frame_id).unwrap();
        document.reflow();
        let size = |document: &Document, id: &str| {
            let node = document.nodes.iter().find(|node| node.id == id).unwrap();
            (node.width, node.height)
        };
        assert_eq!(size(&document, &frame_id), (50.0, 40.0));

        document.resize_subtree(&frame_id, 10.0, 10.0, 180.0, 90.0).unwrap();
        document.reflow();

        assert_eq!(size(&document, &frame_id), (180.0, 90.0));
        assert_eq!(size(&document, &child), (50.0, 40.0));
        let child_node = document.nodes.iter().find(|node| node.id == child).unwrap();
        assert_eq!((child_node.x, child_node.y), (10.0, 10.0));
        let layout = document.nodes.iter().find(|node| node.id == frame_id).unwrap()
            .extra["autoLayout"].as_object().unwrap().clone();
        assert_eq!(layout["widthMode"], "fixed");
        assert_eq!(layout["heightMode"], "fixed");
    }

    #[test]
    fn committing_an_edit_reflows_auto_layout() {
        let mut document = Document::new(500.0, 400.0);
        let mut frame = Node::frame(0.0, 0.0, 200.0, 200.0);
        frame.extra.insert("autoLayout".into(), serde_json::json!({
            "direction": "horizontal", "gap": 8, "padding": 0
        }));
        let frame_id = document.add(frame);
        let child = document.add_to(Node::rect(0.0, 0.0, 40.0, 40.0), &frame_id).unwrap();
        let mut history = History::new(document);
        history.commit(|document| document.move_nodes(&HashSet::from([frame_id.clone()]), 10.0, 0.0)).unwrap();
        let node = history.document().nodes.iter().find(|node| node.id == child).unwrap();
        assert_eq!(node.x, 10.0);
        assert!(history.undo());
        assert_eq!(history.document().nodes.iter().find(|node| node.id == child).unwrap().x, 0.0);
    }

    #[test]
    fn names_are_stored_in_extra() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        document.set_name(&id, "Hero card").unwrap();
        assert_eq!(document.nodes[0].extra["name"], "Hero card");
        assert!(document.set_name("missing", "x").is_err());
    }

    #[test]
    fn aligning_a_rotated_layer_uses_the_box_it_paints() {
        let mut document = Document::new(800.0, 600.0);
        let rotated = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&rotated, 90.0).unwrap();
        let plain = document.add(Node::rect(200.0, 0.0, 10.0, 10.0));
        document.align_nodes(&HashSet::from([rotated.clone(), plain.clone()]), "left").unwrap();
        let x = |id: &str| document.nodes.iter().find(|node| node.id == id).unwrap().x;
        // A 100x20 layer turned 90 degrees paints a 20x100 box whose left edge is
        // 40, not its stored x (0). Web align_ops.js lines up that painted box.
        assert_eq!(x(&rotated), 0.0);
        assert_eq!(x(&plain), 40.0);
    }

    #[test]
    fn distributing_nodes_equalizes_the_painted_gaps_of_a_rotated_layer() {
        let mut document = Document::new(1000.0, 600.0);
        let rotated = document.add(Node::rect(0.0, 0.0, 100.0, 20.0));
        document.set_rotation(&rotated, 90.0).unwrap();
        let middle = document.add(Node::rect(30.0, 0.0, 10.0, 10.0));
        let last = document.add(Node::rect(200.0, 0.0, 10.0, 10.0));
        document.distribute_nodes(&HashSet::from([rotated.clone(), middle.clone(), last.clone()]), true).unwrap();
        let mut boxes: Vec<(f32, f32)> = [&rotated, &middle, &last].iter()
            .map(|id| {
                let node = document.nodes.iter().find(|node| &node.id == *id).unwrap();
                let (x, _, width, _) = node.visual_box();
                (x, x + width)
            })
            .collect();
        boxes.sort_by(|a, b| a.0.total_cmp(&b.0));
        // Equal painted gaps: the rotated layer's stored rect is invisible, so
        // only the box it paints may be used to even the spacing out.
        let first_gap = boxes[1].0 - boxes[0].1;
        let second_gap = boxes[2].0 - boxes[1].1;
        assert!((first_gap - second_gap).abs() < 0.001, "gaps {first_gap} and {second_gap}");
        assert!((first_gap - 70.0).abs() < 0.001, "gap {first_gap}");
    }

    #[test]
    fn distributing_nodes_equalizes_the_gaps() {
        let mut document = Document::new(1000.0, 600.0);
        let a = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let b = document.add(Node::rect(50.0, 0.0, 10.0, 10.0));
        let c = document.add(Node::rect(200.0, 0.0, 10.0, 10.0));
        document.distribute_nodes(&HashSet::from([a.clone(), b.clone(), c.clone()]), true).unwrap();
        let x = |id: &str| document.nodes.iter().find(|node| node.id == id).unwrap().x;
        assert_eq!(x(&a), 0.0);
        assert_eq!(x(&b), 100.0);
        assert_eq!(x(&c), 200.0);
        // Fewer than three roots is a no-op.
        document.distribute_nodes(&HashSet::from([a, b]), true).unwrap();
    }

    #[test]
    fn instances_expand_to_component_nodes_with_overrides() {
        let mut document = Document::new(800.0, 600.0);
        let component = serde_json::json!({
            "canvasId": "component-1",
            "width": 100.0, "height": 100.0,
            "nodes": [
                { "id": "c-rect", "kind": "rect", "x": 10, "y": 10, "width": 20, "height": 20, "fill": "#ff0000" },
                { "id": "c-text", "kind": "text", "x": 10, "y": 40, "width": 60, "height": 20,
                    "text": "Label", "fontSize": 12 }
            ]
        });
        document.extra.insert("components".into(), serde_json::json!({ "component-1": component }));
        let mut instance = Node::rect(200.0, 100.0, 200.0, 200.0);
        instance.kind = "canvasInstance".into();
        instance.extra.insert("sourceCanvasId".into(), Value::String("component-1".into()));
        instance.extra.insert("instance".into(), serde_json::json!({
            "overrides": { "nodes": { "c-text": { "text": "Overridden" } } }
        }));
        document.add(instance);
        assert!(document.has_instances());
        let expanded = document.expanded();
        assert_eq!(expanded.nodes.len(), 2);
        assert!(expanded.nodes.iter().all(|node| node.kind != "canvasInstance"));
        let rect = expanded.nodes.iter().find(|node| node.kind == "rect").unwrap();
        assert_eq!((rect.x, rect.y, rect.width, rect.height), (220.0, 120.0, 40.0, 40.0));
        let text = expanded.nodes.iter().find(|node| node.kind == "text").unwrap();
        assert_eq!(text.extra["text"], "Overridden");
        assert!(expanded.validate().is_ok());
    }

    #[test]
    fn cyclic_instances_stay_unresolved() {
        let mut document = Document::new(800.0, 600.0);
        let component = serde_json::json!({
            "canvasId": "component-1", "width": 100.0, "height": 100.0,
            "nodes": [{ "id": "inner", "kind": "canvasInstance", "x": 0, "y": 0,
                "width": 50, "height": 50, "sourceCanvasId": "component-1" }]
        });
        document.extra.insert("components".into(), serde_json::json!({ "component-1": component }));
        let mut instance = Node::rect(0.0, 0.0, 100.0, 100.0);
        instance.kind = "canvasInstance".into();
        instance.extra.insert("sourceCanvasId".into(), Value::String("component-1".into()));
        document.add(instance);
        let expanded = document.expanded();
        assert_eq!(expanded.nodes.len(), 1);
        assert_eq!(expanded.nodes[0].kind, "canvasInstance");
    }

    #[test]
    fn creating_a_component_round_trips_through_an_instance() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(100.0, 100.0, 40.0, 20.0));
        let b = document.add(Node::rect(160.0, 140.0, 30.0, 30.0));
        let instance = document.create_component(&HashSet::from([a.clone(), b.clone()])).unwrap().unwrap();
        assert!(!document.nodes.iter().any(|node| node.id == a || node.id == b));
        let instance_node = document.nodes.iter().find(|node| node.id == instance).unwrap();
        assert_eq!((instance_node.x, instance_node.y, instance_node.width, instance_node.height),
            (100.0, 100.0, 90.0, 70.0));
        assert_eq!(document.extra["components"].as_object().unwrap().len(), 1);
        let expanded = document.expanded();
        assert_eq!(expanded.nodes.len(), 2);
        let boxes: Vec<(f32, f32, f32, f32)> = expanded.nodes.iter()
            .map(|node| (node.x, node.y, node.width, node.height)).collect();
        assert!(boxes.contains(&(100.0, 100.0, 40.0, 20.0)));
        assert!(boxes.contains(&(160.0, 140.0, 30.0, 30.0)));
    }

    #[test]
    fn detaching_an_instance_restores_real_nodes() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(10.0, 10.0, 20.0, 20.0));
        let instance = document.create_component(&HashSet::from([a.clone()])).unwrap().unwrap();
        let detached = document.detach_instance(&instance).unwrap();
        assert_eq!(detached.len(), 1);
        assert!(!document.nodes.iter().any(|node| node.kind == "canvasInstance"));
        let node = document.nodes.iter().find(|node| node.id == detached[0]).unwrap();
        assert_eq!((node.x, node.y, node.width, node.height), (10.0, 10.0, 20.0, 20.0));
        assert!(document.detach_instance(&detached[0]).is_err());
    }

    #[test]
    fn instance_overrides_are_set_cleared_and_swapped_with_the_source() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let instance = document.create_component(&HashSet::from([a.clone()])).unwrap().unwrap();
        let mut patch = serde_json::Map::new();
        patch.insert("fill".into(), Value::String("#00ff00".into()));
        document.set_instance_override(&instance, &a, patch).unwrap();
        assert_eq!(document.instance_override_count(&instance), 1);
        assert!(document.set_instance_override(&instance, "missing-layer", serde_json::Map::new()).is_err());
        let expanded = document.expanded();
        assert_eq!(expanded.nodes[0].fill.as_deref(), Some("#00ff00"));
        document.clear_instance_overrides(&instance).unwrap();
        assert_eq!(document.instance_override_count(&instance), 0);

        let b = document.add(Node::rect(50.0, 50.0, 20.0, 20.0));
        let other = document.create_component(&HashSet::from([b])).unwrap().unwrap();
        let other_source = document.nodes.iter().find(|node| node.id == other).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        document.swap_instance_source(&instance, &other_source).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"], Value::String(other_source));
        assert!(document.swap_instance_source(&instance, "missing").is_err());
        assert!(document.set_instance_override(&a, &a, serde_json::Map::new()).is_err());
        // Overrides survive a swap when the layer id exists in the new source.
        let source_b = document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        let mut patch = serde_json::Map::new();
        patch.insert("fill".into(), Value::String("#00ff00".into()));
        let layer_b = document.extra["components"][&source_b]["nodes"][0]["id"].as_str().unwrap().to_owned();
        document.set_instance_override(&instance, &layer_b, patch).unwrap();
        let dropped = document.swap_instance_source_mapped(&instance, &source_b).unwrap();
        assert_eq!(document.instance_override_count(&instance), 1);
        assert!(dropped.is_empty(), "{dropped:?}");
    }

    #[test]
    fn editing_the_master_component_propagates_to_its_instances() {
        let mut document = Document::new(800.0, 600.0);
        let a = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let instance = document.create_component(&HashSet::from([a.clone()])).unwrap().unwrap();
        let source = document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        let master = document.extra.get_mut("components").and_then(|components| components.get_mut(&source))
            .and_then(|component| component.get_mut("nodes")).and_then(Value::as_array_mut).unwrap();
        master[0]["fill"] = Value::String("#abcdef".into());
        let expanded = document.expanded();
        assert_eq!(expanded.nodes[0].fill.as_deref(), Some("#abcdef"));
    }

    #[test]
    fn variants_match_by_properties_and_switch_an_instance() {
        assert_eq!(parse_variant_name("State=Hover, Size=Large"),
            Some(vec![("State".into(), "Hover".into()), ("Size".into(), "Large".into())]));
        assert_eq!(parse_variant_name("State="), None);
        assert_eq!(parse_variant_name("State=On, State=Off"), None);
        assert_eq!(parse_variant_name("garbage"), None);

        let mut document = Document::new(800.0, 600.0);
        document.extra.insert("components".into(), serde_json::json!({
            "comp-a": { "canvasId": "comp-a", "variantGroupId": "group-1",
                "variantName": "State=Default, Size=Small", "width": 100, "height": 100,
                "nodes": [{ "id": "layer", "kind": "rect", "x": 0, "y": 0, "width": 10, "height": 10 }] },
            "comp-b": { "canvasId": "comp-b", "variantGroupId": "group-1",
                "variantName": "State=Hover, Size=Large", "width": 100, "height": 100,
                "nodes": [{ "id": "layer", "kind": "rect", "x": 0, "y": 0, "width": 20, "height": 20 }] }
        }));
        assert_eq!(document.variant_group("comp-a").len(), 2);
        assert_eq!(document.variant_name("comp-a"), Some("State=Default, Size=Small"));

        let mut instance = Node::rect(0.0, 0.0, 100.0, 100.0);
        instance.kind = "canvasInstance".into();
        instance.extra.insert("sourceCanvasId".into(), Value::String("comp-a".into()));
        let instance = document.add(instance);

        let mut properties = serde_json::Map::new();
        properties.insert("State".into(), Value::String("Hover".into()));
        assert_eq!(document.match_variant("comp-a", &properties), Some("comp-b".into()));
        document.set_instance_variant(&instance, &properties).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"], Value::String("comp-b".into()));
        let expanded = document.expanded();
        assert_eq!(expanded.nodes[0].width, 20.0);

        properties.insert("State".into(), Value::String("Pressed".into()));
        assert!(document.set_instance_variant(&instance, &properties).is_err());
    }

    #[test]
    fn instance_layers_expose_override_state() {
        let mut document = Document::new(800.0, 600.0);
        let rect = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let text = document.add(Node::text(0.0, 30.0, "Label"));
        let instance = document.create_component(&HashSet::from([rect.clone(), text.clone()]))
            .unwrap().unwrap();
        let layers = document.component_layers(&instance);
        assert_eq!(layers.len(), 2);
        assert!(layers.iter().all(|(_, _, overridden)| !overridden));
        let mut patch = serde_json::Map::new();
        patch.insert("text".into(), Value::String("Changed".into()));
        document.set_instance_override(&instance, &text, patch).unwrap();
        let layers = document.component_layers(&instance);
        assert!(layers.iter().any(|(id, _, overridden)| id == &text && *overridden));
        let layer = document.instance_layer(&instance, &text).unwrap();
        assert_eq!(layer.extra["text"], "Changed");
        assert!(document.instance_layer(&instance, "missing").is_none());
    }

    #[test]
    fn boolean_selection_merges_rectangles_into_one_path() {
        let mut document = Document::new(400.0, 400.0);
        let a = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        let b = document.add(Node::rect(50.0, 0.0, 100.0, 100.0));
        let result = document.boolean_selection(&HashSet::from([a.clone(), b.clone()]), "union")
            .unwrap().unwrap();
        assert!(!document.nodes.iter().any(|node| node.id == a || node.id == b));
        let node = document.nodes.iter().find(|node| node.id == result).unwrap();
        assert_eq!(node.kind, "path");
        assert_eq!((node.x, node.y, node.width, node.height), (0.0, 0.0, 150.0, 100.0));
        assert_eq!(node.extra["fillRule"], "evenodd");
        assert!(node.extra["svgPath"].as_array().unwrap().len() > 4);
        assert!(document.boolean_selection(&HashSet::from([result.clone()]), "union").unwrap().is_none());
        assert!(document.boolean_selection(&HashSet::from([result]), "glitter").is_err());
    }

    #[test]
    fn video_nodes_expose_their_asset_and_duration() {
        let mut node = Node::rect(0.0, 0.0, 320.0, 180.0);
        node.kind = "video".into();
        node.extra.insert("assetId".into(), Value::String("clip-1".into()));
        node.extra.insert("media".into(), serde_json::json!({ "inPoint": 2.0, "outPoint": 14.5 }));
        assert_eq!(node.video_asset(), Some("clip-1"));
        assert_eq!(node.video_duration(), 12.5);
        node.extra.remove("media");
        assert_eq!(node.video_duration(), 0.0);
        node.extra.remove("assetId");
        node.extra.insert("src".into(), Value::String("https://example.com/clip.mp4".into()));
        assert_eq!(node.video_asset(), Some("https://example.com/clip.mp4"));
    }

    #[test]
    fn model3d_nodes_expose_format_and_stats() {
        let mut node = Node::rect(0.0, 0.0, 200.0, 200.0);
        node.kind = "model3d".into();
        node.extra.insert("src".into(), Value::String("scene.glb".into()));
        node.extra.insert("model".into(), serde_json::json!({
            "format": "obj", "vertices": 1234, "faces": 200
        }));
        assert_eq!(node.model3d_asset(), Some("scene.glb"));
        assert_eq!(node.model3d_format(), "obj");
        assert_eq!(node.model3d_stats(), (Some(1234), Some(200)));
        node.extra.remove("model");
        assert_eq!(node.model3d_format(), "glb");
        assert_eq!(node.model3d_stats(), (None, None));
    }

    #[test]
    fn image_captures_read_valid_crops_only() {
        let mut node = Node::rect(0.0, 0.0, 100.0, 80.0);
        node.kind = "image".into();
        assert_eq!(node.image_crop(), None);
        node.extra.insert("crop".into(), serde_json::json!({ "x": 10, "y": 5, "width": 40, "height": 30 }));
        assert_eq!(node.image_crop(), Some((10.0, 5.0, 40.0, 30.0)));
        node.extra.insert("crop".into(), serde_json::json!({ "x": -1, "y": 0, "width": 40, "height": 30 }));
        assert_eq!(node.image_crop(), None);
        node.extra.insert("crop".into(), serde_json::json!({ "x": 0, "y": 0, "width": 0, "height": 30 }));
        assert_eq!(node.image_crop(), None);
    }

    #[test]
    fn text_runs_parse_and_split_lines() {
        let mut node = Node::text(0.0, 0.0, "hello world");
        assert!(node.text_runs().is_empty());
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 6, "end": 9, "fontWeight": "bold" },
            { "start": 0, "end": 5, "fill": "#ff0000" },
            { "start": 3, "end": 3, "fill": "#000000" },
            { "start": 9, "end": 99, "italic": true }
        ]));
        let runs = node.text_runs();
        // Sorted by start, empty runs dropped and ends trimmed to the text.
        assert_eq!(runs.len(), 3);
        assert_eq!((runs[0].start, runs[0].end), (0, 5));
        assert_eq!(runs[0].style["fill"], "#ff0000");
        assert!(!runs[0].style.contains_key("start"));
        assert_eq!((runs[2].start, runs[2].end), (9, 11));

        let segments = text_segments(&runs, 0, 11);
        assert_eq!(segments.len(), 4);
        assert_eq!(segments[0].2.as_ref().unwrap()["fill"], "#ff0000");
        assert_eq!(segments[1], (5, 6, None));
        assert_eq!(segments[2].2.as_ref().unwrap()["fontWeight"], "bold");
        assert!(segments[3].2.as_ref().unwrap().contains_key("italic"));
        let tail = text_segments(&runs, 5, 8);
        assert_eq!(tail.len(), 2);
        assert_eq!(tail[1].1, 8);
    }

    #[test]
    fn pen_anchors_add_move_handle_and_remove() {
        let mut document = Document::new(400.0, 400.0);
        let mut node = Node::rect(0.0, 0.0, 1.0, 1.0);
        node.kind = "path".into();
        let id = document.add(node);
        assert_eq!(document.pen_add_anchor(&id, 10.0, 20.0).unwrap(), 0);
        assert_eq!(document.pen_add_anchor(&id, 60.0, 40.0).unwrap(), 1);
        document.pen_move_anchor(&id, 0, 5.0, -5.0).unwrap();
        document.pen_set_handle(&id, 1, true, 10.0, 0.0, true).unwrap();
        document.pen_set_closed(&id, true).unwrap();
        let anchors = document.nodes.iter().find(|node| node.id == id).unwrap().pen_anchors();
        assert_eq!(anchors.len(), 2);
        assert_eq!((anchors[0].x, anchors[0].y), (15.0, 15.0));
        assert_eq!(anchors[1].out_handle, (10.0, 0.0));
        assert_eq!(anchors[1].in_handle, (-10.0, 0.0));
        assert!(anchors[1].close);
        let node = document.nodes.iter().find(|node| node.id == id).unwrap();
        assert!(node.width >= 60.0);
        assert!(node.height >= 40.0);
        document.pen_remove_anchor(&id, 0).unwrap();
        assert_eq!(document.nodes.iter().find(|node| node.id == id).unwrap().pen_anchors().len(), 1);
        assert!(document.pen_remove_anchor(&id, 5).is_err());
        document.pen_set_closed(&id, false).unwrap();
        assert!(!document.nodes.iter().find(|node| node.id == id).unwrap()
            .pen_anchors().last().unwrap().close);
        assert!(document.pen_add_anchor("missing", 0.0, 0.0).is_err());
    }

    #[test]
    fn dropping_a_subtree_before_after_or_into() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let a = document.add_to(Node::rect(0.0, 0.0, 10.0, 10.0), &frame).unwrap();
        let b = document.add_to(Node::rect(0.0, 0.0, 10.0, 10.0), &frame).unwrap();
        let c = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));

        // c before a: it joins the frame's parent group right before a.
        assert!(document.move_subtree(&c, &a, DropPosition::Before).unwrap());
        assert!(document.validate().is_ok());
        let order = |document: &Document| document.nodes.iter().map(|node| node.id.clone()).collect::<Vec<_>>();
        assert_eq!(order(&document).iter().position(|id| id == &c).unwrap()
            < order(&document).iter().position(|id| id == &a).unwrap(), true);

        // c after a: it sits after a's subtree.
        assert!(document.move_subtree(&c, &a, DropPosition::After).unwrap());
        let nodes = order(&document);
        assert_eq!(nodes.iter().position(|id| id == &c).unwrap(),
            nodes.iter().position(|id| id == &a).unwrap() + 1);

        // c into the frame: parent becomes the frame and it lands after its subtree.
        assert!(document.move_subtree(&c, &frame, DropPosition::Into).unwrap());
        let node = document.nodes.iter().find(|node| node.id == c).unwrap();
        assert_eq!(node.parent_id.as_deref(), Some(frame.as_str()));
        assert!(document.validate().is_ok());
        assert!(document.move_subtree(&frame, &b, DropPosition::Into).is_err());
    }

    #[test]
    fn a_text_edit_session_is_one_undo_step() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::text(0.0, 0.0, "start"));
        let mut history = History::new(document);
        // Typing mutates only the draft, never the document or the history.
        let mut draft = String::from("start");
        for _ in 0..50 {
            draft.push('x');
        }
        // An empty history has nothing to undo while the draft is live.
        assert!(!history.undo());
        history.commit(|document| {
            let node = document.nodes.iter_mut().find(|node| node.id == id).unwrap();
            node.extra.insert("text".into(), Value::String(draft.clone()));
            Ok(())
        }).unwrap();
        assert_eq!(history.document().nodes[0].extra["text"], draft);
        assert!(history.undo());
        assert_eq!(history.document().nodes[0].extra["text"], "start");
        assert!(history.redo());
        assert_eq!(history.document().nodes[0].extra["text"], draft);

        // A cancelled session (no commit) leaves no entry behind.
        let mut cancelled = History::new(history.document().clone());
        let before = cancelled.document().nodes[0].extra["text"].clone();
        let mut draft = String::from("discarded");
        for _ in 0..10 {
            draft.push('y');
        }
        assert!(!cancelled.undo());
        assert_eq!(cancelled.document().nodes[0].extra["text"], before);
    }

    #[test]
    fn revisions_are_monotonic_and_not_serialized() {
        let mut document = Document::new(800.0, 600.0);
        let first = document.revision();
        document.touch();
        assert!(document.revision() > first);
        let mut history = History::new(document);
        let opened = history.document().revision();
        let id = history.document_mut().add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let during = history.document().revision();
        assert!(during > opened);
        history.commit(|document| document.move_nodes(&HashSet::from([id]), 5.0, 0.0)).unwrap();
        let committed = history.document().revision();
        assert!(committed > during);
        assert!(history.undo());
        let undone = history.document().revision();
        assert!(undone > committed, "undo must not reuse an old revision");
        assert!(history.redo());
        assert!(history.document().revision() > undone);
        // The revision is runtime state, not part of the saved document.
        let json = serde_json::to_value(history.document()).unwrap();
        assert!(json.get("revision").is_none());
        let restored: Document = serde_json::from_value(json).unwrap();
        assert_eq!(restored.revision(), 0);
    }

    #[test]
    fn revision_cache_rebuilds_only_when_the_revision_changes() {
        let cache: RevisionCache<u32> = RevisionCache::default();
        let builds = std::cell::Cell::new(0u32);
        let build = |revision: u64| cache.get_or_insert(revision, || {
            builds.set(builds.get() + 1);
            builds.get()
        });
        assert_eq!(build(1), 1);
        assert_eq!(build(1), 1);
        assert_eq!(builds.get(), 1);
        assert_eq!(build(2), 2);
        assert_eq!(builds.get(), 2);
        assert_eq!(build(1), 3, "an older revision is a miss, never a stale hit");
    }

    #[test]
    fn history_drops_the_oldest_entries_past_its_limit() {
        let mut document = Document::new(800.0, 600.0);
        let id = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let mut history = History::new(document);
        for _ in 0..(HISTORY_LIMIT + 20) {
            history.commit(|document| document.move_nodes(&HashSet::from([id.clone()]), 1.0, 0.0)).unwrap();
        }
        let mut undos = 0;
        while history.undo() {
            undos += 1;
        }
        assert_eq!(undos, HISTORY_LIMIT);
    }

    /// Deterministic LCG so a failing sequence is reproducible.
    struct Rng(u64);

    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            self.0
        }

        fn pick(&mut self, count: usize) -> usize {
            (self.next() >> 33) as usize % count.max(1)
        }
    }

    #[test]
    fn random_edit_sequences_keep_the_document_valid() {
        for seed in [7u64, 42, 1234] {
            let mut history = History::new(Document::new(800.0, 600.0));
            let initial = serde_json::to_string(history.document()).unwrap();
            history.commit(|document| {
                for index in 0..10 {
                    let mut node = Node::rect(index as f32 * 30.0, index as f32 * 20.0, 40.0, 30.0);
                    if index % 3 == 0 { node = Node::frame(node.x, node.y, 120.0, 90.0); }
                    document.add(node);
                }
                Ok(())
            }).unwrap();

            let mut rng = Rng(seed);
            // Stay below HISTORY_LIMIT so every step is still undoable.
            for step in 0..150 {
                let ids: Vec<String> = history.document().nodes.iter().map(|node| node.id.clone()).collect();
                if ids.is_empty() { break; }
                let id = ids[rng.pick(ids.len())].clone();
                let other = ids[rng.pick(ids.len())].clone();
                let operation = rng.pick(10);
                let before = serde_json::to_string(history.document()).unwrap();
                // Some operations are legitimately invalid for the picked ids.
                let result = history.commit(|document| match operation {
                    0 => document.move_nodes(&HashSet::from([id.clone()]), 3.0, -2.0),
                    1 => document.resize_subtree(&id, 10.0, 10.0, 40.0, 30.0),
                    2 => document.rotate_node(&id, 15.0),
                    3 => document.reorder(&id, true).map(|_| ()),
                    4 => document.group(&HashSet::from([id.clone(), other.clone()])).map(|_| ()),
                    5 => document.duplicate_subtrees(&HashSet::from([id.clone()])).map(|_| ()),
                    6 => document.remove_subtrees(&HashSet::from([id.clone()])),
                    7 => document.align_nodes(&HashSet::from([id.clone(), other.clone()]), "left"),
                    8 => document.distribute_nodes(&HashSet::from([id.clone(), other.clone()]), true),
                    _ => document.move_subtree(&id, &other, DropPosition::Into).map(|_| ()),
                });
                let after = serde_json::to_string(history.document()).unwrap();
                if result.is_err() && before != after {
                    panic!("orphan mutation at seed {seed} step {step} operation {operation}: {result:?}");
                }
                history.document().validate()
                    .unwrap_or_else(|error| panic!("seed {seed} step {step}: {error}"));
            }

            // Every step is undoable back to the document we started from.
            while history.undo() {}
            assert_eq!(serde_json::to_string(history.document()).unwrap(), initial, "seed {seed}");
        }
    }

    #[test]
    fn variant_axes_collect_values_and_cycle() {
        let mut document = Document::new(800.0, 600.0);
        document.extra.insert("components".into(), serde_json::json!({
            "comp-a": { "canvasId": "comp-a", "variantGroupId": "group", "variantName": "State=Default, Size=Small" },
            "comp-b": { "canvasId": "comp-b", "variantGroupId": "group", "variantName": "State=Hover, Size=Large" }
        }));
        assert_eq!(document.variant_axes("comp-a"), vec![
            ("State".to_string(), vec!["Default".to_string(), "Hover".to_string()]),
            ("Size".to_string(), vec!["Small".to_string(), "Large".to_string()]),
        ]);
        assert_eq!(document.next_variant_value("comp-a", "State", Some("Default")), Some("Hover".into()));
        assert_eq!(document.next_variant_value("comp-a", "State", Some("Hover")), Some("Default".into()));
        assert_eq!(document.next_variant_value("comp-a", "State", None), Some("Default".into()));
        assert_eq!(document.next_variant_value("comp-a", "Missing", None), None);
    }

    #[test]
    fn instance_variants_and_overrides_survive_a_voo_round_trip() {
        let mut document = Document::new(400.0, 300.0);
        let a = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let text = document.add(Node::text(0.0, 30.0, "Label"));
        let instance = document.create_component(&HashSet::from([a.clone(), text.clone()]))
            .unwrap().unwrap();
        let source = document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        // Add a second variant of the same group.
        let mut variant = document.extra["components"][&source].clone();
        variant["canvasId"] = Value::String("component-b".into());
        variant["variantGroupId"] = Value::String("group".into());
        variant["variantName"] = Value::String("State=Hover".into());
        document.extra["components"]["component-a"] = document.extra["components"][&source].clone();
        if let Some(map) = document.extra.get_mut("components").and_then(Value::as_object_mut) {
            map.get_mut(&source).unwrap()["variantGroupId"] = Value::String("group".into());
            map.get_mut(&source).unwrap()["variantName"] = Value::String("State=Default".into());
            map.insert("component-b".into(), variant);
        }
        let mut patch = serde_json::Map::new();
        patch.insert("text".into(), Value::String("Changed".into()));
        document.set_instance_override(&instance, &text, patch.clone()).unwrap();
        let mut properties = serde_json::Map::new();
        properties.insert("State".into(), Value::String("Hover".into()));
        document.set_instance_variant(&instance, &properties).unwrap();

        let path = std::env::temp_dir().join(format!("voo-instance-{}.voo", std::process::id()));
        let _ = std::fs::remove_file(&path);
        crate::voo::Project { path: path.clone(), document, assets: Vec::new() }.save().unwrap();
        let reopened = crate::voo::Project::open(&path).unwrap();
        let node = reopened.document.nodes.iter().find(|node| node.id == instance).unwrap();
        assert_eq!(node.extra["sourceCanvasId"], Value::String("component-b".into()));
        // Overrides whose layer still exists in the target variant survive.
        assert_eq!(reopened.document.instance_override_count(&instance), 1);
        // The layer override survives on the source layer when it still exists.
        let mut reopened = reopened;
        reopened.document.set_instance_override(&instance, &text, patch).unwrap();
        assert_eq!(reopened.document.instance_layer(&instance, &text).unwrap().extra["text"], "Changed");
        // A reset layer stays reset across another save/reopen.
        assert!(reopened.document.clear_instance_layer_override(&instance, &text).unwrap());
        reopened.save().unwrap();
        let again = crate::voo::Project::open(&path).unwrap();
        assert_eq!(again.document.instance_override_count(&instance), 0);
        // Old documents without instance fields fall back to defaults.
        let legacy: Node = serde_json::from_value(serde_json::json!({
            "id": "legacy", "kind": "canvasInstance", "x": 0, "y": 0,
            "width": 10, "height": 10, "sourceCanvasId": "component-a"
        })).unwrap();
        assert!(legacy.extra.get("instance").is_none());
        assert_eq!(again.document.instance_overrides("legacy").len(), 0);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn nested_component_axes_aggregate_without_cycles() {
        let mut document = Document::new(800.0, 600.0);
        document.extra.insert("components".into(), serde_json::json!({
            "outer": { "canvasId": "outer", "nodes": [
                { "id": "child", "kind": "canvasInstance", "x": 0, "y": 0, "width": 10, "height": 10,
                  "sourceCanvasId": "inner" }
            ]},
            "inner": { "canvasId": "inner", "variantGroupId": "group", "variantName": "Tone=Soft" },
            "inner-b": { "canvasId": "inner-b", "variantGroupId": "group", "variantName": "Tone=Loud" }
        }));
        assert_eq!(document.nested_variant_axes("outer"),
            vec![("Tone".to_string(), vec!["Soft".to_string(), "Loud".to_string()])]);
        assert_eq!(Document::axis_control(&["On".into(), "Off".into()]), "boolean");
        assert_eq!(Document::axis_control(&["Small".into(), "Large".into()]), "enum");
        // A component that contains itself terminates.
        if let Some(components) = document.extra.get_mut("components").and_then(Value::as_object_mut) {
            components["inner"]["nodes"] = serde_json::json!([
                { "id": "loop", "kind": "canvasInstance", "sourceCanvasId": "outer" }
            ]);
        }
        assert_eq!(document.nested_variant_axes("outer"),
            vec![("Tone".to_string(), vec!["Soft".to_string(), "Loud".to_string()])]);
    }

    #[test]
    fn alt_measure_reports_gaps_between_boxes() {
        let side_by_side = measure_gaps((0.0, 0.0, 100.0, 50.0), (150.0, 10.0, 50.0, 30.0));
        assert_eq!(side_by_side.len(), 1);
        let gap = side_by_side[0];
        assert!(gap.horizontal);
        assert_eq!((gap.from, gap.to, gap.gap), (100.0, 150.0, 50.0));
        let stacked = measure_gaps((0.0, 0.0, 50.0, 50.0), (10.0, 80.0, 30.0, 20.0));
        assert!(stacked.iter().any(|guide| !guide.horizontal && guide.gap == 30.0));
        let inside = measure_gaps((10.0, 10.0, 20.0, 20.0), (0.0, 0.0, 100.0, 100.0));
        assert_eq!(inside.len(), 4);
        assert_eq!(inside.iter().filter(|guide| guide.gap == 10.0).count(), 2);
        assert_eq!(inside.iter().filter(|guide| guide.gap == 70.0).count(), 2);
        // The parent is measured with the same edges when it is the second box.
        assert_eq!(measure_gaps((0.0, 0.0, 100.0, 100.0), (10.0, 10.0, 20.0, 20.0)).len(), 4);
        assert!(measure_gaps((0.0, 0.0, 10.0, 10.0), (0.0, 0.0, 10.0, 10.0)).is_empty());
        assert!(measure_gaps((0.0, 0.0, 0.0, 10.0), (5.0, 0.0, 10.0, 10.0)).is_empty());
    }

    #[test]
    fn spacing_snaps_center_a_box_between_neighbours() {
        let mut document = Document::new(1000.0, 200.0);
        document.add(Node::rect(100.0, 0.0, 50.0, 100.0));
        document.add(Node::rect(250.0, 0.0, 50.0, 100.0));
        let moving = document.add(Node::rect(0.0, 0.0, 40.0, 40.0));
        // Between the two neighbours the equal gaps are (100 - 40) / 2 = 30,
        // so the box lands at x=180.
        let snap = document.snap_move(&HashSet::from([moving]), 175.0, 0.0, 8.0);
        assert!((snap.dx - 180.0).abs() < 0.01, "{:?}", snap.dx);
        assert_eq!(snap.spacings.len(), 2);
        assert!(snap.spacings.iter().all(|spacing| (spacing.gap - 30.0).abs() < 0.01));
        assert!(snap.spacings.iter().all(|spacing| spacing.horizontal));
        // Far away nothing snaps.
        let snap = document.snap_move(&HashSet::from(["missing".to_string()]), 0.0, 0.0, 8.0);
        assert!(snap.spacings.is_empty());
    }

    #[test]
    fn every_alignment_edge_is_accepted() {
        let mut document = Document::new(400.0, 300.0);
        let a = document.add(Node::rect(10.0, 10.0, 20.0, 20.0));
        let b = document.add(Node::rect(100.0, 80.0, 30.0, 10.0));
        for edge in ALIGN_EDGES {
            document.align_nodes(&HashSet::from([a.clone(), b.clone()]), edge).unwrap();
        }
        assert!(document.align_nodes(&HashSet::from([a, b]), "diagonal").is_err());
    }

    #[test]
    fn multi_root_drops_keep_order_and_reject_cycles() {
        let mut document = Document::new(800.0, 600.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let a = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let b = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let c = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        // Move a and b into the frame: relative order is kept.
        document.move_subtrees(&HashSet::from([a.clone(), b.clone()]), &frame, DropPosition::Into).unwrap();
        assert!(document.validate().is_ok());
        let order: Vec<String> = document.nodes.iter().map(|node| node.id.clone()).collect();
        let position = |id: &str| order.iter().position(|entry| entry == id).unwrap();
        assert!(position(&a) < position(&b));
        assert_eq!(document.nodes.iter().find(|node| node.id == a).unwrap().parent_id.as_deref(), Some(frame.as_str()));
        // The target may not sit inside the moved subtree (a is in the frame).
        assert!(document.move_subtrees(&HashSet::from([frame.clone()]), &a, DropPosition::Before).is_err());
        assert!(document.validate().is_ok());
        // Dropping after a target keeps the block order too.
        document.move_subtrees(&HashSet::from([a.clone(), b.clone()]), &c, DropPosition::After).unwrap();
        let order: Vec<String> = document.nodes.iter().map(|node| node.id.clone()).collect();
        let position = |id: &str| order.iter().position(|entry| entry == id).unwrap();
        assert!(position(&c) < position(&a) && position(&a) < position(&b));
        // Dropping onto a moved node is a no-op.
        assert!(!document.move_subtrees(&HashSet::from([a.clone()]), &a, DropPosition::Before).unwrap());
    }

    #[test]
    fn swapping_to_an_incompatible_component_reports_dropped_overrides() {
        let mut document = Document::new(400.0, 300.0);
        let a = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let instance = document.create_component(&HashSet::from([a.clone()])).unwrap().unwrap();
        let first = document.nodes.iter().find(|node| node.id == instance).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        let b = document.add(Node::rect(50.0, 50.0, 10.0, 10.0));
        let other = document.create_component(&HashSet::from([b.clone()])).unwrap().unwrap();
        let second = document.nodes.iter().find(|node| node.id == other).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();

        let mut patch = serde_json::Map::new();
        patch.insert("fill".into(), Value::String("#ff0000".into()));
        document.set_instance_override(&instance, &a, patch).unwrap();
        let dropped = document.swap_instance_source_mapped(&instance, &second).unwrap();
        assert_eq!(dropped, vec![a.clone()]);
        assert_eq!(document.instance_override_count(&instance), 0);
        // Invalid components never modify the document.
        let before = serde_json::to_string(&document).unwrap();
        assert!(document.swap_instance_source_mapped(&instance, "missing").is_err());
        assert_eq!(serde_json::to_string(&document).unwrap(), before);
        let _ = first;
    }

    #[test]
    fn nested_instance_overrides_resolve_outer_last() {
        let mut document = Document::new(400.0, 300.0);
        let text = document.add(Node::text(0.0, 0.0, "base"));
        let inner = document.create_component(&HashSet::from([text.clone()])).unwrap().unwrap();
        let mut patch = Map::new();
        patch.insert("text".into(), Value::String("inner".into()));
        document.set_instance_override(&inner, &text, patch).unwrap();
        let frame = document.add(Node::frame(0.0, 0.0, 50.0, 50.0));
        let outer = document.create_component(&HashSet::from([inner.clone(), frame]))
            .unwrap().unwrap();
        let mut patch = Map::new();
        patch.insert("text".into(), Value::String("outer".into()));
        document.set_instance_override(&outer, &inner, patch).unwrap();

        let texts = |document: &Document| -> Vec<String> {
            document.expanded().nodes.iter().filter(|node| node.kind == "text")
                .map(|node| node.extra.get("text").and_then(Value::as_str).unwrap_or("").to_owned())
                .collect()
        };
        // Outer explicit override wins over the inner one.
        assert_eq!(texts(&document), vec!["outer".to_string()]);
        // Without it the inner override applies.
        document.clear_instance_overrides(&outer).unwrap();
        assert_eq!(texts(&document), vec!["inner".to_string()]);
        // A component that contains itself terminates.
        let source = document.nodes.iter().find(|node| node.id == outer).unwrap()
            .extra["sourceCanvasId"].as_str().unwrap().to_owned();
        if let Some(components) = document.extra.get_mut("components").and_then(Value::as_object_mut) {
            let mut component = components[&source].clone();
            if let Some(nodes) = component.get_mut("nodes").and_then(Value::as_array_mut) {
                nodes.push(serde_json::json!({
                    "id": "loop", "kind": "canvasInstance", "x": 0, "y": 0,
                    "width": 10, "height": 10, "sourceCanvasId": source
                }));
            }
            components.insert(source, component);
        }
        let _ = document.expanded();
    }

    #[test]
    fn clearing_one_layer_override_keeps_the_others() {
        let mut document = Document::new(400.0, 300.0);
        let a = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let b = document.add(Node::rect(0.0, 30.0, 20.0, 20.0));
        let instance = document.create_component(&HashSet::from([a.clone(), b.clone()])).unwrap().unwrap();
        for layer in [&a, &b] {
            let mut patch = Map::new();
            patch.insert("fill".into(), Value::String("#ff0000".into()));
            document.set_instance_override(&instance, layer, patch).unwrap();
        }
        assert_eq!(document.instance_override_count(&instance), 2);
        assert!(document.clear_instance_layer_override(&instance, &a).unwrap());
        assert_eq!(document.instance_override_count(&instance), 1);
        assert!(document.instance_overrides(&instance).contains_key(&b));
        // Nothing to remove: no change reported.
        assert!(!document.clear_instance_layer_override(&instance, &a).unwrap());
        assert!(document.clear_instance_layer_override("missing", &a).is_err());
    }

    #[test]
    fn hit_testing_skips_locked_layers_and_locked_groups() {
        let mut document = Document::new(200.0, 200.0);
        let below = document.add(Node::rect(0.0, 0.0, 50.0, 50.0));
        let above = document.add(Node::rect(0.0, 0.0, 50.0, 50.0));
        assert_eq!(document.hit_test(10.0, 10.0).map(|node| node.id.clone()), Some(above.clone()));
        document.set_locked(&above, true).unwrap();
        assert_eq!(document.hit_test(10.0, 10.0).map(|node| node.id.clone()), Some(below));

        // A lock on a group reaches every child inside it.
        let frame = document.add(Node::frame(100.0, 100.0, 80.0, 80.0));
        let child = document.add_to(Node::rect(110.0, 110.0, 20.0, 20.0), &frame).unwrap();
        assert_eq!(document.hit_test(115.0, 115.0).map(|node| node.id.clone()), Some(child));
        document.set_locked(&frame, true).unwrap();
        assert!(document.hit_test(115.0, 115.0).is_none());
    }

    #[test]
    fn hit_stack_lists_every_overlapping_layer_topmost_first() {
        let mut document = Document::new(200.0, 200.0);
        let bottom = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        let middle = document.add(Node::rect(10.0, 10.0, 100.0, 100.0));
        let top = document.add(Node::rect(20.0, 20.0, 100.0, 100.0));
        assert_eq!(document.hit_stack(30.0, 30.0), vec![top.clone(), middle.clone(), bottom.clone()]);
        assert_eq!(document.hit_test(30.0, 30.0).map(|node| node.id.clone()), Some(top.clone()));
        // Locked layers are skipped, exactly like hit_test.
        document.set_locked(&top, true).unwrap();
        assert_eq!(document.hit_stack(30.0, 30.0), vec![middle, bottom]);
    }

    #[test]
    fn hit_testing_skips_transparent_corners_of_a_rotated_ellipse_mask() {
        let mut document = Document::new(100.0, 100.0);
        let background = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        let mut mask = Node::ellipse(10.0, 30.0, 80.0, 40.0);
        mask.extra.insert("isMask".into(), Value::Bool(true));
        mask.extra.insert("rotation".into(), Value::from(90.0));
        let base = document.add(mask);
        let clipped = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        document.set_clip_to(&clipped, Some(&base)).unwrap();

        // After rotation the vertical radius is 40 and the horizontal radius is 20.
        assert_eq!(document.hit_test(50.0, 15.0).map(|node| &node.id), Some(&clipped));
        assert_eq!(document.hit_test(35.0, 15.0).map(|node| &node.id), Some(&background));
        assert_eq!(document.hit_stack(35.0, 15.0), vec![background]);
    }

    #[test]
    fn hit_testing_skips_transparent_corners_of_a_rounded_rect_mask() {
        let mut document = Document::new(100.0, 100.0);
        let background = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        let mut mask = Node::rect(10.0, 30.0, 80.0, 40.0);
        mask.extra.insert("isMask".into(), Value::Bool(true));
        mask.extra.insert("cornerRadius".into(), Value::from(10.0));
        let base = document.add(mask);
        let clipped = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        document.set_clip_to(&clipped, Some(&base)).unwrap();

        assert_eq!(document.hit_test(11.0, 31.0).map(|node| &node.id), Some(&background));
        assert_eq!(document.hit_stack(89.0, 69.0), vec![background.clone()]);
        assert_eq!(document.hit_stack(14.0, 32.0), vec![clipped.clone(), background.clone()]);

        let mask = document.nodes.iter_mut().find(|node| node.id == base).unwrap();
        mask.extra.insert("cornerRadius".into(), serde_json::json!({"tl": 10}));
        mask.extra.insert("rotation".into(), Value::from(90.0));
        // The local top-left corner rotates to the top right. The other corners stay square.
        assert_eq!(document.hit_stack(69.0, 11.0), vec![background.clone()]);
        assert_eq!(document.hit_stack(31.0, 11.0), vec![clipped, background]);
    }

    #[test]
    fn hit_testing_skips_unpainted_areas_of_a_path_mask() {
        let mut document = Document::new(100.0, 100.0);
        let background = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        let mut mask = Node::rect(10.0, 10.0, 80.0, 80.0);
        mask.kind = "path".into();
        mask.extra.insert("points".into(), serde_json::json!([
            {"x": 0.0, "y": 0.0, "close": false},
            {"x": 80.0, "y": 0.0, "close": false},
            {"x": 80.0, "y": 80.0, "close": true}
        ]));
        mask.extra.insert("isMask".into(), Value::Bool(true));
        let base = document.add(mask);
        let clipped = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        document.set_clip_to(&clipped, Some(&base)).unwrap();

        // The pen path paints one triangle; the other half of its bounding box
        // is transparent and must not take the click.
        assert_eq!(document.hit_test(70.0, 30.0).map(|node| &node.id), Some(&clipped));
        assert_eq!(document.hit_test(20.0, 70.0).map(|node| &node.id), Some(&background));
        assert_eq!(document.hit_stack(20.0, 70.0), vec![background.clone()]);

        // Rotation follows the painted path, not the stored box.
        let mask = document.nodes.iter_mut().find(|node| node.id == base).unwrap();
        mask.extra.insert("rotation".into(), Value::from(90.0));
        assert_eq!(document.hit_test(70.0, 70.0).map(|node| &node.id), Some(&clipped));
        assert_eq!(document.hit_stack(30.0, 60.0), vec![background]);
    }

    #[test]
    fn hit_testing_respects_disabled_frame_clipping_for_a_layer_and_its_mask() {
        let mut document = Document::new(200.0, 200.0);
        let mut frame = Node::frame(0.0, 0.0, 50.0, 50.0);
        frame.extra.insert("clipContent".into(), Value::Bool(false));
        let frame = document.add(frame);
        let base = document.add_to(Node::rect(0.0, 0.0, 80.0, 80.0), &frame).unwrap();
        let clipped = document.add_to(Node::rect(0.0, 0.0, 100.0, 100.0), &frame).unwrap();
        document.set_clip_to(&clipped, Some(&base)).unwrap();

        assert_eq!(document.hit_test(60.0, 60.0).map(|node| &node.id), Some(&clipped));
        assert_eq!(document.hit_stack(60.0, 60.0), vec![clipped, base]);
        assert!(document.hit_stack(90.0, 90.0).is_empty(), "outside the mask");
    }

    #[test]
    fn hit_testing_allows_a_mask_and_layer_to_share_a_frame() {
        let mut document = Document::new(200.0, 200.0);
        let frame = document.add(Node::frame(0.0, 0.0, 50.0, 50.0));
        let base = document.add_to(Node::rect(0.0, 0.0, 80.0, 80.0), &frame).unwrap();
        let clipped = document.add_to(Node::rect(0.0, 0.0, 100.0, 100.0), &frame).unwrap();
        document.set_clip_to(&clipped, Some(&base)).unwrap();

        assert_eq!(document.hit_test(10.0, 10.0).map(|node| &node.id), Some(&clipped));
        assert!(document.hit_stack(10.0, 10.0).contains(&clipped));
        assert!(document.hit_stack(60.0, 60.0).is_empty(), "outside the shared frame");
    }

    #[test]
    fn hit_testing_respects_the_coverage_of_a_clipping_mask() {
        let mut document = Document::new(200.0, 200.0);
        // A small base with a much larger layer clipped into it: only the base's
        // coverage paints, so the part of the clipped layer outside it must not
        // take the click.
        let base = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let clipped = document.add(Node::rect(0.0, 0.0, 100.0, 100.0));
        document.set_clip_to(&clipped, Some(&base)).unwrap();
        assert_eq!(document.hit_test(10.0, 10.0).map(|node| node.id.clone()), Some(clipped.clone()));
        assert!(document.hit_test(80.0, 80.0).is_none(), "outside the base's coverage");
        assert!(!document.hit_stack(80.0, 80.0).contains(&clipped));

        // Clipping nests: a base clipped into a narrower base only covers their
        // intersection, like the web editor's `maskContains` recursion.
        let outer = document.add(Node::rect(0.0, 0.0, 10.0, 100.0));
        document.set_clip_to(&base, Some(&outer)).unwrap();
        let stack = document.hit_stack(5.0, 10.0);
        assert!(stack.contains(&clipped), "inside every base: {stack:?}");
        // At 15 the outer base has ended: the clipped layer and the base it is
        // clipped into are both unpickable, and the outer base does not reach.
        assert!(document.hit_test(15.0, 10.0).is_none(), "outside the outer base");
        assert!(!document.hit_stack(15.0, 10.0).contains(&clipped));
    }

    #[test]
    fn a_locked_layer_refuses_edits_until_unlocked() {
        let mut document = Document::new(200.0, 200.0);
        let id = document.add(Node::rect(10.0, 10.0, 40.0, 40.0));
        document.set_locked(&id, true).unwrap();
        let roots = HashSet::from([id.clone()]);
        assert!(document.move_nodes(&roots, 5.0, 0.0).is_err());
        assert!(document.resize_subtree(&id, 10.0, 10.0, 50.0, 40.0).is_err());
        assert!(document.rotate_selection(&roots, 15.0).is_err());
        assert!(document.set_rotation(&id, 15.0).is_err());
        assert!(document.remove_subtrees(&roots).is_err());
        assert!(document.duplicate_subtrees(&roots).is_err());
        assert!(document.reorder(&id, true).is_err());
        assert!(document.nodes_in_rect(0.0, 0.0, 100.0, 100.0).is_empty());

        document.set_locked(&id, false).unwrap();
        assert!(document.move_nodes(&roots, 5.0, 0.0).is_ok());
    }

    #[test]
    fn a_position_lock_freezes_geometry_but_allows_structure_edits() {
        let mut document = Document::new(200.0, 200.0);
        let id = document.add(Node::rect(10.0, 10.0, 40.0, 40.0));
        document.set_lock_position(&id, true).unwrap();
        let roots = HashSet::from([id.clone()]);
        assert!(document.move_nodes(&roots, 5.0, 0.0).is_err());
        assert!(document.resize_subtree(&id, 10.0, 10.0, 50.0, 40.0).is_err());
        assert!(document.rotate_selection(&roots, 15.0).is_err());
        assert!(document.set_rotation(&id, 15.0).is_err());
        // Stacking and structure are not geometry: the web editor still
        // duplicates or deletes a position-locked layer.
        assert!(document.duplicate_subtrees(&roots).is_ok());
        assert!(document.remove_subtrees(&roots).is_ok());
    }

    #[test]
    fn serde_preserves_unknown_document_and_node_fields() {
        let input = serde_json::json!({
            "width": 800, "height": 600, "backgroundColor": "#525252", "isCanvasRoot": true,
            "futureDocumentValue": {"keep": true},
            "nodes": [{"id": "r", "kind": "rect", "x": 1, "y": 2, "width": 30, "height": 40,
                "fill": "#123456", "futureNodeValue": [1, 2, 3]}]
        });
        let document: Document = serde_json::from_value(input.clone()).unwrap();
        let output = serde_json::to_value(document).unwrap();
        assert_eq!(output["futureDocumentValue"], input["futureDocumentValue"]);
        assert_eq!(output["nodes"][0]["futureNodeValue"], input["nodes"][0]["futureNodeValue"]);
        assert_eq!(output["nodes"][0]["opacity"], 1.0);
        assert_eq!(output["nodes"][0]["visible"], true);
    }
}
