//! Headless text measurement for SVG/PNG export.
//!
//! resvg lays text out itself, so the exporter needs the same glyph advances to
//! place inline runs. This mirrors usvg's shaping: fontdb resolves the family
//! and rustybuzz sums the advances.

use std::cell::RefCell;
use std::collections::HashMap;

pub struct TextMeasurer {
    database: fontdb::Database,
    faces: RefCell<HashMap<(String, u16, bool), Option<fontdb::ID>>>,
}

impl TextMeasurer {
    pub fn new() -> Self {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        Self { database, faces: RefCell::new(HashMap::new()) }
    }

    /// The loaded font database, so a rasterizer can reuse it instead of
    /// scanning the system fonts again.
    pub fn database(&self) -> &fontdb::Database {
        &self.database
    }

    fn face_id(&self, family: &str, weight: u16, italic: bool) -> Option<fontdb::ID> {
        let names: Vec<String> = family_names(family);
        let key = (names.join(", "), weight, italic);
        let mut faces = self.faces.borrow_mut();
        *faces.entry(key).or_insert_with(|| {
            let mut families: Vec<fontdb::Family<'_>> =
                names.iter().map(|name| fontdb_family(name)).collect();
            // Inter and other app-bundled faces may not be system fonts.
            families.push(fontdb::Family::SansSerif);
            let query = fontdb::Query {
                families: &families,
                weight: fontdb::Weight(weight),
                stretch: fontdb::Stretch::Normal,
                style: if italic { fontdb::Style::Italic } else { fontdb::Style::Normal },
            };
            self.database.query(&query)
        })
    }

    /// (ascent, descent) of the resolved face in pixels.
    pub fn metrics(&self, family: &str, size: f32, weight: u16, italic: bool) -> Option<(f32, f32)> {
        let id = self.face_id(family, weight, italic)?;
        self.database.with_face_data(id, |data, face_index| {
            let face = rustybuzz::Face::from_slice(data, face_index)?;
            let scale = size / face.units_per_em().max(1) as f32;
            Some((face.ascender() as f32 * scale, -face.descender() as f32 * scale))
        }).flatten()
    }

    /// Width of `text` in the given style, or None when no face resolves.
    pub fn measure(&self, text: &str, family: &str, size: f32, weight: u16, italic: bool) -> Option<f32> {
        if text.is_empty() {
            return Some(0.0);
        }
        let id = self.face_id(family, weight, italic)?;
        self.database.with_face_data(id, |data, face_index| {
            let face = rustybuzz::Face::from_slice(data, face_index)?;
            let mut buffer = rustybuzz::UnicodeBuffer::new();
            buffer.push_str(text);
            let shaped = rustybuzz::shape(&face, &[], buffer);
            let units = face.units_per_em() as f32;
            let advance: i32 = shaped.glyph_positions().iter().map(|position| position.x_advance).sum();
            Some(advance as f32 / units.max(1.0) * size)
        }).flatten()
    }
}

/// Split a CSS font-family list into trimmed names.
fn family_names(family: &str) -> Vec<String> {
    family.split(',')
        .map(|part| part.trim().trim_matches(['\'', '"']).to_owned())
        .filter(|part| !part.is_empty())
        .collect()
}

fn fontdb_family(name: &str) -> fontdb::Family<'_> {
    match name.to_ascii_lowercase().as_str() {
        "sans-serif" | "system-ui" | "ui-sans-serif" => fontdb::Family::SansSerif,
        "serif" | "ui-serif" => fontdb::Family::Serif,
        "monospace" | "ui-monospace" => fontdb::Family::Monospace,
        "cursive" => fontdb::Family::Cursive,
        "fantasy" => fontdb::Family::Fantasy,
        _ => fontdb::Family::Name(name),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_real_advances_and_falls_back_for_unknown_families() {
        let measurer = TextMeasurer::new();
        assert_eq!(measurer.measure("", "Inter", 20.0, 400, false), Some(0.0));
        let latin = measurer.measure("Hello world", "Inter", 20.0, 400, false).unwrap();
        assert!(latin > 0.0);
        let larger = measurer.measure("Hello world", "Inter", 40.0, 400, false).unwrap();
        assert!((larger - latin * 2.0).abs() < 0.5, "{larger} vs {latin}");
        let cjk = measurer.measure("中文", "Inter", 20.0, 400, false).unwrap();
        assert!(cjk > latin / 6.0);
        // Unknown families still resolve through fontdb's fallback.
        assert!(measurer.measure("x", "Definitely Missing Font", 20.0, 400, false).unwrap() > 0.0);
        assert_eq!(family_names("'Inter', sans-serif"), vec!["Inter", "sans-serif"]);
        let (ascent, descent) = measurer.metrics("Helvetica", 20.0, 400, false).unwrap();
        assert!(ascent > 0.0 && descent > 0.0, "{ascent} {descent}");
    }
}
