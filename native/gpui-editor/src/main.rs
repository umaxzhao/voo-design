mod autosave;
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

/// Apply one frame/auto-layout property with validation.
fn apply_frame_property(document: &mut document::Document, id: &str, key: &str, value: &str) -> Result<(), String> {
    if key == "parent" {
        if !document.nodes.iter().any(|candidate| candidate.id == value) {
            return Err(format!("missing parent {value}"));
        }
        let node = document.nodes.iter_mut().find(|node| node.id == id)
            .ok_or_else(|| format!("missing layer {id}"))?;
        node.parent_id = Some(value.to_owned());
        return Ok(());
    }
    let node = document.nodes.iter_mut().find(|node| node.id == id)
        .ok_or_else(|| format!("missing layer {id}"))?;
    let layout_keys = ["direction", "gap", "crossGap", "padding", "paddingTop", "paddingRight",
        "paddingBottom", "paddingLeft", "justifyContent", "alignItems", "alignContent", "wrap",
        "widthMode", "heightMode"];
    if layout_keys.contains(&key) {
        let mut layout = node.extra.get("autoLayout").and_then(serde_json::Value::as_object).cloned()
            .unwrap_or_default();
        match key {
            "direction" => {
                if value != "horizontal" && value != "vertical" {
                    return Err(format!("direction must be horizontal or vertical, got {value:?}"));
                }
                layout.insert("direction".into(), serde_json::Value::String(value.to_owned()));
            }
            "gap" | "crossGap" => {
                let number = parse_number(value, key)?;
                if number < 0.0 { return Err(format!("{key} must be >= 0")); }
                layout.insert(key.into(), serde_json::Value::from(number));
            }
            "padding" => {
                let parts: Vec<&str> = value.split(',').collect();
                let numbers: Vec<f32> = match parts.as_slice() {
                    [all] => vec![parse_number(all, "padding")?; 4],
                    [vertical, horizontal] => vec![parse_number(vertical, "padding")?, parse_number(horizontal, "padding")?,
                        parse_number(vertical, "padding")?, parse_number(horizontal, "padding")?],
                    [top, right, bottom, left] => vec![parse_number(top, "padding")?, parse_number(right, "padding")?,
                        parse_number(bottom, "padding")?, parse_number(left, "padding")?],
                    _ => return Err("padding=all | vertical,horizontal | top,right,bottom,left".into()),
                };
                if numbers.iter().any(|number| *number < 0.0) { return Err("padding must be >= 0".into()); }
                layout.insert("padding".into(), serde_json::json!({
                    "top": numbers[0], "right": numbers[1], "bottom": numbers[2], "left": numbers[3]
                }));
            }
            "paddingTop" | "paddingRight" | "paddingBottom" | "paddingLeft" => {
                let number = parse_number(value, key)?;
                if number < 0.0 { return Err(format!("{key} must be >= 0")); }
                let side = &key["padding".len()..];
                let side = format!("{}{}", side[..1].to_lowercase(), &side[1..]);
                let mut padding = layout.get("padding").and_then(serde_json::Value::as_object).cloned()
                    .unwrap_or_default();
                padding.insert(side, serde_json::Value::from(number));
                layout.insert("padding".into(), serde_json::Value::Object(padding));
            }
            "justifyContent" | "alignItems" | "alignContent" => {
                if !["start", "center", "end", "space-between", "space-around", "space-evenly", "stretch"].contains(&value) {
                    return Err(format!("unknown {key} {value:?}"));
                }
                layout.insert(key.into(), serde_json::Value::String(value.to_owned()));
            }
            "wrap" => { layout.insert("wrap".into(), serde_json::Value::Bool(parse_flag(value)?)); }
            "widthMode" | "heightMode" => {
                if value != "hug" && value != "fixed" { return Err(format!("{key} must be hug or fixed")); }
                layout.insert(key.into(), serde_json::Value::String(value.to_owned()));
            }
            _ => {}
        }
        node.extra.insert("autoLayout".into(), serde_json::Value::Object(layout));
        return Ok(());
    }
    match key {
        "x" => { let x = parse_number(value, "x")?; node.x = x; }
        "y" => { let y = parse_number(value, "y")?; node.y = y; }
        "width" => { let width = parse_number(value, "width")?; if width < 1.0 { return Err("width must be at least 1".into()); } node.width = width; }
        "height" => { let height = parse_number(value, "height")?; if height < 1.0 { return Err("height must be at least 1".into()); } node.height = height; }
        "clip" => { node.extra.insert("clipContent".into(), serde_json::Value::Bool(parse_flag(value)?)); }
        "cornerRadius" => {
            let radius = parse_number(value, "cornerRadius")?;
            if radius < 0.0 { return Err("cornerRadius must be >= 0".into()); }
            node.extra.insert("cornerRadius".into(), serde_json::Value::from(radius));
        }
        other => return Err(format!("unknown frame property {other}")),
    }
    Ok(())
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

/// Reference problems that `Document::validate` cannot see: masks, clips,
/// assets and component sources must resolve inside the document.
fn node_reference_errors(document: &document::Document, assets: &[voo::Asset]) -> Vec<String> {
    let has_node = |id: &str| document.nodes.iter().any(|node| node.id == id);
    let has_asset = |id: &str| assets.iter().any(|asset| asset.id == id);
    let mut errors = Vec::new();
    for node in &document.nodes {
        if let Some(mask) = node.mask_id() {
            if !has_node(mask) { errors.push(format!("{}: missing mask {mask}", node.id)); }
        }
        if let Some(clip) = node.clip_to() {
            if !has_node(clip) { errors.push(format!("{}: missing clip {clip}", node.id)); }
        }
        if let Some(asset) = node.extra.get("imageId").and_then(serde_json::Value::as_str) {
            if !has_asset(asset) { errors.push(format!("{}: missing image asset {asset}", node.id)); }
        }
        if let Some(asset) = node.extra.get("assetId").and_then(serde_json::Value::as_str) {
            let external = asset.starts_with("http://") || asset.starts_with("https://") || asset.starts_with("data:");
            if !external && !has_asset(asset) { errors.push(format!("{}: missing asset {asset}", node.id)); }
        }
        if node.kind == "canvasInstance" {
            if let Some(source) = node.extra.get("sourceCanvasId").and_then(serde_json::Value::as_str) {
                if !document.has_component(source) {
                    errors.push(format!("{}: missing component {source}", node.id));
                }
            }
        }
    }
    errors
}

/// Validate the live scene and every stored page scene without mutating the
/// project. Pages are activated on a clone.
fn reference_errors(document: &document::Document, assets: &[voo::Asset]) -> Vec<String> {
    let mut errors = node_reference_errors(document, assets);
    for (page, name) in document.pages() {
        let mut scene = document.clone();
        if !scene.activate_page(&page) {
            errors.push(format!("page {page} ({name}): no scene"));
            continue;
        }
        if let Err(error) = scene.validate() { errors.push(format!("page {page} ({name}): {error}")); }
        errors.extend(node_reference_errors(&scene, assets).into_iter()
            .map(|error| format!("page {page} ({name}): {error}")));
    }
    errors
}

/// Read-only JSON summary used by agents to inspect a document.
fn inspect_project(project: &voo::Project) -> serde_json::Value {
    let document = &project.document;
    let mut kinds = std::collections::BTreeMap::new();
    for node in &document.nodes { *kinds.entry(node.kind.as_str()).or_insert(0usize) += 1; }
    let layers: Vec<serde_json::Value> = document.nodes.iter().map(|node| serde_json::json!({
        "id": node.id,
        "kind": node.kind,
        "name": node.extra.get("name").and_then(serde_json::Value::as_str).unwrap_or(&node.kind),
        "parent": node.parent_id,
        "frame": node.is_frame,
        "visible": node.visible,
        "x": node.x, "y": node.y, "width": node.width, "height": node.height,
    })).collect();
    let pages: Vec<serde_json::Value> = document.pages().into_iter()
        .map(|(id, name)| serde_json::json!({ "id": id, "name": name })).collect();
    let mut errors = Vec::new();
    if let Err(error) = document.validate() { errors.push(error); }
    errors.extend(reference_errors(document, &project.assets));
    serde_json::json!({
        "path": project.path.display().to_string(),
        "width": document.width, "height": document.height,
        "nodes": document.nodes.len(),
        "kinds": kinds,
        "hidden": document.nodes.iter().filter(|node| !node.visible).count(),
        "frames": document.nodes.iter().filter(|node| node.is_frame).count(),
        "components": document.extra.get("components").and_then(serde_json::Value::as_object)
            .map_or(0, |components| components.len()),
        "instances": document.nodes.iter().filter(|node| node.kind == "canvasInstance").count(),
        "assets": project.assets.len(),
        "pages": pages,
        "activePage": document.active_page_id(),
        "valid": errors.is_empty(),
        "errors": errors,
        "layers": layers,
    })
}

/// Synthetic document for the headless benchmark. `text` adds one text node
/// per five layers so shaping can be compared with a rect-only document.
fn synthetic_document(count: usize, text: bool) -> document::Document {
    synthetic_layout(count, text, false)
}

fn synthetic_layout(count: usize, text: bool, unique: bool) -> document::Document {
    let rows = if unique { count.div_ceil(40).max(30) } else { 30 };
    let mut document = document::Document::new(1600.0, rows as f32 * 40.0);
    for index in 0..count {
        // A long inventory grid, with alternating rows offset by a few pixels.
        let offset = if unique && (index / 40) % 2 == 0 { 6.0 } else { 0.0 };
        let x = (index % 40) as f32 * 40.0 + offset;
        let y = ((index / 40) % rows) as f32 * 40.0;
        match index % 5 {
            0 if text => {
                let mut node = document::Node::text(x, y, &format!("Label {index}"));
                node.width = 120.0;
                node.height = 20.0;
                // Lets a benchmark compare the default alias with a real family.
                if let Ok(family) = std::env::var("VOO_BENCH_FONT") {
                    node.extra.insert("fontFamily".into(), serde_json::Value::String(family));
                }
                document.add(node);
            }
            1 => { document.add(document::Node::ellipse(x, y, 24.0, 24.0)); }
            2 => {
                let mut node = document::Node::rect(x, y, 32.0, 24.0);
                node.kind = "path".into();
                node.extra.insert("svgPath".into(), serde_json::json!([
                    ["M", x, y], ["L", x + 32.0, y], ["L", x + 16.0, y + 24.0], ["Z"]]));
                document.add(node);
            }
            _ => { document.add(document::Node::rect(x, y, 32.0, 24.0)); }
        }
    }
    document
}

fn median(mut values: Vec<f64>) -> f64 {
    values.sort_by(f64::total_cmp);
    if values.is_empty() { return 0.0; }
    values[values.len() / 2]
}

fn millis(start: std::time::Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.0
}

/// Headless baseline: open, reflow, expansion cache, text shaping and raster.
/// Frame time needs a live window and is not measured here.
fn run_bench(input: &str, scale: f32, repeat: usize) -> Result<serde_json::Value, String> {
    let started = std::time::Instant::now();
    let project = match input.split_once(':') {
        Some((kind @ ("nodes" | "rects"), count)) => {
            let count: usize = count.parse().map_err(|_| format!("nodes count must be a number, got {count:?}"))?;
            if count == 0 { return Err("nodes count must be at least 1".into()); }
            voo::Project { path: PathBuf::from(input), document: synthetic_document(count, kind == "nodes"), assets: Vec::new() }
        }
        _ => voo::Project::open(input)?,
    };
    let open_ms = millis(started);
    let mut document = project.document.clone();

    let started = std::time::Instant::now();
    document.reflow();
    let reflow_ms = millis(started);

    // The editor expands instances once per document revision.
    let cache = document::RevisionCache::<document::Document>::default();
    let revision = document.revision();
    let started = std::time::Instant::now();
    let expanded = cache.get_or_insert(revision, || document.expanded());
    let expand_cold_ms = millis(started);
    let started = std::time::Instant::now();
    let expanded_again = cache.get_or_insert(revision, || document.expanded());
    let expand_warm_ms = millis(started);
    std::hint::black_box((expanded.nodes.len(), expanded_again.nodes.len()));

    // Shaping through the same measurer the exporter uses. The face lookup is
    // cached; the warm pass keeps shaping every run.
    let started = std::time::Instant::now();
    let measurer = text_measure::TextMeasurer::new();
    let font_db_ms = millis(started);
    let texts: Vec<(String, String, f32, u16, bool)> = document.nodes.iter()
        .filter(|node| node.kind == "text")
        .filter_map(|node| {
            let text = node.extra.get("text").and_then(serde_json::Value::as_str)?.to_owned();
            let family = node.extra.get("fontFamily").and_then(serde_json::Value::as_str)
                .unwrap_or(".SystemUIFont").to_owned();
            let size = node.extra.get("fontSize").and_then(serde_json::Value::as_f64).unwrap_or(16.0) as f32;
            let weight = view::font_weight_value(node.extra.get("fontWeight"), 400.0) as u16;
            let italic = node.extra.get("italic").and_then(serde_json::Value::as_bool).unwrap_or(false);
            Some((text, family, size, weight, italic))
        }).collect();
    let shape = |measurer: &text_measure::TextMeasurer| -> f64 {
        let started = std::time::Instant::now();
        let mut width = 0.0f32;
        for (text, family, size, weight, italic) in &texts {
            width += measurer.measure(text, family, *size, *weight, *italic).unwrap_or(0.0);
        }
        std::hint::black_box(width);
        millis(started)
    };
    let shape_cold_ms = shape(&measurer);
    let shape_warm_ms = shape(&measurer);

    // Raster the real export path, split into its phases.
    let mut svg_ms_runs = Vec::new();
    let mut font_db_ms_runs = Vec::new();
    let mut tree_ms_runs = Vec::new();
    let mut raster_ms_runs = Vec::new();
    let mut encode_ms_runs = Vec::new();
    let mut png_bytes = 0;
    let mut svg_chars = 0;
    for _ in 0..repeat.max(1) {
        let started = std::time::Instant::now();
        let svg = view::document_to_svg_with_text(&document, &project.assets, Some(&measurer), true);
        svg_chars = svg.len();
        svg_ms_runs.push(millis(started));
        let started = std::time::Instant::now();
        let mut options = resvg::usvg::Options::default();
        *options.fontdb_mut() = measurer.database().clone();
        font_db_ms_runs.push(millis(started));
        let started = std::time::Instant::now();
        let tree = resvg::usvg::Tree::from_str(&svg, &options).map_err(|error| error.to_string())?;
        tree_ms_runs.push(millis(started));
        let width = (document.width * scale).round().max(1.0) as u32;
        let height = (document.height * scale).round().max(1.0) as u32;
        let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height)
            .ok_or_else(|| format!("invalid bitmap size {width}x{height}"))?;
        let started = std::time::Instant::now();
        resvg::render(&tree, resvg::tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
        raster_ms_runs.push(millis(started));
        let started = std::time::Instant::now();
        let png = pixmap.encode_png().map_err(|error| error.to_string())?;
        encode_ms_runs.push(millis(started));
        png_bytes = png.len();
    }

    Ok(serde_json::json!({
        "input": input,
        "nodes": document.nodes.len(),
        "textNodes": texts.len(),
        "assets": project.assets.len(),
        "width": document.width, "height": document.height,
        "scale": scale, "repeat": repeat.max(1),
        "openMs": open_ms,
        "reflowMs": reflow_ms,
        "expandColdMs": expand_cold_ms,
        "expandWarmMs": expand_warm_ms,
        "fontDbMs": font_db_ms,
        "shapeColdMs": shape_cold_ms,
        "shapeWarmMs": shape_warm_ms,
        "svgMs": median(svg_ms_runs),
        "svgChars": svg_chars,
        "usvgFontDbMs": median(font_db_ms_runs),
        "treeMs": median(tree_ms_runs),
        "rasterMs": raster_ms_runs.iter().copied().fold(f64::INFINITY, f64::min),
        "rasterMedianMs": median(raster_ms_runs),
        "encodeMs": median(encode_ms_runs),
        "pngBytes": png_bytes,
    }))
}

/// Parse the `<verb>` or `<verb>:<count>` form of a history step.
fn history_count(step: &str, verb: &str) -> Result<usize, String> {
    let Some((_, count)) = step.split_once(':') else { return Ok(1) };
    let count: usize = count.parse()
        .map_err(|_| format!("{verb} count must be a positive integer, got {count:?}"))?;
    if count == 0 { return Err(format!("{verb} count must be at least 1")); }
    Ok(count)
}

/// Apply `set:<id>:<key>=<value>`, `undo[:<n>]` and `redo[:<n>]` steps through
/// one History, then save. Nothing is written when a step fails.
fn run_history(input: &str, output: &str, steps: &[String]) -> Result<String, String> {
    if steps.is_empty() {
        return Err("history needs at least one step: set:<id>:<key>=<value>, undo[:<n>], redo[:<n>]".into());
    }
    let project = voo::Project::open(input)?;
    let assets = project.assets;
    let mut history = document::History::new(project.document);
    for step in steps {
        if let Some(rest) = step.strip_prefix("set:") {
            let (id, pair) = rest.split_once(':').ok_or("set steps are set:<id>:<key>=<value>")?;
            let (key, value) = pair.split_once('=').ok_or("set steps are set:<id>:<key>=<value>")?;
            if !history.document().nodes.iter().any(|node| node.id == id) {
                return Err(format!("missing layer {id}"));
            }
            history.commit(|document| apply_node_property(document, id, key, value))?;
        } else if step == "undo" || step.starts_with("undo:") {
            for _ in 0..history_count(step, "undo")? {
                if !history.undo() { return Err("nothing to undo".into()); }
            }
        } else if step == "redo" || step.starts_with("redo:") {
            for _ in 0..history_count(step, "redo")? {
                if !history.redo() { return Err("nothing to redo".into()); }
            }
        } else {
            return Err(format!("unknown history step {step:?}"));
        }
    }
    history.document().validate()?;
    voo::Project { path: PathBuf::from(output), document: history.document().clone(), assets }.save()?;
    Ok(format!("saved {output} ({} nodes)", history.document().nodes.len()))
}

/// Headless pathless-editor session used by the process-level autosave
/// checks. It drives the same creation and draft functions as the editor, in
/// a separate process: `preview:<id>:<key>=<value>`, `cancel`, `set:<id>:<key>=<value>`,
/// `draft`, `hold`, `list`, `crash`, `recover`, `close`.
fn run_autosave_session(steps: &[String]) -> Result<String, String> {
    let mut document = document::Document::new(400.0, 300.0);
    let id = document.add(document::Node::rect(20.0, 20.0, 100.0, 60.0));
    document.nodes.iter_mut().find(|node| node.id == id).unwrap().id = "rect".into();
    let mut assets: Vec<voo::Asset> = Vec::new();
    let mut history = document::History::new(document);
    let mut preview: Option<document::Document> = None;
    let mut buffer = voo::HeaderBuffer::default();
    // This session's own draft slot: one per open pathless document.
    let mut untitled: Option<autosave::UntitledDraft> = None;
    let mut outcome = String::from("none");
    for step in steps {
        if let Some(rest) = step.strip_prefix("preview:") {
            let (target, pair) = rest.split_once(':').ok_or("preview steps are preview:<id>:<key>=<value>")?;
            let (key, value) = pair.split_once('=').ok_or("preview steps are preview:<id>:<key>=<value>")?;
            if preview.is_none() {
                preview = Some(history.document().clone());
            }
            apply_node_property(history.document_mut(), target, key, value)?;
        } else if step == "cancel" {
            if let Some(snapshot) = preview.take() {
                *history.document_mut() = snapshot;
            }
        } else if let Some(rest) = step.strip_prefix("set:") {
            let (target, pair) = rest.split_once(':').ok_or("set steps are set:<id>:<key>=<value>")?;
            let (key, value) = pair.split_once('=').ok_or("set steps are set:<id>:<key>=<value>")?;
            history.commit(|document| apply_node_property(document, target, key, value))?;
        } else if step == "draft" {
            let draft = untitled.get_or_insert_with(autosave::UntitledDraft::start);
            voo::write_draft_with(draft.source(), history.document(), &assets, &mut buffer)?;
            outcome = format!("drafted {}", draft.source().display());
        } else if step == "hold" {
            // Stay alive (and keep the draft slot locked) until the test kills
            // this process: stdin reaches EOF or the process dies.
            let mut line = String::new();
            let _ = std::io::stdin().read_line(&mut line);
            outcome = String::from("held");
        } else if step == "list" {
            let sources: Vec<String> = autosave::recoverable().iter()
                .map(|path| path.display().to_string()).collect();
            outcome = format!("recoverable {} {sources:?}", sources.len());
        } else if step == "crash" {
            // A crash keeps the draft and never serializes a live preview.
            if preview.take().is_some() {
                return Err("crashed during a preview".into());
            }
            if history.can_undo() {
                let draft = untitled.get_or_insert_with(autosave::UntitledDraft::start);
                voo::write_draft_with(draft.source(), history.document(), &assets, &mut buffer)?;
                return Err("crashed with a draft".into());
            }
            return Err("crashed with nothing".into());
        } else if step == "recover" {
            if let Some(source) = autosave::recoverable().into_iter().next() {
                // Adopt the slot so it is not offered twice and is retired
                // only once this recovered document is saved.
                if let Some(draft) = autosave::UntitledDraft::adopt(source.clone()) {
                    untitled = Some(draft);
                }
                if let Some(draft) = voo::read_draft(&source)? {
                    history = document::History::new(draft.document);
                    assets = draft.assets;
                    outcome = format!("recovered {}", source.display());
                }
            }
        } else if step == "close" {
            // Closing during a preview keeps the committed document only.
            if let Some(snapshot) = preview.take() {
                *history.document_mut() = snapshot;
            }
            if history.can_undo() {
                match autosave::save_new_document(
                    history.document(), &assets, true, autosave::Gesture::Idle, "Untitled",
                ) {
                    Ok(Some(path)) => {
                        // Retire only this document's draft.
                        if let Some(draft) = &untitled {
                            draft.retire();
                        }
                        recents::Recents::load().record(&path);
                        outcome = format!("saved {}", path.display());
                    }
                    Ok(None) => outcome = String::from("none"),
                    Err(error) => {
                        // A failed write keeps recoverable data.
                        let draft = untitled.get_or_insert_with(autosave::UntitledDraft::start);
                        voo::write_draft_with(draft.source(), history.document(), &assets, &mut buffer)?;
                        return Err(format!("failed {error}"));
                    }
                }
            } else {
                outcome = String::from("none");
            }
        } else {
            return Err(format!("unknown autosave step {step:?}"));
        }
    }
    Ok(outcome)
}

/// Combine layers with a boolean operation and save the result.
fn run_boolean(input: &str, output: &str, operation: &str, targets: &str) -> Result<String, String> {
    let ids: std::collections::HashSet<String> = targets.split(',').map(str::to_owned).collect();
    if ids.is_empty() || ids.contains("") { return Err("boolean needs layer ids".into()); }
    let project = voo::Project::open(input)?;
    let assets = project.assets;
    let mut history = document::History::new(project.document);
    for id in &ids {
        if !history.document().nodes.iter().any(|node| node.id == *id) {
            return Err(format!("missing layer {id}"));
        }
    }
    let mut result = None;
    history.commit(|document| {
        result = document.boolean_selection(&ids, operation)?;
        Ok(())
    })?;
    let result = result.ok_or("boolean needs at least two selected layers")?;
    history.document().validate()?;
    voo::Project { path: PathBuf::from(output), document: history.document().clone(), assets }.save()?;
    Ok(format!("{operation} -> {result}"))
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
    if args.get(1).map(String::as_str) == Some("--inspect") {
        let Some(input) = args.get(2) else {
            eprintln!("usage: voo-gpui-editor --inspect <input.voo>");
            return ExitCode::FAILURE;
        };
        return match voo::Project::open(input) {
            Ok(project) => match serde_json::to_string_pretty(&inspect_project(&project)) {
                Ok(text) => { println!("{text}"); ExitCode::SUCCESS }
                Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
            },
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--validate") {
        let Some(input) = args.get(2) else {
            eprintln!("usage: voo-gpui-editor --validate <input.voo>");
            return ExitCode::FAILURE;
        };
        let run = || -> Result<String, String> {
            let project = voo::Project::open(input)?;
            let mut errors = Vec::new();
            if let Err(error) = project.document.validate() { errors.push(error); }
            errors.extend(reference_errors(&project.document, &project.assets));
            if !errors.is_empty() { return Err(errors.join("\n")); }
            Ok(format!("ok: {input} ({} nodes, {} pages, {} assets)",
                project.document.nodes.len(), project.document.pages().len(), project.assets.len()))
        };
        return match run() {
            Ok(message) => { println!("{message}"); ExitCode::SUCCESS }
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--frame") {
        let (Some(input), Some(output), Some(target)) = (args.get(2), args.get(3), args.get(4)) else {
            eprintln!("usage: voo-gpui-editor --frame <in.voo> <out.voo> <id|new> key=value ...");
            eprintln!("keys: parent x y width height direction gap crossGap padding paddingTop.. justifyContent alignItems alignContent wrap widthMode heightMode clip cornerRadius");
            return ExitCode::FAILURE;
        };
        let properties: Vec<(String, String)> = args[5..].iter()
            .filter_map(|pair| pair.split_once('=').map(|(key, value)| (key.to_owned(), value.to_owned())))
            .collect();
        let run = || -> Result<(), String> {
            if properties.len() != args.len().saturating_sub(5) {
                return Err("frame properties are key=value".into());
            }
            let project = voo::Project::open(input)?;
            let assets = project.assets;
            let mut history = document::History::new(project.document);
            let target = target.clone();
            history.commit(|document| {
                let id = if target == "new" {
                    let parent = properties.iter().find(|(key, _)| key == "parent").map(|(_, value)| value.clone());
                    if let Some(parent) = &parent {
                        if !document.nodes.iter().any(|node| &node.id == parent) {
                            return Err(format!("missing parent {parent}"));
                        }
                    }
                    let read = |key: &str, fallback: f32| -> f32 {
                        properties.iter().find(|(name, _)| name == key)
                            .and_then(|(_, value)| value.parse::<f32>().ok()).unwrap_or(fallback)
                    };
                    let (x, y) = (read("x", 20.0), read("y", 20.0));
                    let (width, height) = (read("width", 200.0), read("height", 200.0));
                    let mut node = document::Node::frame(x, y, width.max(1.0), height.max(1.0));
                    node.parent_id = parent.clone();
                    let id = node.id.clone();
                    let insert_at = parent.as_ref().and_then(|parent| {
                        document.subtree_ids(&std::collections::HashSet::from([parent.clone()]))
                            .iter().filter_map(|child| document.nodes.iter().position(|node| &node.id == child))
                            .max().map(|index| index + 1)
                    }).unwrap_or(document.nodes.len());
                    document.nodes.insert(insert_at, node);
                    document.touch();
                    id
                } else {
                    if !document.nodes.iter().any(|node| node.id == target) {
                        return Err(format!("missing layer {target}"));
                    }
                    target.clone()
                };
                for (key, value) in &properties {
                    apply_frame_property(document, &id, key, value)?;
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
    if args.get(1).map(String::as_str) == Some("--history") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --history <in.voo> <out.voo> <step>...");
            eprintln!("steps: set:<id>:<key>=<value>, undo[:<n>], redo[:<n>]");
            return ExitCode::FAILURE;
        };
        return match run_history(input, output, &args[4..]) {
            Ok(message) => { println!("{message}"); ExitCode::SUCCESS }
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--autosave-session") {
        return match run_autosave_session(&args[2..]) {
            Ok(message) => { println!("{message}"); ExitCode::SUCCESS }
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--boolean") {
        let (Some(input), Some(output), Some(operation), Some(targets)) =
            (args.get(2), args.get(3), args.get(4), args.get(5)) else {
            eprintln!("usage: voo-gpui-editor --boolean <in.voo> <out.voo> union|subtract|intersect|exclude <id[,id...]>");
            return ExitCode::FAILURE;
        };
        return match run_boolean(input, output, operation, targets) {
            Ok(message) => { eprintln!("{message}"); ExitCode::SUCCESS }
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
    if args.get(1).map(String::as_str) == Some("--bench") {
        let Some(input) = args.get(2) else {
            eprintln!("usage: voo-gpui-editor --bench <input.voo|nodes:N|rects:N> [scale] [repeat]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(3).and_then(|value| value.parse::<f32>().ok()).unwrap_or(1.0);
        let repeat = args.get(4).and_then(|value| value.parse::<usize>().ok()).unwrap_or(3);
        return match run_bench(input, scale, repeat) {
            Ok(report) => match serde_json::to_string_pretty(&report) {
                Ok(text) => { println!("{text}"); ExitCode::SUCCESS }
                Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
            },
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    // Generate once for both packaged hosts. Refuse existing directories so
    // neither the original documents nor subsequent edits can be overwritten.
    if args.get(1).map(String::as_str) == Some("--bench-fixtures") {
        let Some(dir) = args.get(2).map(PathBuf::from) else {
            eprintln!("usage: voo-gpui-editor --bench-fixtures <new-directory>");
            return ExitCode::FAILURE;
        };
        if let Err(error) = std::fs::create_dir(&dir) {
            eprintln!("{}: {error}", dir.display());
            return ExitCode::FAILURE;
        }
        for (count, unique) in [(400, false), (1000, false), (5000, false), (5000, true)] {
            let layout = if unique { "unique" } else { "wrapped" };
            let project = voo::Project {
                path: dir.join(format!("{layout}-{count}.voo")),
                document: synthetic_layout(count, true, unique),
                assets: Vec::new(),
            };
            if let Err(error) = project.save() { eprintln!("{error}"); return ExitCode::FAILURE; }
        }
        return ExitCode::SUCCESS;
    }
    if args.get(1).map(String::as_str) == Some("--bench-window") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --bench-window <input.voo|nodes:N> <output.json> [frames] [--input (nodes only)] [--unique]");
            return ExitCode::FAILURE;
        };
        let frames = args.get(4).and_then(|value| value.parse::<usize>().ok()).unwrap_or(180);
        let replay = args.get(5).is_some_and(|arg| arg == "--input");
        if replay && (!input.starts_with("nodes:") || frames < 10) {
            eprintln!("--input requires nodes:N and at least 10 frames");
            return ExitCode::FAILURE;
        }
        let path = match input.strip_prefix("nodes:") {
            Some(count) => {
                let count: usize = match count.parse() {
                    Ok(count) if count > 0 => count,
                    _ => { eprintln!("nodes count must be a positive number"); return ExitCode::FAILURE; }
                };
                let path = std::env::temp_dir().join(format!("voo-bench-window-{}.voo", std::process::id()));
                let project = voo::Project { path: path.clone(),
                    document: synthetic_layout(count, true, args.get(6).is_some_and(|arg| arg == "--unique")),
                    assets: Vec::new() };
                if let Err(error) = project.save() { eprintln!("{error}"); return ExitCode::FAILURE; }
                path
            }
            None => PathBuf::from(input),
        };
        let temporary = input.starts_with("nodes:").then(|| path.clone());
        let output = PathBuf::from(output);
        let app_started = std::time::Instant::now();
        Application::new().run(move |cx: &mut App| {
            let bounds = Bounds::centered(None, size(px(1400.0), px(900.0)), cx);
            cx.open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    focus: !replay,
                    titlebar: Some(TitlebarOptions {
                        title: Some("VOO GPUI frame benchmark".into()),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                move |window, cx| {
                    let view = cx.new(|cx| {
                        let mut view = EditorView::new(cx, Some(path.clone()));
                        view.start_window_bench(output.clone(), frames, app_started, replay);
                        view
                    });
                    window.focus(&view.read(cx).focus_handle());
                    view
                },
            )
            .expect("create native editor window");
            if !replay { cx.activate(true); }
        });
        if let Some(path) = temporary {
            voo::clear_draft(&path);
            let _ = std::fs::remove_file(path);
        }
        return ExitCode::SUCCESS;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reference_errors_report_dangling_links_and_assets() {
        let mut document = document::Document::new(100.0, 100.0);
        let rect = document.add(document::Node::rect(0.0, 0.0, 10.0, 10.0));
        let node = document.nodes.iter_mut().find(|node| node.id == rect).unwrap();
        node.extra.insert("maskId".into(), serde_json::json!("missing-mask"));
        node.extra.insert("clipTo".into(), serde_json::json!("missing-clip"));
        node.extra.insert("imageId".into(), serde_json::json!("missing-image"));
        let errors = reference_errors(&document, &[]);
        assert_eq!(errors.len(), 3, "{errors:?}");
        for expected in ["missing-mask", "missing-clip", "missing-image"] {
            assert!(errors.iter().any(|error| error.contains(expected)), "{errors:?}");
        }
    }

    #[test]
    fn history_count_parses_verbs_and_rejects_zero() {
        assert_eq!(history_count("undo", "undo").unwrap(), 1);
        assert_eq!(history_count("undo:3", "undo").unwrap(), 3);
        assert!(history_count("undo:0", "undo").is_err());
        assert!(history_count("undo:many", "undo").is_err());
    }

    #[test]
    fn nonwrapping_window_grid_has_distinct_positions() {
        let doc = synthetic_layout(5000, true, true);
        let positions: std::collections::HashSet<_> = doc.nodes.iter()
            .map(|node| (node.x.to_bits(), node.y.to_bits())).collect();
        assert_eq!(positions.len(), 5000);
        assert_eq!(doc.height, 5000.0);
        assert_eq!(doc.nodes.iter().filter(|node| node.kind == "text").count(), 1000);
        assert_eq!(doc.nodes[213].kind, "rect");
        assert_eq!((doc.nodes[213].x, doc.nodes[213].y), (520.0, 200.0));
    }

    #[test]
    fn bench_reports_phases_for_a_synthetic_document() {
        let report = run_bench("nodes:200", 1.0, 1).unwrap();
        assert_eq!(report["nodes"], 200);
        assert!(report["textNodes"].as_u64().unwrap() > 0);
        assert!(report["rasterMedianMs"].as_f64().unwrap() > 0.0);
        assert!(report["pngBytes"].as_u64().unwrap() > 0);
        let rects = run_bench("rects:200", 1.0, 1).unwrap();
        assert_eq!(rects["nodes"], 200);
        assert_eq!(rects["textNodes"], 0);
    }

    #[test]
    fn bench_rejects_an_empty_or_bad_node_count() {
        assert!(run_bench("nodes:0", 1.0, 1).is_err());
        assert!(run_bench("nodes:many", 1.0, 1).is_err());
    }
}
