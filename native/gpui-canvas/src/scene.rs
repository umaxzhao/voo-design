use serde::Deserialize;
use std::fs::File;
use std::io::BufReader;
use std::path::{Component, Path, PathBuf};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Rect {
    fn valid(self) -> bool {
        self.x.is_finite()
            && self.y.is_finite()
            && self.width.is_finite()
            && self.height.is_finite()
            && self.width > 0.
            && self.height > 0.
            && (self.x + self.width).is_finite()
            && (self.y + self.height).is_finite()
    }
}

#[derive(Debug, Deserialize)]
pub struct Tile {
    #[serde(flatten)]
    pub rect: Rect,
    pub file: PathBuf,
}

#[derive(Debug)]
struct Row {
    y: f32,
    end_y: f32,
    tiles: std::ops::Range<usize>,
}

#[derive(Debug, Deserialize)]
pub struct Level {
    pub scale: f32,
    pub tiles: Vec<Tile>,
    #[serde(skip)]
    rows: Vec<Row>,
}

// Adjacent world edges evaluated at different pyramid scales can differ by one ULP.
fn overlaps(next: f32, end: f32) -> bool {
    end - next > 4. * f32::EPSILON * end.abs().max(next.abs()).max(1.)
}

impl Level {
    fn index(&mut self, directory: &Path) -> Result<(), String> {
        if self.tiles.is_empty() {
            return Err("a resolution level has no tiles".into());
        }
        for tile in &mut self.tiles {
            if !tile.rect.valid()
                || tile.file.as_os_str().is_empty()
                || !tile
                    .file
                    .components()
                    .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
            {
                return Err(format!(
                    "invalid tile geometry or relative file: {:?}",
                    tile.file
                ));
            }
            tile.file = directory.join(&tile.file);
        }
        self.tiles.sort_by(|a, b| {
            a.rect
                .y
                .total_cmp(&b.rect.y)
                .then(a.rect.x.total_cmp(&b.rect.x))
        });
        for (i, tile) in self.tiles.iter().enumerate() {
            let r = tile.rect;
            if let Some(row) = self.rows.last_mut() {
                if r.y == row.y {
                    // Quantizing non-integer sampling scales can round a shared edge
                    // in either direction. The starts and ends must remain ordered.
                    let prev = self.tiles[i - 1].rect;
                    if r.x <= prev.x
                        || overlaps(r.x, prev.x + prev.width)
                        || r.x + r.width <= prev.x + prev.width
                    {
                        return Err("unordered or overlapping tile grid".into());
                    }
                    row.tiles.end = i + 1;
                    row.end_y = row.end_y.max(r.y + r.height);
                    continue;
                }
                if overlaps(r.y, row.end_y) || r.y + r.height <= row.end_y {
                    return Err("unordered tile rows".into());
                }
            }
            self.rows.push(Row {
                y: r.y,
                end_y: r.y + r.height,
                tiles: i..i + 1,
            });
        }
        Ok(())
    }

    pub fn visible(&self, view: Rect) -> impl Iterator<Item = (usize, &Tile)> {
        let start = self.rows.partition_point(|r| r.end_y <= view.y);
        self.rows[start..]
            .iter()
            .take_while(move |r| r.y < view.y + view.height)
            .flat_map(move |r| {
                let tiles = &self.tiles[r.tiles.clone()];
                let col = tiles.partition_point(|t| t.rect.x + t.rect.width <= view.x);
                tiles[col..]
                    .iter()
                    .take_while(move |t| t.rect.x < view.x + view.width)
                    .enumerate()
                    .filter(move |(_, t)| t.rect.y + t.rect.height > view.y)
                    .map(move |(i, t)| (r.tiles.start + col + i, t))
            })
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    version: u32,
    pub bounds: Rect,
    pub node_count: usize,
    pub source_sha256: Option<String>,
    content_bounds: Option<Rect>,
    pub levels: Vec<Level>,
}

impl Scene {
    pub fn load(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let mut scene: Self = serde_json::from_reader(BufReader::new(file))
            .map_err(|e| format!("{}: {e}", path.display()))?;
        if scene.version != 1 || !scene.bounds.valid() || scene.levels.is_empty() {
            return Err("invalid GPUI canvas manifest version, bounds or levels".into());
        }
        if scene.content_bounds.is_some_and(|r| !r.valid()) {
            return Err("invalid content bounds".into());
        }
        let mut previous = 0.;
        for level in &mut scene.levels {
            if !level.scale.is_finite() || level.scale <= previous {
                return Err("resolution scales must be positive and strictly increasing".into());
            }
            previous = level.scale;
            level.index(path.parent().unwrap_or(Path::new(".")))?;
        }
        Ok(scene)
    }

    pub fn fit_bounds(&self) -> Rect {
        self.content_bounds.unwrap_or(self.bounds)
    }

    pub fn level_for(&self, zoom: f32, device_scale: f32) -> usize {
        let density = zoom * device_scale;
        self.levels
            .partition_point(|l| l.scale < density)
            .min(self.levels.len() - 1)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Camera {
    pub zoom: f32,
    pub x: f32,
    pub y: f32,
}

impl Camera {
    pub fn fit(world: Rect, w: f32, h: f32) -> Self {
        let zoom = (w / world.width).min(h / world.height).clamp(0.01, 64.);
        Self {
            zoom,
            x: (w - world.width * zoom) / 2. - world.x * zoom,
            y: (h - world.height * zoom) / 2. - world.y * zoom,
        }
    }

    pub fn zoom_at(&mut self, zoom: f32, x: f32, y: f32) {
        if !zoom.is_finite() || !x.is_finite() || !y.is_finite() {
            return;
        }
        let zoom = zoom.clamp(0.01, 64.);
        let ratio = zoom / self.zoom;
        self.x = x - (x - self.x) * ratio;
        self.y = y - (y - self.y) * ratio;
        self.zoom = zoom;
    }

    pub fn pan(&mut self, dx: f32, dy: f32) {
        if dx.is_finite() && dy.is_finite() {
            self.x += dx;
            self.y += dy;
        }
    }

    pub fn view(&self, w: f32, h: f32) -> Rect {
        Rect {
            x: -self.x / self.zoom,
            y: -self.y / self.zoom,
            width: w / self.zoom,
            height: h / self.zoom,
        }
    }

    pub fn project(&self, rect: Rect) -> Rect {
        Rect {
            x: self.x + rect.x * self.zoom,
            y: self.y + rect.y * self.zoom,
            width: rect.width * self.zoom,
            height: rect.height * self.zoom,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f32, y: f32, width: f32, height: f32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    fn level(scale: f32, rects: &[Rect]) -> Level {
        Level {
            scale,
            tiles: rects
                .iter()
                .map(|&rect| Tile {
                    file: "image.png".into(),
                    rect,
                })
                .collect(),
            rows: Vec::new(),
        }
    }

    #[test]
    fn fit_centers_negative_world_bounds_and_handles_padding() {
        let world = rect(-200., 50., 400., 200.);
        let camera = Camera::fit(world, 800., 600.);
        assert_eq!(camera.project(world), rect(0., 100., 800., 400.));
        assert_eq!(camera.view(800., 600.), rect(-200., 0., 400., 300.));
    }

    #[test]
    fn anchored_zoom_and_an_interrupted_drag_preserve_the_world_point() {
        let mut c = Camera {
            x: 14.,
            y: -28.,
            zoom: 0.07,
        };
        let (x, y) = (385., 290.);
        let p = rect((x - c.x) / c.zoom, (y - c.y) / c.zoom, 1., 1.);
        c.zoom_at(1.04, x, y);
        c.pan(240., -32.);
        c.pan(-320., 32.);
        let projected = c.project(p);
        assert!((projected.x - (x - 80.)).abs() < 0.001);
        assert!((projected.y - y).abs() < 0.001);
        let valid = c;
        c.pan(f32::NAN, 20.);
        c.zoom_at(f32::INFINITY, x, y);
        assert_eq!(c, valid);
    }

    #[test]
    fn tile_lookup_matches_intersection_at_shared_edges_and_subpixel_positions() {
        let mut rects = Vec::new();
        for i in (0..14).rev() {
            for j in (0..19).rev() {
                rects.push(rect(
                    -48. + j as f32 * 8.,
                    -16. + i as f32 * 8.,
                    if j == 18 { 3. } else { 8. },
                    8.,
                ));
            }
        }
        let mut l = level(2., &rects);
        l.index(Path::new("/scene")).unwrap();
        for y in [-40., -16., -8., -7.9, 12.5, 95.99, 96.] {
            for x in [-60., -48., -8., 0., 0.001, 64., 98.9, 99.] {
                let view = rect(x, y, 12., 7.5);
                let visible: Vec<_> = l.visible(view).map(|(i, _)| i).collect();
                let reference: Vec<_> = l
                    .tiles
                    .iter()
                    .enumerate()
                    .filter_map(|(i, t)| {
                        let r = t.rect;
                        (r.x < x + 12. && r.x + r.width > x && r.y < y + 7.5 && r.y + r.height > y)
                            .then_some(i)
                    })
                    .collect();
                assert_eq!(visible, reference, "viewport at ({x},{y})");
            }
        }
    }

    #[test]
    fn chooses_resolution_for_physical_pixels_and_clamps_to_available_levels() {
        let scene = Scene {
            version: 1,
            bounds: rect(0., 0., 40., 40.),
            node_count: 1,
            source_sha256: None,
            content_bounds: None,
            levels: [0.13, 0.52, 1.04, 2.08].map(|s| level(s, &[])).into(),
        };
        assert_eq!(scene.level_for(0.07, 1.), 0);
        assert_eq!(scene.level_for(1.04, 1.), 2);
        assert_eq!(scene.level_for(1.04, 2.), 3);
        assert_eq!(scene.level_for(8., 2.), 3);
    }

    #[test]
    fn rejects_tiles_that_draw_the_same_world_region_twice() {
        let base = rect(-50., -50., 100., 100.);
        for next in [rect(48., -50., 100., 100.), rect(-50., 48., 100., 100.)] {
            let mut level = level(1., &[base, next]);
            assert!(level.index(Path::new("/scene")).is_err());
        }
    }

    #[test]
    fn rejects_invalid_geometry_and_files_outside_manifest_folder() {
        for path in ["../outside.png", "/tmp/outside.png", ""] {
            let mut l = level(1., &[rect(0., 0., 8., 8.)]);
            l.tiles[0].file = path.into();
            assert!(l.index(Path::new("/scene")).is_err());
        }
        let mut l = level(1., &[rect(0., 0., f32::NAN, 8.)]);
        assert!(l.index(Path::new("/scene")).is_err());
    }
}
