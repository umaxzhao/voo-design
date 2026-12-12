//! Linear fills stored by the VOO colour picker. Keep all stops for export,
//! even though the interactive GPUI gradient API takes only two colours.
use super::{Node, Rgba, hex_color, split_gradient_arguments, svg_escape, try_color};
use std::fmt::Write;

pub(super) struct LinearGradient {
    pub angle: f32,
    pub stops: Vec<(f32, Rgba)>,
    line: Option<[f32; 4]>,
}

fn finite(text: &str) -> Option<f32> {
    text.trim().parse::<f32>().ok().filter(|n| n.is_finite())
}

fn percentage(text: &str) -> Option<f32> {
    Some(finite(text.strip_suffix('%').unwrap_or(text))? / 100.0)
}

fn stop_color(text: &str) -> Option<Rgba> {
    if let Some(body) = text
        .strip_prefix("rgb(")
        .or_else(|| text.strip_prefix("rgba("))
    {
        let mut values = body.strip_suffix(')')?.split(',');
        let mut channel = || Some(values.next()?.trim().parse::<u8>().ok()? as f32 / 255.0);
        let (r, g, b) = (channel()?, channel()?, channel()?);
        let a = if text.starts_with("rgba(") {
            finite(values.next()?)?.clamp(0.0, 1.0)
        } else {
            1.0
        };
        return values.next().is_none().then_some(Rgba { r, g, b, a });
    }
    if let Some(hex) = text.strip_prefix('#').filter(|hex| hex.len() == 4) {
        return try_color(&hex.chars().flat_map(|c| [c, c]).collect::<String>());
    }
    try_color(text)
}

fn stop(text: &str) -> Option<(Option<f32>, Rgba)> {
    let boundary = text
        .find(')')
        .map(|end| end + 1)
        .or_else(|| text.find(char::is_whitespace))
        .unwrap_or(text.len());
    let (color, rest) = text.split_at(boundary);
    let position = match rest.trim() {
        "" => None,
        value => Some(percentage(value)?.clamp(0.0, 1.0)),
    };
    Some((position, stop_color(color)?))
}

pub(super) fn parse(value: &str) -> Option<LinearGradient> {
    let body = value.trim().strip_prefix("linear-gradient(")?;
    let (body, line) = match body.split_once("/*") {
        None => (body, None),
        Some((body, comment)) => {
            let mut values = comment
                .strip_suffix("*/")?
                .trim()
                .strip_prefix("voo-gradient-line:")?
                .split_whitespace();
            let mut coord = || percentage(values.next()?);
            let coords = [coord()?, coord()?, coord()?, coord()?];
            if values.next().is_some() || coords[..2] == coords[2..] {
                return None;
            }
            (body.trim_end(), Some(coords))
        }
    };
    let parts = split_gradient_arguments(body.strip_suffix(')')?);
    let (angle, parts) = match parts.first()?.strip_suffix("deg") {
        Some(angle) => (finite(angle)?, &parts[1..]),
        None => (180.0, &parts[..]),
    };
    if parts.len() < 2 {
        return None;
    }

    // CSS spreads unspecified offsets between the surrounding explicit ones.
    let mut stops = Vec::with_capacity(parts.len());
    let mut anchor = 0;
    let mut offset = 0.0;
    for (i, part) in parts.iter().enumerate() {
        let (position, color) = stop(part)?;
        stops.push((offset, color));
        if position.is_some() || i + 1 == parts.len() {
            let end = position.unwrap_or(1.0).max(offset);
            for j in anchor + 1..i {
                stops[j].0 = offset + (end - offset) * (j - anchor) as f32 / (i - anchor) as f32;
            }
            stops[i].0 = end;
            anchor = i;
            offset = end;
        }
    }
    Some(LinearGradient { angle, stops, line })
}

impl LinearGradient {
    pub(super) fn append_svg(&self, node: &Node, out: &mut String) {
        let id = svg_escape(&node.id);
        if let Some([x1, y1, x2, y2]) = self.line {
            // Cancel the non-uniform scale of objectBoundingBox. This keeps
            // the coordinates relative to the shape like the Web editor,
            // while projecting diagonal ramps in document pixels.
            let ratio = f64::from(node.width) / f64::from(node.height);
            let aspect = if ratio.is_finite() && ratio > 0.0 {
                ratio
            } else {
                1.0
            };
            let (x1, x2) = (f64::from(x1) * aspect, f64::from(x2) * aspect);
            writeln!(out, "    <linearGradient id=\"grad-{id}\" x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" gradientTransform=\"scale({} 1)\">", 1.0 / aspect).unwrap();
        } else {
            // Preserve the native angle-only convention for existing files.
            let radians = self.angle.to_radians();
            let (dx, dy) = (radians.sin() * 0.5, -radians.cos() * 0.5);
            writeln!(
                out,
                "    <linearGradient id=\"grad-{id}\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">",
                0.5 - dx,
                0.5 - dy,
                0.5 + dx,
                0.5 + dy
            )
            .unwrap();
        }
        for &(offset, color) in &self.stops {
            writeln!(
                out,
                "      <stop offset=\"{offset}\" stop-color=\"{}\" stop-opacity=\"{}\"/>",
                hex_color(color),
                color.a
            )
            .unwrap();
        }
        out.push_str("    </linearGradient>\n");
    }
}
