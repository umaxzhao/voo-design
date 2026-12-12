//! Import SVG files into the native document model.
//!
//! The flat node list stores each path as a list of absolute drawing commands
//! (`svgPath` in the node's extra map), so fills and strokes both survive as
//! nodes the painter and exporter already understand. Strokes are outlined
//! with tiny-skia before conversion because the painter only fills paths.

use crate::document::{Document, Node};
use crate::voo::Asset;
use resvg::tiny_skia::{Path as TinyPath, PathSegment, Transform};
use resvg::usvg::{self, ImageKind, Node as UsvgNode, Paint};
use serde_json::{Value, json};

pub fn import_svg(text: &str) -> Result<(Document, Vec<Asset>), String> {
    let mut options = usvg::Options::default();
    options.fontdb_mut().load_system_fonts();
    let tree = usvg::Tree::from_str(text, &options).map_err(|error| error.to_string())?;
    let size = tree.size();
    let mut document = Document::new(size.width(), size.height());
    document.background_color = "#00000000".into();
    let mut assets = Vec::new();
    walk(tree.root(), &mut document, &mut assets);
    document.validate()?;
    Ok((document, assets))
}

fn walk(group: &usvg::Group, document: &mut Document, assets: &mut Vec<Asset>) {
    for node in group.children() {
        match node {
            UsvgNode::Group(child) => {
                let base = child.abs_transform();
                let clip = child.clip_path()
                    .map(|clip| add_mask_container(base, clip.root(), None, document));
                let mask = child.mask()
                    .map(|mask| add_mask_container(base, mask.root(), Some(mask.kind()), document));
                // SVG applies the mask first and the clip after it, so the mask
                // container is itself clipped by the clip container.
                if let (Some(mask_id), Some(clip_id)) = (&mask, &clip) {
                    if let Some(container) = document.nodes.iter_mut().find(|node| node.id == *mask_id) {
                        container.extra.insert("clipTo".into(), Value::String(clip_id.clone()));
                    }
                }
                let container = mask.or(clip);
                let start = document.nodes.len();
                walk(child, document, assets);
                if let Some(container) = container {
                    for node in &mut document.nodes[start..] {
                        if node.parent_id.is_none() && !node.is_mask() && node.clip_to().is_none() {
                            node.extra.insert("clipTo".into(), Value::String(container.clone()));
                        }
                    }
                }
            }
            UsvgNode::Path(path) => add_path(path, document),
            UsvgNode::Image(image) => add_image(image, document, assets),
            UsvgNode::Text(text) => add_text(text, document),
        }
    }
}

/// Convert usvg text chunks into editable text nodes. The first span of a
/// chunk provides the style; mixed-style chunks keep their full text but one
/// style. Positions are baselines, converted to the node's top-left box.
/// Rotation, skew and mirror of a matrix, kept on nodes whose geometry is not
/// baked (paths are transformed point by point instead).
#[derive(Debug, PartialEq)]
struct TransformParts {
    rotation: f32,
    skew: f32,
    mirrored: bool,
}

fn transform_parts(transform: Transform) -> TransformParts {
    let (a, b, c, d) = (transform.sx, transform.ky, transform.kx, transform.sy);
    let scale_x = (a * a + b * b).sqrt();
    if scale_x < 1e-6 {
        return TransformParts { rotation: 0.0, skew: 0.0, mirrored: a * d - b * c < 0.0 };
    }
    let (cos, sin) = (a / scale_x, b / scale_x);
    let rotation = sin.atan2(cos).to_degrees();
    // Remove the rotation: what remains is a shear plus a y scale.
    let shear = c * cos + d * sin;
    let scale_y = (-c * sin + d * cos).abs().max(1e-6);
    TransformParts {
        rotation,
        skew: (shear / scale_y).atan().to_degrees(),
        mirrored: a * d - b * c < 0.0,
    }
}

fn apply_transform_parts(node: &mut Node, transform: &Transform) {
    let parts = transform_parts(*transform);
    if parts.rotation.abs() > 0.01 {
        node.extra.insert("rotation".into(), Value::from(parts.rotation));
    }
    if parts.skew.abs() > 0.01 {
        node.extra.insert("skew".into(), Value::from(parts.skew));
    }
    if parts.mirrored {
        node.extra.insert("flipH".into(), Value::Bool(true));
    }
}

fn add_text(text: &usvg::Text, document: &mut Document) {
    let transform = text.abs_transform();
    for chunk in text.chunks() {
        let content = chunk.text();
        if content.trim().is_empty() {
            continue;
        }
        let span = chunk.spans().first();
        let font_size = span.map(|span| span.font_size().get()).unwrap_or(16.0);
        let fill = span.and_then(|span| span.fill()).and_then(|fill| match fill.paint() {
            Paint::Color(color) => Some(*color),
            _ => None,
        });
        let color = fill.map(|color| format!("#{:02x}{:02x}{:02x}", color.red, color.green, color.blue))
            .unwrap_or_else(|| "#000000".into());
        let width = (content.chars().count() as f32 * font_size * 0.6).max(font_size);
        let baseline_x = chunk.x().unwrap_or(transform.tx);
        let baseline_y = chunk.y().unwrap_or(transform.ty);
        let x = match chunk.anchor() {
            usvg::TextAnchor::Middle => baseline_x - width / 2.0,
            usvg::TextAnchor::End => baseline_x - width,
            _ => baseline_x,
        };

        let mut node = Node::rect(x, baseline_y - font_size * 0.8, width, font_size * 1.25);
        node.kind = "text".into();
        node.fill = Some(color);
        apply_transform_parts(&mut node, &transform);
        node.extra.insert("text".into(), Value::String(content.to_owned()));
        node.extra.insert("fontSize".into(), Value::from(font_size));
        if let Some(span) = span {
            if let Some(family) = family_name(span.font()) {
                node.extra.insert("fontFamily".into(), Value::String(family));
            }
            node.extra.insert("fontWeight".into(), Value::from(f32::from(span.font().weight())));
            if matches!(span.font().style(), usvg::FontStyle::Italic | usvg::FontStyle::Oblique) {
                node.extra.insert("italic".into(), Value::Bool(true));
            }
        }
        document.add(node);
    }
}

fn family_name(font: &usvg::Font) -> Option<String> {
    font.families().iter().find_map(|family| Some(match family {
        usvg::FontFamily::Named(name) => name.clone(),
        usvg::FontFamily::Serif => "serif".into(),
        usvg::FontFamily::SansSerif => "sans-serif".into(),
        usvg::FontFamily::Monospace => "monospace".into(),
        usvg::FontFamily::Cursive => "cursive".into(),
        usvg::FontFamily::Fantasy => "fantasy".into(),
    }))
}

/// Import a clip path or mask as an invisible container that `clipTo`
/// references. A mask keeps its luminance/alpha kind.
fn add_mask_container(base: Transform, content: &usvg::Group, mask_type: Option<usvg::MaskType>, document: &mut Document) -> String {
    let mut container = Node::frame(0.0, 0.0, 1.0, 1.0);
    container.kind = "group".into();
    container.is_frame = false;
    container.fill = None;
    container.extra.remove("clipContent");
    container.extra.insert("isMask".into(), Value::Bool(true));
    if let Some(mask_type) = mask_type {
        let kind = match mask_type {
            usvg::MaskType::Luminance => "luminance",
            usvg::MaskType::Alpha => "alpha",
        };
        container.extra.insert("maskType".into(), Value::String(kind.into()));
    }
    let id = document.add(container);
    walk_clip(content, base, document, &id);

    let children: Vec<(f32, f32, f32, f32)> = document.nodes.iter()
        .filter(|node| node.parent_id.as_deref() == Some(id.as_str()))
        .map(|node| (node.x, node.y, node.width, node.height))
        .collect();
    if !children.is_empty() {
        let left = children.iter().map(|child| child.0).fold(f32::INFINITY, f32::min);
        let top = children.iter().map(|child| child.1).fold(f32::INFINITY, f32::min);
        let right = children.iter().map(|child| child.0 + child.2).fold(f32::NEG_INFINITY, f32::max);
        let bottom = children.iter().map(|child| child.1 + child.3).fold(f32::NEG_INFINITY, f32::max);
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == id) {
            node.x = left;
            node.y = top;
            node.width = (right - left).max(1.0);
            node.height = (bottom - top).max(1.0);
        }
    }
    id
}

fn walk_clip(group: &usvg::Group, base: Transform, document: &mut Document, parent: &str) {
    for node in group.children() {
        match node {
            UsvgNode::Group(child) => walk_clip(child, base, document, parent),
            UsvgNode::Path(path) => add_path_with(
                path, base.pre_concat(path.abs_transform()), document, Some(parent)),
            _ => {}
        }
    }
}

fn add_image(image: &usvg::Image, document: &mut Document, assets: &mut Vec<Asset>) {
    if !image.is_visible() {
        return;
    }
    // abs_bounding_box() disagrees with the transform for centered images, so
    // derive the canvas box from the object box and its absolute transform.
    let Some(bounds) = image.bounding_box().transform(image.abs_transform()) else {
        return;
    };
    let (bytes, mime) = match image.kind() {
        ImageKind::PNG(data) => (data.as_ref().clone(), "image/png"),
        ImageKind::JPEG(data) => (data.as_ref().clone(), "image/jpeg"),
        ImageKind::GIF(data) => (data.as_ref().clone(), "image/gif"),
        ImageKind::WEBP(data) => (data.as_ref().clone(), "image/webp"),
        _ => return,
    };
    let asset_id = format!("svg-image-{}", assets.len());
    assets.push(Asset { id: asset_id.clone(), mime: mime.to_owned(), bytes });
    let mut node = Node::rect(bounds.x(), bounds.y(), bounds.width(), bounds.height());
    node.kind = "image".into();
    node.fill = None;
    node.extra.insert("imageId".into(), Value::String(asset_id));
    apply_transform_parts(&mut node, &image.abs_transform());
    document.add(node);
}

fn add_path(path: &usvg::Path, document: &mut Document) {
    add_path_with(path, path.abs_transform(), document, None);
}

fn add_path_with(path: &usvg::Path, transform: Transform, document: &mut Document, parent: Option<&str>) {
    if !path.is_visible() {
        return;
    }
    if let Some(fill) = path.fill() {
        if let Some(data) = path.data().clone().transform(transform) {
            push_node(document, &data, transform, fill.paint(), fill.opacity().get(), parent);
        }
    }
    if let Some(stroke) = path.stroke() {
        let outline = stroke.to_tiny_skia();
        if let Some(data) = path.data().clone().transform(transform)
            .and_then(|data| data.stroke(&outline, 1.0))
        {
            push_node(document, &data, transform, stroke.paint(), stroke.opacity().get(), parent);
        }
    }
}

/// Convert tiny-skia segments to compact JSON commands. Quadratics become
/// cubics so the painter only needs move/line/cubic/close.
fn segments_of(data: &TinyPath) -> Option<Vec<Value>> {
    let mut out = Vec::new();
    let mut last = (0.0f32, 0.0f32);
    let mut start = (0.0f32, 0.0f32);
    for segment in data.segments() {
        match segment {
            PathSegment::MoveTo(point) => {
                out.push(json!(["M", point.x, point.y]));
                last = (point.x, point.y);
                start = last;
            }
            PathSegment::LineTo(point) => {
                out.push(json!(["L", point.x, point.y]));
                last = (point.x, point.y);
            }
            PathSegment::QuadTo(control, point) => {
                let first = (last.0 + 2.0 / 3.0 * (control.x - last.0),
                    last.1 + 2.0 / 3.0 * (control.y - last.1));
                let second = (point.x + 2.0 / 3.0 * (control.x - point.x),
                    point.y + 2.0 / 3.0 * (control.y - point.y));
                out.push(json!(["C", first.0, first.1, second.0, second.1, point.x, point.y]));
                last = (point.x, point.y);
            }
            PathSegment::CubicTo(first, second, point) => {
                out.push(json!(["C", first.x, first.y, second.x, second.y, point.x, point.y]));
                last = (point.x, point.y);
            }
            PathSegment::Close => {
                out.push(json!(["Z"]));
                last = start;
            }
        }
    }
    (!out.is_empty()).then_some(out)
}

fn hex_color(color: usvg::Color) -> String {
    format!("#{:02x}{:02x}{:02x}", color.red, color.green, color.blue)
}

/// usvg has already composed objectBoundingBox units into the paint transform.
/// Project the ramp into the same document coordinates as the flattened path.
fn linear_paint(gradient: &usvg::LinearGradient, path: Transform, bounds: resvg::tiny_skia::Rect) -> Option<String> {
    use std::fmt::Write;
    let matrix = path.pre_concat(gradient.transform());
    let inverse = matrix.invert()?;
    let mut start = resvg::tiny_skia::Point::from_xy(gradient.x1(), gradient.y1());
    matrix.map_point(&mut start);
    let dx = gradient.x2() - gradient.x1();
    let dy = gradient.y2() - gradient.y1();
    // The gradient is the normal to a line of equal colour. Under nonuniform
    // scale/skew the normal transforms by the inverse transpose, not by M.
    let nx = inverse.sx * dx + inverse.ky * dy;
    let ny = inverse.kx * dx + inverse.sy * dy;
    let scale = (dx * dx + dy * dy) / (nx * nx + ny * ny);
    let (vx, vy) = (nx * scale, ny * scale);
    let x1 = (start.x - bounds.x()) / bounds.width() * 100.0;
    let y1 = (start.y - bounds.y()) / bounds.height() * 100.0;
    let x2 = x1 + vx / bounds.width() * 100.0;
    let y2 = y1 + vy / bounds.height() * 100.0;
    if ![x1, y1, x2, y2].iter().all(|v| v.is_finite()) || (x1 == x2 && y1 == y2) {
        return None;
    }
    let mut paint = format!("linear-gradient({}deg", vy.atan2(vx).to_degrees() + 90.0);
    for stop in gradient.stops() {
        let alpha = (stop.opacity().get() * 255.0).round() as u8;
        write!(paint, ", {}", hex_color(stop.color())).unwrap();
        if alpha != 255 { write!(paint, "{alpha:02x}").unwrap(); }
        write!(paint, " {}%", stop.offset().get() * 100.0).unwrap();
    }
    write!(paint, ") /* voo-gradient-line: {x1}% {y1}% {x2}% {y2}% */").unwrap();
    Some(paint)
}

fn paint_value(paint: &Paint, transform: Transform, bounds: resvg::tiny_skia::Rect) -> Option<String> {
    match paint {
        Paint::Color(color) => Some(hex_color(*color)),
        Paint::LinearGradient(gradient) => linear_paint(gradient, transform, bounds)
            .or_else(|| gradient.stops().last().map(|stop| hex_color(stop.color()))),
        Paint::RadialGradient(gradient) => gradient.stops().first().map(|stop| hex_color(stop.color())),
        Paint::Pattern(_) => None,
    }
}

fn push_node(document: &mut Document, data: &TinyPath, transform: Transform, paint: &Paint, opacity: f32, parent: Option<&str>) {
    let Some(bounds) = data.compute_tight_bounds() else { return };
    let Some(paint) = paint_value(paint, transform, bounds) else { return };
    let Some(segments) = segments_of(data) else { return };
    let mut node = Node::rect(bounds.x(), bounds.y(), bounds.width(), bounds.height());
    node.kind = "path".into();
    node.fill = Some(paint);
    node.opacity = opacity.clamp(0.0, 1.0);
    node.extra.insert("svgPath".into(), Value::Array(segments));
    node.parent_id = parent.map(str::to_owned);
    document.add(node);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_embedded_bitmaps_as_image_nodes_and_assets() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        let svg = format!(r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30">
            <image href="data:image/png;base64,{png}" x="5" y="6" width="20" height="10"/>
        </svg>"##);
        let (document, assets) = import_svg(&svg).unwrap();
        assert_eq!(document.nodes.len(), 1);
        assert_eq!(assets.len(), 1);
        assert_eq!(assets[0].mime, "image/png");
        let node = &document.nodes[0];
        assert_eq!(node.kind, "image");
        assert_eq!(node.extra["imageId"], Value::String(assets[0].id.clone()));
        // 1x1 bitmap in a 20x10 box with the default preserveAspectRatio=meet.
        assert_eq!((node.x, node.y, node.width, node.height), (10.0, 6.0, 10.0, 10.0));
    }

    #[test]
    fn imports_text_from_the_real_svg_fixture() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/roundtrip/graphic-1.svg");
        let text = std::fs::read_to_string(path).unwrap();
        let (document, _) = import_svg(&text).unwrap();
        let text_node = document.nodes.iter().find(|node| node.kind == "text")
            .expect("text node");
        assert_eq!(text_node.extra["text"], "Design 1");
        assert_eq!(text_node.extra["fontSize"], 24.0);
        assert!(text_node.fill.is_some());
        // The gradient rect and radial circle are kept, not dropped.
        let paths: Vec<&Node> = document.nodes.iter()
            .filter(|node| node.kind == "path" && node.parent_id.is_none())
            .collect();
        assert_eq!(paths.len(), 2, "expected the gradient rect and circle");
        assert!(paths.iter().any(|node| node.fill.as_deref().unwrap_or("").starts_with("linear-gradient(")));
        assert!(paths.iter().any(|node| node.fill.as_deref().unwrap_or("").starts_with("#")));
        // The <g clip-path> group is imported as an invisible mask container.
        let containers: Vec<&Node> = document.nodes.iter().filter(|node| node.is_mask()).collect();
        assert_eq!(containers.len(), 2, "clip and mask containers");
        assert!(containers.iter().any(|node| node.mask_type() == "luminance"));
        // The fixture masks the rect and clips the group, on different elements.
        let mask = containers.iter().find(|node| node.mask_type() == "luminance").unwrap();
        assert!(document.nodes.iter().any(|node| node.clip_to() == Some(mask.id.as_str())));
        assert!(document.hit_test(mask.x + 1.0, mask.y + 1.0)
            .map(|node| !node.is_mask()).unwrap_or(true));
        let svg = crate::view::document_to_svg(&document, &[]);
        assert!(svg.contains("clipmask-"), "container clip was not exported");
    }

    #[test]
    fn mask_and_clip_on_the_same_element_nest_mask_then_clip() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
            <defs>
                <clipPath id="c"><rect x="10" y="10" width="80" height="80"/></clipPath>
                <mask id="m"><rect width="100" height="100" fill="white"/></mask>
            </defs>
            <g clip-path="url(#c)" mask="url(#m)"><rect x="20" y="20" width="40" height="40" fill="#112233"/></g>
        </svg>"##;
        let (document, _) = import_svg(svg).unwrap();
        let containers: Vec<&Node> = document.nodes.iter().filter(|node| node.is_mask()).collect();
        assert_eq!(containers.len(), 2);
        let mask = containers.iter().find(|node| node.mask_type() == "luminance").unwrap();
        let clip = containers.iter().find(|node| node.mask_type() != "luminance").unwrap();
        assert_eq!(mask.clip_to(), Some(clip.id.as_str()), "mask is clipped after masking");
        assert!(document.nodes.iter().any(|node| node.kind != "group"
            && node.clip_to() == Some(mask.id.as_str())));
    }

    #[test]
    fn transform_parts_decompose_rotation_skew_and_mirror() {
        let identity = transform_parts(Transform::identity());
        assert_eq!(identity, TransformParts { rotation: 0.0, skew: 0.0, mirrored: false });
        let translated = transform_parts(Transform::from_translate(10.0, 20.0));
        assert_eq!(translated.rotation, 0.0);
        let rotated = transform_parts(Transform::from_rotate(30.0));
        assert!((rotated.rotation - 30.0).abs() < 0.01, "{rotated:?}");
        assert!(!rotated.mirrored);
        // Nested rotations add up.
        let nested = Transform::from_rotate(20.0).pre_concat(Transform::from_rotate(15.0));
        assert!((transform_parts(nested).rotation - 35.0).abs() < 0.01);
        // Skew is reported, never dropped.
        let skewed = Transform { sx: 1.0, ky: 0.0, kx: 0.35, sy: 1.0, tx: 0.0, ty: 0.0 };
        assert!(transform_parts(skewed).skew.abs() > 10.0);
        // A horizontal mirror is detected.
        let mirrored = Transform::from_scale(-1.0, 1.0);
        assert!(transform_parts(mirrored).mirrored);
    }

    #[test]
    fn imports_filled_and_stroked_paths_as_nodes() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">
            <rect x="10" y="10" width="20" height="20" fill="#ff0000"/>
            <circle cx="60" cy="25" r="10" fill="none" stroke="#00ff00" stroke-width="2"/>
        </svg>"##;
        let (document, assets) = import_svg(svg).unwrap();
        assert!(assets.is_empty());
        assert_eq!((document.width, document.height), (100.0, 50.0));
        assert_eq!(document.nodes.len(), 2);
        assert!(document.nodes.iter().all(|node| node.kind == "path"));
        assert!(document.nodes.iter().any(|node| node.fill.as_deref() == Some("#ff0000")));
        assert!(document.nodes.iter().any(|node| node.fill.as_deref() == Some("#00ff00")));
        assert!(document.nodes.iter().all(|node| node.extra.contains_key("svgPath")));
        let rect = document.nodes.iter().find(|node| node.fill.as_deref() == Some("#ff0000")).unwrap();
        assert_eq!((rect.x, rect.y, rect.width, rect.height), (10.0, 10.0, 20.0, 20.0));
    }
}
