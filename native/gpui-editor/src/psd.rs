//! PSD import: every visible layer becomes an image node with its name,
//! opacity, blend mode and (when present) a luminance mask. Layers are kept
//! flat at their absolute document position; text and effects inside the PSD
//! arrive as the pixels Photoshop rendered for that layer.

use crate::document::{Document, Node};
use crate::voo::Asset;
use serde_json::{Value, json};

struct Header {
    channels: u16,
    width: u32,
    height: u32,
    color_mode: u16,
}

struct Reader<'a> {
    data: &'a [u8],
    offset: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, offset: 0 }
    }

    fn take(&mut self, count: usize) -> Result<&'a [u8], String> {
        let end = self.offset.checked_add(count).filter(|end| *end <= self.data.len())
            .ok_or_else(|| "truncated PSD".to_string())?;
        let slice = &self.data[self.offset..end];
        self.offset = end;
        Ok(slice)
    }

    fn skip(&mut self, count: usize) -> Result<(), String> {
        self.take(count).map(|_| ())
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Result<u16, String> {
        let bytes = self.take(2)?;
        Ok(u16::from_be_bytes([bytes[0], bytes[1]]))
    }

    fn i16(&mut self) -> Result<i16, String> {
        Ok(self.u16()? as i16)
    }

    fn u32(&mut self) -> Result<u32, String> {
        let bytes = self.take(4)?;
        Ok(u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
    }

    fn i32(&mut self) -> Result<i32, String> {
        Ok(self.u32()? as i32)
    }
}

struct Channel {
    id: i16,
    length: u32,
    data: Vec<u8>,
}

struct LayerRecord {
    top: i32,
    left: i32,
    bottom: i32,
    right: i32,
    channels: Vec<Channel>,
    blend: String,
    opacity: u8,
    hidden: bool,
    name: String,
    mask: Option<(i32, i32, i32, i32)>,
    text: Option<String>,
    effects: Option<Value>,
    unsupported_effects: Vec<String>,
    /// Section divider: 1/2 open or closed folder start, 3 bounding end.
    section: Option<u32>,
    /// Raw type-engine data of a text layer.
    engine: Option<Vec<u8>>,
}

pub fn import_psd(bytes: &[u8]) -> Result<(Document, Vec<Asset>), String> {
    let header = parse_header(bytes)?;
    let mut assets = Vec::new();
    let (layers, warnings) = read_layers(bytes, &mut assets)?;

    let mut document = Document::new(header.width as f32, header.height as f32);
    document.background_color = "#00000000".into();
    let mut imported = 0;
    for (mut node, mask) in layers {
        if let Some((mask_id, box_x, box_y, box_width, box_height)) = mask {
            node.extra.insert("maskId".into(), Value::String(mask_id));
            node.extra.insert("maskType".into(), Value::String("luminance".into()));
            node.extra.insert("maskBox".into(), json!({
                "dx": box_x as f32 - node.x,
                "dy": box_y as f32 - node.y,
                "width": box_width,
                "height": box_height,
            }));
        }
        document.add(node);
        imported += 1;
    }

    // PSDs without usable layers still have the merged composite.
    if imported == 0 {
        import_composite(bytes, &header, &mut document, &mut assets)?;
    }
    if !warnings.is_empty() {
        document.extra.insert("importWarnings".into(), serde_json::json!(warnings));
    }
    document.validate()?;
    Ok((document, assets))
}

fn read_layers(bytes: &[u8], assets: &mut Vec<Asset>) -> Result<(Vec<(Node, Option<(String, i32, i32, i32, i32)>)>, Vec<String>), String> {
    let mut warnings: Vec<String> = Vec::new();
    let mut reader = Reader::new(bytes);
    reader.skip(26)?;
    for _ in 0..2 {
        let length = reader.u32()? as usize;
        reader.skip(length)?;
    }
    let section_length = reader.u32()? as usize;
    if section_length == 0 {
        return Ok((Vec::new(), warnings));
    }
    let layer_info_length = reader.u32()? as usize;
    let layer_info_end = reader.offset + layer_info_length;
    let layer_count = reader.i16()?.unsigned_abs() as usize;

    let mut records = Vec::with_capacity(layer_count);
    for _ in 0..layer_count {
        records.push(read_layer_record(&mut reader)?);
    }
    // Channel image data follows the records, in record order.
    for record in &mut records {
        let width = (record.right - record.left).max(0) as usize;
        let height = (record.bottom - record.top).max(0) as usize;
        for channel in &mut record.channels {
            let compression = reader.u16()?;
            let data = reader.take(channel.length.saturating_sub(2) as usize)?;
            channel.data = decode_channel(data, compression, width, height).unwrap_or_default();
        }
    }
    let _ = layer_info_end;

    let mut layers: Vec<(Node, Option<(String, i32, i32, i32, i32)>)> = Vec::new();
    // Group start markers close a group opened by its bounding divider; the
    // record order is bottom-first, so a group node is emitted before its children.
    let mut group_stack: Vec<String> = Vec::new();
    for record in records {
        for effect in &record.unsupported_effects {
            warnings.push(format!("{}: unsupported effect {effect}", record.name));
        }
        match record.section {
            Some(1) | Some(2) => {
                if let Some(group_id) = group_stack.pop() {
                    if let Some(node) = layers.iter_mut().find(|(node, _)| node.id == group_id).map(|(node, _)| node) {
                        if !record.name.is_empty() {
                            node.extra.insert("name".into(), Value::String(record.name.clone()));
                        }
                    }
                }
                continue;
            }
            Some(3) => {
                let mut group = Node::frame(0.0, 0.0, 1.0, 1.0);
                group.kind = "group".into();
                group.is_frame = false;
                group.fill = None;
                group.extra.remove("clipContent");
                group.parent_id = group_stack.last().cloned();
                let id = group.id.clone();
                layers.push((group, None));
                group_stack.push(id);
                continue;
            }
            _ => {}
        }
        if record.hidden {
            continue;
        }
        let width = (record.right - record.left).max(0) as usize;
        let height = (record.bottom - record.top).max(0) as usize;
        if width == 0 || height == 0 {
            continue;
        }
        if record.name.starts_with("</Layer") {
            continue;
        }
        let mut rgba = vec![0u8; width * height * 4];
        let mut has_alpha = false;
        for channel in &record.channels {
            match channel.id {
                0 | 1 | 2 => {
                    let target = channel.id as usize;
                    for (index, value) in channel.data.iter().take(width * height).enumerate() {
                        rgba[index * 4 + target] = *value;
                    }
                }
                -1 => {
                    has_alpha = true;
                    for (index, value) in channel.data.iter().take(width * height).enumerate() {
                        rgba[index * 4 + 3] = *value;
                    }
                }
                _ => {}
            }
        }
        if !has_alpha {
            for pixel in rgba.chunks_mut(4) {
                pixel[3] = 255;
            }
        }
        if rgba.chunks(4).all(|pixel| pixel[3] == 0) {
            continue;
        }
        if let Some(text) = record.text.as_deref().filter(|text| !text.trim().is_empty()) {
            // Editable text: the layer box comes from Photoshop's rendered
            // bounds, the colour from the rendered pixels. Font size is
            // approximate because the full type engine data is not parsed.
            let font_size = (height as f32 * 0.75).max(8.0);
            let mut node = Node::text(record.left as f32, record.top as f32, text);
            node.width = width as f32;
            node.height = height as f32;
            node.fill = Some(average_color(&rgba));
            node.opacity = record.opacity as f32 / 255.0;
            if !record.name.is_empty() {
                node.extra.insert("name".into(), Value::String(record.name));
            }
            node.extra.insert("fontSize".into(), Value::from(font_size));
            node.extra.insert("textSource".into(), Value::String("psd".into()));
            if let Some(engine) = record.engine.as_deref() {
                // Only fields that are actually present are applied; everything
                // else keeps the pixel-derived fallback above.
                if let Some(size) = engine_number(engine, "FontSize") {
                    node.extra.insert("fontSize".into(), Value::from(size as f32));
                }
                if let Some(leading) = engine_number(engine, "Leading") {
                    let size = node.extra.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0) as f32;
                    node.extra.insert("lineHeight".into(), Value::from(if size > 0.0 { leading as f32 / size } else { 1.25 }));
                }
                if let Some(tracking) = engine_number(engine, "Tracking") {
                    let size = node.extra.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0) as f32;
                    node.extra.insert("letterSpacing".into(), Value::from(tracking as f32 / 1000.0 * size));
                }
                if let Some(justification) = engine_number(engine, "Justification") {
                    let align = match justification as i64 { 1 => "right", 2 => "center", _ => "left" };
                    node.extra.insert("align".into(), Value::String(align.into()));
                }
                if let Some(spacing) = engine_number(engine, "ParagraphSpacing") {
                    node.extra.insert("paragraphSpacing".into(), Value::from(spacing as f32));
                }
            }
            layers.push((node, None));
            continue;
        }
        let png = encode_png(width as u32, height as u32, rgba)?;
        let asset_id = format!("psd-layer-{}", assets.len());
        assets.push(Asset { id: asset_id.clone(), mime: "image/png".into(), bytes: png });

        let mut node = Node::rect(record.left as f32, record.top as f32, width as f32, height as f32);
        node.kind = "image".into();
        node.parent_id = group_stack.last().cloned();
        node.fill = None;
        node.opacity = record.opacity as f32 / 255.0;
        if let Some(effects) = record.effects.as_ref().filter(|effects| {
            effects.as_object().map(|object| !object.is_empty()).unwrap_or(false)
        }) {
            node.extra.insert("effects".into(), effects.clone());
        }
        node.extra.insert("imageId".into(), Value::String(asset_id));
        if !record.name.is_empty() {
            node.extra.insert("name".into(), Value::String(record.name));
        }
        let blend = blend_name(&record.blend);
        if blend != "normal" {
            node.extra.insert("blendMode".into(), Value::String(blend.to_owned()));
        }

        let mask = record.mask.and_then(|(left, top, mask_width, mask_height)| {
            let mask_channel = record.channels.iter().find(|channel| channel.id == -2)?;
            if mask_width <= 0 || mask_height <= 0 {
                return None;
            }
            let mask_png = encode_png(mask_width as u32, mask_height as u32,
                mask_luminance(&mask_channel.data, mask_width as usize, mask_height as usize)).ok()?;
            let mask_id = format!("psd-mask-{}", assets.len());
            assets.push(Asset { id: mask_id.clone(), mime: "image/png".into(), bytes: mask_png });
            Some((mask_id, left, top, mask_width, mask_height))
        });
        layers.push((node, mask));
    }
    // Tighten every group to its direct children.
    let sizes: Vec<(String, Option<String>, f32, f32, f32, f32)> = layers.iter()
        .map(|(node, _)| (node.id.clone(), node.parent_id.clone(), node.x, node.y, node.width, node.height))
        .collect();
    let groups: Vec<String> = layers.iter()
        .filter(|(node, _)| node.kind == "group" && !node.is_frame)
        .map(|(node, _)| node.id.clone()).collect();
    for group in groups {
        let children: Vec<(f32, f32, f32, f32)> = sizes.iter()
            .filter(|(_, parent, ..)| parent.as_deref() == Some(group.as_str()))
            .map(|(_, _, x, y, width, height)| (*x, *y, *width, *height))
            .collect();
        if children.is_empty() { continue; }
        let left = children.iter().map(|child| child.0).fold(f32::INFINITY, f32::min);
        let top = children.iter().map(|child| child.1).fold(f32::INFINITY, f32::min);
        let right = children.iter().map(|child| child.0 + child.2).fold(f32::NEG_INFINITY, f32::max);
        let bottom = children.iter().map(|child| child.1 + child.3).fold(f32::NEG_INFINITY, f32::max);
        if let Some((node, _)) = layers.iter_mut().find(|(node, _)| node.id == group) {
            node.x = left;
            node.y = top;
            node.width = (right - left).max(1.0);
            node.height = (bottom - top).max(1.0);
        }
    }
    // Layer records are already stored bottom-first, matching paint order.
    Ok((layers, warnings))
}

fn read_layer_record(reader: &mut Reader) -> Result<LayerRecord, String> {
    let top = reader.i32()?;
    let left = reader.i32()?;
    let bottom = reader.i32()?;
    let right = reader.i32()?;
    let channel_count = reader.u16()? as usize;
    let mut channels = Vec::with_capacity(channel_count);
    for _ in 0..channel_count {
        let id = reader.i16()?;
        let length = reader.u32()?;
        channels.push(Channel { id, length, data: Vec::new() });
    }
    if reader.take(4)? != b"8BIM" {
        return Err("invalid PSD layer blend signature".into());
    }
    let blend = String::from_utf8_lossy(reader.take(4)?).to_string();
    let opacity = reader.u8()?;
    let _clipping = reader.u8()?;
    let flags = reader.u8()?;
    let _filler = reader.u8()?;
    let extra_length = reader.u32()? as usize;
    let extra_end = reader.offset + extra_length;

    let mask_length = reader.u32()? as usize;
    let mut mask = None;
    if mask_length >= 18 {
        let top = reader.i32()?;
        let left = reader.i32()?;
        let bottom = reader.i32()?;
        let right = reader.i32()?;
        let _default = reader.u8()?;
        let _flags = reader.u8()?;
        if right > left && bottom > top {
            mask = Some((left, top, right - left, bottom - top));
        }
        reader.skip(mask_length - 18)?;
    } else {
        reader.skip(mask_length)?;
    }
    let ranges = reader.u32()? as usize;
    reader.skip(ranges)?;
    let name_length = reader.u8()? as usize;
    let mut name = String::from_utf8_lossy(reader.take(name_length)?).to_string();
    let consumed = 1 + name_length;
    reader.skip((4 - consumed % 4) % 4)?;
    let mut text = None;
    let mut effects = None;
    let mut unsupported_effects = Vec::new();
    let mut engine = None;
    let mut section = None;
    // Remaining additional-layer-info blocks: 'luni' for the unicode name,
    // 'TySh' for the editable text contents and 'lfx2' for layer effects.
    while reader.offset + 12 <= extra_end {
        if reader.take(4)? != b"8BIM" { break; }
        let key = reader.take(4)?.to_vec();
        let length = reader.u32()? as usize;
        let block_end = reader.offset + length;
        match key.as_slice() {
            b"luni" => {
                if let Some(unicode) = unicode_string(reader.take(length)?) {
                    if !unicode.is_empty() { name = unicode; }
                }
            }
            b"TySh" => {
                let data = reader.take(length)?;
                text = tysh_text(data);
                engine = tysh_engine_data(data).map(<[u8]>::to_vec);
            }
            b"lsct" => {
                let data = reader.take(length)?;
                section = data.get(0..4).map(|bytes| u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]));
            }
            b"lfx2" => {
                match parse_lfx2(reader.take(length)?) {
                    Ok((parsed, unsupported)) => {
                        effects = Some(parsed);
                        unsupported_effects.extend(unsupported);
                    }
                    Err(error) => unsupported_effects.push(format!("lfx2: {error}")),
                }
            }
            _ => { reader.skip(length)?; }
        }
        reader.offset = block_end + (4 - length % 4) % 4;
    }
    // Always realign on the declared extra length, even if a block overshot.
    reader.offset = extra_end;
    Ok(LayerRecord {
        top, left, bottom, right,
        channels,
        blend,
        opacity,
        hidden: flags & 0x02 != 0,
        name,
        mask,
        text,
        effects,
        unsupported_effects,
        section,
        engine,
    })
}

fn decode_channel(data: &[u8], compression: u16, width: usize, height: usize) -> Result<Vec<u8>, String> {
    match compression {
        0 => Ok(data.iter().take(width * height).copied().collect()),
        1 => {
            let mut reader = Reader::new(data);
            let mut counts = Vec::with_capacity(height);
            for _ in 0..height {
                counts.push(reader.u16()? as usize);
            }
            let mut out = Vec::with_capacity(width * height);
            for count in counts {
                unpack_bits(reader.take(count)?, width, &mut out)?;
            }
            Ok(out)
        }
        other => Err(format!("unsupported channel compression {other}")),
    }
}

fn mask_luminance(data: &[u8], width: usize, height: usize) -> Vec<u8> {
    let mut rgba = vec![255u8; width * height * 4];
    for index in 0..width * height {
        let value = data.get(index).copied().unwrap_or(255);
        rgba[index * 4] = 255;
        rgba[index * 4 + 1] = 255;
        rgba[index * 4 + 2] = 255;
        rgba[index * 4 + 3] = value;
    }
    rgba
}

fn blend_name(key: &str) -> &'static str {
    match key.trim() {
        "mul" => "multiply",
        "scrn" => "screen",
        "over" => "overlay",
        "dark" => "darken",
        "lite" => "lighten",
        "diff" => "difference",
        "smud" => "exclusion",
        "hue" => "hue",
        "sat" => "saturation",
        "colr" => "color",
        "lum" => "luminosity",
        _ => "normal",
    }
}

fn encode_png(width: u32, height: u32, rgba: Vec<u8>) -> Result<Vec<u8>, String> {
    let image = image::RgbaImage::from_raw(width, height, rgba)
        .ok_or_else(|| "invalid layer bitmap".to_string())?;
    let mut cursor = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut cursor, image::ImageFormat::Png)
        .map_err(|error| error.to_string())?;
    Ok(cursor.into_inner())
}

fn import_composite(bytes: &[u8], header: &Header, document: &mut Document, assets: &mut Vec<Asset>) -> Result<(), String> {
    let mut reader = Reader::new(bytes);
    reader.skip(26)?;
    for _ in 0..3 {
        let length = reader.u32()? as usize;
        reader.skip(length)?;
    }
    let compression = reader.u16()?;
    let width = header.width as usize;
    let height = header.height as usize;
    let channels = header.channels as usize;
    let pixels = width * height;
    let mut planes = Vec::with_capacity(channels);
    match compression {
        0 => {
            for _ in 0..channels {
                planes.push(reader.take(pixels)?.to_vec());
            }
        }
        1 => {
            let mut counts = Vec::with_capacity(channels * height);
            for _ in 0..channels * height {
                counts.push(reader.u16()? as usize);
            }
            for channel in 0..channels {
                let mut plane = Vec::with_capacity(pixels);
                for row in 0..height {
                    unpack_bits(reader.take(counts[channel * height + row])?, width, &mut plane)?;
                }
                planes.push(plane);
            }
        }
        other => return Err(format!("unsupported PSD compression {other}")),
    }
    let mut rgba = vec![0u8; pixels * 4];
    for index in 0..pixels {
        let (red, green, blue, alpha) = match header.color_mode {
            1 => {
                let gray = planes[0][index];
                (gray, gray, gray, if channels >= 2 { planes[1][index] } else { 255 })
            }
            _ => (
                planes[0][index],
                planes.get(1).map(|plane| plane[index]).unwrap_or(0),
                planes.get(2).map(|plane| plane[index]).unwrap_or(0),
                if channels >= 4 { planes[3][index] } else { 255 },
            ),
        };
        rgba[index * 4] = red;
        rgba[index * 4 + 1] = green;
        rgba[index * 4 + 2] = blue;
        rgba[index * 4 + 3] = alpha;
    }
    let png = encode_png(header.width, header.height, rgba)?;
    let asset_id = "psd-composite".to_string();
    let mut node = Node::rect(0.0, 0.0, header.width as f32, header.height as f32);
    node.kind = "image".into();
    node.fill = None;
    node.extra.insert("imageId".into(), Value::String(asset_id.clone()));
    document.add(node);
    assets.push(Asset { id: asset_id, mime: "image/png".into(), bytes: png });
    Ok(())
}

fn parse_header(bytes: &[u8]) -> Result<Header, String> {
    if bytes.len() < 26 || &bytes[..4] != b"8BPS" {
        return Err("not a PSD file".into());
    }
    let version = u16::from_be_bytes([bytes[4], bytes[5]]);
    if version != 1 {
        return Err(format!("unsupported PSD version {version}"));
    }
    let channels = u16::from_be_bytes([bytes[12], bytes[13]]);
    let height = u32::from_be_bytes([bytes[14], bytes[15], bytes[16], bytes[17]]);
    let width = u32::from_be_bytes([bytes[18], bytes[19], bytes[20], bytes[21]]);
    let depth = u16::from_be_bytes([bytes[22], bytes[23]]);
    let color_mode = u16::from_be_bytes([bytes[24], bytes[25]]);
    if depth != 8 {
        return Err(format!("unsupported PSD depth {depth} (only 8-bit)"));
    }
    if !matches!(color_mode, 1 | 3) {
        return Err(format!("unsupported PSD color mode {color_mode}"));
    }
    if width == 0 || height == 0 || channels == 0 {
        return Err("invalid PSD dimensions".into());
    }
    Ok(Header { channels, width, height, color_mode })
}

/// PackBits: `n` in 0..=127 copies n+1 literal bytes, -127..=-1 repeats the
/// next byte 1-n times, -128 is a no-op.
fn unpack_bits(input: &[u8], expected: usize, out: &mut Vec<u8>) -> Result<(), String> {
    let start = out.len();
    let mut index = 0;
    while index < input.len() && out.len() - start < expected {
        let header = input[index] as i8;
        index += 1;
        if header >= 0 {
            let count = header as usize + 1;
            let end = index + count;
            if end > input.len() { return Err("truncated PSD RLE row".into()); }
            out.extend_from_slice(&input[index..end]);
            index = end;
        } else if header != -128 {
            let count = 1 - header as isize;
            let value = *input.get(index).ok_or("truncated PSD RLE row")?;
            index += 1;
            out.extend(std::iter::repeat(value).take(count as usize));
        }
    }
    out.resize(start + expected, 0);
    Ok(())
}

/// A PSD unicode string: u32 UTF-16 unit count then big-endian units.
fn unicode_string(data: &[u8]) -> Option<String> {
    if data.len() < 4 { return None; }
    let count = u32::from_be_bytes([data[0], data[1], data[2], data[3]]) as usize;
    let bytes = data.get(4..4 + count.checked_mul(2)?)?;
    let units: Vec<u16> = bytes.chunks_exact(2)
        .map(|pair| u16::from_be_bytes([pair[0], pair[1]])).collect();
    String::from_utf16(&units).ok()
}

/// Text contents from the 'TySh' type-engine block. Full descriptor parsing is
/// out of scope, so this reads the 'Txt ' key followed by a 'TEXT' unicode
/// string, which is how Photoshop writes the layer's characters.
fn tysh_text(data: &[u8]) -> Option<String> {
    let key = b"Txt ";
    let mut offset = 0;
    while let Some(index) = data[offset..].windows(4).position(|window| window == key) {
        let start = offset + index;
        if data.get(start + 4..start + 8) == Some(b"TEXT") {
            if let Some(text) = unicode_string(data.get(start + 8..)?) {
                let text = text.replace('\r', "\n").trim_end_matches('\0').to_owned();
                if !text.is_empty() { return Some(text); }
            }
        }
        offset = start + 4;
    }
    None
}

fn effect_color(value: &Value) -> String {
    value.get("Clr ").map(|color| {
        let channel = |key: &str| color.get(key).and_then(Value::as_f64)
            .unwrap_or(0.0).round().clamp(0.0, 255.0) as u8;
        format!("#{:02x}{:02x}{:02x}", channel("Rd  "), channel("Grn "), channel("Bl  "))
    }).unwrap_or_else(|| "#000000".into())
}

/// Stroke effects keep their width and inside/outside/center position instead
/// of a blur and offset.
fn stroke_effect(value: &Value) -> Value {
    let enabled = value.get("enab").and_then(Value::as_bool).unwrap_or(false);
    let width = value.get("Sz  ").and_then(|entry| entry.get("value"))
        .and_then(Value::as_f64).unwrap_or(0.0) as f32;
    let opacity = value.get("Opct").and_then(|entry| entry.get("value"))
        .and_then(Value::as_f64).unwrap_or(100.0) as f32;
    let position = match value.get("Styl").and_then(Value::as_str) {
        Some(style) if style.ends_with("InsF") => "inside",
        Some(style) if style.ends_with("OutF") => "outside",
        _ => "center",
    };
    let mut effect = serde_json::Map::new();
    effect.insert("enabled".into(), Value::from(enabled));
    effect.insert("color".into(), Value::from(effect_color(value)));
    effect.insert("width".into(), Value::from(width.max(0.0)));
    effect.insert("position".into(), Value::from(position));
    effect.insert("opacity".into(), Value::from(opacity));
    if let Some(mode) = value.get("Md  ").and_then(Value::as_str) {
        effect.insert("blendMode".into(), Value::from(blend_from_psd(mode)));
    }
    Value::Object(effect)
}

/// Photoshop's four-character blend keys mapped to the canvas names.
fn blend_from_psd(mode: &str) -> &'static str {
    match mode.split('.').next_back().unwrap_or(mode).trim() {
        "Mltp" => "multiply",
        "Scrn" => "screen",
        "Ovrl" => "overlay",
        "Drkn" => "darken",
        "Lghn" => "lighten",
        "CDdg" => "color-dodge",
        "CBrn" => "color-burn",
        "HDlt" => "hard-light",
        "SDlt" => "soft-light",
        "Dfrn" => "difference",
        "Xclu" => "exclusion",
        "H   " => "hue",
        "Strt" => "saturation",
        "Clr " => "color",
        "Lmns" => "luminosity",
        "LDrg" => "linear-dodge",
        "Sbtr" => "subtract",
        _ => "normal",
    }
}

/// Raw type-engine data ('EngineData' key followed by a 'tdta' payload).
fn tysh_engine_data(data: &[u8]) -> Option<&[u8]> {
    let key = b"EngineData";
    let index = data.windows(key.len()).position(|window| window == key)?;
    let mut offset = index + key.len();
    if data.get(offset..offset + 4) != Some(b"tdta") {
        return None;
    }
    offset += 4;
    let length = u32::from_be_bytes(data.get(offset..offset + 4)?.try_into().ok()?) as usize;
    data.get(offset + 4..offset + 4 + length)
}

/// First numeric token after `/key ` in engine data.
fn engine_number(engine: &[u8], key: &str) -> Option<f64> {
    let needle = format!("/{key} ");
    let index = engine.windows(needle.len()).position(|window| window == needle.as_bytes())?;
    let rest = &engine[index + needle.len()..];
    let token: String = rest.iter().take_while(|byte| !matches!(byte, b'\n' | b' ' | b'\r'))
        .map(|byte| *byte as char).collect();
    token.parse().ok()
}

fn average_color(rgba: &[u8]) -> String {
    let mut sums = [0.0f64; 3];
    let mut weight = 0.0f64;
    for pixel in rgba.chunks_exact(4) {
        if pixel[3] < 16 { continue; }
        let alpha = f64::from(pixel[3]) / 255.0;
        for channel in 0..3 {
            sums[channel] += f64::from(pixel[channel]) * alpha;
        }
        weight += alpha;
    }
    if weight == 0.0 { return "#000000".into(); }
    format!("#{:02x}{:02x}{:02x}",
        (sums[0] / weight) as u8, (sums[1] / weight) as u8, (sums[2] / weight) as u8)
}

fn read_f64(reader: &mut Reader) -> Result<f64, String> {
    let bytes = reader.take(8)?;
    Ok(f64::from_be_bytes(bytes.try_into().map_err(|_| "bad double")?))
}

fn read_f32(reader: &mut Reader) -> Result<f32, String> {
    let bytes = reader.take(4)?;
    Ok(f32::from_be_bytes(bytes.try_into().map_err(|_| "bad float")?))
}

/// PSD unicode string: a UTF-16 unit count then big-endian units.
fn read_unicode_string(reader: &mut Reader) -> Result<String, String> {
    let length = reader.i32()?;
    if length <= 0 {
        return Ok(String::new());
    }
    let data = reader.take(length as usize * 2)?;
    let units: Vec<u16> = data.chunks_exact(2)
        .map(|pair| u16::from_be_bytes([pair[0], pair[1]])).collect();
    Ok(String::from_utf16_lossy(&units))
}

/// Descriptor names and keys: a length-prefixed ASCII string, where a zero
/// length means a four-character class id.
fn read_class_id(reader: &mut Reader) -> Result<String, String> {
    let length = reader.i32()?;
    let count = if length <= 0 { 4 } else { length as usize };
    Ok(String::from_utf8_lossy(reader.take(count)?).to_string())
}

fn read_descriptor(reader: &mut Reader) -> Result<Value, String> {
    let _name = read_unicode_string(reader)?;
    let _class = read_class_id(reader)?;
    let count = reader.u32()?;
    let mut object = serde_json::Map::new();
    for _ in 0..count {
        let key = read_class_id(reader)?;
        let kind = reader.take(4)?.to_vec();
        let value = read_descriptor_value(reader, &kind)?;
        object.insert(key, value);
    }
    Ok(Value::Object(object))
}

fn read_descriptor_value(reader: &mut Reader, kind: &[u8]) -> Result<Value, String> {
    match kind {
        b"Objc" | b"GlbO" => read_descriptor(reader),
        b"VlLs" => {
            let count = reader.u32()?;
            let mut items = Vec::new();
            for _ in 0..count {
                let item_kind = reader.take(4)?.to_vec();
                items.push(read_descriptor_value(reader, &item_kind)?);
            }
            Ok(Value::Array(items))
        }
        b"doub" => Ok(Value::from(read_f64(reader)?)),
        b"UntF" => {
            let units = String::from_utf8_lossy(reader.take(4)?).to_string();
            Ok(serde_json::json!({ "units": units, "value": read_f64(reader)? }))
        }
        b"UnFl" => {
            let units = String::from_utf8_lossy(reader.take(4)?).to_string();
            Ok(serde_json::json!({ "units": units, "value": read_f32(reader)? }))
        }
        b"TEXT" => Ok(Value::from(read_unicode_string(reader)?)),
        b"enum" => {
            let kind = read_class_id(reader)?;
            let value = read_class_id(reader)?;
            Ok(Value::from(format!("{kind}.{value}")))
        }
        b"long" => Ok(Value::from(reader.i32()?)),
        b"comp" => {
            let low = reader.u32()?;
            let high = reader.u32()?;
            Ok(serde_json::json!({ "low": low, "high": high }))
        }
        b"bool" => Ok(Value::from(reader.u8()? != 0)),
        b"type" | b"GlbC" => {
            let _name = read_unicode_string(reader)?;
            Ok(Value::from(read_class_id(reader)?))
        }
        b"alis" => {
            let length = reader.i32()?.max(0) as usize;
            Ok(Value::from(String::from_utf8_lossy(reader.take(length)?).to_string()))
        }
        b"tdta" => {
            let length = reader.i32()?.max(0) as usize;
            reader.skip(length)?;
            Ok(Value::Null)
        }
        b"ObAr" => {
            let _version = reader.i32()?;
            let _name = read_unicode_string(reader)?;
            let _class = read_class_id(reader)?;
            let count = reader.i32()?.max(0) as usize;
            let mut items = Vec::new();
            for _ in 0..count {
                let kind = read_class_id(reader)?;
                let _type = reader.take(4)?;
                let _units = reader.take(4)?;
                let values_count = reader.i32()?.max(0) as usize;
                let mut values = Vec::new();
                for _ in 0..values_count { values.push(read_f64(reader)?); }
                items.push(serde_json::json!({ "type": kind, "values": values }));
            }
            Ok(Value::Array(items))
        }
        b"Pth " => {
            let length = reader.i32()?.max(0) as usize;
            reader.skip(length)?;
            Ok(Value::Null)
        }
        other => Err(format!("unsupported descriptor type {}", String::from_utf8_lossy(other))),
    }
}

/// Parse a layer-effects ('lfx2') block into the effects object the canvas
/// renderer understands, plus the keys that could not be mapped.
fn parse_lfx2(data: &[u8]) -> Result<(Value, Vec<String>), String> {
    let mut reader = Reader::new(data);
    let version = reader.u32()?;
    if version != 0 {
        return Err(format!("invalid lfx2 version {version}"));
    }
    let descriptor_version = reader.u32()?;
    if descriptor_version != 16 {
        return Err(format!("invalid descriptor version {descriptor_version}"));
    }
    let descriptor = read_descriptor(&mut reader)?;
    Ok(effects_from_descriptor(&descriptor))
}

const UNSUPPORTED_EFFECT_KEYS: &[&str] = &[
    "ebbl", "patternFill", "gradientFill", "dropShadowMulti", "innerShadowMulti",
    "solidFillMulti", "gradientFillMulti", "frameFXMulti",
];

fn effects_from_descriptor(descriptor: &Value) -> (Value, Vec<String>) {
    let mut effects = serde_json::Map::new();
    let mut unsupported = Vec::new();
    let Some(object) = descriptor.as_object() else { return (Value::Object(effects), unsupported) };
    for (key, value) in object {
        let mapped = match key.as_str() {
            "DrSh" => Some(("shadow", offset_effect(value, false))),
            "OrGl" => Some(("glow", offset_effect(value, true))),
            "IrSh" => Some(("innerShadow", offset_effect(value, false))),
            "IrGl" => Some(("innerGlow", offset_effect(value, true))),
            "SoFi" => Some(("fill", offset_effect(value, true))),
            "FrFX" => Some(("stroke", stroke_effect(value))),
            _ => None,
        };
        match mapped {
            Some((name, effect)) => { effects.insert(name.into(), effect); }
            None if UNSUPPORTED_EFFECT_KEYS.contains(&key.as_str()) => unsupported.push(key.clone()),
            None => {}
        }
    }
    (Value::Object(effects), unsupported)
}

/// One effect descriptor mapped to the renderer's fields. Angle and distance
/// become screen offsets (Photoshop angles are counter-clockwise, y-up).
fn offset_effect(value: &Value, zero_offset: bool) -> Value {
    let enabled = value.get("enab").and_then(Value::as_bool).unwrap_or(false);
    let color = effect_color(value);
    let unit = |key: &str| value.get(key).and_then(|entry| entry.get("value"))
        .and_then(Value::as_f64).unwrap_or(0.0) as f32;
    let opacity = unit("Opct");
    let blur = unit("blur");
    let spread = unit("Ckmt");
    let (offset_x, offset_y) = if zero_offset {
        (0.0, 0.0)
    } else {
        let angle = unit("lagl").to_radians();
        let distance = unit("Dstn");
        (distance * angle.cos(), -distance * angle.sin())
    };
    let mut effect = serde_json::Map::new();
    effect.insert("enabled".into(), Value::from(enabled));
    effect.insert("color".into(), Value::from(color));
    effect.insert("blur".into(), Value::from(blur));
    effect.insert("spread".into(), Value::from(spread));
    effect.insert("opacity".into(), Value::from(opacity));
    effect.insert("offsetX".into(), Value::from(offset_x));
    effect.insert("offsetY".into(), Value::from(offset_y));
    // Keep the source values so a future convention fix loses nothing.
    effect.insert("angle".into(), Value::from(unit("lagl")));
    effect.insert("distance".into(), Value::from(unit("Dstn")));
    if let Some(mode) = value.get("Md  ").and_then(Value::as_str) {
        effect.insert("blendMode".into(), Value::from(blend_from_psd(mode)));
    }
    Value::Object(effect)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn fixture(name: &str) -> Vec<u8> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/roundtrip").join(name);
        std::fs::read(path).unwrap()
    }

    #[test]
    fn imports_the_real_psd_fixture_layers() {
        let bytes = fixture("poster-1.psd");
        let (document, assets) = import_psd(&bytes).unwrap();
        assert_eq!((document.width, document.height), (160.0, 100.0));
        let names: Vec<String> = document.nodes.iter()
            .map(|node| node.extra.get("name").and_then(Value::as_str).unwrap_or("").to_owned())
            .collect();
        assert!(names.contains(&"Accent".to_string()), "{names:?}");
        assert!(names.contains(&"Caption".to_string()), "{names:?}");
        assert!(names.contains(&"Masked".to_string()), "{names:?}");
        let caption = document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some("Caption"))
            .expect("caption layer");
        assert_eq!(caption.kind, "text");
        assert_eq!(caption.extra["text"], "Poster 1");
        assert_eq!(caption.extra["textSource"], "psd");
        assert!(document.nodes.iter().all(|node| matches!(node.kind.as_str(), "image" | "text" | "group")));
        let masked = document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some("Masked")).unwrap();
        assert!(masked.mask_id().is_some());
        assert_eq!(masked.mask_type(), "luminance");
        // The mask routes the document through the compositing canvas.
        assert!(document.nodes.iter().any(|node| node.needs_compositing()));
        assert!(assets.iter().all(|asset| asset.mime == "image/png"));
        assert!(assets.len() >= document.nodes.iter().filter(|node| node.kind == "image").count() + 1);
        assert!(assets.iter().all(|asset| asset.bytes.starts_with(b"\x89PNG")));
    }

    #[test]
    fn imports_layer_effects_from_the_descriptor_block() {
        let bytes = fixture("effects.psd");
        let (document, _) = import_psd(&bytes).unwrap();
        let node = document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some("Shadowed"))
            .expect("shadowed layer");
        let shadow = &node.extra["effects"]["shadow"];
        assert_eq!(shadow["enabled"], true);
        assert_eq!(shadow["color"], "#000000");
        assert_eq!(shadow["blur"], 6.0);
        assert_eq!(shadow["spread"], 2.0);
        assert_eq!(shadow["opacity"], 60.0);
        assert_eq!(shadow["blendMode"], "multiply");
        // 12px at 120 degrees: x = cos(120) * 12, y = -sin(120) * 12.
        let offset_x = shadow["offsetX"].as_f64().unwrap();
        let offset_y = shadow["offsetY"].as_f64().unwrap();
        assert!((offset_x - (-6.0)).abs() < 0.01, "{offset_x}");
        assert!((offset_y - (-10.392)).abs() < 0.01, "{offset_y}");
        // The imported document still renders the shadowed layer.
        let png = crate::view::document_to_png(&document, &[], 2.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    }

    #[test]
    fn imports_stroke_effects_with_position_and_width() {
        let bytes = fixture("effects-stroke.psd");
        let (document, _) = import_psd(&bytes).unwrap();
        let layer = |name: &str| document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some(name))
            .unwrap_or_else(|| panic!("{name} layer"));
        let inside = &layer("InsideStroke").extra["effects"]["stroke"];
        assert_eq!(inside["enabled"], true);
        assert_eq!(inside["position"], "inside");
        assert_eq!(inside["width"], 5.0);
        assert_eq!(inside["color"], "#0000ff");
        assert_eq!(inside["opacity"], 80.0);
        let outside = &layer("OutsideStroke").extra["effects"]["stroke"];
        assert_eq!(outside["position"], "outside");
        assert_eq!(outside["color"], "#00a000");
    }

    #[test]
    fn group_markers_restore_nesting_and_engine_data_styles() {
        let bytes = fixture("poster-1.psd");
        let (document, _) = import_psd(&bytes).unwrap();
        let group = document.nodes.iter()
            .find(|node| node.kind == "group" && node.extra.get("name").and_then(Value::as_str) == Some("Artwork"))
            .expect("Artwork group");
        let accent = document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some("Accent")).unwrap();
        assert_eq!(accent.parent_id.as_deref(), Some(group.id.as_str()));
        assert!(group.width >= accent.width && group.height >= accent.height);
        let caption = document.nodes.iter()
            .find(|node| node.extra.get("name").and_then(Value::as_str) == Some("Caption")).unwrap();
        assert_eq!(caption.parent_id, None);

        // EngineData supplies the real text style when present.
        let engine = tysh_engine_data(&bytes).expect("engine data");
        assert!(engine.len() > 10);
        let size = engine_number(engine, "FontSize").expect("font size");
        assert!((size - 14.0).abs() < 0.01, "{size}");
        assert_eq!(caption.extra["fontSize"], 14.0);
        assert!(engine_number(engine, "MissingKey").is_none());
    }

    #[test]
    fn rejects_non_psd_input() {
        assert!(import_psd(b"not a psd").is_err());
    }

    #[test]
    fn unpack_bits_handles_literals_and_runs() {
        // 2 literal bytes then a run of 3.
        let data = [0x01, 0xaa, 0xbb, 0xfe, 0xcc];
        let mut out = Vec::new();
        unpack_bits(&data, 5, &mut out).unwrap();
        assert_eq!(out, vec![0xaa, 0xbb, 0xcc, 0xcc, 0xcc]);
    }
}
