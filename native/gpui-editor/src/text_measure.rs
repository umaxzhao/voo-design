//! Headless text measurement for SVG/PNG export.
//!
//! resvg lays text out itself, so the exporter needs the same glyph advances to
//! place inline runs. This mirrors usvg's shaping: fontdb resolves the family
//! and rustybuzz sums the advances.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::rc::Rc;

/// One outline command in font units, cached per glyph.
#[derive(Clone, Copy)]
enum GlyphOp {
    Move(f32, f32),
    Line(f32, f32),
    Quad(f32, f32, f32, f32),
    Cubic(f32, f32, f32, f32, f32, f32),
    Close,
}

#[derive(Default)]
struct OutlineRecorder(Vec<GlyphOp>);

/// Write a fixed-point number without the generic float formatter.
fn write_fixed(out: &mut String, value: f32, decimals: u32) {
    let factor = 10i64.pow(decimals);
    let mut scaled = (f64::from(value) * factor as f64).round() as i64;
    if scaled < 0 {
        out.push('-');
        scaled = -scaled;
    }
    let _ = write!(out, "{}.{:0width$}", scaled / factor, scaled % factor, width = decimals as usize);
}

/// A cached glyph: its `<defs>` id and the outline in font units.
struct GlyphEntry {
    key: String,
    ops: Vec<GlyphOp>,
}

impl rustybuzz::ttf_parser::OutlineBuilder for OutlineRecorder {
    fn move_to(&mut self, x: f32, y: f32) { self.0.push(GlyphOp::Move(x, y)); }
    fn line_to(&mut self, x: f32, y: f32) { self.0.push(GlyphOp::Line(x, y)); }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) { self.0.push(GlyphOp::Quad(x1, y1, x, y)); }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.0.push(GlyphOp::Cubic(x1, y1, x2, y2, x, y));
    }
    fn close(&mut self) { self.0.push(GlyphOp::Close); }
}

/// One shaping result, reused across layers and across measure/outline calls.
struct ShapedRun {
    /// (glyph id, x offset, y offset, x advance) in font units.
    glyphs: Vec<(u16, i32, i32, i32)>,
    /// Summed x advance in font units.
    advance: i32,
    /// Font units per em of the face, kept so a cache hit needs no face data.
    units: f32,
}

pub struct TextMeasurer {
    database: fontdb::Database,
    faces: RefCell<HashMap<(String, u16, bool), Option<fontdb::ID>>>,
    /// Glyph outlines in font units, shared by every text node that uses them.
    outlines: RefCell<HashMap<(fontdb::ID, u16), Option<Rc<GlyphEntry>>>>,
    /// `<defs>` path markup per outline id.
    outline_defs: RefCell<std::collections::BTreeMap<String, String>>,
    /// Shaped runs by face and text. Layout measures a run and the SVG pass
    /// outlines it again; the same string in many layers shapes once.
    runs: RefCell<HashMap<(fontdb::ID, String), Option<Rc<ShapedRun>>>>,
    #[cfg(test)]
    shape_calls: std::cell::Cell<usize>,
}

impl TextMeasurer {
    pub fn new() -> Self {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        Self { database, faces: RefCell::new(HashMap::new()), outlines: RefCell::new(HashMap::new()),
            outline_defs: RefCell::new(std::collections::BTreeMap::new()),
            runs: RefCell::new(HashMap::new()),
            #[cfg(test)]
            shape_calls: std::cell::Cell::new(0) }
    }

    /// The loaded font database, so a rasterizer can reuse it instead of
    /// scanning the system fonts again.
    pub fn database(&self) -> &fontdb::Database {
        &self.database
    }

    fn face_id(&self, family: &str, weight: u16, italic: bool) -> Option<fontdb::ID> {
        self.face_id_with(family, weight, italic, fontdb::Family::SansSerif)
    }

    /// Resolve a family, with the given last-resort generic. usvg falls back to
    /// Serif, so outline generation must use the same generic to match it.
    fn face_id_with(&self, family: &str, weight: u16, italic: bool, fallback: fontdb::Family<'_>) -> Option<fontdb::ID> {
        let names: Vec<String> = family_names(family);
        let key = (format!("{fallback:?}|{}", names.join(", ")), weight, italic);
        let mut faces = self.faces.borrow_mut();
        *faces.entry(key).or_insert_with(|| {
            let mut families: Vec<fontdb::Family<'_>> =
                names.iter().map(|name| fontdb_family(name)).collect();
            // Inter and other app-bundled faces may not be system fonts.
            families.push(fallback);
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

    /// Shape `text` with one face, remembering the result. The scale is
    /// applied by the caller, so the cache is independent of font size.
    fn shape_run(&self, id: fontdb::ID, text: &str) -> Option<Rc<ShapedRun>> {
        if let Some(cached) = self.runs.borrow().get(&(id, text.to_owned())).cloned() {
            return cached;
        }
        let shaped = self.database.with_face_data(id, |data, face_index| {
            let face = rustybuzz::Face::from_slice(data, face_index)?;
            let mut buffer = rustybuzz::UnicodeBuffer::new();
            buffer.push_str(text);
            let shaped = rustybuzz::shape(&face, &[], buffer);
            #[cfg(test)]
            self.shape_calls.set(self.shape_calls.get() + 1);
            let glyphs: Vec<(u16, i32, i32, i32)> = shaped.glyph_infos().iter()
                .zip(shaped.glyph_positions())
                .map(|(info, position)| (info.glyph_id as u16, position.x_offset, position.y_offset, position.x_advance))
                .collect();
            let advance = shaped.glyph_positions().iter().map(|position| position.x_advance).sum();
            Some(Rc::new(ShapedRun { glyphs, advance, units: face.units_per_em() as f32 }))
        }).flatten();
        self.runs.borrow_mut().insert((id, text.to_owned()), shaped.clone());
        shaped
    }

    /// Width of `text` in the given style, or None when no face resolves.
    pub fn measure(&self, text: &str, family: &str, size: f32, weight: u16, italic: bool) -> Option<f32> {
        if text.is_empty() {
            return Some(0.0);
        }
        let id = self.face_id(family, weight, italic)?;
        let run = self.shape_run(id, text)?;
        Some(run.advance as f32 / run.units.max(1.0) * size)
    }

    /// Outline commands for one glyph in font units, built once per face/glyph.
    fn glyph_entry(&self, id: fontdb::ID, glyph: u16) -> Option<Rc<GlyphEntry>> {
        let cached = self.outlines.borrow().get(&(id, glyph)).cloned();
        if let Some(cached) = cached { return cached; }
        let mut recorder = OutlineRecorder::default();
        let drawn = self.database.with_face_data(id, |data, face_index| {
            let face = rustybuzz::ttf_parser::Face::parse(data, face_index).ok()?;
            face.outline_glyph(rustybuzz::ttf_parser::GlyphId(glyph), &mut recorder).map(|_| ())
        }).flatten().is_some();
        let value = drawn.then(|| Rc::new(GlyphEntry {
            key: format!("vg{}-{glyph}", self.outlines.borrow().len()),
            ops: recorder.0,
        }));
        self.outlines.borrow_mut().insert((id, glyph), value.clone());
        value
    }

    /// Append one `<use>` for a glyph, with its outline stored once.
    fn glyph_use(&self, out: &mut String, id: fontdb::ID, glyph: u16, x: f32, y: f32, scale_attr: &str) {
        let Some(entry) = self.glyph_entry(id, glyph) else { return };
        let mut defs = self.outline_defs.borrow_mut();
        if !defs.contains_key(&entry.key) {
            let mut path = String::new();
            for op in &entry.ops {
                match *op {
                    GlyphOp::Move(gx, gy) => { let _ = write!(path, "M{gx:.1} {gy:.1} "); }
                    GlyphOp::Line(gx, gy) => { let _ = write!(path, "L{gx:.1} {gy:.1} "); }
                    GlyphOp::Quad(x1, y1, gx, gy) => { let _ = write!(path, "Q{x1:.1} {y1:.1} {gx:.1} {gy:.1} "); }
                    GlyphOp::Cubic(x1, y1, x2, y2, gx, gy) => {
                        let _ = write!(path, "C{x1:.1} {y1:.1} {x2:.1} {y2:.1} {gx:.1} {gy:.1} ");
                    }
                    GlyphOp::Close => path.push_str("Z "),
                }
            }
            defs.insert(entry.key.clone(), path);
        }
        drop(defs);
        out.push_str("<use href=\"#");
        out.push_str(&entry.key);
        out.push_str("\" transform=\"translate(");
        write_fixed(out, x, 2);
        out.push(' ');
        write_fixed(out, y, 2);
        out.push(')');
        out.push_str(scale_attr);
        out.push_str("\"/>");
    }

    /// `<defs>` markup for every glyph referenced so far.
    pub fn outline_defs(&self) -> String {
        let defs = self.outline_defs.borrow();
        let mut out = String::new();
        for (key, path) in defs.iter() {
            let _ = write!(out, "    <path id=\"{key}\" d=\"{}\"/>\n", path.trim_end());
        }
        out
    }

    /// Shape `text` once and return `<use>` markup with the baseline at
    /// `baseline`, plus the advance width. Glyph outlines come from the cache,
    /// so repeated characters across layers only cost the transform.
    pub fn outline(&self, text: &str, family: &str, size: f32, weight: u16, italic: bool,
        x: f32, baseline: f32) -> Option<(String, f32)>
    {
        if text.is_empty() { return Some((String::new(), 0.0)); }
        let id = self.face_id_with(family, weight, italic, fontdb::Family::Serif)?;
        self.database.with_face_data(id, |data, face_index| {
            let face = rustybuzz::Face::from_slice(data, face_index)?;
            let scale = size / face.units_per_em().max(1) as f32;
            let run = self.shape_run(id, text)?;
            let mut markup = String::with_capacity(text.len() * 24);
            // The scale is the same for every glyph of this run.
            let mut scale_attr = String::from(" scale(");
            write_fixed(&mut scale_attr, scale, 5);
            scale_attr.push(' ');
            write_fixed(&mut scale_attr, -scale, 5);
            scale_attr.push(')');
            let mut pen = 0.0f32;
            for &(glyph, x_offset, y_offset, x_advance) in &run.glyphs {
                let glyph_x = x + (pen + x_offset as f32) * scale;
                let glyph_y = baseline - y_offset as f32 * scale;
                self.glyph_use(&mut markup, id, glyph, glyph_x, glyph_y, &scale_attr);
                pen += x_advance as f32;
            }
            Some((markup, pen * scale))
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
    fn shapes_a_repeated_run_once() {
        let measurer = TextMeasurer::new();
        // A generic family resolves to the same face for measure (SansSerif
        // fallback) and outline (Serif fallback); a missing named family such
        // as Helvetica does not, so it would shape twice on systems without it.
        assert!(measurer.measure("Total 120", "sans-serif", 20.0, 400, false).unwrap() > 0.0);
        let after_first = measurer.shape_calls.get();
        assert_eq!(after_first, 1, "the first call shapes");
        measurer.measure("Total 120", "sans-serif", 20.0, 400, false).unwrap();
        measurer.measure("Total 120", "sans-serif", 40.0, 400, false).unwrap();
        measurer.outline("Total 120", "sans-serif", 20.0, 400, false, 0.0, 10.0).unwrap();
        assert_eq!(measurer.shape_calls.get(), after_first,
            "the same text and face is shaped once, whatever the size or caller");
        // A different string still shapes.
        measurer.measure("Total 121", "sans-serif", 20.0, 400, false).unwrap();
        assert_eq!(measurer.shape_calls.get(), after_first + 1);
    }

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
