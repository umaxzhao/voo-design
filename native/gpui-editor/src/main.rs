mod boolean;
mod document;
mod psd;
mod recents;
mod svg_import;
mod text_measure;
mod view;
mod voo;
#[cfg(target_os = "macos")]
mod canvas_layers;

use gpui::{
    App, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, prelude::*, px, size,
};
use std::path::PathBuf;
use std::process::ExitCode;
use view::EditorView;

fn parse_flag(value: &str) -> Result<bool, String> {
    match value {
        "true" | "1" => Ok(true),
        "false" | "0" => Ok(false),
        other => Err(format!("expected true or false, got {other:?}")),
    }
}

/// Apply one node property with validation.
fn apply_node_property(document: &mut document::Document, id: &str, key: &str, value: &str) -> Result<(), String> {
    let node = document.nodes.iter().find(|node| node.id == id)
        .ok_or_else(|| format!("missing layer {id}"))?;
    let (x, y, width, height) = (node.x, node.y, node.width, node.height);
    match key {
        "x" => document.move_nodes(&std::collections::HashSet::from([id.to_owned()]), parse_number(value, "x")? - x, 0.0),
        "y" => document.move_nodes(&std::collections::HashSet::from([id.to_owned()]), 0.0, parse_number(value, "y")? - y),
        "width" => {
            let width_value = parse_number(value, "width")?;
            if width_value < 1.0 { return Err("width must be at least 1".into()); }
            document.resize_subtree(id, x, y, width_value, height)
        }
        "height" => {
            let height_value = parse_number(value, "height")?;
            if height_value < 1.0 { return Err("height must be at least 1".into()); }
            document.resize_subtree(id, x, y, width, height_value)
        }
        "rotation" => document.set_rotation(id, parse_number(value, "rotation")?),
        "visible" => document.set_visible(id, parse_flag(value)?),
        "locked" => {
            let locked = parse_flag(value)?;
            let node = document.nodes.iter_mut().find(|node| node.id == id).unwrap();
            node.extra.insert("locked".into(), serde_json::Value::Bool(locked));
            Ok(())
        }
        "name" => document.set_name(id, value),
        "blendMode" => document.set_blend_mode(id, value),
        "opacity" => document.set_opacity(id, parse_number(value, "opacity")?),
        other => Err(format!("unknown node property {other}")),
    }
}

/// Apply one image property with full validation.
fn apply_image_property(document: &mut document::Document, assets: &[voo::Asset],
    id: &str, key: &str, value: &str) -> Result<(), String>
{
    let node_index = document.nodes.iter().position(|node| node.id == id)
        .ok_or_else(|| format!("missing layer {id}"))?;
    match key {
        "asset" => {
            if !assets.iter().any(|asset| asset.id == value) {
                return Err(format!("unknown asset {value}"));
            }
            document.nodes[node_index].extra.insert("imageId".into(), serde_json::Value::String(value.to_owned()));
            Ok(())
        }
        "crop" => {
            let parts: Vec<&str> = value.split(',').collect();
            let (x, y, width, height) = match parts.as_slice() {
                [x, y, width, height] => (parse_number(x, "crop x")?, parse_number(y, "crop y")?,
                    parse_number(width, "crop width")?, parse_number(height, "crop height")?),
                _ => return Err("crop=x,y,width,height".into()),
            };
            if x < 0.0 || y < 0.0 || width <= 0.0 || height <= 0.0 {
                return Err("crop needs x,y >= 0 and a positive size".into());
            }
            // The crop is in source pixels: check it against the real bitmap.
            let asset_id = document.nodes[node_index].extra.get("imageId").and_then(serde_json::Value::as_str)
                .ok_or("image layer has no asset")?;
            let asset = assets.iter().find(|asset| asset.id == asset_id)
                .ok_or_else(|| format!("unknown asset {asset_id}"))?;
            let reader = image::ImageReader::new(std::io::Cursor::new(&asset.bytes))
                .with_guessed_format().map_err(|error| error.to_string())?;
            let (natural_width, natural_height) = reader.into_dimensions().map_err(|error| error.to_string())?;
            if x + width > natural_width as f32 + 0.5 || y + height > natural_height as f32 + 0.5 {
                return Err(format!("crop exceeds the {natural_width}x{natural_height} image"));
            }
            document.nodes[node_index].extra.insert("crop".into(), serde_json::json!({
                "x": x, "y": y, "width": width, "height": height
            }));
            Ok(())
        }
        "cornerRadius" => {
            let radius = parse_number(value, "cornerRadius")?;
            if radius < 0.0 { return Err("cornerRadius must be >= 0".into()); }
            document.nodes[node_index].extra.insert("cornerRadius".into(), serde_json::Value::from(radius));
            Ok(())
        }
        "stroke" => {
            let hex = value.trim().trim_start_matches('#');
            if !matches!(hex.len(), 3 | 6 | 8) || !hex.chars().all(|character| character.is_ascii_hexdigit()) {
                return Err(format!("stroke must be a hex colour, got {value:?}"));
            }
            document.nodes[node_index].extra.insert("stroke".into(), serde_json::Value::String(format!("#{hex}")));
            Ok(())
        }
        "strokeWidth" => {
            let width = parse_number(value, "strokeWidth")?;
            if width < 0.0 { return Err("strokeWidth must be >= 0".into()); }
            document.nodes[node_index].extra.insert("strokeWidth".into(), serde_json::Value::from(width));
            Ok(())
        }
        "opacity" => {
            let opacity = parse_number(value, "opacity")?;
            if !(0.0..=1.0).contains(&opacity) { return Err("opacity must be 0..1".into()); }
            document.set_opacity(id, opacity)
        }
        other => Err(format!("unknown image property {other}")),
    }
}

fn parse_number(value: &str, label: &str) -> Result<f32, String> {
    let number: f32 = value.trim().parse().map_err(|_| format!("{label} must be a number, got {value:?}"))?;
    if !number.is_finite() {
        return Err(format!("{label} must be finite"));
    }
    Ok(number)
}

fn parse_index(value: &str, label: &str) -> Result<usize, String> {
    value.trim().parse().map_err(|_| format!("{label} must be an anchor index, got {value:?}"))
}

/// Apply one pen action to a path layer.
fn apply_pen_action(document: &mut document::Document, id: &str, action: &str) -> Result<(), String> {
    let (name, argument) = match action.split_once('=') {
        Some((name, argument)) => (name, Some(argument)),
        None => (action, None),
    };
    let argument = || argument.ok_or_else(|| format!("{name} needs a value"));
    match name {
        "add" => {
            let parts: Vec<&str> = argument()?.split(',').collect();
            let (x, y) = match parts.as_slice() {
                [x, y] => (parse_number(x, "x")?, parse_number(y, "y")?),
                _ => return Err("add=x,y".into()),
            };
            document.pen_add_anchor(id, x, y).map(|_| ())
        }
        "move" => {
            let parts: Vec<&str> = argument()?.split(',').collect();
            let (index, dx, dy) = match parts.as_slice() {
                [index, dx, dy] => (parse_index(index, "move")?, parse_number(dx, "dx")?, parse_number(dy, "dy")?),
                _ => return Err("move=index,dx,dy".into()),
            };
            document.pen_move_anchor(id, index, dx, dy)
        }
        "handle" => {
            let parts: Vec<&str> = argument()?.split(',').collect();
            let (index, outgoing, dx, dy) = match parts.as_slice() {
                [index, side, dx, dy, ..] => {
                    let outgoing = match *side {
                        "out" => true,
                        "in" => false,
                        other => return Err(format!("handle side must be in or out, got {other:?}")),
                    };
                    (parse_index(index, "handle")?, outgoing, parse_number(dx, "dx")?, parse_number(dy, "dy")?)
                }
                _ => return Err("handle=index,in|out,dx,dy[,free]".into()),
            };
            let mirror = parts.get(4).map(|flag| *flag != "free").unwrap_or(true);
            document.pen_set_handle(id, index, outgoing, dx, dy, mirror)
        }
        "remove" => {
            let index = parse_index(argument()?, "remove")?;
            document.pen_remove_anchor(id, index)
        }
        "close" => document.pen_set_closed(id, true),
        "open" => document.pen_set_closed(id, false),
        other => Err(format!("unknown pen action {other}")),
    }
}

/// Layer ids matching a `key=value` filter. Unknown keys are an error.
fn select_layers(document: &document::Document, filter: &str) -> Result<Vec<String>, String> {
    let (key, value) = filter.split_once('=').ok_or("filter is key=value")?;
    let value = value.trim();
    if !matches!(key, "kind" | "name" | "fill" | "visible" | "parent") {
        return Err(format!("unknown filter {key}"));
    }
    let lower = value.to_lowercase();
    Ok(document.nodes.iter().filter(|node| match key {
        "kind" => node.kind == value,
        "name" => node.extra.get("name").and_then(serde_json::Value::as_str)
            .map(|name| name.to_lowercase().contains(&lower)).unwrap_or(false),
        "fill" => node.fill.as_deref() == Some(value),
        "visible" => node.visible == (value == "true"),
        _ => node.parent_id.as_deref() == if value == "none" { None } else { Some(value) },
    }).map(|node| node.id.clone()).collect())
}

/// Apply one arrange action to the selection.
fn apply_arrange_action(document: &mut document::Document,
    ids: &std::collections::HashSet<String>, action: &str) -> Result<(), String>
{
    match action.split_once('=') {
        Some(("align", edge)) => return document.align_nodes(ids, edge),
        Some(("distribute", "h")) => return document.distribute_nodes(ids, true),
        Some(("distribute", "v")) => return document.distribute_nodes(ids, false),
        Some((key, _)) => return Err(format!("unknown arrange action {key}")),
        None => {}
    }
    match action {
        "front" | "back" => {
            let forward = action == "front";
            let mut roots: Vec<String> = document.selection_roots(ids).into_iter().collect();
            roots.sort();
            for root in roots {
                while document.reorder(&root, forward)? {}
            }
            Ok(())
        }
        "group" => document.group(ids).map(|_| ()),
        "ungroup" => {
            let mut roots: Vec<String> = document.selection_roots(ids).into_iter().collect();
            roots.sort();
            for root in roots {
                document.ungroup(&root)?;
            }
            Ok(())
        }
        other => Err(format!("unknown arrange action {other}")),
    }
}

/// Apply one `key=value` text property, validating keys and values.
fn apply_text_property(document: &mut document::Document, id: &str, key: &str, value: &str) -> Result<(), String> {
    let number = || value.parse::<f32>().map_err(|_| format!("{key} must be a number, got {value:?}"));
    match key {
        "text" => {
            let node = document.nodes.iter_mut().find(|node| node.id == id).ok_or_else(|| format!("missing layer {id}"))?;
            node.extra.insert("text".into(), serde_json::Value::String(value.to_owned()));
            Ok(())
        }
        "fontFamily" => {
            if value.trim().is_empty() { return Err("fontFamily must not be empty".into()); }
            let node = document.nodes.iter_mut().find(|node| node.id == id).ok_or_else(|| format!("missing layer {id}"))?;
            node.extra.insert("fontFamily".into(), serde_json::Value::String(value.to_owned()));
            Ok(())
        }
        "fontSize" => document.set_font_size(id, number()?),
        "fontWeight" => document.set_font_weight(id, value),
        "fill" => document.set_fill(id, value),
        "align" => document.set_text_align(id, value),
        "italic" => document.set_italic(id, matches!(value, "1" | "true" | "yes")),
        "lineHeight" => {
            let height = number()?;
            if height <= 0.0 { return Err("lineHeight must be positive".into()); }
            let node = document.nodes.iter_mut().find(|node| node.id == id).ok_or_else(|| format!("missing layer {id}"))?;
            node.extra.insert("lineHeight".into(), serde_json::Value::from(height));
            Ok(())
        }
        "letterSpacing" => {
            let spacing = number()?;
            let node = document.nodes.iter_mut().find(|node| node.id == id).ok_or_else(|| format!("missing layer {id}"))?;
            node.extra.insert("letterSpacing".into(), serde_json::Value::from(spacing));
            Ok(())
        }
        "underline" | "strikethrough" => {
            let flag = matches!(value, "1" | "true" | "yes");
            let node = document.nodes.iter_mut().find(|node| node.id == id).ok_or_else(|| format!("missing layer {id}"))?;
            node.extra.insert(key.into(), serde_json::Value::Bool(flag));
            Ok(())
        }
        other => Err(format!("unknown text property {other}")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--export-svg") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --export-svg <input.voo> <output.svg>");
            return ExitCode::FAILURE;
        };
        return match voo::Project::open(input).and_then(|project| {
            std::fs::write(output, view::document_to_svg(&project.document, &project.assets))
                .map_err(|error| error.to_string())
        }) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--text") {
        let (Some(input), Some(output), Some(targets)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --text <in.voo> <out.voo> <id[,id...]> key=value ...");
            return ExitCode::FAILURE;
        };
        let run = || -> Result<(), String> {
            let mut project = voo::Project::open(input)?;
            let ids: Vec<String> = targets.split(',').map(str::to_owned).collect();
            for id in &ids {
                let node = project.document.nodes.iter().find(|node| &node.id == id)
                    .ok_or_else(|| format!("missing layer {id}"))?;
                if node.kind != "text" {
                    return Err(format!("{id} is not a text layer"));
                }
            }
            for pair in &args[5..] {
                let (key, value) = pair.split_once('=').ok_or("text properties are key=value")?;
                for id in &ids {
                    apply_text_property(&mut project.document, id, key, value)?;
                }
            }
            project.path = std::path::PathBuf::from(output);
            project.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--layout") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --layout <in.voo> <out.voo>");
            return ExitCode::FAILURE;
        };
        let run = || -> Result<(), String> {
            let mut project = voo::Project::open(input)?;
            project.document.reflow();
            project.path = std::path::PathBuf::from(output);
            project.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--node") {
        let (Some(input), Some(output), Some(targets)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --node <in.voo> <out.voo> <id[,id...]> key=value ...");
            eprintln!("keys: x y width height rotation visible locked name blendMode opacity");
            return ExitCode::FAILURE;
        };
        let ids: Vec<String> = targets.split(',').map(str::to_owned).collect();
        let properties: Vec<(String, String)> = args[5..].iter()
            .filter_map(|pair| pair.split_once('=').map(|(key, value)| (key.to_owned(), value.to_owned())))
            .collect();
        let run = || -> Result<(), String> {
            if properties.len() != args.len().saturating_sub(5) {
                return Err("node properties are key=value".into());
            }
            if properties.is_empty() {
                return Err("no node properties given".into());
            }
            let project = voo::Project::open(input)?;
            let assets = project.assets;
            let mut history = document::History::new(project.document);
            for id in &ids {
                if !history.document().nodes.iter().any(|node| &node.id == id) {
                    return Err(format!("missing layer {id}"));
                }
            }
            history.commit(|document| {
                for id in &ids {
                    for (key, value) in &properties {
                        apply_node_property(document, id, key, value)?;
                    }
                }
                Ok(())
            })?;
            voo::Project { path: std::path::PathBuf::from(output),
                document: history.document().clone(), assets }.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--image") {
        let (Some(input), Some(output), Some(targets)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --image <in.voo> <out.voo> <id[,id...]> key=value ...");
            eprintln!("keys: asset=<asset id> crop=x,y,w,h cornerRadius=<n> stroke=<#hex> strokeWidth=<n> opacity=<0..1>");
            return ExitCode::FAILURE;
        };
        let ids: Vec<String> = targets.split(',').map(str::to_owned).collect();
        let properties: Vec<(String, String)> = args[5..].iter()
            .filter_map(|pair| pair.split_once('=').map(|(key, value)| (key.to_owned(), value.to_owned())))
            .collect();
        let run = || -> Result<(), String> {
            if properties.len() != args.len().saturating_sub(5) {
                return Err("image properties are key=value".into());
            }
            let project = voo::Project::open(input)?;
            let assets = project.assets;
            let mut history = document::History::new(project.document);
            for id in &ids {
                let node = history.document().nodes.iter().find(|node| &node.id == id)
                    .ok_or_else(|| format!("missing layer {id}"))?;
                if node.kind != "image" {
                    return Err(format!("{id} is not an image layer"));
                }
            }
            history.commit(|document| {
                for id in &ids {
                    for (key, value) in &properties {
                        apply_image_property(document, &assets, id, key, value)?;
                    }
                }
                Ok(())
            })?;
            voo::Project { path: std::path::PathBuf::from(output),
                document: history.document().clone(), assets }.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--pen") {
        let (Some(input), Some(output), Some(targets)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --pen <in.voo> <out.voo> <id[,id...]> action ...");
            eprintln!("actions: add=x,y move=index,dx,dy handle=index,in|out,dx,dy[,free] remove=index close open");
            return ExitCode::FAILURE;
        };
        let ids: Vec<String> = targets.split(',').map(str::to_owned).collect();
        let actions: Vec<String> = args[5..].to_vec();
        let run = || -> Result<(), String> {
            if actions.is_empty() { return Err("no pen actions given".into()); }
            let project = voo::Project::open(input)?;
            let assets = project.assets;
            let mut history = document::History::new(project.document);
            for id in &ids {
                let node = history.document().nodes.iter().find(|node| &node.id == id)
                    .ok_or_else(|| format!("missing layer {id}"))?;
                if node.kind != "path" {
                    return Err(format!("{id} is not a path"));
                }
            }
            // One command is one commit, hence one undo step in the editor.
            history.commit(|document| {
                for id in &ids {
                    for action in &actions {
                        apply_pen_action(document, id, action)?;
                    }
                }
                Ok(())
            })?;
            voo::Project { path: std::path::PathBuf::from(output),
                document: history.document().clone(), assets }.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--arrange") {
        let (Some(input), Some(output), Some(filter)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --arrange <in.voo> <out.voo> <filter> [action ...]");
            eprintln!("filters: kind= rect|text|group|image|canvasInstance, name=contains, fill=#hex, visible=true|false, parent=<id|none>");
            eprintln!("actions: align=left|center|right|top|middle|bottom, distribute=h|v, front, back, group, ungroup");
            return ExitCode::FAILURE;
        };
        let run = || -> Result<(), String> {
            let project = voo::Project::open(input)?;
            let assets = project.assets;
            // One command is one commit, so it would be one undo step in the editor.
            let mut history = document::History::new(project.document);
            let selection: std::collections::HashSet<String> =
                select_layers(history.document(), filter)?.into_iter().collect();
            if selection.is_empty() {
                return Err(format!("no layer matches {filter}"));
            }
            let mut ordered: Vec<&String> = selection.iter().collect();
            ordered.sort();
            eprintln!("selected {} layer(s): {}", ordered.len(),
                ordered.iter().map(|id| id.as_str()).collect::<Vec<_>>().join(", "));
            let actions: Vec<String> = args[5..].to_vec();
            history.commit(|document| {
                for action in &actions {
                    apply_arrange_action(document, &selection, action)?;
                }
                Ok(())
            })?;
            voo::Project { path: std::path::PathBuf::from(output),
                document: history.document().clone(), assets }.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--component") {
        let (Some(input), Some(output), Some(operation)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --component <in.voo> <out.voo> create|swap|variant|reset-layer ...");
            return ExitCode::FAILURE;
        };
        let run = || -> Result<(), String> {
            let mut project = voo::Project::open(input)?;
            match operation.as_str() {
                "create" => {
                    let ids: std::collections::HashSet<String> = args[5..].iter().cloned().collect();
                    if ids.is_empty() { return Err("create needs layer ids".into()); }
                    project.document.create_component(&ids)?;
                }
                "swap" => {
                    let instance = args.get(5).ok_or("swap needs <instance> <component>")?;
                    let source = args.get(6).ok_or("swap needs <instance> <component>")?;
                    let dropped = project.document.swap_instance_source_mapped(instance, source)?;
                    if !dropped.is_empty() {
                        eprintln!("unmapped overrides: {}", dropped.join(", "));
                    }
                }
                "variant" => {
                    let instance = args.get(5).ok_or("variant needs <instance> Axis=Value ...")?;
                    let mut properties = serde_json::Map::new();
                    for pair in &args[6..] {
                        let (key, value) = pair.split_once('=').ok_or("variant properties are Axis=Value")?;
                        properties.insert(key.to_owned(), serde_json::Value::String(value.to_owned()));
                    }
                    project.document.set_instance_variant(instance, &properties)?;
                }
                "reset-layer" => {
                    let instance = args.get(5).ok_or("reset-layer needs <instance> <layer>")?;
                    let layer = args.get(6).ok_or("reset-layer needs <instance> <layer>")?;
                    if !project.document.clear_instance_layer_override(instance, layer)? {
                        return Err("layer had no override".into());
                    }
                }
                other => return Err(format!("unknown component operation {other}")),
            }
            project.path = std::path::PathBuf::from(output);
            project.save()
        };
        return match run() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--render-psd") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --render-psd <input.psd> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(1.0);
        return match std::fs::read(input).map_err(|error| error.to_string())
            .and_then(|bytes| psd::import_psd(&bytes))
            .and_then(|(document, assets)| view::document_to_png(&document, &assets, scale))
            .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--render-svg") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --render-svg <input.svg> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(2.0);
        return match std::fs::read_to_string(input)
            .map_err(|error| error.to_string())
            .and_then(|text| svg_import::import_svg(&text))
            .and_then(|(document, assets)| view::document_to_png(&document, &assets, scale))
            .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--export-png") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --export-png <input.voo> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(2.0);
        return match voo::Project::open(input).and_then(|project| {
            view::document_to_png(&project.document, &project.assets, scale)
                .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        }) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    let path = std::env::args_os().nth(1).map(PathBuf::from);
    Application::new().run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1100.0), px(700.0)), cx);
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions {
                    title: Some("VOO Create Native".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
            move |window, cx| {
                let view = cx.new(|cx| EditorView::new(cx, path.clone()));
                window.focus(&view.read(cx).focus_handle());
                view
            },
        )
        .expect("create native editor window");
        cx.on_window_closed(|cx| {
            if cx.windows().is_empty() { cx.quit() }
        })
        .detach();
    });
    ExitCode::SUCCESS
}
