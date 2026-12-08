//! Import SVG files into the native document model.
//!
//! The flat node list stores each path as a list of absolute drawing commands
//! (`svgPath` in the node's extra map), so fills and strokes both survive as
//! nodes the painter and exporter already understand. Strokes are outlined
//! with tiny-skia before conversion because the painter only fills paths.

use crate::document::{Document, Node};
use resvg::tiny_skia::{Path as TinyPath, PathSegment};
use resvg::usvg::{self, Node as UsvgNode, Paint};
use serde_json::{Value, json};

pub fn import_svg(text: &str) -> Result<Document, String> {
    let mut options = usvg::Options::default();
    options.fontdb_mut().load_system_fonts();
    let tree = usvg::Tree::from_str(text, &options).map_err(|error| error.to_string())?;
    let size = tree.size();
    let mut document = Document::new(size.width(), size.height());
    document.background_color = "#00000000".into();
    walk(tree.root(), &mut document);
    document.validate()?;
    Ok(document)
}

fn walk(group: &usvg::Group, document: &mut Document) {
    for node in group.children() {
        match node {
            UsvgNode::Group(child) => walk(child, document),
            UsvgNode::Path(path) => add_path(path, document),
            _ => {}
        }
    }
}

fn add_path(path: &usvg::Path, document: &mut Document) {
    if !path.is_visible() {
        return;
    }
    let transform = path.abs_transform();
    if let Some(fill) = path.fill() {
        if let Paint::Color(color) = fill.paint() {
            if let Some(data) = path.data().clone().transform(transform) {
                if let Some(segments) = segments_of(&data) {
                    push_node(document, &segments, &data, *color, fill.opacity().get());
                }
            }
        }
    }
    if let Some(stroke) = path.stroke() {
        if let Paint::Color(color) = stroke.paint() {
            let outline = stroke.to_tiny_skia();
            if let Some(data) = path.data().clone().transform(transform)
                .and_then(|data| data.stroke(&outline, 1.0))
            {
                if let Some(segments) = segments_of(&data) {
                    push_node(document, &segments, &data, *color, stroke.opacity().get());
                }
            }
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

fn push_node(document: &mut Document, segments: &[Value], data: &TinyPath, color: usvg::Color, opacity: f32) {
    let Some(bounds) = data.compute_tight_bounds() else {
        return;
    };
    let mut node = Node::rect(bounds.x(), bounds.y(), bounds.width(), bounds.height());
    node.kind = "path".into();
    node.fill = Some(format!("#{:02x}{:02x}{:02x}", color.red, color.green, color.blue));
    node.opacity = opacity.clamp(0.0, 1.0);
    node.extra.insert("svgPath".into(), Value::Array(segments.to_vec()));
    document.add(node);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_filled_and_stroked_paths_as_nodes() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">
            <rect x="10" y="10" width="20" height="20" fill="#ff0000"/>
            <circle cx="60" cy="25" r="10" fill="none" stroke="#00ff00" stroke-width="2"/>
        </svg>"##;
        let document = import_svg(svg).unwrap();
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
