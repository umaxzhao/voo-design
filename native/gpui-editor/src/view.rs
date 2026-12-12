use crate::document::{Clipboard, Document, DropPosition, History, MeasureGuide, Node, SnapGuide, SpacingGuide, parse_variant_name, selection_bounds, text_segments};
use crate::recents::Recents;
use crate::psd;
use crate::svg_import;
use crate::voo::{Asset, Project};
use base64::{Engine, engine::general_purpose::STANDARD};
use gpui::prelude::*;
use gpui::{
    App, Bounds, BorderStyle, ContentMask, Context, FocusHandle, FontWeight, Hsla, IntoElement,
    KeyDownEvent, MouseButton, MouseDownEvent, MouseMoveEvent, PathBuilder, Pixels, Point,
    Render, RenderImage, Rgba, ScrollWheelEvent, SharedString, TextRun, Window, canvas, div, fill,
    font, linear_color_stop, linear_gradient, outline, point, px, rgb, rgba, size, Div,
};
use image::Frame;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::sync::Arc;

mod design_agent;
mod move_drag;

const MINT: u32 = 0xa7ffd4;
const STAGE: u32 = 0x0c0c0c;
const TOOLBAR: u32 = 0x17191b;
const SELECTED_ROW: u32 = 0x26362f;

/// Small hover/focus hint shown by Div::tooltip.
struct TooltipLabel {
    text: String,
}

impl Render for TooltipLabel {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .px(px(6.0))
            .py(px(3.0))
            .bg(rgb(0x1b1d1f))
            .border_1()
            .border_color(rgb(0x3a3a3a))
            .text_xs()
            .text_color(rgb(0xdddddd))
            .child(self.text.clone())
    }
}

struct DragLabel {
    label: String,
}

impl Render for DragLabel {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .px(px(8.0))
            .py(px(4.0))
            .bg(rgb(0x2b2d30))
            .text_color(rgb(MINT))
            .text_sm()
            .child(self.label.clone())
    }
}

pub struct EditorView {
    agent: design_agent::Agent,
    history: History,
    focus_handle: FocusHandle,
    path: Option<PathBuf>,
    assets: Vec<Asset>,
    images: HashMap<String, Arc<RenderImage>>,
    status: String,
    selected: Vec<String>,
    clipboard: Clipboard,
    editing_text: Option<String>,
    text_draft: String,
    text_caret: usize,
    text_anchor: usize,
    /// Column kept while moving between lines with up/down.
    text_preferred_x: Option<f32>,
    marked_range: Option<std::ops::Range<usize>>,
    entity: gpui::WeakEntity<EditorView>,
    editing_field: Option<FieldEdit>,
    field_draft: String,
    editing_name: Option<String>,
    name_draft: String,
    /// (instance id, source layer id) currently being overridden.
    override_target: Option<(String, String)>,
    pen_mode: bool,
    pen_target: Option<String>,
    selected_anchors: HashSet<usize>,
    drop_intent: Option<(String, DropPosition, bool)>,
    snap_tolerance: f32,
    layer_scroll: f32,
    layer_query: String,
    axis_dropdown: Option<String>,
    axis_query: String,
    collapsed_layers: HashSet<String>,
    layer_focus: bool,
    hovered_layer: Option<String>,
    /// Row under the pointer during a layer drag: (row id, relative y).
    drag_anchor: Option<(String, f32)>,
    /// Active edge auto-scroll: (down, speed 0..1).
    auto_scroll: Option<(bool, f32)>,
    auto_scroll_task: Option<gpui::Task<()>>,
    /// Context menu position in canvas-local screen pixels.
    context_menu: Option<(f32, f32)>,
    context_menu_index: usize,
    search_editing: bool,
    palette_open: bool,
    palette_query: String,
    palette_index: usize,
    /// Fingerprint of the open file when it was read or written.
    disk_fingerprint: Option<crate::voo::FileFingerprint>,
    /// Path whose on-disk content conflicts with the editor.
    save_conflict: Option<PathBuf>,
    /// Source file whose autosaved draft can be recovered.
    recovery: Option<PathBuf>,
    last_draft_revision: Option<u64>,
    last_draft_at: std::time::Instant,
    draft_header: crate::voo::HeaderBuffer,
    /// Durable autosave of the project file itself (not the crash draft).
    autosave: crate::autosave::Autosave,
    /// This pathless document's own draft slot, created on first use so two
    /// open documents never share recovery data.
    untitled: Option<crate::autosave::UntitledDraft>,
    /// The window close hook is registered once, on the first render.
    close_hook: bool,
    recents: Recents,
    /// Imported documents may carry unmeasured (zero-sized) text nodes.
    needs_text_measure: bool,
    /// Cached raster of a document that needs compositing, keyed by content.
    raster_tiles: RefCell<Option<TileSet>>,
    /// Pending debounced high-resolution redraw; replaced on every camera change.
    raster_settle: RefCell<Option<gpui::Task<()>>>,
    /// Key the pending redraw is for, so unchanged frames do not restart it.
    raster_pending: RefCell<RasterPending>,
    /// Content identity of the installed assets; see `asset_fingerprint`.
    assets_fingerprint: std::cell::Cell<u64>,
    /// One parsed SVG scene, reused while document content, assets and page
    /// stay the same. Camera-only changes never rebuild it.
    raster_scene: RefCell<Option<RasterScene>>,
    /// Camera identity of the current tiles; a completed task with an older
    /// generation must never overwrite the newer camera.
    raster_key: RefCell<Option<RasterKey>>,
    raster_generation: std::cell::Cell<u64>,
    /// Instance-expanded document, keyed by document revision.
    expanded_cache: crate::document::RevisionCache<std::rc::Rc<Document>>,
    image_cache: RefCell<HashMap<String, Arc<RenderImage>>>,
    shape_cache: ShapeCache,
    /// Cross-frame cache for the plain canvas text lines; separate so editing,
    /// shadow and stroke shaping keep the smaller shared cache.
    plain_shape_cache: ShapeCache,
    ellipses: EllipseCache,
    clip_cache: ClipCache,
    line_cache: LineCache,
    /// Direct-window text paint counters, reported by the frame benchmark.
    text_stats: TextStats,
    tree_rows_cache: TreeRowsCache,
    segment_cache: SegmentCache,
    playing: bool,
    playhead: f32,
    last_tick: std::time::Instant,
    playback_task: Option<gpui::Task<()>>,
    zoom: f32,
    pan: Point<Pixels>,
    /// Zoom of the last paint. The plain text cache is bypassed for a frame
    /// after it changes, so zooming never churns the cache at new sizes.
    last_text_zoom: Option<f32>,
    plain_text_cache_active: bool,
    stage_origin: Option<Bounds<Pixels>>,
    fitted: bool,
    drag: Option<Drag>,
    /// Alt distance readouts for the current move drag.
    alt_measures: Vec<MeasureGuide>,
    /// Windowed frame benchmark driven from render(), if enabled.
    window_bench: Option<WindowBench>,
    /// macOS Core Animation overlay used when a document needs blend modes
    /// or masks that GPUI's primitives cannot express.
    #[cfg(target_os = "macos")]
    layer_canvas: crate::canvas_layers::CanvasLayers,
}

struct Drag {
    mode: DragMode,
    start: Point<Pixels>,
    last: Point<Pixels>,
    snapshot: Option<Document>,
    guides: Vec<SnapGuide>,
    spacings: Vec<SpacingGuide>,
    additive: bool,
    moved: bool,
}

/// Per-category paint cost accumulated across benchmark frames.
#[derive(Default)]
struct PaintProfile {
    frames: u64,
    text_ns: u64,
    path_ns: u64,
    ellipse_ns: u64,
    shape_ns: u64,
    image_ns: u64,
    other_ns: u64,
    /// Node paint including clip lookup.
    loop_ns: u64,
    /// Painted frames, for the per-frame averages.
    paint_frames: u64,
}

impl PaintProfile {
    fn record(&mut self, kind: &str, nanos: u64) {
        if kind == "ellipse" { self.ellipse_ns += nanos; }
        self.frames += 1;
        match kind {
            "text" => self.text_ns += nanos,
            "path" => self.path_ns += nanos,
            "image" => self.image_ns += nanos,
            "ellipse" | "rect" => self.shape_ns += nanos,
            _ => self.other_ns += nanos,
        }
    }

    fn to_json(&self) -> serde_json::Value {
        let ms = |nanos: u64| nanos as f64 / 1_000_000.0;
        let frames = self.paint_frames.max(1);
        serde_json::json!({
            "nodes": self.frames,
            "paintFrames": self.paint_frames,
            "textMs": ms(self.text_ns),
            "textMsPerFrame": ms(self.text_ns) / frames as f64,
            "pathMs": ms(self.path_ns),
            "pathMsPerFrame": ms(self.path_ns) / frames as f64,
            "ellipseMsPerFrame": ms(self.ellipse_ns) / frames as f64,
            "shapeMs": ms(self.shape_ns),
            "shapeMsPerFrame": ms(self.shape_ns) / frames as f64,
            "imageMs": ms(self.image_ns),
            "imageMsPerFrame": ms(self.image_ns) / frames as f64,
            "otherMs": ms(self.other_ns),
            "otherMsPerFrame": ms(self.other_ns) / frames as f64,
            "loopMs": ms(self.loop_ns),
            "loopMsPerFrame": ms(self.loop_ns) / frames as f64,
        })
    }
}

/// Per-render work for the synthetic input replay. Paint includes culling.
#[derive(Default, serde::Serialize)]
struct FrameCosts {
    input_us: u128,
    paint_us: u128,
    cull_us: u128,
    text_ns: u64,
    path_ns: u64,
    /// Quad geometry and paint for every non-text, non-path, non-ellipse node.
    quad_ns: u64,
    ellipse_ns: u64,
    ellipses: usize,
    hits: usize,
    clears: usize,
    clear_ns: u64,
    culled: usize,
    dragging: bool,
    revision: u64,
    // Cumulative direct-window text counters at the end of this frame; the
    // analysis derives per-frame deltas. GPUI font lookup, glyph raster and
    // submission are internal and not observable here.
    text_lines: usize,
    zoom_bypass: usize,
    wrap_hits: usize,
    wrap_misses: usize,
    plain_hits: usize,
    plain_misses: usize,
    shape_clears: usize,
    layout_ns: u64,
    text_shape_ns: u64,
    text_paint_ns: u64,
}

struct WindowBench {
    replay: bool,
    costs: Vec<FrameCosts>,
    output: PathBuf,
    total: usize,
    last: std::time::Instant,
    started: std::time::Instant,
    first_frame_ms: Option<f64>,
    intervals: Vec<(String, f64)>,
    profile: PaintProfile,
    /// Largest ratio between the wanted and the cached raster resolution.
    max_stretch: std::cell::Cell<f32>,
    /// Stretch at the most recent raster paint; 1.0 means sharp.
    last_stretch: std::cell::Cell<f32>,
    /// Completed background raster redraws: (frame, scale, tiles, milliseconds).
    raster_renders: std::cell::RefCell<Vec<(usize, f32, usize, f64)>>,
    /// Parsed scenes built from scratch and reused across camera changes.
    scene_builds: std::cell::Cell<usize>,
    scene_reuses: std::cell::Cell<usize>,
}

fn input_phase(index: usize, total: usize) -> &'static str {
    ["settle", "pan", "zoom", "drag", "after"][(index * 5 / total.max(1)).min(4)]
}

/// Phase of one benchmark frame: settle, pan, zoom, then settle again.
fn bench_phase(index: usize, total: usize) -> &'static str {
    match index * 4 / total.max(1) {
        0 => "settle",
        1 => "pan",
        2 => "zoom",
        _ => "after",
    }
}

/// Median and p95 of one phase, in milliseconds.
fn bench_summary(intervals: &[(String, f64)], phase: &str) -> serde_json::Value {
    let mut values: Vec<f64> = intervals.iter()
        .filter(|(name, _)| name == phase).map(|(_, value)| *value).collect();
    values.sort_by(f64::total_cmp);
    let percentile = |p: f64| -> f64 {
        if values.is_empty() { return 0.0; }
        values[((values.len() - 1) as f64 * p).round() as usize]
    };
    serde_json::json!({
        "frames": values.len(),
        "medianMs": percentile(0.5),
        "p95Ms": percentile(0.95),
        "minMs": values.first().copied().unwrap_or(0.0),
        "maxMs": values.last().copied().unwrap_or(0.0),
    })
}

enum DragMode {
    Move(move_drag::MoveState),
    Resize(Handle),
    Rotate(RotateState),
    Marquee,
    Pan,
    TextSelect,
    Anchor(usize),
    AnchorHandle(usize, bool),
    AnchorMarquee,
}

#[derive(Clone, Copy)]
struct RotateState {
    center_x: f32,
    center_y: f32,
    start_angle: f32,
    start_rotation: f32,
    /// True when the drag rotates a multi-selection about its shared box
    /// centre; `start_rotation` is then 0 and the drag applies deltas.
    multi: bool,
    /// Delta already applied by this drag (multi mode only).
    applied: f32,
}

#[derive(Clone, Copy)]
enum Handle {
    NorthWest,
    North,
    NorthEast,
    East,
    SouthEast,
    South,
    SouthWest,
    West,
}

struct FieldEdit {
    field: Field,
    initial: String,
    _activation: gpui::Subscription,
}

#[derive(Clone, Copy, PartialEq)]
enum Field {
    X,
    Y,
    W,
    H,
    Rotation,
    Opacity,
    Fill,
    Blend,
    Source,
    Variant,
    OverrideText,
    OverrideFill,
    OverrideVisible,
    FontSize,
    FontWeight,
    Align,
    Italic,
}

/// Whether this thread's test created its own profile directory. The process
/// environment is shared by parallel tests, so a `VOO_USER_DATA_DIR` another
/// test set cannot decide whether startup scans for crash drafts.
#[cfg(test)]
thread_local! {
    static TEST_PROFILE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
fn test_profile_created() -> bool {
    TEST_PROFILE.with(|profile| profile.get())
}

#[cfg(not(test))]
fn test_profile_created() -> bool {
    true
}

impl EditorView {
    pub fn new(cx: &mut Context<Self>, path: Option<PathBuf>) -> Self {
        let (document, path, assets, status) = match path {
            Some(path) => match Project::open(&path) {
                Ok(project) => (project.document, Some(project.path), project.assets,
                    format!("Opened {}", path.display())),
                Err(error) => (starter_document(), None, Vec::new(), error),
            },
            None => (starter_document(), None, Vec::new(), "New document".into()),
        };
        let images = decode_images(&assets);
        let selected = document.nodes.iter().find(|node| node.is_frame)
            .map(|node| node.id.clone()).into_iter().collect();
        // A path opened at startup is guarded against external edits and is
        // not autosaved again until it actually changes.
        let disk_fingerprint = path.as_ref().and_then(crate::voo::FileFingerprint::read);
        let mut autosave = crate::autosave::Autosave::new(crate::autosave::enabled_from_env());
        autosave.mark_opened(document.revision(), std::time::Instant::now());
        // A crash leaves a newer draft beside the file, or a draft for a
        // document that never got a file: offer it on startup, exactly like
        // opening a file later does.
        let recovery = match &path {
            Some(source) => crate::voo::draft_is_newer(source).then(|| source.clone()),
            None => {
                // Unit tests must not pick up a developer's real drafts: they
                // only scan a profile they created themselves.
                let isolated = !cfg!(test) || test_profile_created();
                if isolated { crate::autosave::recoverable().into_iter().next() } else { None }
            }
        };
        let status = if recovery.is_some() {
            "Autosaved draft is newer · R recover · D discard".into()
        } else { status };
        Self {
            history: History::new(document),
            focus_handle: cx.focus_handle(),
            path,
            assets,
            images,
            status,
            selected,
            clipboard: Clipboard::default(),
            editing_text: None,
            text_draft: String::new(),
            text_caret: 0,
            text_anchor: 0,
            text_preferred_x: None,
            marked_range: None,
            entity: cx.weak_entity(),
            editing_field: None,
            field_draft: String::new(),
            editing_name: None,
            name_draft: String::new(),
            override_target: None,
            pen_mode: false,
            pen_target: None,
            selected_anchors: HashSet::new(),
            drop_intent: None,
            snap_tolerance: std::env::var("VOO_SNAP_TOLERANCE").ok()
                .and_then(|value| value.parse().ok()).unwrap_or(8.0),
            layer_scroll: 0.0,
            layer_query: String::new(),
            axis_dropdown: None,
            axis_query: String::new(),
            collapsed_layers: HashSet::new(),
            layer_focus: false,
            hovered_layer: None,
            drag_anchor: None,
            auto_scroll: None,
            auto_scroll_task: None,
            context_menu: None,
            context_menu_index: 0,
            search_editing: false,
            agent: design_agent::Agent::default(),
            palette_open: false,
            palette_query: String::new(),
            palette_index: 0,
            disk_fingerprint,
            save_conflict: None,
            recovery,
            last_draft_revision: None,
            last_draft_at: std::time::Instant::now(),
            draft_header: crate::voo::HeaderBuffer::default(),
            autosave,
            untitled: None,
            close_hook: false,
            recents: Recents::load(),
            needs_text_measure: false,
            raster_tiles: RefCell::new(None),
            raster_settle: RefCell::new(None),
            raster_pending: RefCell::new(RasterPending::default()),
            assets_fingerprint: std::cell::Cell::new(asset_fingerprint(&[])),
            raster_scene: RefCell::new(None),
            raster_key: RefCell::new(None),
            raster_generation: std::cell::Cell::new(0),
            expanded_cache: crate::document::RevisionCache::default(),
            image_cache: RefCell::new(HashMap::new()),
            shape_cache: ShapeCache::default(),
            plain_shape_cache: ShapeCache::with_limit(PLAIN_SHAPE_CACHE_LIMIT),
            ellipses: EllipseCache::default(),
            clip_cache: ClipCache::default(),
            line_cache: LineCache::default(),
            text_stats: TextStats::default(),
            tree_rows_cache: TreeRowsCache::default(),
            segment_cache: SegmentCache::default(),
            playing: false,
            playhead: 0.0,
            last_tick: std::time::Instant::now(),
            playback_task: None,
            zoom: 1.0,
            pan: point(px(0.0), px(0.0)),
            last_text_zoom: None,
            plain_text_cache_active: false,
            stage_origin: None,
            fitted: false,
            drag: None,
            alt_measures: Vec::new(),
            window_bench: None,
            #[cfg(target_os = "macos")]
            layer_canvas: crate::canvas_layers::CanvasLayers::new(),
        }
    }

    pub fn focus_handle(&self) -> FocusHandle {
        self.focus_handle.clone()
    }

    fn open_dialog(&mut self, cx: &mut Context<Self>) {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("VOO Create", &["voo"])
            .add_filter("SVG", &["svg"])
            .add_filter("Photoshop", &["psd"])
            .pick_file() else {
            return;
        };
        self.open_path(path, cx);
    }

    fn open_path(&mut self, path: PathBuf, cx: &mut Context<Self>) {
        let extension = path.extension().map(|extension| extension.to_string_lossy().to_ascii_lowercase());
        let imported = match extension.as_deref() {
            Some("svg") => std::fs::read_to_string(&path).map_err(|error| error.to_string())
                .and_then(|text| svg_import::import_svg(&text)),
            Some("psd") => std::fs::read(&path).map_err(|error| error.to_string())
                .and_then(|bytes| psd::import_psd(&bytes)),
            _ => return self.open_project(path, cx),
        };
        {
            self.status = match imported
            {
                Ok((document, assets)) => {
                    self.selected.clear();
                    self.history = History::new(document);
                    self.path = None;
                    self.images = decode_images(&assets);
                    self.assets = assets;
                    self.assets_fingerprint.set(asset_fingerprint(&self.assets));
                    self.fitted = false;
                    self.needs_text_measure = true;
                    format!("Imported {}", path.display())
                }
                Err(error) => error,
            };
            cx.notify();
        }
    }

    fn open_project(&mut self, path: PathBuf, cx: &mut Context<Self>) {
        match Project::open(&path) {
            Ok(project) => {
                self.selected = project.document.nodes.iter()
                    .find(|node| node.is_frame).map(|node| node.id.clone()).into_iter().collect();
                self.history = History::new(project.document);
                self.path = Some(project.path.clone());
                self.images = decode_images(&project.assets);
                self.assets = project.assets;
                self.assets_fingerprint.set(asset_fingerprint(&self.assets));
                self.drag = None;
                self.fitted = false;
                self.needs_text_measure = true;
                self.status = format!("Opened {}", path.display());
                self.disk_fingerprint = crate::voo::FileFingerprint::read(&path);
                self.last_draft_revision = None;
                self.autosave.mark_opened(self.history.document().revision(), std::time::Instant::now());
                if crate::voo::draft_is_newer(&path) {
                    self.recovery = Some(path.clone());
                    self.status = "Autosaved draft is newer · R recover · D discard".into();
                } else {
                    crate::voo::clear_draft(&path);
                }
                self.recents.record(&path);
            }
            Err(error) => self.status = error,
        }
        cx.notify();
    }

    fn save(&mut self, cx: &mut Context<Self>) {
        let path = self.path.clone().or_else(|| rfd::FileDialog::new()
            .add_filter("VOO Create", &["voo"]).set_file_name("Untitled.voo").save_file());
        let Some(path) = path else { return };
        let project = Project {
            path: path.clone(),
            document: self.history.document().clone(),
            assets: self.assets.clone(),
        };
        // Only the already-open document is guarded against external edits.
        let expected = self.path.as_ref().and(self.disk_fingerprint.clone());
        match project.save_guarded(expected.as_ref()) {
            Ok(()) => {
                self.path = Some(path.clone());
                self.disk_fingerprint = crate::voo::FileFingerprint::read(&path);
                self.save_conflict = None;
                self.last_draft_revision = None;
                self.autosave.mark_saved(self.history.document().revision(), std::time::Instant::now());
                crate::voo::clear_draft(&path);
                self.status = format!("Saved {}", path.display());
                self.recents.record(&path);
            }
            Err(error) if error.contains("changed on disk") => {
                self.save_conflict = Some(path);
                self.status = "File changed on disk · R reload · K keep local".into();
            }
            Err(error) => self.status = error,
        }
        cx.notify();
    }

    /// Overwrite after the user chose to keep the local version.
    fn keep_local(&mut self, cx: &mut Context<Self>) {
        let Some(path) = self.save_conflict.take() else { return };
        let project = Project {
            path: path.clone(),
            document: self.history.document().clone(),
            assets: self.assets.clone(),
        };
        self.status = match project.save() {
            Ok(()) => {
                self.path = Some(path.clone());
                self.disk_fingerprint = crate::voo::FileFingerprint::read(&path);
                self.autosave.mark_saved(self.history.document().revision(), std::time::Instant::now());
                format!("Saved {}", path.display())
            }
            Err(error) => error,
        };
        cx.notify();
    }

    fn add_rect(&mut self, cx: &mut Context<Self>) {
        let document = self.history.document();
        let offset = document.nodes.len() as f32 * 18.0;
        let x = 160.0 + offset % 320.0;
        let y = 120.0 + offset % 240.0;
        let mut id = None;
        let _ = self.history.commit(|document| {
            id = Some(document.add(Node::rect(x, y, 180.0, 120.0)));
            Ok(())
        });
        self.selected = id.into_iter().collect();
        cx.notify();
    }

    fn add_frame(&mut self, cx: &mut Context<Self>) {
        let document = self.history.document();
        let offset = document.nodes.len() as f32 * 18.0;
        let x = 120.0 + offset % 320.0;
        let y = 100.0 + offset % 240.0;
        let mut id = None;
        let _ = self.history.commit(|document| {
            id = Some(document.add(Node::frame(x, y, 360.0, 260.0)));
            Ok(())
        });
        self.selected = id.into_iter().collect();
        cx.notify();
    }

    fn add_ellipse(&mut self, cx: &mut Context<Self>) {
        let document = self.history.document();
        let offset = document.nodes.len() as f32 * 18.0;
        let (x, y) = (160.0 + offset % 320.0, 120.0 + offset % 240.0);
        let mut id = None;
        let _ = self.history.commit(|document| {
            id = Some(document.add(Node::ellipse(x, y, 160.0, 120.0)));
            Ok(())
        });
        self.selected = id.into_iter().collect();
        cx.notify();
    }

    fn add_text(&mut self, cx: &mut Context<Self>) {
        let document = self.history.document();
        let offset = document.nodes.len() as f32 * 18.0;
        let (x, y) = (160.0 + offset % 320.0, 120.0 + offset % 240.0);
        let mut id = None;
        let _ = self.history.commit(|document| {
            id = Some(document.add(Node::text(x, y, "Text")));
            Ok(())
        });
        self.selected = id.into_iter().collect();
        cx.notify();
    }

    fn delete_selected(&mut self, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let roots = self.history.document()
            .selection_roots(&self.selected.iter().cloned().collect());
        if self.history.commit(|document| document.remove_subtrees(&roots)).is_ok() {
            self.selected.clear();
        }
        cx.notify();
    }

    fn nudge(&mut self, dx: f32, dy: f32, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let roots = self.history.document()
            .selection_roots(&self.selected.iter().cloned().collect());
        if self.history.commit(|document| document.move_nodes(&roots, dx, dy)).is_ok() {
            cx.notify();
        }
    }

    fn duplicate_selected(&mut self, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let roots = self.history.document()
            .selection_roots(&self.selected.iter().cloned().collect());
        let mut duplicates = None;
        let committed = self.history.commit(|document| {
            duplicates = Some(document.duplicate_subtrees(&roots)?);
            Ok(())
        });
        if committed.is_ok() {
            if let Some(ids) = duplicates {
                self.selected = ids.into_iter().collect();
            }
            cx.notify();
        }
    }

    fn replace_text_range(&mut self, range: (usize, usize), insert: &str) {
        let (start, end) = range;
        if start >= end && insert.is_empty() { return; }
        self.text_draft.replace_range(start..end, insert);
        self.text_caret = start + insert.len();
        self.text_anchor = self.text_caret;
        self.text_preferred_x = None;
    }

    /// Byte offset in the draft under a screen point, using the same shaped
    /// line the painter uses (wrapping is off while editing).
    fn text_index_at(&self, position: Point<Pixels>, bounds: Bounds<Pixels>, node: &Node, window: &mut Window) -> Option<usize> {
        let lines: Vec<&str> = self.text_draft.split('\n').collect();
        if lines.is_empty() { return None; }
        let line_height = (text_line_height(node) * self.zoom).max(1.0);
        let local_y = f32::from(position.y) - f32::from(bounds.origin.y);
        let line_index = ((local_y / line_height).floor().max(0.0) as usize).min(lines.len() - 1);
        let line_text = lines[line_index];
        let font_size = node.extra.get("fontSize").and_then(|value| value.as_f64()).unwrap_or(16.0) as f32 * self.zoom;
        if font_size <= 0.0 { return None; }
        let family = node.extra.get("fontFamily").and_then(|value| value.as_str())
            .map(str::to_owned).unwrap_or_else(|| ".SystemUIFont".to_owned());
        let mut selected_font = font(SharedString::from(family));
        selected_font.weight = FontWeight(font_weight(node));
        if node.extra.get("italic").and_then(|value| value.as_bool()) == Some(true) {
            selected_font.style = gpui::FontStyle::Italic;
        }
        let run = TextRun {
            len: line_text.len(),
            font: selected_font,
            color: color(node.fill.as_deref().unwrap_or("#191919")).into(),
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let shaped = window.text_system().shape_line(
            SharedString::from(line_text.to_owned()), px(font_size), std::slice::from_ref(&run), None);
        let box_width = node.width * self.zoom;
        let align_offset = match node.extra.get("align").and_then(|value| value.as_str()).unwrap_or("left") {
            "center" => (box_width - f32::from(shaped.width)) / 2.0,
            "right" => box_width - f32::from(shaped.width),
            _ => 0.0,
        };
        let local_x = f32::from(position.x) - f32::from(bounds.origin.x) - align_offset;
        let index_in_line = shaped.index_for_x(px(local_x)).unwrap_or(line_text.len()).min(line_text.len());
        let line_start: usize = lines[..line_index].iter().map(|line| line.len() + 1).sum();
        Some(line_start + index_in_line)
    }

    /// Close an open pen path or reopen a closed one.
    fn toggle_path_closed(&mut self, cx: &mut Context<Self>) {
        let Some(target) = self.path_target() else { return };
        let closed = self.history.document().nodes.iter().find(|node| node.id == target)
            .and_then(|node| node.pen_anchors().last().map(|anchor| anchor.close))
            .unwrap_or(false);
        if self.history.commit(|document| document.pen_set_closed(&target, !closed)).is_ok() {
            cx.notify();
        }
    }

    /// Visible layer rows, cached until the document, folding or query change.
    fn tree_rows(&self) -> std::rc::Rc<Vec<LayerRowData>> {
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        self.history.document().revision().hash(&mut hasher);
        let mut collapsed: Vec<&String> = self.collapsed_layers.iter().collect();
        collapsed.sort();
        collapsed.hash(&mut hasher);
        self.layer_query.trim().to_lowercase().hash(&mut hasher);
        let key = std::hash::Hasher::finish(&hasher);
        let document = self.history.document();
        let collapsed = &self.collapsed_layers;
        let query = &self.layer_query;
        self.tree_rows_cache.get(key, || layer_tree_rows(document, collapsed, query))
    }

    fn path_target(&self) -> Option<String> {
        self.pen_target.clone().or_else(|| (self.selected.len() == 1).then(|| self.selected[0].clone()))
            .filter(|id| self.history.document().nodes.iter()
                .any(|node| &node.id == id && node.kind == "path"))
    }

    fn pen_scale(node: &Node) -> (f32, f32) {
        let base_width = node.extra.get("baseWidth").and_then(Value::as_f64).unwrap_or(node.width as f64) as f32;
        (if base_width > 0.0 { node.width / base_width } else { 1.0 }, 1.0)
    }

    fn anchor_screen(node: &Node, x: f32, y: f32, bounds: Bounds<Pixels>, zoom: f32) -> Point<Pixels> {
        let (scale_x, scale_y) = Self::pen_scale(node);
        point(
            bounds.origin.x + px(x * scale_x * zoom),
            bounds.origin.y + px(y * scale_y * zoom),
        )
    }

    fn screen_to_anchor(node: &Node, position: Point<Pixels>, bounds: Bounds<Pixels>, zoom: f32) -> (f32, f32) {
        let (scale_x, scale_y) = Self::pen_scale(node);
        (
            (f32::from(position.x - bounds.origin.x)) / (scale_x * zoom).max(0.001),
            (f32::from(position.y - bounds.origin.y)) / (scale_y * zoom).max(0.001),
        )
    }

    /// The path being drawn or edited, with its screen bounds.
    fn pen_path(&self, origin: Bounds<Pixels>) -> Option<(String, Bounds<Pixels>)> {
        let id = self.pen_target.clone()
            .or_else(|| (self.selected.len() == 1).then(|| self.selected[0].clone()))?;
        let node = self.history.document().nodes.iter().find(|node| node.id == id)?;
        if node.kind != "path" { return None; }
        Some((id, self.node_bounds(node, origin)))
    }

    fn start_pen_click(&mut self, position: Point<Pixels>, origin: Bounds<Pixels>, cx: &mut Context<Self>) {
        // A selected open path continues from its end instead of starting anew.
        if self.pen_target.is_none() {
            if let Some(existing) = self.path_target() {
                let has_anchors = self.history.document().nodes.iter()
                    .find(|node| node.id == existing)
                    .map(|node| !node.pen_anchors().is_empty()).unwrap_or(false);
                if has_anchors { self.pen_target = Some(existing); }
            }
        }
        let (x, y) = self.screen_to_document(position, origin);
        if let Some(target) = self.pen_target.clone() {
            let Some((node_x, node_y, anchors, bounds)) = self.history.document().nodes.iter()
                .find(|node| node.id == target)
                .map(|node| (node.x, node.y, node.pen_anchors(), self.node_bounds(node, origin))) else {
                return;
            };
            if let Some(first) = anchors.first() {
                let first_screen = Self::anchor_screen(
                    self.history.document().nodes.iter().find(|node| node.id == target).unwrap(),
                    first.x, first.y, bounds, self.zoom);
                let (dx, dy) = (f32::from(position.x - first_screen.x), f32::from(position.y - first_screen.y));
                if (dx * dx + dy * dy).sqrt() < 8.0 {
                    let _ = self.history.commit(|document| document.pen_set_closed(&target, true));
                    self.pen_target = None;
                    self.selected_anchors.clear();
                    cx.notify();
                    return;
                }
            }
            let mut index = None;
            let _ = self.history.commit(|document| {
                index = Some(document.pen_add_anchor(&target, x - node_x, y - node_y)?);
                Ok(())
            });
            if let Some(index) = index {
                self.selected_anchors = HashSet::from([index]);
                self.drag = Some(Drag {
                    mode: DragMode::AnchorHandle(index, true),
                    start: position,
                    last: position,
                    snapshot: Some(self.history.document().clone()),
                    guides: Vec::new(),
                    spacings: Vec::new(),
                    additive: false,
                    moved: false,
                });
            }
            cx.notify();
            return;
        }
        // First click starts a new open path at the click point.
        let mut node = Node::rect(x, y, 1.0, 1.0);
        node.kind = "path".into();
        node.fill = Some("#3366ff".into());
        node.extra.insert("baseWidth".into(), Value::from(1.0));
        node.extra.insert("baseHeight".into(), Value::from(1.0));
        let id = node.id.clone();
        let _ = self.history.commit(|document| { document.add(node); Ok(()) });
        let _ = self.history.commit(|document| document.pen_add_anchor(&id, 0.0, 0.0).map(|_| ()));
        self.pen_target = Some(id.clone());
        self.selected = vec![id];
        self.selected_anchors = HashSet::from([0]);
        self.drag = Some(Drag {
            mode: DragMode::AnchorHandle(0, true),
            start: position,
            last: position,
            snapshot: Some(self.history.document().clone()),
            guides: Vec::new(),
            spacings: Vec::new(),
            additive: false,
            moved: false,
        });
        cx.notify();
    }

    fn begin_text_edit(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.selected.first().cloned() else { return };
        let Some(node) = self.history.document().nodes.iter().find(|node| node.id == id && node.kind == "text") else { return };
        self.text_draft = node.extra.get("text").and_then(Value::as_str).unwrap_or("").to_owned();
        self.text_caret = self.text_draft.len();
        self.text_anchor = self.text_caret;
        self.text_preferred_x = None;
        self.editing_text = Some(id);
        cx.notify();
    }

    fn commit_text_edit(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.editing_text.clone() else { return };
        let draft = self.text_draft.clone();
        let _ = self.history.commit(move |document| {
            let node = document.nodes.iter_mut().find(|node| node.id == id)
                .ok_or_else(|| format!("missing text node {id}"))?;
            node.extra.insert("text".into(), Value::String(draft));
            Ok(())
        });
        self.editing_text = None;
        self.text_draft.clear();
        self.text_caret = 0;
        self.text_anchor = 0;
        cx.notify();
    }

    fn distribute_selected(&mut self, horizontal: bool, cx: &mut Context<Self>) {
        let ids = self.selected.iter().cloned().collect();
        if self.history.commit(|document| document.distribute_nodes(&ids, horizontal)).is_ok() {
            cx.notify();
        }
    }

    fn align_selected(&mut self, edge: &str, cx: &mut Context<Self>) {
        let ids = self.selected.iter().cloned().collect();
        if self.history.commit(|document| document.align_nodes(&ids, edge)).is_ok() { cx.notify(); }
    }

    fn rotate_selected(&mut self, degrees: f32, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let ids: HashSet<String> = self.selected.iter().cloned().collect();
        if self.history.commit(move |document| document.rotate_selection(&ids, degrees)).is_ok() { cx.notify(); }
    }

    fn copy_selected(&mut self, cut: bool, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let ids = self.selected.iter().cloned().collect();
        self.clipboard.copy_from(self.history.document(), &ids);
        if cut {
            let roots = self.history.document().selection_roots(&ids);
            let _ = self.history.commit(|document| document.remove_subtrees(&roots));
            self.selected.clear();
        }
        cx.notify();
    }

    fn paste(&mut self, cx: &mut Context<Self>) {
        if self.clipboard.is_empty() { return; }
        let clipboard = self.clipboard.clone();
        let mut roots = HashSet::new();
        if self.history.commit(|document| {
            roots = clipboard.paste_into(document, 16.0, 16.0);
            Ok(())
        }).is_ok() {
            self.selected = roots.into_iter().collect();
            cx.notify();
        }
    }

    fn group_selected(&mut self, cx: &mut Context<Self>) {
        let ids = self.selected.iter().cloned().collect();
        let mut grouped = None;
        if self.history.commit(|document| {
            grouped = document.group(&ids)?;
            Ok(())
        }).is_ok() {
            if let Some(id) = grouped { self.selected = vec![id]; }
            cx.notify();
        }
    }

    fn ungroup_selected(&mut self, cx: &mut Context<Self>) {
        if self.selected.len() != 1 { return; }
        let id = self.selected[0].clone();
        let mut children = Vec::new();
        if self.history.commit(|document| {
            children = document.ungroup(&id)?;
            Ok(())
        }).is_ok() {
            self.selected = children;
            cx.notify();
        }
    }

    fn export_svg(&mut self, cx: &mut Context<Self>) {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("SVG", &["svg"]).set_file_name("design.svg").save_file() else { return };
        let measurer = crate::text_measure::TextMeasurer::new();
        let svg = document_to_svg_with(self.history.document(), &self.assets, Some(&measurer));
        self.status = match std::fs::write(&path, svg) {
            Ok(()) => format!("Exported {}", path.display()),
            Err(error) => format!("{}: {error}", path.display()),
        };
        cx.notify();
    }

    /// Expand instances once per document content instead of every frame.
    fn expanded_document(&self, document: &Document) -> std::rc::Rc<Document> {
        self.expanded_cache.get_or_insert(document.revision(), || {
            std::rc::Rc::new(document.expanded())
        })
    }

    /// Visible viewport in document coordinates: (x, y, width, height).
    fn viewport_document(&self, bounds: Bounds<Pixels>) -> (f32, f32, f32, f32) {
        (
            -f32::from(self.pan.x) / self.zoom,
            -f32::from(self.pan.y) / self.zoom,
            f32::from(bounds.size.width) / self.zoom,
            f32::from(bounds.size.height) / self.zoom,
        )
    }

    /// Paint cached tiles stretched to the current camera. Returns
    /// (painted anything, tiles are sharp and cover the viewport).
    fn paint_tiles(&self, bounds: Bounds<Pixels>, needed: &[(i32, i32)],
        key: &RasterKey, dpr: f32, window: &mut Window) -> (bool, bool)
    {
        let (painted, sharp, stretch) = {
            let tiles = self.raster_tiles.borrow();
            let Some(set) = tiles.as_ref() else { return (false, false) };
            let stretch = dpr * self.zoom / set.scale.max(f32::EPSILON);
            // Old tiles may stand in for a camera change only. A content, asset
            // or page change must never paint the previous page.
            let same_content = set.key.same_view(key);
            let mut visible = Vec::new();
            let any_visible = if same_content {
                let (left, top) = (bounds.origin.x, bounds.origin.y);
                let (right, bottom) = (left + bounds.size.width, top + bounds.size.height);
                for ((column, row), image) in &set.tiles {
                    let half = TILE_SIZE as f32 / set.scale;
                    let rect = Bounds::new(
                        point(left + self.pan.x + px(*column as f32 * half * self.zoom),
                            top + self.pan.y + px(*row as f32 * half * self.zoom)),
                        size(px(half * self.zoom), px(half * self.zoom)));
                    // Offscreen tiles still cost a paint call and an image clone.
                    if rect.origin.x >= right || rect.origin.y >= bottom
                        || rect.origin.x + rect.size.width <= left
                        || rect.origin.y + rect.size.height <= top { continue; }
                    visible.push((rect, image.clone()));
                }
                !visible.is_empty()
            } else { false };
            let present = needed.iter().filter(|index| set.tiles.contains_key(index)).count();
            let coverage = if !same_content { TileCoverage::None }
                else if set.key == *key { tile_coverage(any_visible, present, needed.len()) }
                else if any_visible { TileCoverage::Partial } else { TileCoverage::None };
            let (painted, sharp) = tile_frame(coverage, set.key == *key);
            if painted {
                for (rect, image) in visible {
                    let _ = window.paint_image(rect, Default::default(), image, 0, false);
                }
            }
            (painted, sharp, stretch)
        };
        if let Some(bench) = self.window_bench.as_ref() {
            bench.max_stretch.set(bench.max_stretch.get().max(stretch));
            bench.last_stretch.set(stretch);
        }
        (painted, sharp && (stretch - 1.0).abs() < 0.001)
    }

    /// Preview the page from high-resolution tiles. Gesture frames reuse the
    /// previous tiles stretched; once the camera settles, missing tiles are
    /// rendered in the background at the exact device scale and installed.
    fn raster_preview(&self, document: &Document, bounds: Bounds<Pixels>,
        window: &mut Window, cx: &mut App) -> bool
    {
        let dpr = window.scale_factor().clamp(1.0, 2.0);
        let key = RasterKey::new(document, self.assets_fingerprint.get(), dpr, self.zoom);
        if self.raster_key.borrow().as_ref() != Some(&key) {
            self.raster_key.replace(Some(key.clone()));
            self.raster_generation.set(self.raster_generation.get() + 1);
        }
        let viewport = self.viewport_document(bounds);
        let needed = visible_tiles(document.width, document.height, viewport, dpr * self.zoom);
        let (painted, sharp) = self.paint_tiles(bounds, &needed, &key, dpr, window);
        if !sharp {
            self.schedule_tiles(dpr, key, needed, cx);
        }
        painted
    }

    /// Debounced tile render. A call for the same camera key does not restart
    /// the timer, and a task that finishes for an older generation is dropped.
    fn schedule_tiles(&self, dpr: f32, key: RasterKey, _needed: Vec<(i32, i32)>, cx: &mut App) {
        if !self.raster_pending.borrow_mut().begin(&key) { return; }
        let generation = self.raster_generation.get();
        let weak = self.entity.clone();
        let task = cx.spawn(async move |cx| {
            cx.background_executor().timer(std::time::Duration::from_millis(150)).await;
            // Snapshot only after the debounce, so gesture frames allocate nothing.
            let Some((document, assets, scale, needed, cached)) = weak.update(cx, |view, _| {
                if view.raster_generation.get() != generation { return None; }
                let bounds = view.stage_origin?;
                let key = view.raster_key.borrow().clone()?;
                let dpr = f32::from_bits(key.dpr);
                let scale = dpr * view.zoom;
                let document = view.history.document();
                let viewport = view.viewport_document(bounds);
                let needed: Vec<(i32, i32)> = visible_tiles(document.width, document.height, viewport, scale)
                    .into_iter()
                    .filter(|index| view.raster_tiles.borrow().as_ref()
                        .map(|set| set.key != key || !set.tiles.contains_key(index))
                        .unwrap_or(true))
                    .collect();
                if needed.is_empty() {
                    view.raster_pending.borrow_mut()
                        .finish(&key, generation, generation, TileOutcome::Empty);
                    return None;
                }
                let cached = cached_scene_tree(view.raster_scene.borrow().as_ref(), &key);
                let (document, assets) = if cached.is_some() {
                    (None, None)
                } else {
                    (Some(document.clone()), Some(view.assets.clone()))
                };
                Some((document, assets, scale, needed, cached))
            }).ok().flatten() else { return };
            let started = std::time::Instant::now();
            let rendered = cx.background_executor().spawn(async move {
                let reused = cached.is_some();
                let tree = if let Some(tree) = cached {
                    tree
                } else {
                    let document = document.expect("document cloned for a new scene");
                    let assets = assets.expect("assets cloned for a new scene");
                    let measurer = crate::text_measure::TextMeasurer::new();
                    let svg = document_to_svg_with_text(&document, &assets, Some(&measurer), true);
                    let mut options = resvg::usvg::Options::default();
                    *options.fontdb_mut() = measurer.database().clone();
                    let tree = resvg::usvg::Tree::from_str(&svg, &options).map_err(|error| error.to_string())?;
                    std::sync::Arc::new(tree)
                };
                let mut tiles = Vec::new();
                for (column, row) in needed {
                    let mut pixmap = resvg::tiny_skia::Pixmap::new(TILE_SIZE, TILE_SIZE)
                        .ok_or_else(|| "invalid tile size".to_string())?;
                    let transform = resvg::tiny_skia::Transform::from_scale(scale, scale)
                        .post_translate(-(column as f32 * TILE_SIZE as f32), -(row as f32 * TILE_SIZE as f32));
                    resvg::render(&tree, transform, &mut pixmap.as_mut());
                    let mut rgba = image::RgbaImage::from_raw(TILE_SIZE, TILE_SIZE, pixmap.data().to_vec())
                        .ok_or_else(|| "invalid tile pixels".to_string())?;
                    for pixel in rgba.pixels_mut() { pixel.0.swap(0, 2); }
                    tiles.push(((column, row), rgba));
                }
                Ok::<_, String>((tiles, tree, reused))
            }).await;
            let elapsed = started.elapsed().as_secs_f64() * 1000.0;
            let Ok((rendered, tree, reused)) = rendered else {
                weak.update(cx, |view, cx| {
                    if view.raster_generation.get() != generation { return; }
                    let Some(key) = view.raster_key.borrow().clone() else { return };
                    // Stale tiles must not keep the direct painter suppressed.
                    view.raster_tiles.replace(None);
                    view.raster_pending.borrow_mut()
                        .finish(&key, generation, generation, TileOutcome::Failed);
                    cx.notify();
                }).ok();
                return;
            };
            weak.update(cx, |view, cx| {
                // A newer camera owns the view now; never overwrite it.
                if view.raster_generation.get() != generation { return; }
                let Some(key) = view.raster_key.borrow().clone() else { return };
                let scale = f32::from_bits(key.dpr) * view.zoom;
                let mut set = view.raster_tiles.borrow_mut();
                let entry = set.get_or_insert_with(|| TileSet { key: key.clone(), scale, tiles: HashMap::new() });
                if entry.key != key {
                    *entry = TileSet { key: key.clone(), scale, tiles: HashMap::new() };
                }
                for (index, rgba) in rendered {
                    entry.tiles.insert(index, Arc::new(RenderImage::new([Frame::new(rgba)])));
                }
                if entry.tiles.len() > MAX_TILES {
                    let visible = view.stage_origin.map(|bounds| visible_tiles(
                        view.history.document().width, view.history.document().height,
                        view.viewport_document(bounds), scale)).unwrap_or_default();
                    entry.tiles.retain(|index, _| visible.contains(index));
                }
                let tile_count = entry.tiles.len();
                drop(set);
                if !reused {
                    view.raster_scene.replace(Some(RasterScene { key: key.clone(), tree }));
                }
                if let Some(bench) = view.window_bench.as_ref() {
                    if reused { bench.scene_reuses.set(bench.scene_reuses.get() + 1); }
                    else { bench.scene_builds.set(bench.scene_builds.get() + 1); }
                    bench.raster_renders.borrow_mut().push(
                        (bench.intervals.len(), scale, tile_count, elapsed));
                }
                view.raster_pending.borrow_mut().finish(
                    &key, generation, view.raster_generation.get(), TileOutcome::Installed);
                cx.notify();
            }).ok();
        });
        self.raster_settle.replace(Some(task));
    }

    fn video_duration(&self) -> f32 {
        self.history.document().nodes.iter()
            .filter(|node| node.kind == "video")
            .map(|node| node.video_duration())
            .fold(0.0, f32::max)
    }

    fn advance_playback(&mut self) {
        if !self.playing { return; }
        let elapsed = self.last_tick.elapsed().as_secs_f32();
        self.last_tick = std::time::Instant::now();
        self.playhead += elapsed;
        let duration = self.video_duration();
        if duration > 0.0 && self.playhead > duration {
            self.playhead %= duration;
        }
    }

    fn toggle_playback(&mut self, cx: &mut Context<Self>) {
        if !self.history.document().nodes.iter().any(|node| node.kind == "video") { return; }
        self.playing = !self.playing;
        self.last_tick = std::time::Instant::now();
        if self.playing {
            self.playback_task = Some(cx.spawn(async move |this, cx| {
                loop {
                    cx.background_executor().timer(std::time::Duration::from_millis(33)).await;
                    let keep_going = this.update(cx, |view, cx| {
                        view.advance_playback();
                        cx.notify();
                        view.playing
                    }).unwrap_or(false);
                    if !keep_going { break; }
                }
            }));
        } else {
            self.playback_task = None;
        }
        cx.notify();
    }

    /// The pathless document's own draft slot, created on first use.
    fn untitled_draft(&mut self) -> &mut crate::autosave::UntitledDraft {
        self.untitled.get_or_insert_with(crate::autosave::UntitledDraft::start)
    }

    /// Write a crash-recovery draft at most every few seconds, and only when
    /// the document actually changed.
    fn maybe_autosave(&mut self) {
        // A live gesture is a preview: it must not reach the draft either, or
        // recovering the draft would restore a transient state.
        if self.drag.is_some() { return; }
        let revision = self.history.document().revision();
        if !should_autosave(self.last_draft_revision, revision, self.last_draft_at.elapsed()) {
            return;
        }
        let source = match self.path.clone() {
            Some(path) => path,
            // A pathless document keeps its draft in its own slot in the
            // profile until its first committed edit creates a real file.
            None if self.history.can_undo() => self.untitled_draft().source().to_path_buf(),
            None => return,
        };
        if crate::voo::write_draft_with(&source, self.history.document(), &self.assets, &mut self.draft_header).is_ok() {
            self.last_draft_revision = Some(revision);
            self.last_draft_at = std::time::Instant::now();
        }
        self.autosave_project_file(false);
    }

    /// A live gesture keeps a preview mutation in the document; it must never
    /// reach the project file, because cancelling restores the snapshot.
    fn autosave_gesture(&self) -> crate::autosave::Gesture {
        if self.drag.is_some() { crate::autosave::Gesture::Active } else { crate::autosave::Gesture::Idle }
    }

    /// Update the real project file. `force` is the close path: it skips the
    /// debounce but still refuses to persist a live gesture. A pending recovery
    /// keeps the draft untouched, and a failed write keeps it for recovery.
    fn autosave_project_file(&mut self, force: bool) {
        if self.recovery.is_some() { return; }
        let revision = self.history.document().revision();
        let gesture = self.autosave_gesture();
        let now = std::time::Instant::now();
        let ready = if force {
            self.autosave.needs_flush(revision, gesture)
        } else {
            self.autosave.due(revision, gesture, now)
        };
        if !ready { return; }
        let Some(path) = self.path.clone() else {
            self.create_untitled(revision, now);
            return;
        };
        // Guard against external edits: only overwrite bytes that still match
        // what this editor last read or wrote.
        let on_disk = crate::voo::FileFingerprint::read(&path);
        let expected = match (&self.disk_fingerprint, &on_disk) {
            (Some(known), Some(current)) if known.same_content(current) => Some(known.clone()),
            (None, None) => None,
            _ => {
                self.autosave.record(revision, crate::autosave::Outcome::Conflict, now);
                self.status = "File changed on disk · autosave paused".into();
                return;
            }
        };
        match crate::autosave::write_guarded(&path, self.history.document(), &self.assets, expected.as_ref()) {
            Ok(fingerprint) => {
                self.disk_fingerprint = Some(fingerprint);
                self.autosave.record(revision, crate::autosave::Outcome::Saved, now);
                // The file now holds this revision, so the draft is retired.
                if self.last_draft_revision.map_or(true, |draft| draft <= revision) {
                    self.last_draft_revision = None;
                    crate::voo::clear_draft(&path);
                }
            }
            Err(crate::autosave::WriteError::Conflict) => {
                self.autosave.record(revision, crate::autosave::Outcome::Conflict, now);
                self.status = "File changed on disk · autosave paused".into();
            }
            Err(crate::autosave::WriteError::Failed(error)) => {
                // Never lose the draft on a failed write: it is the recovery copy.
                self.autosave.record(revision, crate::autosave::Outcome::Failed, now);
                self.status = format!("Autosave failed · draft kept: {error}");
            }
        }
    }

    /// Writes the first file for a pathless document, once a committed edit
    /// exists. The file is claimed exclusively, so an existing project is
    /// never replaced, and the path becomes the document's stable identity.
    fn create_untitled(&mut self, revision: u64, now: std::time::Instant) {
        if !self.history.can_undo() { return; }
        match crate::autosave::save_new_document(
            self.history.document(), &self.assets, true, self.autosave_gesture(), "Untitled",
        ) {
            Ok(Some(path)) => {
                self.path = Some(path.clone());
                self.disk_fingerprint = crate::voo::FileFingerprint::read(&path);
                self.autosave.mark_saved(revision, now);
                self.last_draft_revision = None;
                // Retire only the draft of the document that was just saved.
                if let Some(draft) = &self.untitled {
                    draft.retire();
                }
                self.recents.record(&path);
                self.status = format!("Saved {}", path.display());
            }
            Ok(None) => {}
            Err(error) => {
                // Keep recoverable data even if the file could not be created.
                let source = self.untitled_draft().source().to_path_buf();
                if crate::voo::write_draft_with(
                    &source, self.history.document(), &self.assets, &mut self.draft_header,
                ).is_ok() {
                    self.last_draft_revision = Some(revision);
                }
                self.autosave.record(revision, crate::autosave::Outcome::Failed, now);
                self.status = format!("Autosave failed · draft kept: {error}");
            }
        }
    }

    fn recover_draft(&mut self, cx: &mut Context<Self>) {
        let Some(path) = self.recovery.clone() else { return };
        // A pathless document recovers into memory only: it gets a file on its
        // first committed edit, not by recovering.
        let pathless = self.path.is_none();
        match crate::voo::read_draft(&path) {
            Ok(Some(draft)) => {
                self.selected.clear();
                self.history = History::new(draft.document);
                self.assets = draft.assets;
                self.assets_fingerprint.set(asset_fingerprint(&self.assets));
                self.images = decode_images(&self.assets);
                if !pathless {
                    self.path = Some(path.clone());
                    self.disk_fingerprint = crate::voo::FileFingerprint::read(&path);
                } else if let Some(draft) = crate::autosave::UntitledDraft::adopt(path.clone()) {
                    // Keep writing to the recovered slot: one draft per
                    // document, retired when the recovered document is saved.
                    self.untitled = Some(draft);
                }
                self.fitted = false;
                self.needs_text_measure = true;
                self.recovery = None;
                self.last_draft_revision = None;
                self.autosave.mark_opened(self.history.document().revision(), std::time::Instant::now());
                self.status = if pathless {
                    "Recovered unsaved draft".into()
                } else {
                    format!("Recovered autosave for {}", path.display())
                };
            }
            Ok(None) => { self.recovery = None; }
            Err(error) => self.status = error,
        }
        cx.notify();
    }

    /// Buffer the IME currently writes to: inspector field, layer search or
    /// the canvas text draft, in that priority.
    fn edit_target_buffer(&self) -> Option<&String> {
        if self.editing_field.is_some() {
            Some(&self.field_draft)
        } else if self.editing_name.is_some() {
            Some(&self.name_draft)
        } else if self.search_editing {
            Some(&self.layer_query)
        } else if self.palette_open {
            Some(&self.palette_query)
        } else if self.editing_text.is_some() {
            Some(&self.text_draft)
        } else if self.agent.focused {
            Some(&self.agent.draft)
        } else {
            None
        }
    }

    fn edit_target_buffer_mut(&mut self) -> Option<&mut String> {
        if self.editing_field.is_some() {
            Some(&mut self.field_draft)
        } else if self.editing_name.is_some() {
            Some(&mut self.name_draft)
        } else if self.search_editing {
            Some(&mut self.layer_query)
        } else if self.palette_open {
            Some(&mut self.palette_query)
        } else if self.editing_text.is_some() {
            Some(&mut self.text_draft)
        } else if self.agent.focused {
            Some(&mut self.agent.draft)
        } else {
            None
        }
    }

    fn edit_target_active(&self) -> bool {
        self.editing_field.is_some() || self.editing_name.is_some()
            || self.search_editing || self.palette_open || self.editing_text.is_some() || self.agent.focused
    }

    /// Ordered byte range of the selection, clamped to the active buffer.
    fn edit_caret_range(&self, buffer: &str) -> (usize, usize) {
        let clamp = |offset: usize| {
            let mut offset = offset.min(buffer.len());
            while offset > 0 && !buffer.is_char_boundary(offset) { offset -= 1; }
            offset
        };
        let anchor = clamp(self.text_anchor);
        let caret = clamp(self.text_caret);
        (anchor.min(caret), anchor.max(caret))
    }

    fn focus_search(&mut self) {
        self.search_editing = true;
        self.text_caret = self.layer_query.len();
        self.text_anchor = self.text_caret;
        self.marked_range = None;
    }

    /// Commit a layer rename as exactly one undo step (or none when the
    /// name is empty or unchanged).
    fn commit_name(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.editing_name.clone() else { return };
        let draft = self.name_draft.clone();
        let outcome = rename_outcome(&self.history.document().nodes, &id, &draft);
        if outcome != NameOutcome::Unchanged {
            let name = draft.trim().to_owned();
            let _ = self.history.commit(move |document| document.set_name(&id, &name));
        }
        self.status = match outcome {
            NameOutcome::Unchanged => "Layer name unchanged".into(),
            NameOutcome::Renamed => "Layer renamed".into(),
            NameOutcome::Duplicate => "Layer renamed (duplicate name)".into(),
        };
        self.editing_name = None;
        cx.notify();
    }

    fn begin_field(&mut self, field: Field, value: String, window: &mut Window, cx: &mut Context<Self>) {
        self.search_editing = false;
        if self.editing_name.is_some() { self.commit_name(cx); }
        if self.editing_text.is_some() { self.commit_text_edit(cx); }
        self.editing_field = Some(FieldEdit {
            field,
            initial: value.clone(),
            _activation: cx.observe_window_activation(window, |view, window, cx| {
                if !window.is_window_active() { view.finish_field(true, cx); }
            }),
        });
        self.field_draft = value;
        self.text_caret = self.field_draft.len();
        self.text_anchor = self.text_caret;
        self.marked_range = None;
        cx.notify();
    }

    fn finish_field(&mut self, commit: bool, cx: &mut Context<Self>) {
        let Some(FieldEdit { field, initial, .. }) = self.editing_field.take() else { return };
        let draft = std::mem::take(&mut self.field_draft);
        let composing = self.marked_range.take().is_some();
        if !commit || composing || draft == initial || self.selected.len() != 1 {
            cx.notify();
            return;
        }
        let id = self.selected[0].clone();
        let _ = self.history.commit(|document| match field {
            Field::Fill => document.set_fill(&id, &draft),
            Field::Blend => document.set_blend_mode(&id, &draft),
            Field::Source => {
                let dropped = document.swap_instance_source_mapped(&id, draft.trim())?;
                self.status = if dropped.is_empty() {
                    "Instance source swapped".into()
                } else {
                    format!("Swapped · {} override(s) could not be mapped: {}", dropped.len(), dropped.join(", "))
                };
                Ok(())
            }
            Field::OverrideText | Field::OverrideFill | Field::OverrideVisible => {
                let (instance, layer) = self.override_target.clone()
                    .ok_or_else(|| "no instance layer selected".to_string())?;
                let mut patch = Map::new();
                match field {
                    Field::OverrideText => { patch.insert("text".into(), Value::String(draft.clone())); }
                    Field::OverrideFill => { patch.insert("fill".into(), Value::String(draft.clone())); }
                    _ => { patch.insert("visible".into(), Value::Bool(!matches!(draft.trim(), "0" | "false" | ""))); }
                }
                document.set_instance_override(&instance, &layer, patch)
            }
            Field::Variant => {
                let properties = parse_variant_name(&draft)
                    .ok_or_else(|| "variant must be Key=Value, ...".to_string())?
                    .into_iter().map(|(key, value)| (key, Value::String(value))).collect();
                document.set_instance_variant(&id, &properties)
            }
            Field::FontSize => {
                let size: f32 = draft.trim().parse().map_err(|_| "font size must be a number".to_string())?;
                document.set_font_size(&id, size)
            }
            Field::FontWeight => document.set_font_weight(&id, &draft),
            Field::Align => document.set_text_align(&id, &draft),
            Field::Italic => document.set_italic(&id, !matches!(draft.trim(), "0" | "false" | "")),
            Field::Opacity => {
                let value: f32 = draft.trim().parse().map_err(|_| "opacity must be a number".to_string())?;
                document.set_opacity(&id, value)
            }
            Field::X | Field::Y | Field::W | Field::H | Field::Rotation => {
                let value: f32 = draft.trim().parse().map_err(|_| "value must be a number".to_string())?;
                if !value.is_finite() { return Err("value must be finite".into()); }
                let (x, y, width, height) = {
                    let node = document.nodes.iter().find(|node| node.id == id)
                        .ok_or_else(|| format!("missing node {id}"))?;
                    (node.x, node.y, node.width, node.height)
                };
                match field {
                    Field::X => document.move_nodes(&HashSet::from([id.clone()]), value - x, 0.0),
                    Field::Y => document.move_nodes(&HashSet::from([id.clone()]), 0.0, value - y),
                    Field::W => document.resize_subtree(&id, x, y, value.max(1.0), height),
                    Field::H => document.resize_subtree(&id, x, y, width, value.max(1.0)),
                    _ => document.set_rotation(&id, value),
                }
            }
        });
        cx.notify();
    }

    fn export_png(&mut self, cx: &mut Context<Self>) {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("PNG", &["png"]).set_file_name("design.png").save_file() else { return };
        self.status = match document_to_png(self.history.document(), &self.assets, 2.0)
            .and_then(|bytes| std::fs::write(&path, bytes).map_err(|error| error.to_string()))
        {
            Ok(()) => format!("Exported {}", path.display()),
            Err(error) => error,
        };
        cx.notify();
    }

    fn reset_overrides(&mut self, cx: &mut Context<Self>) {
        if self.selected.len() != 1 { return; }
        let id = self.selected[0].clone();
        if self.history.commit(|document| document.clear_instance_overrides(&id)).is_ok() {
            cx.notify();
        }
    }

    /// Arrow-key navigation over the visible layer tree.
    /// Right click selects what is under the pointer and opens the menu,
    /// except while text, a field or a composition owns input.
    fn on_right_click(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if self.moving() { return; }
        if let Some(origin) = self.stage_origin {
            let (x, y) = self.screen_to_document(event.position, origin);
            if let Some(id) = self.history.document().hit_test(x, y).map(|node| node.id.clone()) {
                if !self.selected.contains(&id) {
                    self.selected = vec![id];
                }
            }
            let position = (
                f32::from(event.position.x - origin.origin.x),
                f32::from(event.position.y - origin.origin.y),
            );
            self.open_context_menu(position, window, cx);
        }
    }

    /// Opens the context menu unless text input, IME or a dialog owns input.
    fn open_context_menu(&mut self, position: (f32, f32), window: &mut Window, cx: &mut Context<Self>) {
        if self.editing_text.is_some() || self.editing_field.is_some()
            || self.search_editing || self.palette_open || self.marked_range.is_some()
        {
            return;
        }
        self.focus_handle.focus(window);
        self.context_menu = Some(position);
        self.context_menu_index = 0;
        cx.notify();
    }

    /// Menu position for a selection made in the layer panel.
    fn context_menu_at_selection(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let position = self.selection_bounds().map(|(x, y, width, height)| (
            f32::from(self.pan.x) + (x + width / 2.0) * self.zoom,
            f32::from(self.pan.y) + (y + height / 2.0) * self.zoom,
        )).unwrap_or((20.0, 20.0));
        self.open_context_menu(position, window, cx);
    }

    fn selected_instance(&self) -> bool {
        self.selected.len() == 1 && self.history.document().nodes.iter()
            .any(|node| Some(&node.id) == self.selected.first() && node.kind == "canvasInstance")
    }

    /// Keep exactly one auto-scroll task alive for the current edge state.
    fn set_auto_scroll(&mut self, speed: Option<(bool, f32)>, cx: &mut Context<Self>) {
        self.auto_scroll = speed;
        if speed.is_none() {
            self.auto_scroll_task = None;
            return;
        }
        if self.auto_scroll_task.is_some() { return; }
        self.auto_scroll_task = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(std::time::Duration::from_millis(16)).await;
                let keep_going = this.update(cx, |view, cx| {
                    let Some((down, speed)) = view.auto_scroll else { return false };
                    let step = if down { speed } else { -speed } * 8.0;
                    let max = view.history.document().nodes.len() as f32 * 30.0;
                    let before = view.layer_scroll;
                    view.layer_scroll = (view.layer_scroll + step).clamp(0.0, max);
                    let moved = view.layer_scroll - before;
                    if moved.abs() > 0.01 {
                        view.shift_drag_target(moved);
                    }
                    cx.notify();
                    true
                }).unwrap_or(false);
                if !keep_going { break; }
            }
        }));
    }

    /// The list scrolled under a still pointer: the drop target follows the
    /// row now under it instead of jumping to a different layer.
    fn shift_drag_target(&mut self, scroll_delta: f32) {
        let Some((hovered, relative)) = self.drag_anchor.clone() else { return };
        let rows = self.tree_rows();
        let Some(index) = rows.iter().position(|row| row.id == hovered) else { return };
        let shift = (scroll_delta / 30.0).round() as isize;
        if shift == 0 { return; }
        let target = (index as isize + shift).clamp(0, rows.len() as isize - 1) as usize;
        let target_id = rows[target].id.clone();
        let can_contain = self.history.document().nodes.iter()
            .find(|node| node.id == target_id)
            .map(|node| node.is_frame || node.kind == "group").unwrap_or(false);
        let position = drop_position(relative, can_contain);
        let roots: HashSet<String> = if self.selected.contains(&target_id) {
            self.selected.iter().cloned().collect()
        } else {
            HashSet::from([target_id.clone()])
        };
        let blocked = self.history.document().subtree_ids(&roots).contains(&target_id);
        self.drop_intent = Some((target_id.clone(), position, !blocked));
        self.drag_anchor = Some((target_id, relative));
    }

    fn end_drag_state(&mut self) {
        self.auto_scroll = None;
        self.auto_scroll_task = None;
        self.drag_anchor = None;
        self.alt_measures.clear();
    }

    /// Start the windowed frame benchmark; render() drives it and writes the
    /// JSON report to `output` when done. `started` is the app launch instant,
    /// so the first frame includes window creation.
    pub fn start_window_bench(&mut self, output: PathBuf, frames: usize, started: std::time::Instant, replay: bool) {
        let now = std::time::Instant::now();
        self.window_bench = Some(WindowBench {
            replay, costs: Vec::new(),
            output, total: frames.max(3), last: now, started,
            first_frame_ms: None, intervals: Vec::new(), profile: PaintProfile::default(),
            max_stretch: std::cell::Cell::new(1.0), last_stretch: std::cell::Cell::new(1.0),
            raster_renders: std::cell::RefCell::new(Vec::new()),
            scene_builds: std::cell::Cell::new(0),
            scene_reuses: std::cell::Cell::new(0),
        });
    }

    fn advance_window_bench(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let now = std::time::Instant::now();
        let finished = {
            let bench = self.window_bench.as_mut().expect("checked by caller");
            let interval = now.duration_since(bench.last).as_secs_f64() * 1000.0;
            bench.last = now;
            if bench.first_frame_ms.is_none() {
                bench.first_frame_ms = Some(now.duration_since(bench.started).as_secs_f64() * 1000.0);
            }
            let phase = if bench.replay { input_phase } else { bench_phase };
            let phase = phase(bench.intervals.len(), bench.total);
            bench.intervals.push((phase.to_owned(), interval));
            bench.intervals.len() >= bench.total
        };
        if finished {
            let bench = self.window_bench.take().expect("checked above");
            let report = serde_json::json!({
                "firstFrameMs": bench.first_frame_ms,
                "nodes": self.history.document().nodes.len(),
                "zoom": self.zoom,
                "pan": [f32::from(self.pan.x), f32::from(self.pan.y)],
                "settle": bench_summary(&bench.intervals, "settle"),
                "pan": bench_summary(&bench.intervals, "pan"),
                "zoom": bench_summary(&bench.intervals, "zoom"),
                "drag": bench_summary(&bench.intervals, "drag"),
                "costs": bench.costs,
                "scale": window.scale_factor(),
                "stage": self.stage_origin.map(|b| [f32::from(b.size.width), f32::from(b.size.height)]),
                "after": bench_summary(&bench.intervals, "after"),
                "rasterMaxStretch": bench.max_stretch.get(),
                "rasterLastStretch": bench.last_stretch.get(),
                "rasterRenders": bench.raster_renders.borrow().iter()
                    .map(|(frame, scale, tiles, ms)| serde_json::json!({ "frame": frame, "scale": scale, "tiles": tiles, "ms": ms }))
                    .collect::<Vec<_>>(),
                "rasterScene": {
                    "builds": bench.scene_builds.get(),
                    "reuses": bench.scene_reuses.get(),
                    "retained": self.raster_scene.borrow().is_some(),
                },
                "paint": bench.profile.to_json(),
                "shapeCache": {
                    "hits": self.shape_cache.hits.get(),
                    "misses": self.shape_cache.misses.get(),
                    "plainHits": self.plain_shape_cache.hits.get(),
                    "plainMisses": self.plain_shape_cache.misses.get(),
                    "clears": self.shape_cache.clears.get() + self.plain_shape_cache.clears.get(),
                },
                "lineCache": {
                    "hits": self.line_cache.hits.get(),
                    "misses": self.line_cache.misses.get(),
                },
                "textStats": {
                    "plainLines": self.text_stats.plain_lines.get(),
                    "zoomBypass": self.text_stats.zoom_bypass.get(),
                    "layoutMs": self.text_stats.layout_ns.get() as f64 / 1_000_000.0,
                    "shapeMs": self.text_stats.shape_ns.get() as f64 / 1_000_000.0,
                    "paintMs": self.text_stats.paint_ns.get() as f64 / 1_000_000.0,
                },
                "intervals": bench.intervals,
            });
            if let Ok(text) = serde_json::to_string_pretty(&report) {
                let _ = std::fs::write(&bench.output, text);
            }
            cx.quit();
            return;
        }
        let index = self.window_bench.as_ref().map(|bench| bench.intervals.len()).unwrap_or(0);
        let total = self.window_bench.as_ref().map(|bench| bench.total).unwrap_or(0);
        if self.window_bench.as_ref().is_some_and(|b| b.replay) {
            let started = std::time::Instant::now();
            self.replay_input(index, total, window, cx);
            let dragging = self.drag.as_ref().is_some_and(|d| d.moved && matches!(d.mode, DragMode::Move { .. }));
            self.window_bench.as_mut().unwrap().costs.push(FrameCosts {
                input_us: started.elapsed().as_micros(), dragging,
                revision: self.history.document().revision(), ..Default::default()
            });
            window.request_animation_frame();
            return;
        }
        match bench_phase(index, total) {
            "pan" => self.pan = point(self.pan.x + px(6.0), self.pan.y + px(2.0)),
            "zoom" => if let Some(origin) = self.stage_origin {
                let center = point(origin.origin.x + origin.size.width / 2.0,
                    origin.origin.y + origin.size.height / 2.0);
                // A monotonic ramp makes the preview blur visible until the
                // settle redraw replaces it.
                self.zoom_at(center, 1.03);
            },
            _ => {}
        }
        window.request_animation_frame();
    }

    // Synthetic fixture only. The rectangle at column 13, row 5 exists at all three sizes.
    fn replay_input(&mut self, index: usize, total: usize, window: &mut Window, cx: &mut Context<Self>) {
        let Some(stage) = self.stage_origin else { return };
        let position = self.document_to_screen(536.0, 212.0, stage).origin;
        let phase = input_phase(index, total);
        let direction = if index % 20 < 10 { 1.0 } else { -1.0 };
        match phase {
            "pan" | "zoom" => {
                let zoom = phase == "zoom";
                let delta = if zoom { point(px(0.0), px(3.0)) }
                    else { point(px(6.0 * direction), px(2.0 * direction)) };
                self.on_scroll_wheel(&ScrollWheelEvent {
                    position, delta: gpui::ScrollDelta::Pixels(delta),
                    modifiers: gpui::Modifiers { control: zoom, ..Default::default() },
                    ..Default::default()
                }, window, cx);
            }
            "drag" => {
                if input_phase(index - 1, total) != phase {
                    self.on_mouse_down(&MouseDownEvent {
                        position, button: MouseButton::Left, click_count: 1, ..Default::default()
                    }, window, cx);
                }
                if let Some(drag) = &self.drag {
                    self.on_mouse_move(&MouseMoveEvent {
                        position: drag.last + point(px(12.0 * direction), px(8.0 * direction)),
                        pressed_button: Some(MouseButton::Left), ..Default::default()
                    }, window, cx);
                }
            }
            "after" if self.drag.is_some() => self.on_mouse_up(&gpui::MouseUpEvent {
                position, button: MouseButton::Left, click_count: 1, ..Default::default()
            }, window, cx),
            _ => {}
        }
    }

    fn run_menu_action(&mut self, action: MenuAction, cx: &mut Context<Self>) {
        self.context_menu = None;
        match action {
            MenuAction::BringToFront => self.reorder_selected(true, true, cx),
            MenuAction::SendToBack => self.reorder_selected(false, true, cx),
            MenuAction::Group => self.group_selected(cx),
            MenuAction::Ungroup => self.ungroup_selected(cx),
            MenuAction::CreateComponent => self.create_component(cx),
            MenuAction::Detach => self.detach_selected(cx),
            MenuAction::Duplicate => self.duplicate_selected(cx),
            MenuAction::Delete => self.delete_selected(cx),
        }
        cx.notify();
    }

    fn navigate_layers(&mut self, delta: isize, cx: &mut Context<Self>) {
        let rows = self.tree_rows();
        let selected = self.selected.first().cloned().unwrap_or_default();
        let Some(index) = next_layer_index(&rows, &selected, delta) else { return };
        let Some(row) = rows.get(index) else { return };
        self.selected = vec![row.id.clone()];
        self.layer_scroll = scroll_to_reveal(index, self.layer_scroll, 30.0, MAX_VISIBLE_ROWS);
        cx.notify();
    }

    /// Left/right on the focused layer: collapse/expand or walk the tree.
    fn toggle_layer_focus(&mut self, expand: bool, cx: &mut Context<Self>) {
        let Some(id) = self.selected.first().cloned() else { return };
        let rows = self.tree_rows();
        let Some(index) = rows.iter().position(|row| row.id == id) else { return };
        let (has_children, expanded, depth) = (rows[index].has_children, rows[index].expanded, rows[index].depth);
        if expand {
            if has_children && !expanded {
                self.collapsed_layers.remove(&id);
            } else if let Some(child) = rows.get(index + 1).filter(|child| child.depth > depth) {
                self.selected = vec![child.id.clone()];
            }
        } else if has_children && expanded {
            self.collapsed_layers.insert(id.clone());
        } else if let Some(parent) = self.history.document().nodes.iter()
            .find(|node| node.id == id).and_then(|node| node.parent_id.clone())
        {
            self.selected = vec![parent];
        }
        // Collapsing must not hide the focused row.
        let rows = self.tree_rows();
        if !rows.iter().any(|row| row.id == self.selected[0]) {
            self.selected = vec![id];
        }
        let index = rows.iter().position(|row| row.id == self.selected[0]).unwrap_or(index);
        self.layer_scroll = scroll_to_reveal(index, self.layer_scroll, 30.0, MAX_VISIBLE_ROWS);
        cx.notify();
    }

    /// Set one variant axis and keep the others.
    fn apply_axis(&mut self, axis: &str, value: &str, cx: &mut Context<Self>) {
        let Some(id) = self.selected.first().cloned() else { return };
        if self.history.commit(|document| {
            let mut properties: Map<String, Value> = document.instance_variant_properties(&id)
                .into_iter().map(|(key, current)| (key, Value::String(current)))
                .collect();
            properties.insert(axis.to_owned(), Value::String(value.to_owned()));
            document.set_instance_variant(&id, &properties)
        }).is_ok() {
            cx.notify();
        }
    }

    fn boolean_selected(&mut self, operation: &str, cx: &mut Context<Self>) {
        let ids = self.selected.iter().cloned().collect();
        let mut result = None;
        if self.history.commit(|document| {
            result = document.boolean_selection(&ids, operation)?;
            Ok(())
        }).is_ok() {
            if let Some(id) = result { self.selected = vec![id]; }
            cx.notify();
        }
    }

    /// Run the entry at `index` of the filtered shortcut list, if it maps to
    /// a command. Closes the panel and returns focus either way.
    fn run_palette_entry(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        let filtered = palette_shortcuts(&self.palette_query);
        let command = filtered.get(index).and_then(|shortcut| shortcut_command(shortcut));
        self.palette_open = false;
        self.focus_handle.focus(window);
        match command {
            Some(command) => self.execute_command(command, cx),
            None => {
                self.status = "This shortcut has no command in the native editor".into();
                cx.notify();
            }
        }
    }

    fn execute_command(&mut self, command: Command, cx: &mut Context<Self>) {
        match command {
            Command::Save => self.save(cx),
            Command::Open => self.open_dialog(cx),
            Command::ExportSvg => self.export_svg(cx),
            Command::ExportPng => self.export_png(cx),
            Command::Undo => self.undo(cx),
            Command::Redo => self.redo(cx),
            Command::SelectAll => {
                self.selected = self.history.document().nodes.iter().map(|node| node.id.clone()).collect();
                cx.notify();
            }
            Command::Duplicate => self.duplicate_selected(cx),
            Command::Detach => self.detach_selected(cx),
            Command::Copy => self.copy_selected(false, cx),
            Command::Cut => self.copy_selected(true, cx),
            Command::Paste => self.paste(cx),
            Command::Group => self.group_selected(cx),
            Command::Ungroup => self.ungroup_selected(cx),
            Command::Search => {
                self.focus_search();
                cx.notify();
            }
            Command::Palette => {
                self.palette_open = true;
                self.palette_query.clear();
                self.palette_index = 0;
                self.palette_index = 0;
                cx.notify();
            }
            Command::AddRect => self.add_rect(cx),
            Command::AddFrame => self.add_frame(cx),
            Command::AddEllipse => self.add_ellipse(cx),
            Command::AddText => self.add_text(cx),
            Command::TogglePen => {
                self.pen_mode = !self.pen_mode;
                self.pen_target = None;
                self.selected_anchors.clear();
                cx.notify();
            }
            Command::TogglePlayback => self.toggle_playback(cx),
            Command::ZoomFit => {
                if let Some(origin) = self.stage_origin {
                    self.fit(f32::from(origin.size.width), f32::from(origin.size.height));
                    cx.notify();
                }
            }
            Command::Zoom100 => {
                self.zoom = 1.0;
                cx.notify();
            }
            Command::ZoomSelection => self.zoom_to_selection(cx),
            Command::SnapLess => {
                self.snap_tolerance = (self.snap_tolerance - 2.0).max(2.0);
                self.status = format!("Snap tolerance {:.0}px", self.snap_tolerance);
                cx.notify();
            }
            Command::SnapMore => {
                self.snap_tolerance = (self.snap_tolerance + 2.0).min(24.0);
                self.status = format!("Snap tolerance {:.0}px", self.snap_tolerance);
                cx.notify();
            }
        }
    }

    fn create_component(&mut self, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let ids = self.selected.iter().cloned().collect();
        let mut created = None;
        if self.history.commit(|document| {
            created = document.create_component(&ids)?;
            Ok(())
        }).is_ok() {
            if let Some(id) = created { self.selected = vec![id]; }
            cx.notify();
        }
    }

    fn detach_selected(&mut self, cx: &mut Context<Self>) {
        if self.selected.len() != 1 { return; }
        let id = self.selected[0].clone();
        let mut detached = Vec::new();
        if self.history.commit(|document| {
            detached = document.detach_instance(&id)?;
            Ok(())
        }).is_ok() {
            self.selected = detached;
            cx.notify();
        }
    }

    fn reorder_selected(&mut self, forward: bool, all: bool, cx: &mut Context<Self>) {
        if self.selected.is_empty() { return; }
        let roots = self.history.document()
            .selection_roots(&self.selected.iter().cloned().collect());
        let mut ordered: Vec<(usize, String)> = roots.into_iter().filter_map(|id| {
            let index = self.history.document().nodes.iter().position(|node| node.id == id)?;
            Some((index, id))
        }).collect();
        ordered.sort_by_key(|(index, _)| *index);
        // Forward moves the topmost first so siblings do not leapfrog each other.
        if forward { ordered.reverse(); }
        let mut changed = false;
        let committed = self.history.commit(|document| {
            for (_, id) in &ordered {
                if all {
                    while document.reorder(id, forward)? { changed = true; }
                } else if document.reorder(id, forward)? {
                    changed = true;
                }
            }
            Ok(())
        });
        if committed.is_ok() && changed { cx.notify(); }
    }

    fn undo(&mut self, cx: &mut Context<Self>) {
        if self.history.undo_selected(&mut self.selected) { cx.notify(); }
    }

    fn redo(&mut self, cx: &mut Context<Self>) {
        if self.history.redo_selected(&mut self.selected) { cx.notify(); }
    }

    fn zoom_by(&mut self, factor: f32, cx: &mut Context<Self>) {
        match self.stage_origin {
            Some(origin) => self.zoom_at(
                point(origin.origin.x + origin.size.width / 2.0, origin.origin.y + origin.size.height / 2.0),
                factor),
            None => self.zoom = (self.zoom * factor).clamp(0.05, 16.0),
        }
        cx.notify();
    }

    /// The frame the selection draws, its handles sit on and zoom-to-selection
    /// fits. It is the union of the painted boxes, so a rotated layer's corners
    /// stay inside it instead of being clipped by its stored rect.
    fn selection_bounds(&self) -> Option<(f32, f32, f32, f32)> {
        selection_bounds(self.history.document(), &self.selected)
    }

    fn zoom_to_selection(&mut self, cx: &mut Context<Self>) {
        let Some(origin) = self.stage_origin else { return };
        let Some((x, y, width, height)) = self.selection_bounds() else { return };
        if width <= 0.0 || height <= 0.0 { return; }
        let stage_width = f32::from(origin.size.width);
        let stage_height = f32::from(origin.size.height);
        self.zoom = (stage_width / (width * 1.2))
            .min(stage_height / (height * 1.2)).clamp(0.05, 16.0);
        self.pan = point(
            px((stage_width - width * self.zoom) / 2.0 - x * self.zoom),
            px((stage_height - height * self.zoom) / 2.0 - y * self.zoom),
        );
        cx.notify();
    }

    fn fit_view(&mut self, cx: &mut Context<Self>) {
        if let Some(origin) = self.stage_origin {
            self.fit(f32::from(origin.size.width), f32::from(origin.size.height));
            cx.notify();
        }
    }

    fn fit(&mut self, width: f32, height: f32) {
        let document = self.history.document();
        if document.width <= 0.0 || document.height <= 0.0 || width <= 0.0 || height <= 0.0 {
            return;
        }
        self.zoom = (width / document.width).min(height / document.height).min(1.0) * 0.86;
        self.pan = point(
            px((width - document.width * self.zoom) / 2.0),
            px((height - document.height * self.zoom) / 2.0),
        );
        self.fitted = true;
    }

    fn screen_to_document(&self, position: Point<Pixels>, origin: Bounds<Pixels>) -> (f32, f32) {
        (
            (f32::from(position.x - origin.origin.x) - f32::from(self.pan.x)) / self.zoom,
            (f32::from(position.y - origin.origin.y) - f32::from(self.pan.y)) / self.zoom,
        )
    }

    fn document_to_screen(&self, x: f32, y: f32, origin: Bounds<Pixels>) -> Bounds<Pixels> {
        Bounds::new(
            point(
                origin.origin.x + self.pan.x + px(x * self.zoom),
                origin.origin.y + self.pan.y + px(y * self.zoom),
            ),
            size(px(1.0), px(1.0)),
        )
    }

    fn node_bounds(&self, node: &Node, origin: Bounds<Pixels>) -> Bounds<Pixels> {
        let top_left = self.document_to_screen(node.x, node.y, origin);
        Bounds::new(top_left.origin, size(px(node.width * self.zoom), px(node.height * self.zoom)))
    }

    fn zoom_at(&mut self, position: Point<Pixels>, factor: f32) {
        let Some(origin) = self.stage_origin else { return };
        let (zoom, pan) = zoom_around(
            self.zoom,
            (f32::from(self.pan.x), f32::from(self.pan.y)),
            (f32::from(position.x), f32::from(position.y)),
            (f32::from(origin.origin.x), f32::from(origin.origin.y)),
            factor,
        );
        self.zoom = zoom;
        self.pan = point(px(pan.0), px(pan.1));
    }

    fn handle_at(&self, position: Point<Pixels>, origin: Bounds<Pixels>) -> Option<Handle> {
        let (x, y, width, height) = self.selection_bounds()?;
        let bounds = Bounds::new(
            point(
                origin.origin.x + self.pan.x + px(x * self.zoom),
                origin.origin.y + self.pan.y + px(y * self.zoom),
            ),
            size(px(width * self.zoom), px(height * self.zoom)),
        );
        let x = position.x - bounds.origin.x;
        let y = position.y - bounds.origin.y;
        let width = bounds.size.width;
        let height = bounds.size.height;
        let x = f32::from(x);
        let y = f32::from(y);
        let width = f32::from(width);
        let height = f32::from(height);
        if !(0.0..=width).contains(&x) || !(0.0..=height).contains(&y) { return None; }
        let (left, right, top, bottom) = (x < 8.0, x > width - 8.0, y < 8.0, y > height - 8.0);
        let (mid_x, mid_y) = ((x - width / 2.0).abs() < 8.0, (y - height / 2.0).abs() < 8.0);
        if left && top { Some(Handle::NorthWest) }
        else if right && top { Some(Handle::NorthEast) }
        else if left && bottom { Some(Handle::SouthWest) }
        else if right && bottom { Some(Handle::SouthEast) }
        else if top && mid_x { Some(Handle::North) }
        else if bottom && mid_x { Some(Handle::South) }
        else if left && mid_y { Some(Handle::West) }
        else if right && mid_y { Some(Handle::East) }
        else { None }
    }

    fn rotation_handle_at(&self, position: Point<Pixels>, origin: Bounds<Pixels>) -> Option<RotateState> {
        if self.selected.is_empty() { return None; }
        let (x, y, width, height) = self.selection_bounds()?;
        let bounds = Bounds::new(
            point(
                origin.origin.x + self.pan.x + px(x * self.zoom),
                origin.origin.y + self.pan.y + px(y * self.zoom),
            ),
            size(px(width * self.zoom), px(height * self.zoom)),
        );
        let (center_x, center_y) = rotation_zone(
            f32::from(position.x - bounds.origin.x),
            f32::from(position.y - bounds.origin.y),
            f32::from(bounds.size.width),
            f32::from(bounds.size.height),
        )?;
        let center_x = f32::from(bounds.origin.x) + center_x;
        let center_y = f32::from(bounds.origin.y) + center_y;
        let multi = self.selected.len() > 1;
        // A single node rotates about itself to an absolute angle; a
        // multi-selection rotates about the shared box centre by a delta.
        let start_rotation = if multi {
            0.0
        } else {
            let selected = &self.selected[0];
            self.history.document().nodes.iter().find(|node| &node.id == selected)
                .map(|node| node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32)
                .unwrap_or(0.0)
        };
        Some(RotateState {
            center_x,
            center_y,
            start_angle: (f32::from(position.y) - center_y).atan2(f32::from(position.x) - center_x).to_degrees(),
            start_rotation,
            multi,
            applied: 0.0,
        })
    }

    fn moving(&self) -> bool {
        matches!(self.drag.as_ref().map(|drag| &drag.mode), Some(DragMode::Move(_)))
    }

    fn cancel_move(&mut self, cx: &mut Context<Self>) {
        if !self.moving() { return; }
        self.cancel_drag(cx);
    }

    /// Abandon the active gesture, restoring the document snapshot a live
    /// resize, rotate, anchor or move preview started from. Every drag owns at
    /// most one undo step, so nothing is recorded for a cancelled gesture.
    fn cancel_drag(&mut self, cx: &mut Context<Self>) {
        let Some(drag) = self.drag.take() else { return };
        match drag.mode {
            DragMode::Move(_) => move_drag::finish(drag, &mut self.history, &mut self.selected, true),
            _ => if let Some(snapshot) = drag.snapshot {
                *self.history.document_mut() = snapshot;
            },
        }
        self.end_drag_state();
        cx.notify();
    }

    fn on_modifiers_changed(&mut self, event: &gpui::ModifiersChangedEvent, _: &mut Window, cx: &mut Context<Self>) {
        if !self.moving() { return; }
        let Some(drag) = self.drag.as_ref() else { return };
        let last = drag.last;
        let Some(origin) = self.stage_origin else { return };
        let pointer = self.screen_to_document(last, origin);
        if let Some(drag) = self.drag.as_mut() {
            move_drag::modifiers_changed(drag, &mut self.history, &mut self.selected, event, pointer, self.zoom, &mut self.alt_measures);
            cx.notify();
        }
    }

    fn on_middle_down(&mut self, event: &MouseDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        if self.moving() { return; }
        self.drag = Some(Drag {
            mode: DragMode::Pan,
            start: event.position,
            last: event.position,
            snapshot: None,
            guides: Vec::new(),
            spacings: Vec::new(),
            additive: false,
            moved: false,
        });
        cx.notify();
    }

    fn on_mouse_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        self.cancel_drag(cx);
        self.focus_handle.focus(window);
        if self.editing_name.is_some() {
            self.commit_name(cx);
        }
        self.layer_focus = false;
        self.hovered_layer = None;
        self.context_menu = None;
        let Some(origin) = self.stage_origin else { return };
        if self.pen_mode {
            self.start_pen_click(event.position, origin, cx);
            return;
        }
        // Anchor and handle grabbing while a path is selected.
        if let Some((target, bounds)) = self.pen_path(origin) {
            let node = self.history.document().nodes.iter().find(|node| node.id == target).cloned();
            if let Some(node) = node {
                let anchors = node.pen_anchors();
                for (index, anchor) in anchors.iter().enumerate() {
                    for (outgoing, handle) in [(false, anchor.in_handle), (true, anchor.out_handle)] {
                        if handle == (0.0, 0.0) { continue; }
                        let position = Self::anchor_screen(&node,
                            anchor.x + handle.0, anchor.y + handle.1, bounds, self.zoom);
                        if near(position, event.position) {
                            self.drag = Some(Drag { mode: DragMode::AnchorHandle(index, outgoing), start: event.position, last: event.position, snapshot: Some(self.history.document().clone()), guides: Vec::new(), spacings: Vec::new(), additive: false, moved: false });
                            cx.notify();
                            return;
                        }
                    }
                    let position = Self::anchor_screen(&node, anchor.x, anchor.y, bounds, self.zoom);
                    if near(position, event.position) {
                        if event.modifiers.shift {
                            if !self.selected_anchors.insert(index) { self.selected_anchors.remove(&index); }
                        } else if !self.selected_anchors.contains(&index) {
                            self.selected_anchors = HashSet::from([index]);
                        }
                        self.drag = Some(Drag { mode: DragMode::Anchor(index), start: event.position, last: event.position, snapshot: Some(self.history.document().clone()), guides: Vec::new(), spacings: Vec::new(), additive: false, moved: false });
                        cx.notify();
                        return;
                    }
                }
                // Empty press inside the focused path starts an anchor marquee.
                self.drag = Some(Drag { mode: DragMode::AnchorMarquee, start: event.position, last: event.position, snapshot: None, guides: Vec::new(), spacings: Vec::new(), additive: event.modifiers.shift, moved: false });
                cx.notify();
                return;
            }
        }
        if let Some(rotate) = self.rotation_handle_at(event.position, origin) {
            self.drag = Some(Drag {
                mode: DragMode::Rotate(rotate),
                start: event.position,
                last: event.position,
                snapshot: Some(self.history.document().clone()),
                guides: Vec::new(),
                spacings: Vec::new(),
                additive: false,
                moved: false,
            });
            cx.notify();
            return;
        }
        if let Some(handle) = self.handle_at(event.position, origin) {
            self.drag = Some(Drag {
                mode: DragMode::Resize(handle),
                start: event.position,
                last: event.position,
                snapshot: Some(self.history.document().clone()),
                guides: Vec::new(),
                spacings: Vec::new(),
                additive: false,
                moved: false,
            });
            cx.notify();
            return;
        }
        if let Some(id) = self.editing_text.clone() {
            if let Some(node) = self.history.document().nodes.iter().find(|node| node.id == id) {
                let node_bounds = self.node_bounds(node, origin);
                let inside = event.position.x >= node_bounds.origin.x
                    && event.position.y >= node_bounds.origin.y
                    && event.position.x <= node_bounds.origin.x + node_bounds.size.width
                    && event.position.y <= node_bounds.origin.y + node_bounds.size.height;
                if inside {
                    if let Some(index) = self.text_index_at(event.position, node_bounds, node, window) {
                        self.text_caret = index;
                        self.text_preferred_x = None;
                        if !event.modifiers.shift { self.text_anchor = index; }
                        self.drag = Some(Drag {
                            mode: DragMode::TextSelect,
                            start: event.position,
                            last: event.position,
                            snapshot: None,
                            guides: Vec::new(),
                            spacings: Vec::new(),
                            additive: false,
                            moved: false,
                        });
                    }
                    cx.notify();
                    return;
                }
            }
        }
        let (x, y) = self.screen_to_document(event.position, origin);
        let deep_select = event.modifiers.platform || event.modifiers.control;
        // Alt+Cmd/Ctrl cycles the stack of layers under the pointer instead of
        // always taking the topmost one.
        let hit = if deep_select && event.modifiers.alt {
            let stack = self.history.document().hit_stack(x, y);
            cycle_hit_stack(&stack, &self.selected)
        } else {
            self.history.document().hit_test(x, y).map(|node| node.id.clone())
        };
        let additive = event.modifiers.shift;
        let empty_press = hit.is_none();
        if event.click_count == 2 {
            if let Some(id) = hit.as_ref() {
                if self.history.document().nodes.iter().any(|node| &node.id == id && node.kind == "text") {
                    self.selected = vec![id.clone()];
                    self.begin_text_edit(cx);
                    return;
                }
            }
        }
        self.override_target = None;
        click_selection(&mut self.selected, hit.as_deref(), additive);
        self.drag = if empty_press {
            // An empty-space press starts a marquee; shift keeps the selection.
            Some(Drag {
                mode: DragMode::Marquee,
                start: event.position,
                last: event.position,
                snapshot: None,
                guides: Vec::new(),
                spacings: Vec::new(),
                additive,
                moved: false,
            })
        } else if additive || self.selected.is_empty() {
            None
        } else {
            let anchor = self.screen_to_document(event.position, origin);
            let mut drag = move_drag::start(&self.selected, event, anchor);
            if let DragMode::Move(state) = &mut drag.mode {
                state.activation = Some(cx.observe_window_activation(window, |view, window, cx| {
                    if !window.is_window_active() { view.cancel_move(cx); }
                }));
            }
            Some(drag)
        };
        cx.notify();
    }

    fn on_mouse_move(&mut self, event: &MouseMoveEvent, window: &mut Window, cx: &mut Context<Self>) {
        if self.drag.is_none() {
            // Hovering with Alt held measures the selection against the layer
            // under the pointer, as in the web editor.
            let hovered = if event.modifiers.alt {
                self.stage_origin.and_then(|origin| {
                    let (x, y) = self.screen_to_document(event.position, origin);
                    self.history.document().hit_test(x, y).map(|node| node.id.clone())
                })
            } else {
                None
            };
            let measures = hover_measure(self.history.document(), &self.selected, hovered.as_deref());
            if measures != self.alt_measures {
                self.alt_measures = measures;
                cx.notify();
            }
            return;
        }
        if !event.dragging() {
            if event.pressed_button.is_none() { self.cancel_drag(cx); }
            return;
        }
        if matches!(self.drag.as_ref().map(|drag| &drag.mode), Some(DragMode::TextSelect)) {
            let Some(origin) = self.stage_origin else { return };
            let Some(id) = self.editing_text.clone() else { return };
            let Some(node) = self.history.document().nodes.iter().find(|node| node.id == id) else { return };
            let node_bounds = self.node_bounds(node, origin);
            if let Some(index) = self.text_index_at(event.position, node_bounds, node, window) {
                self.text_caret = index;
                if let Some(drag) = self.drag.as_mut() {
                    drag.last = event.position;
                    drag.moved = true;
                }
                cx.notify();
            }
            return;
        }
        let pointer = self.stage_origin.map(|origin| self.screen_to_document(event.position, origin));
        if let Some(drag @ Drag { mode: DragMode::Move(_), .. }) = self.drag.as_mut() {
            let Some(pointer) = pointer else { return };
            move_drag::update(drag, &mut self.history, &mut self.selected, event, pointer, self.zoom, &mut self.alt_measures);
            cx.notify();
            return;
        }
        let Some(drag) = self.drag.as_mut() else { return };
        let delta = event.position - drag.last;
        if delta.x == px(0.0) && delta.y == px(0.0) { return; }
        drag.last = event.position;
        let dx = f32::from(delta.x) / self.zoom;
        let dy = f32::from(delta.y) / self.zoom;
        match drag.mode {
            DragMode::Marquee => {
                drag.moved = true;
                cx.notify();
            }
            DragMode::Pan => {
                self.pan = point(self.pan.x + delta.x, self.pan.y + delta.y);
                drag.moved = true;
                cx.notify();
            }
            DragMode::TextSelect | DragMode::Move(_) => {}
            DragMode::Resize(handle) => {
                // Resize from the press bounds and the total pointer delta, not
                // from the last event: an out-and-back drag then lands exactly
                // on the original box instead of accumulating float error.
                let Some((left, top, width, height)) = drag.snapshot.as_ref()
                    .and_then(|document| selection_bounds(document, &self.selected)) else { return };
                let dx = f32::from(event.position.x - drag.start.x) / self.zoom;
                let dy = f32::from(event.position.y - drag.start.y) / self.zoom;
                let (x, y, w, h) = resize_box(handle, left, top, width, height,
                    dx, dy, event.modifiers.alt, event.modifiers.shift);
                let unchanged = (x, y, w, h) == (left, top, width, height);
                if unchanged {
                    // Exact equality is the only no-op: any nonzero delta is a
                    // real (possibly sub-pixel) edit and must still commit.
                    if let Some(snapshot) = drag.snapshot.as_ref() {
                        *self.history.document_mut() = snapshot.clone();
                    }
                    drag.moved = false;
                    cx.notify();
                    return;
                }
                let ids: HashSet<String> = self.selected.iter().cloned().collect();
                if self.history.document_mut().resize_selection(&ids, x, y, w, h).is_ok() {
                    drag.moved = true;
                    cx.notify();
                }
            }
            DragMode::Anchor(index) => {
                let Some(target) = self.pen_target.clone().or_else(|| self.selected.first().cloned()) else { return };
                let Some(origin) = self.stage_origin else { return };
                let Some(node) = self.history.document().nodes.iter().find(|node| node.id == target).cloned() else { return };
                let Some(anchor) = node.pen_anchors().get(index).cloned() else { return };
                let bounds = Bounds::new(
                    point(
                        origin.origin.x + self.pan.x + px(node.x * self.zoom),
                        origin.origin.y + self.pan.y + px(node.y * self.zoom),
                    ),
                    size(px(node.width * self.zoom), px(node.height * self.zoom)),
                );
                let current = Self::anchor_screen(&node, anchor.x, anchor.y, bounds, self.zoom);
                let (mut dx, mut dy) = (f32::from(delta.x), f32::from(delta.y));
                if !event.modifiers.alt {
                    // Snap in screen space so rotation and zoom share one transform.
                    let (targets_x, targets_y) = anchor_snap_targets(
                        &node, self.history.document(), bounds, origin, self.pan, self.zoom);
                    let grid_origin_x = f32::from(origin.origin.x + self.pan.x);
                    let grid_origin_y = f32::from(origin.origin.y + self.pan.y);
                    let (snapped_x, guide_x) = snap_axis(
                        f32::from(current.x) + dx, &targets_x, self.snap_tolerance,
                        grid_origin_x, 8.0 * self.zoom);
                    let (snapped_y, guide_y) = snap_axis(
                        f32::from(current.y) + dy, &targets_y, self.snap_tolerance,
                        grid_origin_y, 8.0 * self.zoom);
                    dx = snapped_x - f32::from(current.x);
                    dy = snapped_y - f32::from(current.y);
                    let mut guides = Vec::new();
                    if let Some(line) = guide_x {
                        guides.push(SnapGuide { vertical: true, position: (line - grid_origin_x) / self.zoom });
                    }
                    if let Some(line) = guide_y {
                        guides.push(SnapGuide { vertical: false, position: (line - grid_origin_y) / self.zoom });
                    }
                    drag.guides = guides;
                }
                let (scale_x, _) = Self::pen_scale(&node);
                let anchor_dx = dx / (scale_x * self.zoom).max(0.001);
                let anchor_dy = dy / self.zoom.max(0.001);
                if self.history.document_mut().pen_move_anchor(&target, index, anchor_dx, anchor_dy).is_ok() {
                    drag.moved = true;
                    cx.notify();
                }
            }
            DragMode::AnchorHandle(index, outgoing) => {
                let Some(target) = self.pen_target.clone().or_else(|| self.selected.first().cloned()) else { return };
                let Some(origin) = self.stage_origin else { return };
                let Some(node) = self.history.document().nodes.iter().find(|node| node.id == target).cloned() else { return };
                let Some(anchor) = node.pen_anchors().get(index).cloned() else { return };
                let bounds = Bounds::new(
                    point(
                        origin.origin.x + self.pan.x + px(node.x * self.zoom),
                        origin.origin.y + self.pan.y + px(node.y * self.zoom),
                    ),
                    size(px(node.width * self.zoom), px(node.height * self.zoom)),
                );
                let (x, y) = Self::screen_to_anchor(&node, event.position, bounds, self.zoom);
                let mirror = !event.modifiers.alt;
                if self.history.document_mut().pen_set_handle(&target, index, outgoing, x - anchor.x, y - anchor.y, mirror).is_ok() {
                    drag.moved = true;
                    cx.notify();
                }
            }
            DragMode::AnchorMarquee => {
                drag.moved = true;
                cx.notify();
            }
            DragMode::Rotate(mut state) => {
                let angle = (f32::from(event.position.y) - state.center_y)
                    .atan2(f32::from(event.position.x) - state.center_x).to_degrees();
                let mut rotation = state.start_rotation + (angle - state.start_angle);
                if event.modifiers.shift { rotation = (rotation / 15.0).round() * 15.0; }
                if state.multi {
                    // Apply only the delta since the last move event; the
                    // selection centre is invariant under rotation about it.
                    let delta = rotation - state.applied;
                    let ids: HashSet<String> = self.selected.iter().cloned().collect();
                    if self.history.document_mut().rotate_selection(&ids, delta).is_ok() {
                        state.applied = rotation;
                        drag.mode = DragMode::Rotate(state);
                        drag.moved = state.applied != 0.0;
                        if !drag.moved {
                            if let Some(snapshot) = drag.snapshot.as_ref() {
                                *self.history.document_mut() = snapshot.clone();
                            }
                        }
                        cx.notify();
                    }
                } else {
                    let Some(selected) = self.selected.first().cloned() else { return };
                    if self.history.document_mut().set_rotation(&selected, rotation).is_ok() {
                        drag.moved = rotation != state.start_rotation;
                        cx.notify();
                    }
                }
            }
        }
    }

    fn on_mouse_up(&mut self, event: &gpui::MouseUpEvent, _: &mut Window, cx: &mut Context<Self>) {
        if self.moving() && event.button != MouseButton::Left { return; }
        self.end_drag_state();
        let Some(drag) = self.drag.take() else { return };
        match drag.mode {
            DragMode::Move(_) => {
                if let Some(origin) = self.stage_origin {
                    let pointer = self.screen_to_document(event.position, origin);
                    move_drag::release(drag, &mut self.history, &mut self.selected, event, pointer, self.zoom);
                } else {
                    move_drag::finish(drag, &mut self.history, &mut self.selected, true);
                }
                cx.notify();
            }
            DragMode::Marquee => {
                if drag.moved {
                    if let Some(origin) = self.stage_origin {
                        let (x0, y0) = self.screen_to_document(drag.start, origin);
                        let (x1, y1) = self.screen_to_document(drag.last, origin);
                        let ids: HashSet<String> = self.history.document()
                            .nodes_in_rect(x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1))
                            .into_iter().collect();
                        let found = self.history.document().selection_roots(&ids);
                        if drag.additive {
                            for id in found {
                                if !self.selected.contains(&id) { self.selected.push(id); }
                            }
                        } else {
                            self.selected = found.into_iter().collect();
                        }
                    }
                }
                cx.notify();
            }
            DragMode::Pan | DragMode::TextSelect | DragMode::Anchor(_) | DragMode::AnchorHandle(_, _) => {
                // Live edits already mutated the document; record one undo step.
                if drag.moved {
                    if let Some(snapshot) = drag.snapshot {
                        self.history.commit_snapshot(snapshot);
                    }
                }
                cx.notify();
            }
            DragMode::AnchorMarquee => {
                if drag.moved {
                    if let Some(origin) = self.stage_origin {
                        if let Some((target, bounds)) = self.pen_path(origin) {
                            let node = self.history.document().nodes.iter().find(|node| node.id == target).cloned();
                            if let Some(node) = node {
                                let marquee = marquee_bounds(drag.start, drag.last);
                                if !drag.additive { self.selected_anchors.clear(); }
                                for (index, anchor) in node.pen_anchors().iter().enumerate() {
                                    let position = Self::anchor_screen(&node, anchor.x, anchor.y, bounds, self.zoom);
                                    if position.x >= marquee.origin.x && position.x <= marquee.origin.x + marquee.size.width
                                        && position.y >= marquee.origin.y && position.y <= marquee.origin.y + marquee.size.height {
                                        self.selected_anchors.insert(index);
                                    }
                                }
                            }
                        }
                    }
                }
                cx.notify();
            }
            _ => {
                if drag.moved {
                    if let Some(snapshot) = drag.snapshot {
                        self.history.commit_snapshot(snapshot);
                    }
                    cx.notify();
                }
            }
        }
    }

    fn on_scroll_wheel(&mut self, event: &ScrollWheelEvent, _: &mut Window, cx: &mut Context<Self>) {
        let delta = event.delta.pixel_delta(px(32.0));
        if event.modifiers.control || event.modifiers.platform {
            self.zoom_at(event.position, (f32::from(delta.y) / 100.0).exp());
        } else {
            self.pan = point(self.pan.x + delta.x, self.pan.y + delta.y);
        }
        cx.notify();
    }

    fn on_key_down(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let modifiers = event.keystroke.modifiers;
        // A live document preview must never become another command's baseline.
        if self.moving() {
            if event.keystroke.key == "escape" { self.cancel_move(cx); }
            return;
        }
        if self.context_menu.is_some() {
            let items = context_menu_items(self.selected.len(), self.selected_instance());
            match event.keystroke.key.as_str() {
                "escape" => {
                    self.context_menu = None;
                    self.context_menu_index = 0;
                    self.focus_handle.focus(window);
                }
                "up" => {
                    if let Some(index) = menu_next_index(&items, Some(self.context_menu_index), -1) {
                        self.context_menu_index = index;
                    }
                }
                "down" => {
                    if let Some(index) = menu_next_index(&items, Some(self.context_menu_index), 1) {
                        self.context_menu_index = index;
                    }
                }
                "home" => {
                    if let Some(index) = menu_edge_index(&items, false) { self.context_menu_index = index; }
                }
                "end" => {
                    if let Some(index) = menu_edge_index(&items, true) { self.context_menu_index = index; }
                }
                "enter" | "return" => {
                    if let Some((action, true)) = items.get(self.context_menu_index) {
                        self.run_menu_action(*action, cx);
                    }
                }
                _ => {}
            }
            cx.notify();
            return;
        }
        if self.recovery.is_some() {
            match event.keystroke.key.as_str() {
                "r" => self.recover_draft(cx),
                "d" => {
                    if let Some(path) = self.recovery.take() { crate::voo::clear_draft(&path); }
                    self.status = "Discarded the autosaved draft".into();
                    cx.notify();
                }
                "escape" => self.recovery = None,
                _ => {}
            }
            return;
        }
        if self.agent_key(event, cx) { return; }
        if self.palette_open {
            match event.keystroke.key.as_str() {
                "escape" => self.palette_open = false,
                "up" => self.palette_index = self.palette_index.saturating_sub(1),
                "down" => {
                    let count = palette_shortcuts(&self.palette_query).len();
                    if self.palette_index + 1 < count { self.palette_index += 1; }
                }
                "enter" | "return" => {
                    self.run_palette_entry(self.palette_index, window, cx);
                    return;
                }
                "backspace" => {
                    self.palette_query.pop();
                    self.palette_index = 0;
                }
                key if key.chars().count() == 1 && !modifiers.control && !modifiers.platform => {
                    self.palette_query.push_str(key);
                    self.palette_index = 0;
                }
                _ => {}
            }
            self.text_caret = self.palette_query.len();
            self.text_anchor = self.text_caret;
            cx.notify();
            return;
        }
        if self.search_editing {
            match event.keystroke.key.as_str() {
                "escape" => { self.search_editing = false; self.layer_query.clear(); }
                "enter" | "return" => self.search_editing = false,
                "backspace" => { self.layer_query.pop(); }
                key if key.chars().count() == 1 && !modifiers.control && !modifiers.platform => {
                    self.layer_query.push_str(key);
                }
                _ => {}
            }
            self.text_caret = self.layer_query.len();
            self.text_anchor = self.text_caret;
            self.layer_scroll = 0.0;
            cx.notify();
            return;
        }
        if self.axis_dropdown.is_some() {
            match event.keystroke.key.as_str() {
                "escape" => self.axis_dropdown = None,
                "backspace" => { self.axis_query.pop(); }
                key if key.chars().count() == 1 && !modifiers.control && !modifiers.platform => {
                    self.axis_query.push_str(key);
                }
                _ => {}
            }
            cx.notify();
            return;
        }
        if self.save_conflict.is_some() {
            match event.keystroke.key.as_str() {
                "r" => {
                    if let Some(path) = self.save_conflict.take() { self.open_path(path, cx); }
                }
                "k" => self.keep_local(cx),
                "escape" => self.save_conflict = None,
                _ => {}
            }
            cx.notify();
            return;
        }
        if self.editing_name.is_some() {
            match event.keystroke.key.as_str() {
                "escape" => self.editing_name = None,
                "enter" | "return" => self.commit_name(cx),
                "backspace" => { self.name_draft.pop(); }
                key if key.chars().count() == 1 && !modifiers.alt
                    && !modifiers.control && !modifiers.platform => self.name_draft.push_str(key),
                _ => {}
            }
            cx.notify();
            return;
        }
        if self.editing_field.is_some() {
            // GPUI delivers printable text through EntityInputHandler after keydown.
            // Never insert a key name here or collapse the pending replacement range.
            if self.marked_range.is_some() {
                // The IME owns composing keys; a newline must not land in a
                // single-line field when Enter commits the composition.
                if matches!(event.keystroke.key.as_str(), "enter" | "return") {
                    cx.stop_propagation();
                }
                return;
            }
            let shortcut = (modifiers.control || modifiers.platform) && !modifiers.alt;
            match event.keystroke.key.as_str() {
                "escape" => self.finish_field(false, cx),
                "enter" | "return" => self.finish_field(true, cx),
                "a" if shortcut => {
                    self.text_anchor = 0;
                    self.text_caret = self.field_draft.len();
                }
                "v" if shortcut => {
                    if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) {
                        gpui::EntityInputHandler::replace_text_in_range(self, None, &text, window, cx);
                    }
                }
                key @ ("left" | "right" | "home" | "end" | "backspace" | "delete") if !shortcut => {
                    apply_edit_key(&mut self.field_draft, &mut self.text_caret,
                        &mut self.text_anchor, key, modifiers.shift);
                }
                _ => return,
            }
            cx.stop_propagation();
            cx.notify();
            return;
        }
        if self.editing_text.is_some() && (modifiers.control || modifiers.platform)
            && event.keystroke.key == "a" {
            self.text_anchor = 0;
            self.text_caret = self.text_draft.len();
            cx.notify();
            return;
        }
        if self.editing_text.is_some() && !modifiers.control && !modifiers.platform {
            let shift = modifiers.shift;
            let selection = (self.text_anchor.min(self.text_caret), self.text_anchor.max(self.text_caret));
            match event.keystroke.key.as_str() {
                "escape" => {
                    self.editing_text = None;
                    self.text_draft.clear();
                    self.text_caret = 0;
                    self.text_anchor = 0;
                    cx.notify();
                }
                "enter" | "return" => {
                    self.replace_text_range(selection, "\n");
                    self.text_preferred_x = None;
                }
                "left" | "right" | "home" | "end" => {
                    let key = event.keystroke.key.clone();
                    apply_edit_key(&mut self.text_draft, &mut self.text_caret,
                        &mut self.text_anchor, &key, shift);
                    self.text_preferred_x = None;
                }
                "up" | "down" => {
                    let up = event.keystroke.key == "up";
                    let draft = self.text_draft.clone();
                    let (family, size, fill) = self.editing_text.as_ref()
                        .and_then(|id| self.history.document().nodes.iter().find(|node| &node.id == id))
                        .map(|node| (
                            node.extra.get("fontFamily").and_then(Value::as_str)
                                .unwrap_or(".SystemUIFont").to_owned(),
                            node.extra.get("fontSize").and_then(Value::as_f64)
                                .unwrap_or(16.0) as f32 * self.zoom,
                            node.fill.clone().unwrap_or_else(|| "#191919".into()),
                        ))
                        .unwrap_or_else(|| (".SystemUIFont".into(), 16.0, "#191919".into()));
                    let caret_font = font(SharedString::from(family));
                    let caret_color = color(&fill);
                    let (index, x) = move_caret_line(&draft, self.text_caret, up, self.text_preferred_x, |prefix| {
                        if prefix.is_empty() { return 0.0; }
                        let run = TextRun {
                            len: prefix.len(),
                            font: caret_font.clone(),
                            color: caret_color.into(),
                            background_color: None,
                            underline: None,
                            strikethrough: None,
                        };
                        f32::from(window.text_system().shape_line(
                            SharedString::from(prefix.to_owned()), px(size),
                            std::slice::from_ref(&run), None).width)
                    });
                    self.text_caret = index;
                    self.text_preferred_x = Some(x);
                    if !shift { self.text_anchor = index; }
                }
                "backspace" | "delete" => {
                    let key = event.keystroke.key.clone();
                    apply_edit_key(&mut self.text_draft, &mut self.text_caret,
                        &mut self.text_anchor, &key, shift);
                    self.text_preferred_x = None;
                }
                key if key.chars().count() == 1 && !modifiers.alt => {
                    let key = key.to_owned();
                    apply_edit_key(&mut self.text_draft, &mut self.text_caret,
                        &mut self.text_anchor, &key, shift);
                    self.text_preferred_x = None;
                }
                _ => return,
            }
            if self.editing_text.is_some() { cx.notify(); }
            return;
        }
        if self.layer_focus && self.drag.is_none() {
            match event.keystroke.key.as_str() {
                "up" => { self.navigate_layers(-1, cx); return; }
                "down" => { self.navigate_layers(1, cx); return; }
                "left" => { self.toggle_layer_focus(false, cx); return; }
                "right" => { self.toggle_layer_focus(true, cx); return; }
                "escape" => { self.layer_focus = false; cx.notify(); return; }
                _ => {}
            }
        }
        if let Some(command) = command_for(event.keystroke.key.as_str(), &modifiers) {
            self.execute_command(command, cx);
            return;
        }
        match event.keystroke.key.as_str() {
            "?" if !modifiers.control && !modifiers.platform => {
                self.palette_open = true;
                self.palette_query.clear();
                self.palette_index = 0;
                self.palette_index = 0;
                cx.notify();
            }
            "delete" | "backspace" if !self.selected_anchors.is_empty() && self.path_target().is_some() => {
                let target = self.path_target().unwrap();
                let mut indices: Vec<usize> = self.selected_anchors.iter().copied().collect();
                indices.sort_unstable_by(|left, right| right.cmp(left));
                if self.history.commit(|document| {
                    for index in indices {
                        document.pen_remove_anchor(&target, index)?;
                    }
                    Ok(())
                }).is_ok() {
                    self.selected_anchors.clear();
                    cx.notify();
                }
            }
            "delete" | "backspace" => self.delete_selected(cx),
            "left" => self.nudge(-if modifiers.shift { 10.0 } else { 1.0 }, 0.0, cx),
            "right" => self.nudge(if modifiers.shift { 10.0 } else { 1.0 }, 0.0, cx),
            "up" => self.nudge(0.0, -if modifiers.shift { 10.0 } else { 1.0 }, cx),
            "down" => self.nudge(0.0, if modifiers.shift { 10.0 } else { 1.0 }, cx),
            "escape" => {
                if self.drag.is_some() {
                    self.drop_intent = None;
                    self.cancel_drag(cx);
                }
                else if self.context_menu.is_some() { self.context_menu = None; }
                else if self.pen_mode { self.pen_mode = false; self.pen_target = None; self.selected_anchors.clear(); }
                else if self.editing_text.is_some() { self.editing_text = None; self.text_draft.clear(); }
                else if self.override_target.is_some() { self.override_target = None; }
                else { self.selected.clear(); }
                cx.notify();
            }
            "enter" | "return" if self.editing_text.is_some() => self.commit_text_edit(cx),
            "enter" | "return" if self.pen_mode => {
                self.pen_target = None;
                self.selected_anchors.clear();
                cx.notify();
            }
            "enter" | "return" if self.selected.len() == 1 => self.begin_text_edit(cx),
            "c" if !modifiers.alt && !modifiers.control && !modifiers.platform => self.toggle_path_closed(cx),
            "r" if (modifiers.control || modifiers.platform) && modifiers.alt => self.reset_overrides(cx),
            "l" | "r" | "t" | "b" | "c" | "m" if modifiers.alt => {
                if let Some(edge) = align_edge(event.keystroke.key.as_str()) { self.align_selected(edge, cx); }
            }
            "h" if modifiers.alt => self.distribute_selected(true, cx),
            "v" if modifiers.alt => self.distribute_selected(false, cx),
            "u" if modifiers.alt => self.boolean_selected("union", cx),
            "s" if modifiers.alt => self.boolean_selected("subtract", cx),
            "i" if modifiers.alt => self.boolean_selected("intersect", cx),
            "x" if modifiers.alt => self.boolean_selected("exclude", cx),
            "," if modifiers.alt => self.rotate_selected(-15.0, cx),
            "." if modifiers.alt => self.rotate_selected(15.0, cx),
            "]" | "}" if modifiers.control || modifiers.platform => {
                self.reorder_selected(true, modifiers.shift, cx)
            }
            "[" | "{" if modifiers.control || modifiers.platform => {
                self.reorder_selected(false, modifiers.shift, cx)
            }

            _ => {}
        }
    }

    /// GPUI cannot decode video, so the layer shows its box, playback state
    /// and clock instead of a frame.
    fn paint_video(&self, node: &Node, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
        window.paint_quad(fill(bounds, rgba(0x1a1a1aee)));
        window.paint_quad(outline(bounds, rgb(0x666666), BorderStyle::Solid));
        let label = format!("{} {} / {}", if self.playing { "\u{25b6}" } else { "\u{258c}\u{258c}" },
            format_time(self.playhead), format_time(node.video_duration()));
        let font_size = (f32::from(bounds.size.height) * 0.08).clamp(11.0, 16.0);
        let mut selected_font = font(SharedString::from(".SystemUIFont"));
        selected_font.weight = FontWeight(500.0);
        let run = TextRun {
            len: label.len(),
            font: selected_font,
            color: rgb(0xdddddd).into(),
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let line = window.text_system().shape_line(
            SharedString::from(label), px(font_size), std::slice::from_ref(&run), None);
        let _ = line.paint(point(bounds.origin.x + px(8.0), bounds.origin.y + px(8.0)),
            px(font_size * 1.25), window, cx);
    }

    /// GPUI cannot render 3D models; the layer shows its box, format and mesh
    /// size so the data is never silently invisible.
    fn paint_model3d(&self, node: &Node, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
        window.paint_quad(fill(bounds, rgba(0x141c22ee)));
        window.paint_quad(outline(bounds, rgb(0x4f6b7a), BorderStyle::Solid));
        let (vertices, faces) = node.model3d_stats();
        let mut label = format!("\u{25c6} 3D · {}", node.model3d_format());
        if let Some(vertices) = vertices { label.push_str(&format!(" · {vertices} verts")); }
        if let Some(faces) = faces { label.push_str(&format!(" · {faces} faces")); }
        let font_size = (f32::from(bounds.size.height) * 0.08).clamp(11.0, 16.0);
        let mut selected_font = font(SharedString::from(".SystemUIFont"));
        selected_font.weight = FontWeight(500.0);
        let run = TextRun {
            len: label.len(),
            font: selected_font,
            color: rgb(0xcfe4ef).into(),
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let line = window.text_system().shape_line(
            SharedString::from(label), px(font_size), std::slice::from_ref(&run), None);
        let _ = line.paint(point(bounds.origin.x + px(8.0), bounds.origin.y + px(8.0)),
            px(font_size * 1.25), window, cx);
    }

    /// Backfill zero-sized text nodes (FIG imports) with a measured box. Runs
    /// once per opened document and is not an undoable edit.
    fn measure_text_nodes(&mut self, window: &mut Window) {
        let candidates: Vec<(String, String, f32, String, f32, bool)> = self.history.document().nodes.iter()
            .filter(|node| node.kind == "text" && (node.width <= 0.0 || node.height <= 0.0))
            .map(|node| {
                let content = apply_text_case(
                    node.extra.get("text").and_then(Value::as_str).unwrap_or(""),
                    node.extra.get("textCase").and_then(Value::as_str));
                let size = node.extra.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0) as f32;
                let family = node.extra.get("fontFamily").and_then(Value::as_str)
                    .unwrap_or(".SystemUIFont").to_owned();
                let italic = node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false);
                (node.id.clone(), content, size, family, font_weight(node), italic)
            })
            .collect();
        for (id, content, size, family, weight, italic) in candidates {
            if size <= 0.0 { continue; }
            let line_height = size * 1.25;
            let mut selected_font = font(SharedString::from(family));
            selected_font.weight = FontWeight(weight);
            if italic {
                selected_font.style = gpui::FontStyle::Italic;
            }
            let lines: Vec<&str> = content.split('\n').collect();
            let (width, height) = text_box(&lines, line_height, |line| {
                if line.is_empty() { return 0.0; }
                let run = TextRun {
                    len: line.len(),
                    font: selected_font.clone(),
                    color: gpui::black(),
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                f32::from(window.text_system().shape_line(
                    SharedString::from(line.to_owned()), px(size),
                    std::slice::from_ref(&run), None).width)
            });
            if let Some(node) = self.history.document_mut().nodes.iter_mut().find(|node| node.id == id) {
                if node.width <= 0.0 { node.width = width; }
                if node.height <= 0.0 { node.height = height; }
            }
        }
    }

    fn paint_text(&self, node: &Node, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
        let editing = self.editing_text.as_deref() == Some(node.id.as_str());
        // Borrow the stored text instead of cloning it every frame; only the
        // live draft needs an owned copy.
        let draft;
        let raw: &str = if editing {
            draft = self.text_draft.clone();
            draft.as_str()
        } else {
            node.extra.get("text").and_then(Value::as_str).unwrap_or("")
        };
        if raw.is_empty() && !editing { return; }
        let runs = node.text_runs();
        // While editing, show the raw draft so the caret and selection offsets
        // line up with the stored text; the committed preview applies textCase.
        // Inline runs also use raw offsets, so a case transform would break them.
        let cased;
        let content: &str = if editing || !runs.is_empty() {
            raw
        } else {
            match node.extra.get("textCase").and_then(|value| value.as_str()) {
                Some(case) => { cased = apply_text_case(raw, Some(case)); cased.as_str() }
                None => raw,
            }
        };
        if content.is_empty() { return; }
        let font_size = node.extra.get("fontSize").and_then(|value| value.as_f64()).unwrap_or(16.0) as f32 * self.zoom;
        if font_size <= 0.0 { return; }
        let family_key = node.extra.get("fontFamily").and_then(|value| value.as_str())
            .unwrap_or(".SystemUIFont");
        let family = family_key.to_owned();
        let mut selected_font = font(SharedString::from(family));
        selected_font.weight = FontWeight(font_weight(node));
        if node.extra.get("italic").and_then(|value| value.as_bool()) == Some(true) {
            selected_font.style = gpui::FontStyle::Italic;
        }
        let text_color: Hsla = with_opacity(color(node.fill.as_deref().unwrap_or("#191919")), node.opacity).into();
        let underline = node.extra.get("underline").and_then(|value| value.as_bool()).unwrap_or(false);
        let strikethrough = node.extra.get("strikethrough").and_then(|value| value.as_bool()).unwrap_or(false);
        // The canvas renderer resolves ratio and pixel line heights the same way;
        // GPUI centers the glyphs inside the line box with identical half-leading.
        let line_height = px(text_line_height(node) * self.zoom);
        let paragraph_spacing = node.extra.get("paragraphSpacing").and_then(|value| value.as_f64())
            .unwrap_or(0.0).max(0.0) as f32 * self.zoom;
        let box_width = node.width * self.zoom;
        let align = node.extra.get("align").and_then(|value| value.as_str()).unwrap_or("left");
        let decoration_thickness = px((font_size * 0.07).max(1.0));
        let shadow = text_shadow(node, self.zoom);
        let stroke = text_stroke(node, self.zoom);
        let selection = if editing {
            (self.text_anchor.min(self.text_caret), self.text_anchor.max(self.text_caret))
        } else {
            (0, 0)
        };
        let selection_color: Hsla = rgba(0x3366ff66).into();
        // IME composition text gets its own tint so the marked range is visible.
        let marked_color: Hsla = rgba(0xff993366).into();
        // A fixed text box wraps like the canvas renderer; point text does not.
        // While editing, keep one source line per line so caret offsets stay exact.
        let wrap_width = if editing { 0.0 } else {
            node.extra.get("boxWidth").and_then(Value::as_f64).unwrap_or(0.0) as f32 * self.zoom
        };
        // Every line keeps its byte offset in the source so inline runs and
        // the caret map back correctly even after wrapping.
        let mut line_key = std::collections::hash_map::DefaultHasher::new();
        content.hash(&mut line_key);
        wrap_width.to_bits().hash(&mut line_key);
        font_size.to_bits().hash(&mut line_key);
        node.extra.get("fontFamily").and_then(Value::as_str).unwrap_or("").hash(&mut line_key);
        for run in &runs {
            run.start.hash(&mut line_key);
            run.end.hash(&mut line_key);
            serde_json::to_string(&run.style).unwrap_or_default().hash(&mut line_key);
        }
        let line_key = std::hash::Hasher::finish(&line_key);
        let layout_started = std::time::Instant::now();
        let lines = self.line_cache.get_or_insert(line_key, || {
        let mut lines: Vec<(String, usize)> = Vec::new();
        let mut source = 0;
        for paragraph in content.split('\n') {
            let paragraph_start = source;
            source += paragraph.len() + 1;
            if wrap_width <= 0.0 {
                lines.push((paragraph.to_owned(), paragraph_start));
                continue;
            }
            let mut search = 0;
            for wrapped in wrap_text(paragraph, wrap_width, |candidate| {
                let run = TextRun {
                    len: candidate.len(),
                    font: selected_font.clone(),
                    color: text_color,
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                f32::from(window.text_system().shape_line(
                    SharedString::from(candidate.to_owned()), px(font_size),
                    std::slice::from_ref(&run), None).width)
            }) {
                let found = paragraph[search..].find(&wrapped)
                    .map(|index| search + index).unwrap_or(search);
                lines.push((wrapped.clone(), paragraph_start + found));
                search = found + wrapped.len();
            }
        }
        lines
        });
        self.text_stats.layout_ns.set(self.text_stats.layout_ns.get()
            + layout_started.elapsed().as_nanos() as u64);
        if node.extra.get("direction").and_then(Value::as_str) == Some("vertical") {
            let glyphs = vertical_glyphs(&lines, font_size,
                f32::from(line_height),
                node.extra.get("letterSpacing").and_then(Value::as_f64).unwrap_or(0.0) as f32 * self.zoom,
                f32::from(bounds.origin.x), f32::from(bounds.origin.y));
            for (character, offset, x, y, _) in glyphs {
                let text: String = character.to_string();
                // Per-run font, size and colour use the same resolver as the
                // horizontal path (emoji fallback included).
                let (glyph_font, glyph_size, glyph_color, _, _) =
                    inline_style(node, &runs, offset, font_size);
                let run = TextRun {
                    len: text.len(),
                    font: glyph_font,
                    color: glyph_color.into(),
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let line = window.text_system().shape_line(
                    SharedString::from(text), px(glyph_size), std::slice::from_ref(&run), None);
                // GPUI cannot rotate glyphs: Latin stays upright here.
                let _ = line.paint(point(px(x), px(y)), px(glyph_size * 1.25), window, cx);
            }
            return;
        }
        let mut top = 0.0;
        for (index, (line_text, line_start)) in lines.iter().enumerate() {
            let line_text = line_text.as_str();
            let line_start = *line_start;
            if index > 0 { top += paragraph_spacing; }
            let line_end = line_start + line_text.len();
            let selected = (selection.0 < selection.1 && selection.0 < line_end && selection.1 > line_start)
                .then(|| (selection.0.max(line_start) - line_start, selection.1.min(line_end) - line_start));
            let base_run = |len: usize, background: Option<Hsla>| TextRun {
                // The run length is per shaped line, in UTF-8 bytes.
                len,
                font: selected_font.clone(),
                color: text_color,
                background_color: background,
                underline: underline.then(|| gpui::UnderlineStyle {
                    thickness: decoration_thickness, color: Some(text_color), wavy: false,
                }),
                strikethrough: strikethrough.then(|| gpui::StrikethroughStyle {
                    thickness: decoration_thickness, color: Some(text_color),
                }),
            };
            let plain_run = |run_color: Hsla| TextRun {
                len: line_text.len(),
                font: selected_font.clone(),
                color: run_color,
                background_color: None,
                underline: None,
                strikethrough: None,
            };

            if runs.is_empty() {
                let plain = selected.is_none() && self.marked_range.is_none();
                let line = if plain {
                    // One undecorated run: reuse the shaped line across frames.
                    // The variant covers colour and decorations; text, size,
                    // family, weight and italic are part of shape_key.
                    let run = base_run(line_text.len(), None);
                    let shape_started = std::time::Instant::now();
                    let shaped = if self.plain_text_cache_active {
                        let variant = plain_text_variant(text_color, underline, strikethrough, window.scale_factor());
                        let key = shape_key(line_text, font_size, family_key, font_weight(node),
                            node.extra.get("italic").and_then(Value::as_bool) == Some(true), variant);
                        self.plain_shape_cache.get_or_insert(key, || window.text_system().shape_line(
                            SharedString::from(line_text.to_owned()), px(font_size),
                            std::slice::from_ref(&run), None))
                    } else {
                        self.text_stats.zoom_bypass.set(self.text_stats.zoom_bypass.get() + 1);
                        window.text_system().shape_line(
                            SharedString::from(line_text.to_owned()), px(font_size),
                            std::slice::from_ref(&run), None)
                    };
                    self.text_stats.plain_lines.set(self.text_stats.plain_lines.get() + 1);
                    self.text_stats.shape_ns.set(self.text_stats.shape_ns.get()
                        + shape_started.elapsed().as_nanos() as u64);
                    shaped
                } else {
                    let mut edges = vec![0usize, line_text.len()];
                    if let Some((start, end)) = selected {
                        for edge in [start, end] { if edge > 0 && edge < line_text.len() { edges.push(edge); } }
                    }
                    if let Some(range) = self.marked_range.as_ref() {
                        for edge in [range.start, range.end] { if edge > 0 && edge < line_text.len() { edges.push(edge); } }
                    }
                    edges.sort_unstable();
                    edges.dedup();
                    let line_runs: Vec<TextRun> = edges.windows(2).map(|pair| {
                        let source = line_start + pair[0];
                        let marked = self.marked_range.as_ref()
                            .map(|range| source >= range.start && source < range.end).unwrap_or(false);
                        let selected_here = selected
                            .map(|(start, end)| source >= start && source < end).unwrap_or(false);
                        base_run(pair[1] - pair[0],
                            if marked { Some(marked_color) } else if selected_here { Some(selection_color) } else { None })
                    }).collect();
                    window.text_system().shape_line(
                        SharedString::from(line_text.to_owned()), px(font_size), &line_runs, None)
                };
                let x = match align {
                    "center" => px((box_width - f32::from(line.width)) / 2.0),
                    "right" => px(box_width - f32::from(line.width)),
                    _ => px(0.0),
                };
                let origin = point(bounds.origin.x + x, bounds.origin.y + px(top));
                if let Some((dx, dy, shadow_color, shadow_opacity)) = shadow {
                    let run = plain_run(with_opacity(shadow_color, node.opacity * shadow_opacity).into());
                    let mut shadow_line_variant = std::collections::hash_map::DefaultHasher::new();
                    "shadow".hash(&mut shadow_line_variant);
                    run.color.h.to_bits().hash(&mut shadow_line_variant);
                    run.color.a.to_bits().hash(&mut shadow_line_variant);
                    let shadow_line_key = shape_key(line_text, font_size, ".SystemUIFont", font_weight(node), false, shadow_line_variant.finish());
                    let shadow_line = self.shape_cache.get_or_insert(shadow_line_key, || window.text_system().shape_line(
                        SharedString::from(line_text.to_owned()), px(font_size),
                        std::slice::from_ref(&run), None));
                    let _ = shadow_line.paint(
                        point(origin.x + px(dx), origin.y + px(dy)), line_height, window, cx);
                }
                if let Some((stroke_color, width)) = stroke {
                    // GPUI cannot outline glyphs, so the outline is approximated
                    // by painting the line in eight directions around it.
                    let run = plain_run(with_opacity(stroke_color, node.opacity).into());
                    let mut stroke_line_variant = std::collections::hash_map::DefaultHasher::new();
                    "stroke".hash(&mut stroke_line_variant);
                    run.color.h.to_bits().hash(&mut stroke_line_variant);
                    run.color.a.to_bits().hash(&mut stroke_line_variant);
                    let stroke_line_key = shape_key(line_text, font_size, ".SystemUIFont", font_weight(node), false, stroke_line_variant.finish());
                    let stroke_line = self.shape_cache.get_or_insert(stroke_line_key, || window.text_system().shape_line(
                        SharedString::from(line_text.to_owned()), px(font_size),
                        std::slice::from_ref(&run), None));
                    for (sx, sy) in outline_offsets(width) {
                            let _ = stroke_line.paint(
                            point(origin.x + px(sx), origin.y + px(sy)),
                            line_height, window, cx);
                    }
                }
                let paint_started = std::time::Instant::now();
                let _ = line.paint(origin, line_height, window, cx);
                self.text_stats.paint_ns.set(self.text_stats.paint_ns.get()
                    + paint_started.elapsed().as_nanos() as u64);
                if editing && caret_line(&lines, self.text_caret) == Some(index) {
                    let prefix = content.get(line_start..self.text_caret).unwrap_or("");
                    let run = TextRun {
                        len: prefix.len(),
                        font: selected_font.clone(),
                        color: text_color,
                        background_color: None,
                        underline: None,
                        strikethrough: None,
                    };
                    let prefix_key = shape_key(prefix, font_size, ".SystemUIFont", font_weight(node), false, 1);
                    let shaped_prefix = self.shape_cache.get_or_insert(prefix_key, || window.text_system().shape_line(
                        SharedString::from(prefix.to_owned()), px(font_size),
                        std::slice::from_ref(&run), None));
                    window.paint_quad(fill(
                        Bounds::new(point(origin.x + shaped_prefix.width, origin.y),
                            size(px(1.0), line_height)),
                        rgb(0xffffff)));
                }
                top += f32::from(line_height);
                continue;
            }

            // Inline runs: shape every segment at its own size, then align the
            // baselines and advance the pen by the real widths.
            let mut shaped_segments: Vec<(gpui::ShapedLine, f32)> = Vec::new();
            let mut segment_hasher = std::collections::hash_map::DefaultHasher::new();
            line_text.hash(&mut segment_hasher);
            line_start.hash(&mut segment_hasher);
            selection.hash(&mut segment_hasher);
            for run in &runs {
                run.start.hash(&mut segment_hasher);
                run.end.hash(&mut segment_hasher);
                serde_json::to_string(&run.style).unwrap_or_default().hash(&mut segment_hasher);
            }
            let segment_key = std::hash::Hasher::finish(&segment_hasher);
            for descriptor in self.segment_cache.get_or_insert(segment_key, || {
                segment_descriptors(node, &runs, &content, line_start, line_end, selection)
            }) {
                if descriptor.text.is_empty() { continue; }
                let mut segment_font = font(SharedString::from(descriptor.family.clone()));
                segment_font.weight = FontWeight(descriptor.weight);
                if descriptor.italic { segment_font.style = gpui::FontStyle::Italic; }
                let segment_size = descriptor.size * self.zoom;
                let run = TextRun {
                    len: descriptor.text.len(),
                    font: segment_font,
                    color: descriptor.color.into(),
                    background_color: descriptor.selected.then_some(selection_color),
                    underline: descriptor.underline.then(|| gpui::UnderlineStyle {
                        thickness: decoration_thickness, color: Some(descriptor.color.into()), wavy: false,
                    }),
                    strikethrough: descriptor.strikethrough.then(|| gpui::StrikethroughStyle {
                        thickness: decoration_thickness, color: Some(descriptor.color.into()),
                    }),
                };
                let mut variant = std::collections::hash_map::DefaultHasher::new();
                descriptor.selected.hash(&mut variant);
                descriptor.underline.hash(&mut variant);
                descriptor.strikethrough.hash(&mut variant);
                u32::from(descriptor.color).hash(&mut variant);
                let segment_key = shape_key(&descriptor.text, segment_size, &run.font.family,
                    descriptor.weight, descriptor.italic, std::hash::Hasher::finish(&variant));
                let shaped = self.shape_cache.get_or_insert(segment_key, || window.text_system().shape_line(
                    SharedString::from(descriptor.text.clone()), px(segment_size),
                    std::slice::from_ref(&run), None));
                shaped_segments.push((shaped, segment_size));
            }
            if shaped_segments.is_empty() {
                top += f32::from(line_height);
                continue;
            }
            let ratio = f32::from(line_height) / font_size.max(1.0);
            let tallest = shaped_segments.iter().map(|(_, size)| *size).fold(font_size, f32::max);
            let line_height_line = px(tallest * ratio);
            let total: f32 = shaped_segments.iter().map(|(line, _)| f32::from(line.width)).sum();
            let x = match align {
                "center" => px((box_width - total) / 2.0),
                "right" => px(box_width - total),
                _ => px(0.0),
            };
            let origin = point(bounds.origin.x + x, bounds.origin.y + px(top));
            if let Some((dx, dy, shadow_color, shadow_opacity)) = shadow {
                let run = plain_run(with_opacity(shadow_color, node.opacity * shadow_opacity).into());
                let mut shadow_line_variant = std::collections::hash_map::DefaultHasher::new();
                "shadow".hash(&mut shadow_line_variant);
                run.color.h.to_bits().hash(&mut shadow_line_variant);
                run.color.a.to_bits().hash(&mut shadow_line_variant);
                let shadow_line_key = shape_key(line_text, font_size, ".SystemUIFont", font_weight(node), false, shadow_line_variant.finish());
                let shadow_line = self.shape_cache.get_or_insert(shadow_line_key, || window.text_system().shape_line(
                    SharedString::from(line_text.to_owned()), px(font_size),
                    std::slice::from_ref(&run), None));
                let _ = shadow_line.paint(
                    point(origin.x + px(dx), origin.y + px(dy)), line_height_line, window, cx);
            }
            if let Some((stroke_color, width)) = stroke {
                let run = plain_run(with_opacity(stroke_color, node.opacity).into());
                let mut stroke_line_variant = std::collections::hash_map::DefaultHasher::new();
                "stroke".hash(&mut stroke_line_variant);
                run.color.h.to_bits().hash(&mut stroke_line_variant);
                run.color.a.to_bits().hash(&mut stroke_line_variant);
                let stroke_line_key = shape_key(line_text, font_size, ".SystemUIFont", font_weight(node), false, stroke_line_variant.finish());
                let stroke_line = self.shape_cache.get_or_insert(stroke_line_key, || window.text_system().shape_line(
                    SharedString::from(line_text.to_owned()), px(font_size),
                    std::slice::from_ref(&run), None));
                for (sx, sy) in outline_offsets(width) {
                    let _ = stroke_line.paint(
                        point(origin.x + px(sx), origin.y + px(sy)),
                        line_height_line, window, cx);
                }
            }
            let baselines: Vec<f32> = shaped_segments.iter().map(|(line, _)| {
                (f32::from(line_height_line) - f32::from(line.ascent) - f32::from(line.descent)) / 2.0
                    + f32::from(line.ascent)
            }).collect();
            let common = baselines.iter().cloned().fold(0.0f32, f32::max);
            let mut pen = origin.x;
            for ((line, _), baseline) in shaped_segments.iter().zip(baselines) {
                let _ = line.paint(point(pen, origin.y + px(common - baseline)), line_height_line, window, cx);
                pen += line.width;
            }
            if editing && caret_line(&lines, self.text_caret) == Some(index) {
                let prefix = content.get(line_start..self.text_caret).unwrap_or("");
                let run = TextRun {
                    len: prefix.len(),
                    font: selected_font.clone(),
                    color: text_color,
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let prefix_key = shape_key(prefix, font_size, ".SystemUIFont", font_weight(node), false, 2);
                let shaped_prefix = self.shape_cache.get_or_insert(prefix_key, || window.text_system().shape_line(
                    SharedString::from(prefix.to_owned()), px(font_size),
                    std::slice::from_ref(&run), None));
                window.paint_quad(fill(
                    Bounds::new(point(origin.x + shaped_prefix.width, origin.y),
                        size(px(1.0), line_height_line)),
                    rgb(0xffffff)));
            }
            top += f32::from(line_height_line);
        }
    }

    fn paint(&mut self, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
        if let Some(bench) = self.window_bench.as_mut() {
            bench.profile.paint_frames += 1;
        }
        let started = self.window_bench.as_ref().map(|_| std::time::Instant::now());
        self.paint_canvas(bounds, window, cx);
        if let (Some(start), Some(cost)) = (started, self.window_bench.as_mut().and_then(|b| b.costs.last_mut())) {
            cost.paint_us = start.elapsed().as_micros();
        }
    }

    fn paint_canvas(&mut self, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
        self.maybe_autosave();
        if self.needs_text_measure {
            self.measure_text_nodes(window);
            self.needs_text_measure = false;
        }
        self.stage_origin = Some(bounds);
        let zoom_changed = self.last_text_zoom != Some(self.zoom);
        self.last_text_zoom = Some(self.zoom);
        self.plain_text_cache_active = !zoom_changed;
        if !self.fitted {
            self.fit(f32::from(bounds.size.width), f32::from(bounds.size.height));
        }
        window.paint_quad(fill(bounds, rgb(STAGE)));
        let document = self.history.document();
        // Route IME and composition events into the focused edit target.
        if self.edit_target_active() {
            if let Some(entity) = self.entity.upgrade() {
                let node_bounds = self.editing_text.as_ref()
                    .and_then(|id| document.nodes.iter().find(|node| &node.id == id))
                    .map(|node| self.node_bounds(node, bounds))
                    .unwrap_or(bounds);
                window.handle_input(
                    &self.focus_handle,
                    gpui::ElementInputHandler::new(node_bounds, entity),
                    cx,
                );
            }
        }
        // Instances are painted as their resolved component layers; the real
        // document keeps the instance node so it stays one selectable unit.
        let expanded = document.has_instances().then(|| self.expanded_document(document));
        let paint_document: &Document = expanded.as_deref().unwrap_or(document);
        // One culling set feeds both the GPUI painter and the layer canvas.
        let viewport = Bounds::new(
            point(px(-f32::from(self.pan.x) / self.zoom), px(-f32::from(self.pan.y) / self.zoom)),
            size(px(f32::from(bounds.size.width) / self.zoom), px(f32::from(bounds.size.height) / self.zoom)),
        );
        let cull_start = self.window_bench.as_ref().map(|_| std::time::Instant::now());
        let skipped = cull_flags(paint_document, viewport, node_paint_margin);
        if let (Some(start), Some(cost)) = (cull_start, self.window_bench.as_mut().and_then(|b| b.costs.last_mut())) {
            cost.cull_us = start.elapsed().as_micros();
            cost.culled = skipped.iter().filter(|&&flag| flag).count();
        }
        // Paint the page under the compositing overlay too: the Core Animation
        // tree commits on its own schedule, so a GPUI frame that arrives first
        // should show the page colour instead of a dark flash while zooming.
        let page = Bounds::new(
            point(bounds.origin.x + self.pan.x, bounds.origin.y + self.pan.y),
            size(px(document.width * self.zoom), px(document.height * self.zoom)),
        );
        window.paint_quad(fill(page, color(&document.background_color)));
        // Documents with blend modes or masks need a compositing layer GPUI
        // does not expose. The layer tree paints the page, content and chrome;
        // GPUI keeps input handling and still paints text while it is edited.
        #[cfg(target_os = "macos")]
        {
            let marquee = self.drag.as_ref()
                .filter(|drag| matches!(drag.mode, DragMode::Marquee))
                .map(|drag| {
                    let marquee = marquee_bounds(drag.start, drag.last);
                    (f32::from(marquee.origin.x - bounds.origin.x),
                        f32::from(marquee.origin.y - bounds.origin.y),
                        f32::from(marquee.size.width), f32::from(marquee.size.height))
                });
            let guides: Vec<(bool, f32)> = self.drag.as_ref()
                .map(|drag| drag.guides.iter().map(|guide| (guide.vertical, guide.position)).collect())
                .unwrap_or_default();
            let env = std::env::var("VOO_NATIVE_LAYERS").ok();
            let use_layers = match env.as_deref() {
                Some("0") | Some("off") => false,
                Some(_) => true,
                None => document.nodes.iter().any(|node| node.needs_compositing()),
            };
            if use_layers {
                // The layer tree traverses by parent, so it alone needs lookup by ID.
                let culled = culled_ids(paint_document, &skipped);
                let state = crate::canvas_layers::CanvasState {
                    document,
                    content: paint_document,
                    culled: &culled,
                    assets: &self.assets,
                    zoom: self.zoom,
                    pan: (f32::from(self.pan.x), f32::from(self.pan.y)),
                    selection: &self.selected,
                    editing_text: self.editing_text.as_deref(),
                    text_selection: self.editing_text.is_some().then(|| (
                        self.text_anchor.min(self.text_caret),
                        self.text_anchor.max(self.text_caret),
                    )),
                    text_marked: self.marked_range.clone(),
                    marquee,
                    guides: &guides,
                    scale_factor: window.scale_factor(),
                };
                if self.layer_canvas.paint(window, bounds, &state) {
                    if let Some(id) = self.editing_text.clone() {
                        if let Some(node) = document.nodes.iter().find(|node| node.id == id) {
                            let node_bounds = self.node_bounds(node, bounds);
                            self.paint_text(node, node_bounds, window, cx);
                        }
                    }
                    return;
                }
            }
            self.layer_canvas.detach();
        }
        let raster = std::env::var("VOO_NATIVE_RASTER").ok();
        let use_raster = match raster.as_deref() {
            Some("0") | Some("off") => false,
            Some(_) => true,
            None => document.nodes.iter().any(|node| node.needs_compositing()),
        };
        let rastered = use_raster && self.raster_preview(document, bounds, window, cx);
        if !rastered {
        self.ellipses.begin_frame(page.origin, self.zoom,
            self.window_bench.as_mut().and_then(|bench| bench.costs.last_mut()));
        let clip_generation = clip_generation(paint_document, bounds, self.pan, self.zoom);
        for (node, skip) in paint_document.nodes.iter().zip(skipped) {
            if skip || document.is_mask_related(node) { continue; }
            let rotation = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32;
            if node.kind == "group" && !node.is_frame { continue; }
            let node_bounds = self.node_bounds(node, bounds);
            if node_bounds.size.width <= px(0.0) || node_bounds.size.height <= px(0.0) { continue; }
            let loop_started = self.window_bench.is_some().then(std::time::Instant::now);
            let clip = clip_bounds(node, paint_document, bounds, self, clip_generation);
            let paint_started = self.window_bench.is_some().then(std::time::Instant::now);
            match node.kind.as_str() {
                "text" => {
                    let paint = |window: &mut Window, cx: &mut App| self.paint_text(node, node_bounds, window, cx);
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), |window| paint(window, cx)); }
                    else { paint(window, cx); }
                }
                "image" => {
                    let asset_id = node.extra.get("imageId").and_then(|value| value.as_str());
                    let Some(image) = asset_id.and_then(|id| self.images.get(id)).cloned() else { continue };
                    let image = match asset_id {
                        Some(id) => styled_image(&self.image_cache, id, &image, node.image_crop(), node.opacity)
                            .unwrap_or(image),
                        None => image,
                    };
                    let radius = f32::from(node_corner_radii(node, self.zoom).top_left);
                    let paint = |window: &mut Window| {
                        paint_rounded_image(window, node_bounds, &image, radius);
                        paint_shape_stroke(window, node, node_bounds, self.zoom);
                    };
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), paint); }
                    else { paint(window); }
                }
                "ellipse" => {
                    let cost = self.window_bench.as_mut().and_then(|bench| bench.costs.last_mut());
                    let paint = |window: &mut Window| paint_ellipse(&mut self.ellipses, cost, window, node_bounds,
                        with_opacity(color(node.fill.as_deref().unwrap_or("#808080")), node.opacity), rotation,
                        path_stroke(node, self.zoom).map(|(stroke, width)| (with_opacity(stroke, node.opacity), width)));
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), paint); }
                    else { paint(window); }
                }
                "path" => {
                    let paint = |window: &mut Window| {
                        if node.extra.contains_key("svgPath") {
                            paint_svg_path(window, node, node_bounds, self.zoom, rotation);
                        } else {
                            paint_pen_path(window, node, node_bounds, self.zoom, node.opacity, rotation);
                        }
                    };
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), paint); }
                    else { paint(window); }
                }
                "video" => {
                    let paint = |window: &mut Window, cx: &mut App| self.paint_video(node, node_bounds, window, cx);
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), |window| paint(window, cx)); }
                    else { paint(window, cx); }
                }
                "model3d" => {
                    let paint = |window: &mut Window, cx: &mut App| self.paint_model3d(node, node_bounds, window, cx);
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), |window| paint(window, cx)); }
                    else { paint(window, cx); }
                }
                "adjustment" | "boolean" => {}
                _ => {
                    let paint = |window: &mut Window| {
                        paint_node_quad(window, node, node_bounds, self.zoom, rotation);
                    };
                    if let Some(clip) = clip { window.with_content_mask(Some(ContentMask { bounds: clip }), paint); }
                    else { paint(window); }
                }
            }
            if let (Some(started), Some(bench)) = (paint_started, self.window_bench.as_mut()) {
                let elapsed = started.elapsed().as_nanos() as u64;
                bench.profile.record(node.kind.as_str(), elapsed);
                if let Some(cost) = bench.costs.last_mut() {
                    match node.kind.as_str() {
                        "text" => cost.text_ns += elapsed,
                        "path" => cost.path_ns += elapsed,
                        "ellipse" => {
                            cost.ellipse_ns += elapsed;
                            cost.ellipses += 1;
                        }
                        _ => cost.quad_ns += elapsed,
                    }
                }
            }
            if let (Some(started), Some(bench)) = (loop_started, self.window_bench.as_mut()) {
                bench.profile.loop_ns += started.elapsed().as_nanos() as u64;
            }
        }
        }
        if let Some(bench) = self.window_bench.as_mut() {
            if let Some(cost) = bench.costs.last_mut() {
                cost.text_lines = self.text_stats.plain_lines.get();
                cost.zoom_bypass = self.text_stats.zoom_bypass.get();
                cost.wrap_hits = self.line_cache.hits.get();
                cost.wrap_misses = self.line_cache.misses.get();
                cost.plain_hits = self.plain_shape_cache.hits.get();
                cost.plain_misses = self.plain_shape_cache.misses.get();
                cost.shape_clears = self.plain_shape_cache.clears.get() + self.shape_cache.clears.get();
                cost.layout_ns = self.text_stats.layout_ns.get();
                cost.text_shape_ns = self.text_stats.shape_ns.get();
                cost.text_paint_ns = self.text_stats.paint_ns.get();
            }
        }

        for id in &self.selected {
            if let Some(selected) = document.nodes.iter().find(|node| &node.id == id) {
                window.paint_quad(outline(self.node_bounds(selected, bounds), rgb(MINT), BorderStyle::Solid));
            }
        }
        if let Some((x, y, width, height)) = self.selection_bounds() {
            let selection = Bounds::new(
                point(
                    bounds.origin.x + self.pan.x + px(x * self.zoom),
                    bounds.origin.y + self.pan.y + px(y * self.zoom),
                ),
                size(px(width * self.zoom), px(height * self.zoom)),
            );
            for (fx, fy) in [(0.0, 0.0), (0.5, 0.0), (1.0, 0.0), (0.0, 0.5),
                (1.0, 0.5), (0.0, 1.0), (0.5, 1.0), (1.0, 1.0)] {
                let handle = Bounds::new(
                    point(selection.origin.x + px(f32::from(selection.size.width) * fx) - px(3.0),
                        selection.origin.y + px(f32::from(selection.size.height) * fy) - px(3.0)),
                    size(px(6.0), px(6.0)),
                );
                window.paint_quad(fill(handle, rgb(MINT)));
            }
            if self.selected.len() == 1 {
                let top_center = point(
                    selection.origin.x + selection.size.width / 2.0,
                    selection.origin.y,
                );
                window.paint_quad(fill(
                    Bounds::new(point(top_center.x, top_center.y - px(20.0)), size(px(1.0), px(20.0))),
                    rgb(MINT),
                ));
                window.paint_quad(fill(
                    Bounds::new(point(top_center.x - px(4.0), top_center.y - px(24.0)), size(px(8.0), px(8.0))),
                    rgb(MINT),
                ));
            }
        }
        if let Some((target, path_bounds)) = self.pen_path(bounds) {
            if let Some(node) = document.nodes.iter().find(|node| node.id == target) {
                for (index, anchor) in node.pen_anchors().iter().enumerate() {
                    let position = Self::anchor_screen(node, anchor.x, anchor.y, path_bounds, self.zoom);
                    for handle in [anchor.in_handle, anchor.out_handle] {
                        if handle == (0.0, 0.0) { continue; }
                        let end = Self::anchor_screen(node, anchor.x + handle.0, anchor.y + handle.1, path_bounds, self.zoom);
                        window.paint_quad(fill(
                            Bounds::new(point(position.x.min(end.x), position.y.min(end.y)),
                                size(px((f32::from(position.x - end.x)).abs().max(1.0)),
                                    px((f32::from(position.y - end.y)).abs().max(1.0)))),
                            rgb(0x66ccff)));
                        window.paint_quad(fill(
                            Bounds::new(point(end.x - px(3.0), end.y - px(3.0)), size(px(6.0), px(6.0))),
                            rgb(0x66ccff)));
                    }
                    let active = self.selected_anchors.contains(&index);
                    window.paint_quad(fill(
                        Bounds::new(point(position.x - px(4.0), position.y - px(4.0)), size(px(8.0), px(8.0))),
                        rgb(if active { MINT } else { 0xffffff })));
                }
            }
        }
        if let Some(drag) = self.drag.as_ref() {
            if matches!(drag.mode, DragMode::AnchorMarquee) {
                let marquee = marquee_bounds(drag.start, drag.last);
                window.paint_quad(fill(marquee, rgba((MINT << 8) | 0x24)));
                window.paint_quad(outline(marquee, rgb(MINT), BorderStyle::Solid));
            }
        }
        if let Some(drag) = self.drag.as_ref() {
            if matches!(drag.mode, DragMode::Marquee) {
                let marquee = marquee_bounds(drag.start, drag.last);
                window.paint_quad(fill(marquee, rgba((MINT << 8) | 0x24)));
                window.paint_quad(outline(marquee, rgb(MINT), BorderStyle::Solid));
            }
            for guide in &drag.guides {
                let bounds = if guide.vertical {
                    let x = bounds.origin.x + self.pan.x + px(guide.position * self.zoom);
                    Bounds::new(point(x, bounds.origin.y), size(px(1.0), bounds.size.height))
                } else {
                    let y = bounds.origin.y + self.pan.y + px(guide.position * self.zoom);
                    Bounds::new(point(bounds.origin.x, y), size(bounds.size.width, px(1.0)))
                };
                window.paint_quad(fill(bounds, rgb(0xff5c8a)));
            }
            let center = self.selection_bounds().map(|(x, y, width, height)| (
                x + width / 2.0, y + height / 2.0)).unwrap_or((0.0, 0.0));
            for spacing in &drag.spacings {
                let bar = if spacing.horizontal {
                    Bounds::new(
                        point(bounds.origin.x + self.pan.x + px(spacing.start * self.zoom),
                            bounds.origin.y + self.pan.y + px(center.1 * self.zoom)),
                        size(px((spacing.end - spacing.start) * self.zoom), px(1.0)))
                } else {
                    Bounds::new(
                        point(bounds.origin.x + self.pan.x + px(center.0 * self.zoom),
                            bounds.origin.y + self.pan.y + px(spacing.start * self.zoom)),
                        size(px(1.0), px((spacing.end - spacing.start) * self.zoom)))
                };
                window.paint_quad(fill(bar, rgb(0xff5c8a)));
                let label = format!("{:.0}", spacing.gap);
                let run = TextRun {
                    len: label.len(),
                    font: font(SharedString::from(".SystemUIFont")),
                    color: rgb(0xff8cb0).into(),
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let shaped = window.text_system().shape_line(
                    SharedString::from(label), px(11.0), std::slice::from_ref(&run), None);
                let _ = shaped.paint(
                    point(bar.origin.x, bar.origin.y - px(13.0)), px(13.0), window, cx);
            }
            for measure in &self.alt_measures {
                let bar = if measure.horizontal {
                    Bounds::new(
                        point(bounds.origin.x + self.pan.x + px(measure.from * self.zoom),
                            bounds.origin.y + self.pan.y + px(measure.cross * self.zoom)),
                        size(px((measure.to - measure.from) * self.zoom), px(1.0)))
                } else {
                    Bounds::new(
                        point(bounds.origin.x + self.pan.x + px(measure.cross * self.zoom),
                            bounds.origin.y + self.pan.y + px(measure.from * self.zoom)),
                        size(px(1.0), px((measure.to - measure.from) * self.zoom)))
                };
                window.paint_quad(fill(bar, rgb(0xff5c8a)));
                let label = format!("{:.0}", measure.gap);
                let run = TextRun {
                    len: label.len(),
                    font: font(SharedString::from(".SystemUIFont")),
                    color: rgb(0xff8cb0).into(),
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let shaped = window.text_system().shape_line(
                    SharedString::from(label), px(11.0), std::slice::from_ref(&run), None);
                let label_at = if measure.horizontal {
                    point(bar.origin.x + bar.size.width / 2.0, bar.origin.y - px(13.0))
                } else {
                    point(bar.origin.x + px(4.0), bar.origin.y + bar.size.height / 2.0)
                };
                let _ = shaped.paint(label_at, px(13.0), window, cx);
            }
        }
    }
}

fn offset_from_utf16(text: &str, offset_utf16: usize) -> usize {
    let mut utf16 = 0;
    let mut utf8 = 0;
    for character in text.chars() {
        if utf16 >= offset_utf16 { break; }
        utf16 += character.len_utf16();
        utf8 += character.len_utf8();
    }
    utf8
}

fn offset_to_utf16(text: &str, offset: usize) -> usize {
    let mut utf16 = 0;
    let mut utf8 = 0;
    for character in text.chars() {
        if utf8 >= offset { break; }
        utf8 += character.len_utf8();
        utf16 += character.len_utf16();
    }
    utf16
}

impl gpui::EntityInputHandler for EditorView {
    fn text_for_range(&mut self, range_utf16: std::ops::Range<usize>, actual_range: &mut Option<std::ops::Range<usize>>, _window: &mut Window, _cx: &mut Context<Self>) -> Option<String> {
        let buffer = self.edit_target_buffer()?.clone();
        let start = offset_from_utf16(&buffer, range_utf16.start);
        let end = offset_from_utf16(&buffer, range_utf16.end);
        actual_range.replace(offset_to_utf16(&buffer, start)..offset_to_utf16(&buffer, end));
        buffer.get(start..end).map(str::to_owned)
    }

    fn selected_text_range(&mut self, _ignore_disabled_input: bool, _window: &mut Window, _cx: &mut Context<Self>) -> Option<gpui::UTF16Selection> {
        let buffer = self.edit_target_buffer()?.clone();
        let (start, end) = self.edit_caret_range(&buffer);
        Some(gpui::UTF16Selection {
            range: offset_to_utf16(&buffer, start)..offset_to_utf16(&buffer, end),
            reversed: self.text_caret < self.text_anchor,
        })
    }

    fn marked_text_range(&self, _window: &mut Window, _cx: &mut Context<Self>) -> Option<std::ops::Range<usize>> {
        let buffer = self.edit_target_buffer()?;
        self.marked_range.as_ref().map(|range| {
            offset_to_utf16(buffer, range.start)..offset_to_utf16(buffer, range.end)
        })
    }

    fn unmark_text(&mut self, _window: &mut Window, _cx: &mut Context<Self>) {
        self.marked_range = None;
    }

    fn replace_text_in_range(&mut self, range_utf16: Option<std::ops::Range<usize>>, new_text: &str, _window: &mut Window, cx: &mut Context<Self>) {
        let Some(buffer) = self.edit_target_buffer().cloned() else { return };
        let range = range_utf16.map(|range| {
            offset_from_utf16(&buffer, range.start)..offset_from_utf16(&buffer, range.end)
        }).or_else(|| self.marked_range.clone())
            .unwrap_or_else(|| { let (start, end) = self.edit_caret_range(&buffer); start..end });
        let end = range.end.min(buffer.len());
        let start = range.start.min(end);
        if let Some(target) = self.edit_target_buffer_mut() {
            target.replace_range(start..end, new_text);
        }
        self.text_caret = start + new_text.len();
        self.text_anchor = self.text_caret;
        self.marked_range = None;
        cx.notify();
    }

    fn replace_and_mark_text_in_range(&mut self, range_utf16: Option<std::ops::Range<usize>>, new_text: &str, new_selected_range_utf16: Option<std::ops::Range<usize>>, window: &mut Window, cx: &mut Context<Self>) {
        let Some(buffer) = self.edit_target_buffer().cloned() else { return };
        let start_of_composition = range_utf16.clone()
            .map(|range| offset_from_utf16(&buffer, range.start))
            .or_else(|| self.marked_range.as_ref().map(|range| range.start))
            .unwrap_or_else(|| self.edit_caret_range(&buffer).0);
        self.replace_text_in_range(range_utf16, new_text, window, cx);
        if !new_text.is_empty() {
            self.marked_range = Some(start_of_composition..start_of_composition + new_text.len());
        }
        if let Some(selected) = new_selected_range_utf16 {
            // The selected range is relative to the preedit, not the document.
            let start = offset_from_utf16(new_text, selected.start);
            let end = offset_from_utf16(new_text, selected.end);
            let base = start_of_composition;
            self.text_anchor = base + start;
            self.text_caret = base + end;
        }
        cx.notify();
    }

    fn bounds_for_range(&mut self, _range_utf16: std::ops::Range<usize>, _element_bounds: Bounds<Pixels>, _window: &mut Window, _cx: &mut Context<Self>) -> Option<Bounds<Pixels>> {
        None
    }

    fn character_index_for_point(&mut self, position: Point<Pixels>, window: &mut Window, _cx: &mut Context<Self>) -> Option<usize> {
        let origin = self.stage_origin?;
        let id = self.editing_text.clone()?;
        let node = self.history.document().nodes.iter().find(|node| node.id == id)?;
        let bounds = self.node_bounds(node, origin);
        let index = self.text_index_at(position, bounds, node, window)?;
        Some(offset_to_utf16(&self.text_draft, index))
    }
}

impl Render for EditorView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.close_hook {
            self.close_hook = true;
            let entity = self.entity.clone();
            window.on_window_should_close(cx, move |_, cx| {
                if let Some(view) = entity.upgrade() {
                    view.update(cx, |view, cx| {
                        // A live gesture is only a preview: drop it first, then
                        // flush the committed document.
                        if view.drag.is_some() {
                            view.cancel_drag(cx);
                        }
                        view.autosave_project_file(true);
                    });
                }
                true
            });
        }
        if !self.focus_handle.is_focused(window) {
            self.focus_handle.focus(window);
        }
        if self.window_bench.is_some() {
            self.advance_window_bench(window, cx);
        }
        let agent_panel = self.agent_panel(cx);
        let selected = self.selected.clone();
        let editing_field = self.editing_field.as_ref().map(|edit| edit.field);
        let mut field_draft = self.field_draft.clone();
        let mut field_marked = self.marked_range.clone();
        if editing_field.is_some() && field_marked.is_none() {
            let (start, end) = self.edit_caret_range(&field_draft);
            if start == end { field_draft.insert(start, '▎'); }
            else { field_marked = Some(start..end); }
        }
        let mut axis_rows: Vec<Div> = Vec::new();
        let override_inspector = self.override_target.as_ref().and_then(|(instance, layer)| {
            let node = self.history.document().instance_layer(instance, layer)?;
            Some(vec![
                (None, "Layer".into(), layer.clone()),
                (Some(Field::OverrideText), "Text".into(),
                    node.extra.get("text").and_then(Value::as_str).unwrap_or("").to_owned()),
                (Some(Field::OverrideFill), "Fill".into(), node.fill.clone().unwrap_or_default()),
                (Some(Field::OverrideVisible), "Visible".into(),
                    if node.visible { "1" } else { "0" }.to_owned()),
            ])
        });
        let inspector: Vec<(Option<Field>, String, String)> = if let Some(rows) = override_inspector {
            rows
        } else if selected.len() > 1 {
            vec![(None, String::new(), format!("{} layers selected", selected.len()))]
        } else if let Some(node) = selected.first().and_then(|id| {
            self.history.document().nodes.iter().find(|node| &node.id == id)
        }) {
            {
                let mut rows = vec![
                    (Some(Field::X), "X".into(), format!("{:.0}", node.x)),
                    (Some(Field::Y), "Y".into(), format!("{:.0}", node.y)),
                    (Some(Field::W), "W".into(), format!("{:.0}", node.width)),
                    (Some(Field::H), "H".into(), format!("{:.0}", node.height)),
                    (Some(Field::Rotation), "Rotation".into(),
                        format!("{:.1}", node.extra.get("rotation").and_then(|value| value.as_f64()).unwrap_or(0.0))),
                    (Some(Field::Opacity), "Opacity".into(), format!("{:.2}", node.opacity)),
                    (Some(Field::Fill), "Fill".into(), node.fill.clone().unwrap_or_default()),
                    (Some(Field::Blend), "Blend".into(), node.blend_mode().to_owned()),
                    (None, "Mask".into(), node.mask_id().unwrap_or("\u{2014}").to_owned()),
                    (None, "Clip".into(), node.clip_to().unwrap_or("\u{2014}").to_owned()),
                ];
                if node.kind == "model3d" {
                    let (vertices, faces) = node.model3d_stats();
                    rows.push((None, "Format".into(), node.model3d_format().to_owned()));
                    if let Some(vertices) = vertices { rows.push((None, "Vertices".into(), vertices.to_string())); }
                    if let Some(faces) = faces { rows.push((None, "Faces".into(), faces.to_string())); }
                }
                if node.kind == "video" {
                    rows.push((None, "Time".into(),
                        format!("{} / {}", format_time(self.playhead), format_time(node.video_duration()))));
                }
                if node.kind == "canvasInstance" {
                    let source = node.extra.get("sourceCanvasId").and_then(Value::as_str).unwrap_or("");
                    let variant = self.history.document().variant_name(source)
                        .unwrap_or("default").to_owned();
                    rows.push((Some(Field::Source), "Source".into(), source.to_owned()));
                    rows.push((Some(Field::Variant), "Variant".into(), variant));
                    let properties = self.history.document().instance_variant_properties(&node.id);
                    // Own axes get real controls; nested ones stay read-only.
                    let own_axes = self.history.document().variant_axes(source);
                    for (axis, values) in &own_axes {
                        let current = properties.iter().find(|(key, _)| key == axis)
                            .map(|(_, value)| value.clone())
                            .unwrap_or_else(|| values.first().cloned().unwrap_or_default());
                        let boolean = Document::axis_control(values) == "boolean";
                        let axis_key = axis.clone();
                        let values_owned = values.clone();
                        let current_owned = current.clone();
                        let entry = div().px(px(10.0)).py(px(2.0)).flex().justify_between()
                            .text_xs().cursor_pointer().text_color(rgb(0xc8c8c8))
                            .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                                if boolean {
                                    if let Some(next) = toggled_boolean(&values_owned, &current_owned) {
                                        view.apply_axis(&axis_key, &next, cx);
                                    }
                                } else if view.axis_dropdown.as_deref() == Some(axis_key.as_str()) {
                                    view.axis_dropdown = None;
                                } else {
                                    view.axis_dropdown = Some(axis_key.clone());
                                    view.axis_query.clear();
                                }
                                cx.notify();
                            }))
                            .child(format!("{} {axis}",
                                if boolean { if boolean_value(&current) { "\u{2611}" } else { "\u{2610}" } } else { "\u{25b8}" }))
                            .child(div().text_color(rgb(MINT)).child(current));
                        axis_rows.push(entry);
                        if !boolean && self.axis_dropdown.as_deref() == Some(axis.as_str()) {
                            axis_rows.push(div().px(px(10.0)).py(px(1.0)).text_xs().text_color(rgb(0x989898))
                                .child(format!("filter {}{}", self.axis_query, "\u{2502}")));
                            for value in filter_axis_values(values, &self.axis_query) {
                                let value_key = value.clone();
                                let axis_key = axis.clone();
                                axis_rows.push(div().pl(px(20.0)).pr(px(10.0)).py(px(1.0)).text_xs()
                                    .cursor_pointer().text_color(rgb(0xd8d8d8))
                                    .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                                        view.apply_axis(&axis_key, &value_key, cx);
                                        view.axis_dropdown = None;
                                        cx.notify();
                                    }))
                                    .child(value));
                            }
                        }
                    }
                    for (axis, values) in self.history.document().nested_variant_axes(source) {
                        if own_axes.iter().any(|(key, _)| key == &axis) { continue; }
                        axis_rows.push(div().px(px(10.0)).py(px(2.0)).flex().justify_between()
                            .text_xs().text_color(rgb(0x777777))
                            .child(format!("{axis} · nested"))
                            .child(values.join(" / ")));
                    }
                }
                if node.kind == "text" {
                    rows.push((Some(Field::FontSize), "Font".into(),
                        format!("{:.0}", node.extra.get("fontSize").and_then(|value| value.as_f64()).unwrap_or(16.0))));
                    rows.push((Some(Field::FontWeight), "Weight".into(),
                        node.extra.get("fontWeight").map(|value| match value {
                            Value::String(text) => text.clone(),
                            other => other.to_string(),
                        }).unwrap_or_else(|| "normal".into())));
                    rows.push((Some(Field::Align), "Align".into(),
                        node.extra.get("align").and_then(|value| value.as_str()).unwrap_or("left").to_owned()));
                    rows.push((Some(Field::Italic), "Italic".into(),
                        if node.extra.get("italic").and_then(|value| value.as_bool()).unwrap_or(false) { "1" } else { "0" }.into()));
                }
                rows
            }
        } else {
            vec![(None, String::new(), "No selection".into())]
        };
        let active_page = self.history.document().active_page_id();
        let pages: Vec<(String, String, bool)> = self.history.document().pages().into_iter()
            .map(|(id, name)| {
                let active = active_page.as_deref() == Some(id.as_str());
                (id, name, active)
            }).collect();
        let page_strip = (pages.len() > 1).then(|| {
            div()
                .h(px(28.0))
                .w_full()
                .flex()
                .items_center()
                .gap(px(4.0))
                .px(px(8.0))
                .bg(rgb(0x1d1f21))
                .text_xs()
                .children(pages.into_iter().map(|(id, name, active)| {
                    let target = id.clone();
                    div()
                        .px(px(8.0))
                        .py(px(2.0))
                        .cursor_pointer()
                        .bg(rgb(if active { SELECTED_ROW } else { 0x242628 }))
                        .text_color(rgb(if active { MINT } else { 0xb0b0b0 }))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                            let id = target.clone();
                            if view.history.commit(|document| {
                                if document.activate_page(&id) { Ok(()) }
                                else { Err(format!("unknown page {id}")) }
                            }).is_ok() {
                                view.selected.clear();
                                view.fitted = false;
                                cx.notify();
                            }
                        }))
                        .child(name)
                }))
        });
        let recent_rows: Vec<_> = self.recents.paths().iter().map(|path| {
            let target = path.clone();
            let label = path.file_name().map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.display().to_string());
            div()
                .px(px(10.0))
                .py(px(2.0))
                .cursor_pointer()
                .overflow_hidden()
                .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                    view.open_path(target.clone(), cx);
                }))
                .child(label)
        }).collect::<Vec<_>>();

        let editing_name = self.editing_name.clone();
        let name_draft = self.name_draft.clone();
        let row_height = 30.0;
        let tree_rows = self.tree_rows();
        let total_rows = tree_rows.len();
        let (window_start, window_end, top_spacer, bottom_spacer) = visible_row_window(
            total_rows, self.layer_scroll, row_height, MAX_VISIBLE_ROWS);
        let palette_rows: Vec<Div> = if self.palette_open {
            let mut rows = vec![
                div().px(px(10.0)).py(px(6.0)).text_xs().text_color(rgb(0x989898))
                    .child(format!("SHORTCUTS  {}{}", self.palette_query, "▎")),
            ];
            let mut shortcut_index = 0;
            for entry in palette_entries(&self.palette_query) {
                if shortcut_index >= 24 { break; }
                match entry {
                    PaletteEntry::Header(group) => rows.push(
                        div().px(px(10.0)).pt(px(6.0)).pb(px(2.0)).text_xs()
                            .text_color(rgb(0x7a7a7a)).child(group),
                    ),
                    PaletteEntry::Shortcut(shortcut) => {
                        let index = shortcut_index;
                        shortcut_index += 1;
                        let command = shortcut_command(shortcut);
                        let highlighted = index == self.palette_index;
                        let row = div().px(px(10.0)).py(px(2.0)).flex().items_center()
                            .justify_between().text_xs()
                            .when(highlighted, |this| this.bg(rgb(SELECTED_ROW)))
                            .child(div().text_color(rgb(if command.is_some() { 0xc8c8c8 } else { 0x6a6a6a }))
                                .child(format!("{} · {}", shortcut.label_en, shortcut.label_zh)))
                            .child(div().text_color(rgb(if command.is_some() { MINT } else { 0x5a5a5a }))
                                .child(shortcut.keys));
                        rows.push(if command.is_some() {
                            row.cursor_pointer().on_mouse_down(MouseButton::Left,
                                cx.listener(move |view, _, window, cx| view.run_palette_entry(index, window, cx)))
                        } else {
                            row
                        });
                    }
                }
            }
            rows
        } else {
            Vec::new()
        };
        let mut rows = Vec::new();
        for (row_index, tree_row) in tree_rows.iter().enumerate() {
            // Only the visible window is turned into elements.
            if row_index < window_start || row_index >= window_end {
                continue;
            }
            let depth = tree_row.depth;
            let has_children = tree_row.has_children;
            let expanded = tree_row.expanded;
            let toggle_group = tree_row.id.clone();
            let Some(node) = self.history.document().nodes.iter().find(|node| node.id == tree_row.id) else {
                continue;
            };

            let id = node.id.clone();
            let select_id = id.clone();
            let toggle_id = id.clone();
            let drop_id = id.clone();
            let drag_id = id.clone();
            let menu_row_id = id.clone();
            let hover_id = id.clone();
            let move_id = id.clone();
            let (intent, intent_allowed) = match self.drop_intent.as_ref().filter(|(target, _, _)| target == &id) {
                Some((_, position, allowed)) => (Some(*position), *allowed),
                None => (None, true),
            };
            let up_id = id.clone();
            let down_id = id.clone();
            let lock_id = id.clone();
            let visible = node.visible;
            let locked = node.locked();
            let active = selected.contains(&id);
            let row_state = row_state(
                active,
                self.hovered_layer.as_deref() == Some(id.as_str()),
                intent,
                editing_name.as_deref() == Some(id.as_str()),
                self.layer_focus,
            );
            let label = if editing_name.as_deref() == Some(id.as_str()) {
                format!("{}▎", name_draft)
            } else {
                layer_label(node)
            };
            rows.push(
            div()
                .h(px(30.0))
                .flex()
                .items_center()
                .text_sm()
                .bg(rgb(match row_state {
                    RowState::Renaming => SELECTED_ROW,
                    RowState::Focused => 0x2d3b33,
                    RowState::Selected => SELECTED_ROW,
                    RowState::Hover => 0x25282b,
                    RowState::DropInto if intent_allowed => 0x324a3f,
                    RowState::DropInto => 0x4a2f2f,
                    _ => TOOLBAR,
                }))
                .when(matches!(row_state, RowState::DropBefore), |this| this.border_t_1()
                    .border_color(rgb(if intent_allowed { MINT } else { 0xff5c5c })))
                .when(matches!(row_state, RowState::DropAfter), |this| this.border_b_1()
                    .border_color(rgb(if intent_allowed { MINT } else { 0xff5c5c })))
                .child(
                    div()
                        .flex_1()
                        .min_w(px(0.0))
                        .overflow_hidden()
                        .pl(px(4.0 + depth as f32 * 12.0))
                        .pr(px(8.0))
                        .on_mouse_down(MouseButton::Right, cx.listener(move |view, _, window, cx| {
                            if view.editing_name.is_some() { return; }
                            view.selected = vec![menu_row_id.clone()];
                            view.context_menu_at_selection(window, cx);
                        }))
                        .text_color(rgb(if active { MINT } else { 0xc8c8c8 }))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, event: &MouseDownEvent, _, cx| {
                            // Clicking another row commits the rename first.
                            if view.editing_name.as_deref().map(|editing| editing != select_id).unwrap_or(false) {
                                view.commit_name(cx);
                            }
                            if event.click_count == 2 {
                                view.editing_name = Some(select_id.clone());
                                view.name_draft = view.history.document().nodes.iter()
                                    .find(|node| node.id == select_id)
                                    .and_then(|node| node.extra.get("name"))
                                    .and_then(Value::as_str).unwrap_or("").to_owned();
                                view.text_caret = view.name_draft.len();
                                view.text_anchor = view.text_caret;
                                view.marked_range = None;
                                cx.notify();
                                return;
                            }
                            if event.modifiers.shift {
                                if let Some(index) = view.selected.iter().position(|selected| selected == &select_id) {
                                    view.selected.remove(index);
                                } else {
                                    view.selected.push(select_id.clone());
                                }
                            } else {
                                view.selected = vec![select_id.clone()];
                            }
                            view.override_target = None;
                            view.layer_focus = true;
                            cx.notify();
                        }))
                        .id(SharedString::from(format!("layer-{id}")))
                        .on_hover(cx.listener(move |view, hovered: &bool, _, cx| {
                            if *hovered {
                                view.hovered_layer = Some(hover_id.clone());
                            } else if view.hovered_layer.as_deref() == Some(hover_id.as_str()) {
                                view.hovered_layer = None;
                            }
                            cx.notify();
                        }))
                        .on_drag(drag_id, |id, _, _, cx| {
                            cx.new(|_| DragLabel { label: id.clone() })
                        })
                        .on_drag_move::<String>(cx.listener(move |view, event: &gpui::DragMoveEvent<String>, _, cx| {
                            let relative = (f32::from(event.event.position.y - event.bounds.origin.y)
                                / f32::from(event.bounds.size.height).max(1.0)).clamp(0.0, 1.0);
                            let can_contain = view.history.document().nodes.iter()
                                .find(|node| node.id == move_id)
                                .map(|node| node.is_frame || node.kind == "group")
                                .unwrap_or(false);
                            let position = drop_position(relative, can_contain);
                            // Dropping into the moved block would be a cycle.
                            let roots: HashSet<String> = if view.selected.contains(&move_id) {
                                view.selected.iter().cloned().collect()
                            } else {
                                HashSet::from([move_id.clone()])
                            };
                            let blocked = view.history.document().subtree_ids(&roots).contains(&move_id);
                            view.drop_intent = Some((move_id.clone(), position, !blocked));
                            view.drag_anchor = Some((move_id.clone(), relative));
                            let rows = view.tree_rows();
                            let index = rows.iter().position(|row| row.id == move_id).unwrap_or(0);
                            let (window_start, window_end, _, _) = visible_row_window(
                                rows.len(), view.layer_scroll, 30.0, MAX_VISIBLE_ROWS);
                            view.set_auto_scroll(
                                auto_scroll_speed(relative, index <= window_start, index + 1 >= window_end),
                                cx);
                            cx.notify();
                        }))
                        .on_drop::<String>(cx.listener(move |view, source: &String, _, cx| {
                            let source = source.clone();
                            let target = drop_id.clone();
                            let (position, allowed) = view.drop_intent.take()
                                .filter(|(id, _, _)| id == &target)
                                .map(|(_, position, allowed)| (position, allowed))
                                .unwrap_or((DropPosition::Before, true));
                            if !allowed {
                                view.status = "Cannot drop a layer into itself".into();
                                cx.notify();
                                return;
                            }
                            // A multi-selection drags as one block in document order.
                            let roots: HashSet<String> = if view.selected.contains(&source) {
                                view.selected.iter().cloned().collect()
                            } else {
                                HashSet::from([source.clone()])
                            };
                            match view.history.commit(|document| {
                                document.move_subtrees(&roots, &target, position)
                                    .and_then(|moved| if moved { Ok(()) } else { Err(Document::NO_CHANGE.into()) })
                            }) {
                                Ok(()) => view.status = "Layers moved".into(),
                                Err(error) if error == Document::NO_CHANGE => {
                                    view.status = "Layer already in place".into();
                                }
                                Err(error) => view.status = error,
                            }
                            cx.notify();
                        }))
                        .child(label),
                )
                .child(
                    div()
                        .w(px(14.0))
                        .flex()
                        .justify_center()
                        .text_color(rgb(0x888888))
                        .when(has_children, |this| this.cursor_pointer()
                            .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                                if !view.collapsed_layers.remove(&toggle_group) {
                                    view.collapsed_layers.insert(toggle_group.clone());
                                }
                                cx.notify();
                            })))
                        .child(if has_children { if expanded { "\u{25be}" } else { "\u{25b8}" } } else { "" }),
                )
                .child(
                    div()
                        .px(px(4.0))
                        .cursor_pointer()
                        .text_color(rgb(0x888888))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                            let id = up_id.clone();
                            let _ = view.history.commit(|document| document.reorder(&id, true).map(|_| ()));
                            cx.notify();
                        }))
                        .child("↑"),
                )
                .child(
                    div()
                        .px(px(4.0))
                        .cursor_pointer()
                        .text_color(rgb(0x888888))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                            let id = down_id.clone();
                            let _ = view.history.commit(|document| document.reorder(&id, false).map(|_| ()));
                            cx.notify();
                        }))
                        .child("↓"),
                )
                .child(
                    div()
                        .px(px(8.0))
                        .cursor_pointer()
                        .text_color(rgb(if visible { 0xc8c8c8 } else { 0x555555 }))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                            let _ = view.history.commit(|document| document.set_visible(&toggle_id, !visible));
                            cx.notify();
                        }))
                        .child(if visible { "●" } else { "○" }),
                )
                .child(
                    div()
                        .px(px(4.0))
                        .cursor_pointer()
                        .text_color(rgb(if locked { MINT } else { 0x555555 }))
                        .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                            let id = lock_id.clone();
                            let _ = view.history.commit(|document| document.set_locked(&id, !locked));
                            cx.notify();
                        }))
                        .child(if locked { "\u{1f512}" } else { "\u{1f513}" }),
                )
            );

            if selected.len() == 1 && selected[0] == node.id {
                for (layer_id, layer_label, overridden) in self.history.document().component_layers(&node.id) {
                    let instance_id = node.id.clone();
                    let reset_layer = layer_id.clone();
                    let reset_instance = node.id.clone();
                    let active = self.override_target.as_ref()
                        .map(|(instance, layer)| instance == &instance_id && layer == &layer_id)
                        .unwrap_or(false);
                    rows.push(
                        div()
                            .h(px(26.0))
                            .pl(px(24.0))
                            .pr(px(8.0))
                            .flex()
                            .items_center()
                            .text_xs()
                            .text_color(rgb(if active { MINT } else { 0x9a9a9a }))
                            .bg(rgb(if active { SELECTED_ROW } else { TOOLBAR }))
                            .cursor_pointer()
                            .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                                view.override_target = Some((instance_id.clone(), layer_id.clone()));
                                cx.notify();
                            }))
                            .child(if overridden { format!("• {layer_label}") } else { layer_label })
                            .when(overridden, |this| this.child(
                                div().px(px(6.0)).cursor_pointer().text_color(rgb(0xaaaaaa))
                                    .on_mouse_down(MouseButton::Left, cx.listener(move |view, _, _, cx| {
                                        let layer = reset_layer.clone();
                                        let instance = reset_instance.clone();
                                        let result = view.history.commit(|document| {
                                            document.clear_instance_layer_override(&instance, &layer)
                                                .and_then(|removed| if removed { Ok(()) } else { Err(Document::NO_CHANGE.into()) })
                                        });
                                        if result.is_ok() {
                                            if view.override_target.as_ref()
                                                .is_some_and(|(target, layer_id)| target == &instance && layer_id == &layer)
                                            {
                                                view.override_target = None;
                                            }
                                            cx.notify();
                                        }
                                    }))
                                    .child("\u{27f2}")
                            )),
                    );
                }
            }
        }

        let context_menu_rows: Vec<Div> = match self.context_menu {
            Some((x, y)) => {
                let count = self.selected.len();
                let instance = self.selected_instance();
                let mut menu = div()
                    .absolute()
                    .left(px(x))
                    .top(px(y))
                    .w(px(190.0))
                    .py(px(4.0))
                    .bg(rgb(0x232527))
                    .border_1()
                    .border_color(rgb(0x3a3a3a))
                    .flex()
                    .flex_col()
                    .text_xs()
                    .text_color(rgb(0xd8d8d8));
                let items = context_menu_items(count, instance);
                let highlighted = items.get(self.context_menu_index)
                    .and_then(|(action, enabled)| enabled.then_some(*action));
                for (action, enabled) in items {
                    let (english, chinese) = menu_labels(action);
                    let entry = div().px(px(10.0)).py(px(3.0))
                        .text_color(rgb(if enabled { 0xd8d8d8 } else { 0x5a5a5a }))
                        .when(enabled && highlighted == Some(action),
                            |this| this.bg(rgb(SELECTED_ROW)).text_color(rgb(MINT)))
                        .child(format!("{chinese} · {english}"));
                    menu = menu.child(if enabled {
                        entry.cursor_pointer().on_mouse_down(MouseButton::Left,
                            cx.listener(move |view, _, _, cx| view.run_menu_action(action, cx)))
                    } else {
                        entry
                    });
                }
                vec![menu]
            }
            None => Vec::new(),
        };
        if !recent_rows.is_empty() {
            rows.push(div().h(px(24.0)).px(px(8.0)).flex().items_center()
                .text_xs().text_color(rgb(0x989898)).child("RECENT"));
            rows.extend(recent_rows);
        } else if self.path.is_none() {
            // First run: nothing to reopen, so point at the core actions.
            rows.push(div().px(px(10.0)).py(px(6.0)).text_xs().text_color(rgb(0x989898))
                .child("Welcome"));
            for hint in ["O  open .voo / .svg", "R  rectangle · F  frame", "E  ellipse · T  text",
                "Drag to move · Alt+drag to copy", "Cmd+Scroll to zoom"] {
                rows.push(div().px(px(10.0)).py(px(1.0)).text_xs().text_color(rgb(0x7a7a7a)).child(hint));
            }
        }

        div()
            .size_full()
            .flex()
            .flex_col()
            .bg(rgb(STAGE))
            .track_focus(&self.focus_handle)
            .key_context("NativeEditor")
            .on_key_down(cx.listener(Self::on_key_down))
            .capture_any_mouse_down(cx.listener(|view, _, _, cx| view.blur_agent(cx)))
            .on_modifiers_changed(cx.listener(Self::on_modifiers_changed))
            .child(
                div()
                    .h(px(42.0))
                    .w_full()
                    .flex()
                    .items_center()
                    .gap(px(8.0))
                    .px(px(12.0))
                    .bg(rgb(TOOLBAR))
                    .text_sm()
                    .text_color(rgb(0xdddddd))
                    .child(div().font_weight(gpui::FontWeight::SEMIBOLD).text_color(rgb(MINT)).child("VOO Native"))
                    .child(toolbar_button("Design Agent", "编辑所选文字 · VOO Local Engine", cx.listener(|view, _, _, cx| view.toggle_agent(cx))))
                    .child(toolbar_button("Rectangle", "矩形 Rectangle (R)", cx.listener(|view, _, _, cx| view.add_rect(cx))))
                    .child(toolbar_button("Frame", "画板 Frame (F)", cx.listener(|view, _, _, cx| view.add_frame(cx))))
                    .child(toolbar_button("Ellipse", "椭圆 Ellipse (E)", cx.listener(|view, _, _, cx| view.add_ellipse(cx))))
                    .child(toolbar_button("Text", "文字 Text (T)", cx.listener(|view, _, _, cx| view.add_text(cx))))
                    .child(toolbar_button("Open", "打开 Open (Cmd+O)", cx.listener(|view, _, _, cx| view.open_dialog(cx))))
                    .child(toolbar_button("Save", "保存 Save (Cmd+S)", cx.listener(|view, _, _, cx| view.save(cx))))
                    .child(toolbar_button("Export SVG", "导出 SVG Export (Cmd+E)", cx.listener(|view, _, _, cx| view.export_svg(cx))))
                    .child(toolbar_button("Export PNG", "导出 PNG Export (Cmd+Shift+E)", cx.listener(|view, _, _, cx| view.export_png(cx))))
                    .child(toolbar_button("Undo", "撤销 Undo (Cmd+Z)", cx.listener(|view, _, _, cx| view.undo(cx))))
                    .child(toolbar_button("Redo", "重做 Redo (Cmd+Shift+Z)", cx.listener(|view, _, _, cx| view.redo(cx))))
                    .child(div().flex_1())
                    .child(div().text_xs().text_color(rgb(0x989898)).max_w(px(360.0))
                        .overflow_hidden().child(self.status.clone()))
                    .child(toolbar_button("\u{2212}", "缩小 Zoom out", cx.listener(|view, _, _, cx| view.zoom_by(0.8, cx))))
                    .child(toolbar_button("+", "放大 Zoom in", cx.listener(|view, _, _, cx| view.zoom_by(1.25, cx))))
                    .child(toolbar_button("Fit", "适应页面 Fit (0)", cx.listener(|view, _, _, cx| view.fit_view(cx))))
                    .child(format!("{}%", (self.zoom * 100.0).round() as i32)),
            )
            .children(agent_panel)
            .children(page_strip)
            .child(
                div()
                    .flex_1()
                    .min_h(px(0.0))
                    .flex()
                    .child(
                        div()
                            .relative()
                            .flex_1()
                            .min_w(px(0.0))
                            .overflow_hidden()
                            .on_mouse_down(MouseButton::Left, cx.listener(Self::on_mouse_down))
                            .on_mouse_down(MouseButton::Right, cx.listener(Self::on_right_click))
                            .on_mouse_down(MouseButton::Middle, cx.listener(Self::on_middle_down))
                            .on_mouse_move(cx.listener(Self::on_mouse_move))
                            .on_mouse_up(MouseButton::Left, cx.listener(Self::on_mouse_up))
                            .on_mouse_up_out(MouseButton::Left, cx.listener(Self::on_mouse_up))
                            .on_mouse_up(MouseButton::Middle, cx.listener(Self::on_mouse_up))
                            .on_scroll_wheel(cx.listener(Self::on_scroll_wheel))
                            .children(context_menu_rows)
                            .child(canvas(
                                |_, _, _| {},
                                { let view = cx.weak_entity(); move |bounds, _, window, cx| {
                                    let _ = view.update(cx, |view, cx| view.paint(bounds, window, cx));
                                }}
                            ).size_full()),
                    )
                    .child(
                        div()
                            .w(px(220.0))
                            .h_full()
                            .flex()
                            .flex_col()
                            .bg(rgb(TOOLBAR))
                            .border_l_1()
                            .border_color(rgb(0x303030))
                            .children(palette_rows)
                            .child(div().h(px(34.0)).px(px(10.0)).flex().items_center()
                                .text_xs().text_color(rgb(0x989898))
                                .cursor_pointer()
                                .on_mouse_down(MouseButton::Left, cx.listener(|view, _, _, cx| {
                                    view.focus_search();
                                    cx.notify();
                                }))
                                .child(if self.layer_query.is_empty() && !self.search_editing {
                                    div().child("LAYERS")
                                } else {
                                    div()
                                        .flex()
                                        .items_center()
                                        .child("SEARCH  ")
                                        .child(marked_text_element(&self.layer_query,
                                            if self.search_editing { self.marked_range.as_ref() } else { None }))
                                        .child(if self.search_editing { "▎" } else { "" })
                                }))
                            .child(
                                div()
                                    .flex_1()
                                    .overflow_hidden()
                                    .flex()
                                    .flex_col()
                                    .on_scroll_wheel(cx.listener(|view, event: &ScrollWheelEvent, _, cx| {
                                        let delta = event.delta.pixel_delta(px(30.0));
                                        let max = view.history.document().nodes.len() as f32 * 30.0;
                                        view.layer_scroll = (view.layer_scroll - f32::from(delta.y)).clamp(0.0, max);
                                        cx.notify();
                                    }))
                                    .child(div().h(px(top_spacer)))
                                    .children(rows)
                                    .child(div().h(px(bottom_spacer))),
                            )
                            .child(div()
                                .border_t_1().border_color(rgb(0x303030)).py(px(8.0))
                                .text_xs().text_color(rgb(0xb8b8b8))
                                .child(div().px(px(10.0)).pb(px(6.0)).text_color(rgb(0x989898)).child("INSPECTOR"))
                                .child({
                                    let enabled = self.selected.len() >= 2;
                                    let mut buttons: Vec<gpui::AnyElement> = ALIGN_BUTTONS.iter().map(|(glyph, edge, label)| {
                                        let edge = *edge;
                                        let tip = format!("{} {} ({}){}", align_label_zh(edge), edge,
                                            align_shortcut(edge),
                                            if enabled { "" } else { " · 需选择 2 个以上图层" });
                                        let button = div().px(px(6.0)).py(px(3.0)).text_xs()
                                            .bg(rgb(0x25272a))
                                            .text_color(rgb(if enabled { 0xd8d8d8 } else { 0x666666 }))
                                            .id(SharedString::from(format!("align-{edge}")))
                                            .tooltip(move |_, cx| cx.new(|_| TooltipLabel { text: tip.clone() }).into())
                                            .child(format!("{glyph} {label}"));
                                        if enabled {
                                            button.cursor_pointer().on_mouse_down(MouseButton::Left,
                                                cx.listener(move |view, _, _, cx| view.align_selected(edge, cx)))
                                                .into_any_element()
                                        } else {
                                            button.into_any_element()
                                        }
                                    }).collect();
                                    if self.selected.len() >= 3 {
                                        buttons.push(div().px(px(6.0)).py(px(3.0)).cursor_pointer().text_xs()
                                            .bg(rgb(0x25272a)).text_color(rgb(0xd8d8d8))
                                            .on_mouse_down(MouseButton::Left, cx.listener(|view, _, _, cx| view.distribute_selected(true, cx)))
                                            .child("\u{2261} H").into_any_element());
                                        buttons.push(div().px(px(6.0)).py(px(3.0)).cursor_pointer().text_xs()
                                            .bg(rgb(0x25272a)).text_color(rgb(0xd8d8d8))
                                            .on_mouse_down(MouseButton::Left, cx.listener(|view, _, _, cx| view.distribute_selected(false, cx)))
                                            .child("\u{2261} V").into_any_element());
                                    }
                                    div().flex().flex_wrap().gap(px(4.0)).px(px(10.0)).py(px(4.0)).children(buttons)
                                })
                                .children(inspector.into_iter().map(|(field, label, value)| {
                                    let editing = field.is_some() && editing_field == field;
                                    let display = if editing { &field_draft } else { &value };
                                    let row = div().px(px(10.0)).py(px(2.0)).flex().items_center()
                                        .when(!label.is_empty(), |this| this.child(format!("{label}  ")))
                                        .child(marked_text_element(display,
                                            if editing { field_marked.as_ref() } else { None }));
                                    match field {
                                        Some(_) if editing => row.on_mouse_down_out(cx.listener(|view, _, _, cx| {
                                            view.finish_field(true, cx);
                                        })),
                                        Some(field) => row.cursor_pointer().on_mouse_down(MouseButton::Left,
                                            cx.listener(move |view, _, window, cx| view.begin_field(field, value.clone(), window, cx))),
                                        None => row,
                                    }
                                }))),
                    )
                    .children(axis_rows),
            )
    }
}

fn starter_document() -> Document {
    let mut document = Document::new(1200.0, 800.0);
    let frame = document.add(Node::frame(180.0, 130.0, 620.0, 400.0));
    let mut header = Node::rect(220.0, 175.0, 260.0, 54.0);
    header.fill = Some("#3366ff".into());
    let _ = document.add_to(header, &frame);
    let mut body = Node::rect(220.0, 260.0, 500.0, 210.0);
    body.fill = Some("#b2ffd6".into());
    let _ = document.add_to(body, &frame);
    let _ = document.validate();
    document
}

fn toolbar_button(
    label: &'static str,
    tooltip: &'static str,
    listener: impl Fn(&gpui::MouseDownEvent, &mut Window, &mut gpui::App) + 'static,
) -> impl IntoElement {
    div()
        .px(px(9.0))
        .py(px(4.0))
        .bg(rgb(0x25272a))
        .text_color(rgb(0xd8d8d8))
        .cursor_pointer()
        .id(label)
        .tooltip(move |_, cx| cx.new(|_| TooltipLabel { text: tooltip.to_owned() }).into())
        .on_mouse_down(MouseButton::Left, listener)
        .child(label)
}

/// How far a node's paint can extend past its box: stroke, shadows and glow.
fn node_paint_margin(node: &Node) -> f32 {
    let mut margin = path_stroke(node, 1.0).map(|(_, width)| width).unwrap_or(0.0);
    for shadow in node_shadows(node, 1.0) {
        margin = margin.max(f32::from(shadow.offset.x).abs() + f32::from(shadow.blur_radius)
            + f32::from(shadow.spread_radius));
    }
    margin
}

/// Whether a node box, expanded by its margin (and rotation overhang),
/// intersects the viewport.
fn viewport_intersects(bounds: Bounds<Pixels>, viewport: Bounds<Pixels>, margin: f32, rotated: bool) -> bool {
    let width = f32::from(bounds.size.width);
    let height = f32::from(bounds.size.height);
    let extra = margin + if rotated {
        (width.hypot(height) - width.max(height)) / 2.0
    } else {
        0.0
    };
    let left = f32::from(bounds.origin.x) - extra;
    let top = f32::from(bounds.origin.y) - extra;
    let right = f32::from(bounds.origin.x) + width + extra;
    let bottom = f32::from(bounds.origin.y) + height + extra;
    right >= f32::from(viewport.origin.x)
        && left <= f32::from(viewport.origin.x) + f32::from(viewport.size.width)
        && bottom >= f32::from(viewport.origin.y)
        && top <= f32::from(viewport.origin.y) + f32::from(viewport.size.height)
}

/// One skip flag per node in paint order. No per-frame ID copies in the GPUI loop.
/// Only clipping frames prune descendants (an unclipped child may stick out of
/// an offscreen parent); masked, clipped and instance nodes are never culled.
fn cull_flags(document: &Document, viewport: Bounds<Pixels>, margin: impl Fn(&Node) -> f32) -> Vec<bool> {
    // `skipped` is not painted; `pruned` also hides every descendant (only a
    // clipping frame can, since unclipped children may stick out).
    let mut skipped = Vec::with_capacity(document.nodes.len());
    let mut pruned = HashSet::new();
    for node in &document.nodes {
        if node.parent_id.as_deref().is_some_and(|parent| pruned.contains(parent)) {
            pruned.insert(node.id.as_str());
            skipped.push(true);
            continue;
        }
        if !node.visible || node.opacity <= 0.0 {
            skipped.push(true);
            continue;
        }
        if node.mask_id().is_some() || node.clip_to().is_some() || node.kind == "canvasInstance" {
            skipped.push(false);
            continue;
        }
        let bounds = Bounds::new(point(px(node.x), px(node.y)), size(px(node.width), px(node.height)));
        let rotated = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) != 0.0;
        // A nonnegative stroke/shadow margin can only rescue a rejected box.
        let outside = !viewport_intersects(bounds, viewport, 0.0, rotated)
            && !viewport_intersects(bounds, viewport, margin(node), rotated);
        skipped.push(outside);
        if outside && node.is_frame && node.extra.get("clipContent").and_then(Value::as_bool) != Some(false) {
            pruned.insert(node.id.as_str());
        }
    }
    skipped
}

#[cfg(any(target_os = "macos", test))]
fn culled_ids(document: &Document, skipped: &[bool]) -> HashSet<String> {
    document.nodes.iter().zip(skipped).filter(|(_, skip)| **skip)
        .map(|(node, _)| node.id.clone()).collect()
}

#[cfg(test)]
fn culled_nodes(document: &Document, viewport: Bounds<Pixels>, margin: impl Fn(&Node) -> f32) -> HashSet<String> {
    culled_ids(document, &cull_flags(document, viewport, margin))
}

fn clip_bounds(node: &Node, document: &Document, origin: Bounds<Pixels>, view: &EditorView, generation: u64) -> Option<Bounds<Pixels>> {
    inherited_clip(node, document, generation, &view.clip_cache,
        |frame| view.node_bounds(frame, origin))
}

/// Everything that can move an inherited clip: document content, viewport
/// origin, pan and zoom. Computed once per frame instead of per node.
fn clip_generation(document: &Document, origin: Bounds<Pixels>, pan: Point<Pixels>, zoom: f32) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    document.revision().hash(&mut hasher);
    f32::from(origin.origin.x).to_bits().hash(&mut hasher);
    f32::from(origin.origin.y).to_bits().hash(&mut hasher);
    f32::from(pan.x).to_bits().hash(&mut hasher);
    f32::from(pan.y).to_bits().hash(&mut hasher);
    zoom.to_bits().hash(&mut hasher);
    hasher.finish()
}

fn inherited_clip(node: &Node, document: &Document, generation: u64,
                  cache: &ClipCache, bounds_for: impl Fn(&Node) -> Bounds<Pixels>) -> Option<Bounds<Pixels>> {
    // A root has no inherited clip. Siblings share the entire ancestor chain.
    let parent_id = node.parent_id.as_deref()?;
    let mut key_hasher = std::collections::hash_map::DefaultHasher::new();
    parent_id.hash(&mut key_hasher);
    let key = std::hash::Hasher::finish(&key_hasher);

    cache.get(key, generation, || {
        let mut clip: Option<Bounds<Pixels>> = None;
        let mut parent = node.parent_id.as_deref();
        let mut visited = HashSet::new();
        while let Some(id) = parent {
            if !visited.insert(id) { break; }
            let Some(frame) = document.nodes.iter().find(|candidate| candidate.id == id) else { break; };
            if frame.is_frame && frame.extra.get("clipContent").and_then(Value::as_bool) != Some(false) {
                let bounds = bounds_for(frame);
                clip = Some(match clip {
                    None => bounds,
                    Some(current) => {
                        let left = if current.origin.x > bounds.origin.x { current.origin.x } else { bounds.origin.x };
                        let top = if current.origin.y > bounds.origin.y { current.origin.y } else { bounds.origin.y };
                        let right = if current.origin.x + current.size.width < bounds.origin.x + bounds.size.width {
                            current.origin.x + current.size.width
                        } else { bounds.origin.x + bounds.size.width };
                        let bottom = if current.origin.y + current.size.height < bounds.origin.y + bounds.size.height {
                            current.origin.y + current.size.height
                        } else { bounds.origin.y + bounds.size.height };
                        Bounds::new(point(left, top), size(
                            px(f32::from(right - left).max(0.0)),
                            px(f32::from(bottom - top).max(0.0))))
                    }
                });
            }
            parent = frame.parent_id.as_deref();
        }
        clip
    })
}

/// Decoded asset bitmaps keyed by asset id and content, shared process-wide
/// so reopening a project (or undoing back to it) does not decode again.
const DECODED_CACHE_LIMIT: usize = 256;

#[derive(Default)]
struct DecodeCache {
    entries: HashMap<u64, Arc<RenderImage>>,
    hits: usize,
    misses: usize,
}

impl DecodeCache {
    fn images(&mut self, assets: &[Asset]) -> HashMap<String, Arc<RenderImage>> {
        assets.iter().filter_map(|asset| {
            // The key hashes the id and the whole payload, so format, pixel
            // size, alpha channel and any other content change invalidate it.
            // RenderImage has no DPR (scale factor is fixed at 1.0 here).
            let key = asset_key(asset);
            let image = match self.entries.get(&key) {
                Some(image) => {
                    self.hits += 1;
                    image.clone()
                }
                None => {
                    let image = decode_asset(&asset.bytes)?;
                    self.misses += 1;
                    if self.entries.len() >= DECODED_CACHE_LIMIT {
                        self.entries.clear();
                    }
                    self.entries.insert(key, image.clone());
                    image
                }
            };
            Some((asset.id.clone(), image))
        }).collect()
    }
}

fn decoded_cache() -> &'static std::sync::Mutex<DecodeCache> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<DecodeCache>> = std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(DecodeCache::default()))
}

fn asset_key(asset: &Asset) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    asset.id.hash(&mut hasher);
    asset.bytes.hash(&mut hasher);
    hasher.finish()
}

fn decode_asset(bytes: &[u8]) -> Option<Arc<RenderImage>> {
    let mut pixels = image::load_from_memory(bytes).ok()?.into_rgba8();
    // GPUI's atlas consumes BGRA bytes.
    for pixel in pixels.pixels_mut() { pixel.0.swap(0, 2); }
    Some(Arc::new(RenderImage::new([Frame::new(pixels)])))
}

fn decode_images(assets: &[Asset]) -> HashMap<String, Arc<RenderImage>> {
    let mut cache = decoded_cache().lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.images(assets)
}

/// Rotates a point clockwise around a center, matching the document's
/// positive rotation convention.
fn rotated_point(x: f32, y: f32, cx: f32, cy: f32, sin: f32, cos: f32) -> (f32, f32) {
    let (dx, dy) = (x - cx, y - cy);
    (cx + dx * cos - dy * sin, cy + dx * sin + dy * cos)
}

#[derive(Default)]
struct EllipseCache {
    paths: HashMap<[u32; 5], gpui::Path<Pixels>>,
    camera: Option<[u32; 3]>,
    cold: bool,
    repeated: bool,
    bypass: bool,
}

impl EllipseCache {
    fn begin_frame(&mut self, origin: Point<Pixels>, zoom: f32, cost: Option<&mut FrameCosts>) {
        let camera = [f32::from(origin.x), f32::from(origin.y), zoom].map(f32::to_bits);
        let moving = self.camera.replace(camera).is_some_and(|old| old != camera);
        // Only hits on an initially empty frame prove that shapes repeat within
        // one paint. Stationary-frame hits alone cannot justify caching a pan.
        self.bypass = moving && !self.repeated;
        if moving && !self.paths.is_empty() {
            let started = cost.as_ref().map(|_| std::time::Instant::now());
            self.paths.clear();
            if let (Some(start), Some(cost)) = (started, cost) {
                cost.clears += 1;
                cost.clear_ns += start.elapsed().as_nanos() as u64;
            }
        }
        self.cold = self.paths.is_empty();
        if self.cold { self.repeated = false; }
    }

    // Store only modest fills. Exact screen coordinates include the camera and
    // stage offset. GPUI applies the current colour and content mask at paint.
    fn fill(&mut self, bounds: Bounds<Pixels>, rotation: f32, cost: Option<&mut FrameCosts>) -> Option<gpui::Path<Pixels>> {
        if self.bypass { return ellipse_paths(bounds, rotation, None).0; }
        let [x, y, w, h] = [bounds.origin.x, bounds.origin.y, bounds.size.width, bounds.size.height]
            .map(f32::from);
        let key = [x, y, w, h, rotation].map(f32::to_bits);
        if let Some(path) = self.paths.get(&key) {
            self.repeated |= self.cold;
            if let Some(cost) = cost { cost.hits += 1; }
            return Some(path.clone());
        }
        let (path, _) = ellipse_paths(bounds, rotation, None);
        let path = path?;
        // Saturation keeps existing hits instead of cycling through every path
        // when the visible set exceeds capacity.
        if w <= 512.0 && h <= 512.0 && self.paths.len() < 512 {
            self.paths.insert(key, path.clone());
        }
        Some(path)
    }
}

fn paint_ellipse(cache: &mut EllipseCache, cost: Option<&mut FrameCosts>, window: &mut Window, bounds: Bounds<Pixels>, color: Rgba, rotation: f32, stroke: Option<(Rgba, f32)>) {
    let Some((stroke_color, width)) = stroke else {
        if let Some(path) = cache.fill(bounds, rotation, cost) { window.paint_path(path, color); }
        return;
    };
    let (fill, outline) = ellipse_paths(bounds, rotation, Some(width));
    if let Some(path) = fill { window.paint_path(path, color); }
    if let Some(path) = outline { window.paint_path(path, stroke_color); }
}

fn ellipse_paths(bounds: Bounds<Pixels>, rotation: f32, stroke: Option<f32>) -> (Option<gpui::Path<Pixels>>, Option<gpui::Path<Pixels>>) {
    let (x, y) = (f32::from(bounds.origin.x), f32::from(bounds.origin.y));
    let (width, height) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    let (rx, ry) = (width / 2.0, height / 2.0);
    let (cx, cy) = (x + rx, y + ry);
    let (sin, cos) = rotation.to_radians().sin_cos();
    let at = |px_: f32, py_: f32| {
        let (rx_, ry_) = rotated_point(px_, py_, cx, cy, sin, cos);
        point(px(rx_), px(ry_))
    };
    let k = 0.552_284_8;
    let mut path = PathBuilder::fill();
    let mut stroke_path = stroke.map(|width| PathBuilder::stroke(px(width)));
    // Four cubic arcs from top to top, fed to both builders.
    let commands = [
        (at(cx, cy - ry), None),
        (at(cx + rx, cy), Some((at(cx + rx * k, cy - ry), at(cx + rx, cy - ry * k)))),
        (at(cx, cy + ry), Some((at(cx + rx, cy + ry * k), at(cx + rx * k, cy + ry)))),
        (at(cx - rx, cy), Some((at(cx - rx * k, cy + ry), at(cx - rx, cy + ry * k)))),
        (at(cx, cy - ry), Some((at(cx - rx, cy - ry * k), at(cx - rx * k, cy - ry)))),
    ];
    for (target, controls) in commands {
        match controls {
            None => {
                path.move_to(target);
                if let Some(builder) = stroke_path.as_mut() { builder.move_to(target); }
            }
            Some((first, second)) => {
                path.cubic_bezier_to(target, first, second);
                if let Some(builder) = stroke_path.as_mut() { builder.cubic_bezier_to(target, first, second); }
            }
        }
    }
    path.close();
    if let Some(builder) = stroke_path.as_mut() { builder.close(); }
    (path.build().ok(), stroke_path.and_then(|builder| builder.build().ok()))
}

/// The triangulation lyon produces for a non-degenerate triangle, built
/// without running the tessellator.
fn triangle_path(a: Point<Pixels>, b: Point<Pixels>, c: Point<Pixels>) -> Option<gpui::Path<Pixels>> {
    let cross = (f32::from(b.x) - f32::from(a.x)) * (f32::from(c.y) - f32::from(a.y))
        - (f32::from(b.y) - f32::from(a.y)) * (f32::from(c.x) - f32::from(a.x));
    if cross.abs() < f32::EPSILON { return None; }
    let mut path = gpui::Path::new(a);
    // lyon normalises fill winding; match it so the two paths rasterise alike.
    let triangle = if cross > 0.0 { (a, c, b) } else { (a, b, c) };
    path.push_triangle(triangle, (point(0., 1.), point(0., 1.), point(0., 1.)));
    Some(path)
}

fn paint_svg_path(window: &mut Window, node: &Node, bounds: Bounds<Pixels>, zoom: f32, rotation: f32) {
    let Some(segments) = node.extra.get("svgPath").and_then(Value::as_array) else { return };
    let center_x = f32::from(bounds.origin.x) + f32::from(bounds.size.width) / 2.0;
    let center_y = f32::from(bounds.origin.y) + f32::from(bounds.size.height) / 2.0;
    let (sin, cos) = rotation.to_radians().sin_cos();
    let to_screen = |x: f64, y: f64| {
        let screen_x = f32::from(bounds.origin.x) + (x as f32 - node.x) * zoom;
        let screen_y = f32::from(bounds.origin.y) + (y as f32 - node.y) * zoom;
        let (rx, ry) = rotated_point(screen_x, screen_y, center_x, center_y, sin, cos);
        point(px(rx), px(ry))
    };
    let mut path = PathBuilder::fill();
    if node.extra.get("fillRule").and_then(Value::as_str) == Some("evenodd") {
        path = path.with_style(gpui::PathStyle::Fill(
            gpui::FillOptions::default().with_fill_rule(gpui::FillRule::EvenOdd)));
    }
    let stroke = path_stroke(node, zoom);
    let even_odd = node.extra.get("fillRule").and_then(Value::as_str) == Some("evenodd");
    // A closed triangle is already its own tessellation: lyon emits exactly one
    // triangle, so build it directly and skip the tessellator.
    if stroke.is_none() && !even_odd {
        if let [m, l1, l2, z] = segments.as_slice() {
            fn command(segment: &Value) -> Option<&str> { segment.get(0).and_then(Value::as_str) }
            if command(m) == Some("M") && command(l1) == Some("L")
                && command(l2) == Some("L") && command(z) == Some("Z")
            {
                let coordinate = |segment: &Value, index: usize| segment.get(index).and_then(Value::as_f64);
                if let (Some(mx), Some(my), Some(x1), Some(y1), Some(x2), Some(y2)) = (
                    coordinate(m, 1), coordinate(m, 2),
                    coordinate(l1, 1), coordinate(l1, 2),
                    coordinate(l2, 1), coordinate(l2, 2),
                ) {
                    let a = to_screen(mx, my);
                    let b = to_screen(x1, y1);
                    let c = to_screen(x2, y2);
                    if let Some(path) = triangle_path(a, b, c) {
                        window.paint_path(path, with_opacity(color(node.fill.as_deref().unwrap_or("#000000")), node.opacity));
                        return;
                    }
                }
            }
        }
    }
    let mut stroke_path = stroke.map(|(_, width)| PathBuilder::stroke(px(width)));
    for segment in segments {
        let Some(command) = segment.get(0).and_then(Value::as_str) else { continue };
        let value = |index: usize| segment.get(index).and_then(Value::as_f64).unwrap_or(0.0);
        match command {
            "M" => {
                let point = to_screen(value(1), value(2));
                path.move_to(point);
                if let Some(builder) = stroke_path.as_mut() { builder.move_to(point); }
            }
            "L" => {
                let point = to_screen(value(1), value(2));
                path.line_to(point);
                if let Some(builder) = stroke_path.as_mut() { builder.line_to(point); }
            }
            "C" => {
                let target = to_screen(value(5), value(6));
                let first = to_screen(value(1), value(2));
                let second = to_screen(value(3), value(4));
                path.cubic_bezier_to(target, first, second);
                if let Some(builder) = stroke_path.as_mut() { builder.cubic_bezier_to(target, first, second); }
            }
            "Z" => {
                path.close();
                if let Some(builder) = stroke_path.as_mut() { builder.close(); }
            }
            _ => {}
        }
    }
    if let Ok(path) = path.build() {
        window.paint_path(path, with_opacity(color(node.fill.as_deref().unwrap_or("#000000")), node.opacity));
    }
    if let (Some(builder), Some((stroke_color, _))) = (stroke_path, stroke) {
        if let Ok(path) = builder.build() {
            window.paint_path(path, with_opacity(stroke_color, node.opacity));
        }
    }
}

fn paint_pen_path(window: &mut Window, node: &Node, bounds: Bounds<Pixels>, zoom: f32, opacity: f32, rotation: f32) {
    let Some(fill) = node.fill.as_deref() else { return };
    let center_x = f32::from(bounds.origin.x) + f32::from(bounds.size.width) / 2.0;
    let center_y = f32::from(bounds.origin.y) + f32::from(bounds.size.height) / 2.0;
    let (sin, cos) = rotation.to_radians().sin_cos();
    let rotate = |p: Point<Pixels>| {
        let (rx, ry) = rotated_point(f32::from(p.x), f32::from(p.y), center_x, center_y, sin, cos);
        point(px(rx), px(ry))
    };
    let Some(points) = node.extra.get("points").and_then(Value::as_array) else { return };
    let base_width = node.extra.get("baseWidth").and_then(Value::as_f64).unwrap_or(node.width as f64) as f32;
    let scale_x = zoom * if base_width > 0.0 { node.width / base_width } else { 1.0 };
    let mut path = PathBuilder::fill();
    let stroke = path_stroke(node, zoom);
    let mut stroke_path = stroke.map(|(_, width)| PathBuilder::stroke(px(width)));
    let mut previous_out: Option<(f32, f32)> = None;
    let mut started = false;
    let mut last_closed = false;
    for anchor in points {
        let Some(x) = anchor.get("x").and_then(Value::as_f64) else { continue };
        let Some(y) = anchor.get("y").and_then(Value::as_f64) else { continue };
        let (x, y) = (x as f32, y as f32);
        let control = |name: &str, fallback: (f32, f32)| {
            anchor.get(name).and_then(Value::as_array).and_then(|offset| {
                Some((fallback.0 + offset.first()?.as_f64()? as f32,
                    fallback.1 + offset.get(1)?.as_f64()? as f32))
            }).unwrap_or(fallback)
        };
        let target = rotate(point(
            bounds.origin.x + px(x * scale_x),
            bounds.origin.y + px(y * zoom),
        ));
        if !started {
            path.move_to(target);
            if let Some(builder) = stroke_path.as_mut() { builder.move_to(target); }
            started = true;
        } else {
            let outgoing = previous_out.unwrap_or((x, y));
            let incoming = control("in", (x, y));
            let first = rotate(point(bounds.origin.x + px(outgoing.0 * scale_x),
                bounds.origin.y + px(outgoing.1 * zoom)));
            let second = rotate(point(bounds.origin.x + px(incoming.0 * scale_x),
                bounds.origin.y + px(incoming.1 * zoom)));
            path.cubic_bezier_to(target, first, second);
            if let Some(builder) = stroke_path.as_mut() { builder.cubic_bezier_to(target, first, second); }
        }
        if anchor.get("close").and_then(Value::as_bool) == Some(true) {
            path.close();
            if let Some(builder) = stroke_path.as_mut() { builder.close(); }
            started = false;
            last_closed = true;
            previous_out = None;
            continue;
        }
        last_closed = false;
        previous_out = Some(control("out", (x, y)));
    }
    if started {
        path.close();
        // A stroke keeps an open path open unless it was explicitly closed.
        if last_closed {
            if let Some(builder) = stroke_path.as_mut() { builder.close(); }
        }
    }
    if let Ok(path) = path.build() { window.paint_path(path, with_opacity(color(fill), opacity)); }
    if let (Some(builder), Some((stroke_color, _))) = (stroke_path, stroke) {
        if let Ok(path) = builder.build() { window.paint_path(path, with_opacity(stroke_color, opacity)); }
    }
}

fn node_corner_radii(node: &Node, zoom: f32) -> gpui::Corners<Pixels> {
    let Some(value) = node.extra.get("cornerRadius") else {
        return gpui::Corners::all(px(0.0));
    };
    if let Some(number) = value.as_f64() {
        return gpui::Corners::all(px(number as f32 * zoom));
    }
    let Some(map) = value.as_object() else {
        return gpui::Corners::all(px(0.0));
    };
    let radius = |key: &str| px(map.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32 * zoom);
    gpui::Corners {
        top_left: radius("tl"),
        top_right: radius("tr"),
        bottom_right: radius("br"),
        bottom_left: radius("bl"),
    }
}

fn node_shadows(node: &Node, zoom: f32) -> Vec<gpui::BoxShadow> {
    let effects = node.extra.get("effects");
    let mut shadows = Vec::new();
    let drop_shadow = effects.and_then(|effects| effects.get("shadow"))
        .or_else(|| node.extra.get("shadow"));
    if let Some(shadow) = drop_shadow.and_then(Value::as_object) {
        if shadow.get("enabled").and_then(Value::as_bool) == Some(true) {
            let value = |key: &str| shadow.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32;
            let opacity = shadow.get("opacity").and_then(Value::as_f64)
                .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
            shadows.push(gpui::BoxShadow {
                color: with_opacity(
                    color(shadow.get("color").and_then(Value::as_str).unwrap_or("#000000")),
                    node.opacity * opacity,
                ).into(),
                offset: point(px(value("offsetX") * zoom), px(value("offsetY") * zoom)),
                blur_radius: px(value("blur") * zoom),
                spread_radius: px(value("spread") * zoom),
            });
        }
    }
    if let Some(glow) = effects.and_then(|effects| effects.get("glow")).and_then(Value::as_object) {
        if glow.get("enabled").and_then(Value::as_bool) == Some(true) {
            let value = |key: &str| glow.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32;
            let opacity = glow.get("opacity").and_then(Value::as_f64)
                .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
            shadows.push(gpui::BoxShadow {
                color: with_opacity(
                    color(glow.get("color").and_then(Value::as_str).unwrap_or("#ffd166")),
                    node.opacity * opacity,
                ).into(),
                offset: point(px(0.0), px(0.0)),
                blur_radius: px(value("blur") * zoom),
                spread_radius: px(value("spread") * zoom),
            });
        }
    }
    shadows
}

fn paint_node_quad(window: &mut Window, node: &Node, bounds: Bounds<Pixels>, zoom: f32, rotation: f32) {
    let radii = node_corner_radii(node, zoom);
    if rotation == 0.0 {
        let shadows = node_shadows(node, zoom);
        if !shadows.is_empty() {
            window.paint_shadows(bounds, radii, &shadows);
        }
    }
    let fill_opacity = node.extra.get("fillOpacity").and_then(Value::as_f64).unwrap_or(1.0) as f32;
    let alpha = node.opacity * fill_opacity.clamp(0.0, 1.0);
    let mut gradient = None;
    let mut solid = None;
    visit_node_paints(node, |paint| {
        if gradient.is_none() { gradient = parse_linear_gradient(paint); }
        if solid.is_none() { solid = try_color(paint); }
    });
    let solid = solid.unwrap_or_else(|| color("#808080"));
    if rotation != 0.0 {
        paint_rotated_quad(window, bounds, with_opacity(solid, alpha), rotation);
        return;
    }
    let background: gpui::Background = match gradient {
        Some((angle, (from_position, from), (to_position, to))) => linear_gradient(
            angle,
            linear_color_stop(with_opacity(from, alpha), from_position),
            linear_color_stop(with_opacity(to, alpha), to_position),
        ),
        None => with_opacity(solid, alpha).into(),
    };
    let mut quad = fill(bounds, background);
    quad.corner_radii = radii;
    let stroke = path_stroke(node, zoom);
    let inside = stroke.is_some() && stroke_position(node) == "inside";
    if let Some((stroke_color, width)) = stroke {
        if inside && width > 0.0 {
            quad.border_widths = gpui::Edges::all(px(width));
            quad.border_color = with_opacity(stroke_color, node.opacity).into();
            quad.border_style = BorderStyle::Solid;
        }
    }
    window.paint_quad(quad);
    if stroke.is_some() && !inside {
        paint_shape_stroke(window, node, bounds, zoom);
    }
    paint_inner_effects(window, node, bounds);
}

/// Paint a shape's stroke as a border ring. Covers both the node stroke and
/// the PSD stroke effect, honouring inside/outside/center placement.
fn paint_shape_stroke(window: &mut Window, node: &Node, bounds: Bounds<Pixels>, zoom: f32) {
    let Some((stroke_color, width)) = path_stroke(node, zoom) else { return };
    if width <= 0.0 { return; }
    let expand = match stroke_position(node) {
        "outside" => width,
        "inside" => 0.0,
        _ => width / 2.0,
    };
    let expanded = Bounds::new(
        point(bounds.origin.x - px(expand), bounds.origin.y - px(expand)),
        size(bounds.size.width + px(expand * 2.0), bounds.size.height + px(expand * 2.0)),
    );
    let mut border = fill(expanded, rgba(0x00000000));
    if stroke_position(node) == "inside" {
        border.corner_radii = node_corner_radii(node, zoom);
    }
    border.border_widths = gpui::Edges::all(px(width));
    border.border_color = with_opacity(stroke_color, node.opacity).into();
    border.border_style = BorderStyle::Solid;
    window.paint_quad(border);
}

/// A hex colour (#rgb, #rrggbb or #rrggbbaa), or None for anything else.
fn try_color(value: &str) -> Option<Rgba> {
    let hex = value.trim().trim_start_matches('#');
    let expanded = match hex.len() {
        3 => hex.chars().flat_map(|character| [character, character]).collect::<String>(),
        6 | 8 => hex.to_owned(),
        _ => return None,
    };
    if !expanded.chars().all(|character| character.is_ascii_hexdigit()) {
        return None;
    }
    Some(color(&expanded))
}

fn hex_color(value: Rgba) -> String {
    let packed = u32::from(value) >> 8;
    format!("#{:06x}", packed & 0xffffff)
}

/// Split a CSS function's arguments on top-level commas.
fn split_gradient_arguments(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0i32;
    let mut start = 0;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                parts.push(text[start..index].trim());
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(text[start..].trim());
    parts
}

mod gradient;

// GPUI's live two-stop preview uses the extremes. SVG and PNG consume the
// full gradient separately so the preview cannot truncate exported colours.
fn parse_linear_gradient(value: &str) -> Option<(f32, (f32, Rgba), (f32, Rgba))> {
    let gradient = gradient::parse(value)?;
    Some((gradient.angle, *gradient.stops.first()?, *gradient.stops.last()?))
}

/// Resolved linear gradient of a node: angle and the first/last stops.
pub(crate) fn node_gradient(node: &Node) -> Option<(f32, (f32, Rgba), (f32, Rgba))> {
    node_paints(node).iter().find_map(|paint| parse_linear_gradient(paint))
}

/// Every visible paint of a node, from the fill stack or the legacy fill.
/// Visit the node's paint stack in order without allocating: the common case
/// is one solid colour, and paint_node_quad only needs the first gradient and
/// the first solid colour. Falls back to the legacy fill when the stack is empty.
fn visit_node_paints(node: &Node, mut visit: impl FnMut(&str)) {
    let mut any = false;
    if let Some(fills) = node.extra.get("fills").and_then(Value::as_array) {
        for paint in fills {
            if paint.get("visible").and_then(Value::as_bool) == Some(false) { continue; }
            if let Some(fill) = paint.get("fill").and_then(Value::as_str) {
                any = true;
                visit(fill);
            }
        }
    }
    if !any {
        if let Some(fill) = node.fill.as_deref() { visit(fill); }
    }
}

fn node_paints(node: &Node) -> Vec<String> {
    let mut paints = Vec::new();
    visit_node_paints(node, |paint| paints.push(paint.to_owned()));
    paints
}

fn paint_rotated_quad(window: &mut Window, bounds: Bounds<Pixels>, color: Rgba, degrees: f32) {
    if degrees == 0.0 {
        window.paint_quad(fill(bounds, color));
        return;
    }
    let center_x = f32::from(bounds.origin.x) + f32::from(bounds.size.width) / 2.0;
    let center_y = f32::from(bounds.origin.y) + f32::from(bounds.size.height) / 2.0;
    let (sin, cos) = degrees.to_radians().sin_cos();
    let corners = [
        (f32::from(bounds.origin.x), f32::from(bounds.origin.y)),
        (f32::from(bounds.origin.x) + f32::from(bounds.size.width), f32::from(bounds.origin.y)),
        (f32::from(bounds.origin.x) + f32::from(bounds.size.width), f32::from(bounds.origin.y) + f32::from(bounds.size.height)),
        (f32::from(bounds.origin.x), f32::from(bounds.origin.y) + f32::from(bounds.size.height)),
    ];
    let mut path = PathBuilder::fill();
    for (index, (x, y)) in corners.into_iter().enumerate() {
        let dx = x - center_x;
        let dy = y - center_y;
        let rotated = point(px(center_x + dx * cos - dy * sin), px(center_y + dx * sin + dy * cos));
        if index == 0 { path.move_to(rotated); } else { path.line_to(rotated); }
    }
    path.close();
    if let Ok(path) = path.build() { window.paint_path(path, color); }
}

/// Greedy word wrap using the caller's width measurement. A single word wider
/// than the limit stays on its own line rather than being split.
pub(crate) fn wrap_text(text: &str, max_width: f32, measure: impl Fn(&str) -> f32) -> Vec<String> {
    if max_width <= 0.0 || text.is_empty() { return vec![text.to_owned()]; }
    let mut lines = Vec::new();
    let mut current = String::new();
    for word in text.split_inclusive(' ') {
        let candidate = format!("{current}{word}");
        if current.is_empty() || measure(candidate.trim_end()) <= max_width {
            current = candidate;
        } else {
            lines.push(current.trim_end().to_owned());
            current = word.trim_start().to_owned();
        }
    }
    lines.push(current.trim_end().to_owned());
    lines
}

fn format_time(seconds: f32) -> String {
    let seconds = seconds.max(0.0);
    let minutes = (seconds / 60.0).floor() as u32;
    let remainder = (seconds % 60.0).floor() as u32;
    format!("{minutes}:{remainder:02}")
}

/// Box for a block of text: the widest measured line and the stacked height.
/// A line the text system cannot measure (missing font) falls back to an
/// explicit glyph-advance estimate instead of collapsing to zero.
fn text_box(lines: &[&str], line_height: f32, measure: impl Fn(&str) -> f32) -> (f32, f32) {
    let font_size = (line_height / 1.25).max(1.0);
    let mut width = 0.0f32;
    for line in lines {
        let measured = measure(line);
        let measured = if measured <= 0.0 { fallback_text_width(line, font_size) } else { measured };
        width = width.max(measured);
    }
    (width.max(1.0), (lines.len().max(1) as f32 * line_height).max(1.0))
}

/// Average glyph advance used when no font is available.
fn fallback_text_width(line: &str, font_size: f32) -> f32 {
    line.chars()
        .map(|character| if character.is_whitespace() { 0.3 } else { 0.6 })
        .sum::<f32>() * font_size
}

/// Drop shadow of a text node: (dx, dy, colour, opacity). Blur is not
/// expressible with GPUI glyph painting and is left to the layer canvas.
/// Where a stroke sits relative to the shape: the PSD effect can say inside,
/// outside or center; a node stroke is centered like SVG.
pub(crate) fn stroke_position(node: &Node) -> &str {
    if node.extra.get("stroke").and_then(Value::as_str).is_some() {
        return "center";
    }
    node.extra.get("effects").and_then(|effects| effects.get("stroke"))
        .and_then(|stroke| stroke.get("position")).and_then(Value::as_str)
        .unwrap_or("center")
}

/// Stroke paint of a shape: the node's own stroke wins over the PSD effect.
pub(crate) fn path_stroke(node: &Node, zoom: f32) -> Option<(Rgba, f32)> {
    if let Some(stroke) = node.extra.get("stroke").and_then(Value::as_str) {
        let width = node.extra.get("strokeWidth").and_then(Value::as_f64).unwrap_or(1.0) as f32;
        return (width > 0.0).then(|| (
            try_color(stroke).unwrap_or_else(|| color("#000000")), width * zoom));
    }
    let effect = node.extra.get("effects").and_then(|effects| effects.get("stroke"))
        .filter(|stroke| stroke.get("enabled").and_then(Value::as_bool) == Some(true))?;
    let width = effect.get("width").and_then(Value::as_f64).unwrap_or(0.0) as f32;
    if width <= 0.0 { return None; }
    Some((
        try_color(effect.get("color").and_then(Value::as_str).unwrap_or("#000000"))
            .unwrap_or_else(|| color("#000000")),
        width * zoom,
    ))
}

fn text_shadow(node: &Node, zoom: f32) -> Option<(f32, f32, Rgba, f32)> {
    let shadow = node.extra.get("effects").and_then(|effects| effects.get("shadow"))
        .or_else(|| node.extra.get("shadow"))?;
    if shadow.get("enabled").and_then(Value::as_bool) != Some(true) { return None; }
    let value = |key: &str| shadow.get(key).and_then(Value::as_f64).unwrap_or(0.0) as f32;
    let opacity = shadow.get("opacity").and_then(Value::as_f64)
        .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
    let shadow_color = try_color(shadow.get("color").and_then(Value::as_str).unwrap_or("#000000"))
        .unwrap_or_else(|| color("#000000"));
    Some((value("offsetX") * zoom, value("offsetY") * zoom, shadow_color, opacity))
}

/// Text outline: the node's own stroke wins over the PSD stroke effect.
/// Offsets of the outline approximation. `stroke-width` is the full
/// centered width (SVG and CoreText agree), so the ring smears at half of it.
fn outline_offsets(width: f32) -> [(f32, f32); 8] {
    let radius = width.max(0.0) / 2.0;
    [
        (radius, 0.0), (-radius, 0.0), (0.0, radius), (0.0, -radius),
        (radius, radius), (radius, -radius), (-radius, radius), (-radius, -radius),
    ]
}

pub(crate) fn text_stroke(node: &Node, zoom: f32) -> Option<(Rgba, f32)> {
    if let Some(stroke) = node.extra.get("stroke").and_then(Value::as_str) {
        let width = node.extra.get("strokeWidth").and_then(Value::as_f64).unwrap_or(1.0) as f32;
        return (width > 0.0).then(|| (
            try_color(stroke).unwrap_or_else(|| color("#000000")), width * zoom));
    }
    let effect = node.extra.get("effects").and_then(|effects| effects.get("stroke"))
        .filter(|stroke| stroke.get("enabled").and_then(Value::as_bool) == Some(true))?;
    let width = effect.get("width").and_then(Value::as_f64).unwrap_or(0.0) as f32;
    if width <= 0.0 { return None; }
    Some((
        try_color(effect.get("color").and_then(Value::as_str).unwrap_or("#000000"))
            .unwrap_or_else(|| color("#000000")),
        width * zoom,
    ))
}

/// Scroll offset that keeps row `index` inside the virtual window.
fn scroll_to_reveal(index: usize, scroll: f32, row_height: f32, visible_rows: usize) -> f32 {
    let top = index as f32 * row_height;
    let bottom = top + row_height;
    let viewport = row_height * visible_rows.max(1) as f32;
    if top < scroll {
        top
    } else if bottom > scroll + viewport {
        (bottom - viewport).max(0.0)
    } else {
        scroll
    }
}

/// Next row index from the current selection, clamped to the list.
fn next_layer_index(rows: &[LayerRowData], selected: &str, delta: isize) -> Option<usize> {
    if rows.is_empty() { return None; }
    let Some(current) = rows.iter().position(|row| row.id == selected) else {
        // No selection yet: land on the first or last row.
        return Some(if delta < 0 { rows.len() - 1 } else { 0 });
    };
    let next = (current as isize + delta).clamp(0, rows.len() as isize - 1);
    Some(next as usize)
}

/// One visible layer row: id, nesting depth and whether it can expand.
#[derive(Debug, PartialEq)]
struct LayerRowData {
    id: String,
    depth: usize,
    has_children: bool,
    expanded: bool,
}

/// Flatten the layer tree top-first for the panel, honouring collapsed
/// containers and a name filter (matches keep their ancestors visible).
fn layer_tree_rows(document: &Document, collapsed: &HashSet<String>, query: &str) -> Vec<LayerRowData> {
    let query = query.trim().to_lowercase();
    let mut children: HashMap<&str, Vec<&Node>> = HashMap::new();
    let ids: HashSet<&str> = document.nodes.iter().map(|node| node.id.as_str()).collect();
    let mut roots: Vec<&Node> = Vec::new();
    for node in &document.nodes {
        match node.parent_id.as_deref() {
            // A missing parent is treated as a root instead of vanishing.
            Some(parent) if ids.contains(parent) => children.entry(parent).or_default().push(node),
            _ => roots.push(node),
        }
    }
    fn subtree_matches(node: &Node, children: &HashMap<&str, Vec<&Node>>, query: &str, visited: &mut HashSet<String>) -> bool {
        if !visited.insert(node.id.clone()) { return false; }
        if layer_matches(node, query) { return true; }
        children.get(node.id.as_str()).map(|list| list.iter()
            .any(|child| subtree_matches(child, children, query, visited))).unwrap_or(false)
    }
    fn visit(node: &Node, depth: usize, children: &HashMap<&str, Vec<&Node>>,
             collapsed: &HashSet<String>, query: &str,
             rows: &mut Vec<LayerRowData>, visited: &mut HashSet<String>) {
        // Cycles (or shared parents) visit each node once.
        if !visited.insert(node.id.clone()) { return; }
        let descendants = children.get(node.id.as_str()).map(Vec::as_slice).unwrap_or(&[]);
        if !query.is_empty() && !subtree_matches(node, children, query, &mut HashSet::new()) {
            return;
        }
        // Searching expands everything so matches are visible.
        let expanded = !descendants.is_empty()
            && (!collapsed.contains(&node.id) || !query.is_empty());
        rows.push(LayerRowData {
            id: node.id.clone(),
            depth,
            has_children: !descendants.is_empty(),
            expanded,
        });
        if expanded {
            // Siblings paint top-first, i.e. in reverse document order.
            for child in descendants.iter().rev() {
                visit(child, depth + 1, children, collapsed, query, rows, visited);
            }
        }
    }
    let mut rows = Vec::new();
    let mut visited = HashSet::new();
    for root in roots.iter().rev() {
        visit(root, 0, &children, collapsed, &query, &mut rows, &mut visited);
    }
    rows
}

/// Whether a boolean axis value means "on".
fn boolean_value(value: &str) -> bool {
    matches!(value.to_lowercase().as_str(), "on" | "true" | "yes")
}

/// The other value of a boolean axis.
fn toggled_boolean(values: &[String], current: &str) -> Option<String> {
    let on = boolean_value(current);
    values.iter().find(|value| boolean_value(value) != on).cloned()
}

/// Case-insensitive value search for the axis dropdown.
fn filter_axis_values(values: &[String], query: &str) -> Vec<String> {
    let query = query.trim().to_lowercase();
    values.iter().filter(|value| query.is_empty() || value.to_lowercase().contains(&query)).cloned().collect()
}

/// Keyboard letter to alignment edge.
fn align_label_zh(edge: &str) -> &'static str {
    match edge {
        "left" => "左对齐",
        "center" => "水平居中",
        "right" => "右对齐",
        "top" => "顶对齐",
        "middle" => "垂直居中",
        "bottom" => "底对齐",
        _ => "对齐",
    }
}

fn align_shortcut(edge: &str) -> &'static str {
    match edge {
        "left" => "Alt+L",
        "center" => "Alt+C",
        "right" => "Alt+R",
        "top" => "Alt+T",
        "middle" => "Alt+M",
        "bottom" => "Alt+B",
        _ => "",
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum MenuAction {
    BringToFront,
    SendToBack,
    Group,
    Ungroup,
    CreateComponent,
    Detach,
    Duplicate,
    Delete,
}

/// Next enabled entry, wrapping around.
fn menu_next_index(items: &[(MenuAction, bool)], current: Option<usize>, delta: isize) -> Option<usize> {
    let count = items.len() as isize;
    if count == 0 { return None; }
    let start = current.map(|index| index as isize)
        .unwrap_or(if delta > 0 { count - 1 } else { 0 });
    let mut index = start;
    for _ in 0..count {
        index = (index + delta).rem_euclid(count);
        if items[index as usize].1 { return Some(index as usize); }
    }
    None
}

/// First (or last) enabled entry for Home/End.
fn menu_edge_index(items: &[(MenuAction, bool)], last: bool) -> Option<usize> {
    if last {
        items.iter().rposition(|(_, enabled)| *enabled)
    } else {
        items.iter().position(|(_, enabled)| *enabled)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum NameOutcome {
    Unchanged,
    Renamed,
    Duplicate,
}

/// What committing a rename would do. Empty and unchanged names are no-ops;
/// a name shared with another layer is allowed but reported.
fn rename_outcome(nodes: &[Node], id: &str, draft: &str) -> NameOutcome {
    let draft = draft.trim();
    if draft.is_empty() { return NameOutcome::Unchanged; }
    let current = nodes.iter().find(|node| node.id == id)
        .and_then(|node| node.extra.get("name")).and_then(Value::as_str).unwrap_or("");
    if draft == current { return NameOutcome::Unchanged; }
    if nodes.iter().any(|node| node.id != id
        && node.extra.get("name").and_then(Value::as_str) == Some(draft))
    {
        NameOutcome::Duplicate
    } else {
        NameOutcome::Renamed
    }
}

/// Visual state of a layer row; later variants win.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RowState {
    Default,
    Hover,
    Selected,
    Focused,
    DropBefore,
    DropAfter,
    DropInto,
    Renaming,
}

/// Priority: renaming > drop intent > selected (focused when the tree owns
/// the keyboard) > hover. Hover never implies focus.
fn row_state(selected: bool, hovered: bool, intent: Option<DropPosition>, renaming: bool, focused: bool) -> RowState {
    if renaming { return RowState::Renaming; }
    match intent {
        Some(DropPosition::Before) => RowState::DropBefore,
        Some(DropPosition::After) => RowState::DropAfter,
        Some(DropPosition::Into) => RowState::DropInto,
        None if selected && focused => RowState::Focused,
        None if selected => RowState::Selected,
        None if hovered => RowState::Hover,
        None => RowState::Default,
    }
}

/// Auto-scroll speed near the list edges: (down, 0..1). Only the top half of
/// the first visible row scrolls up and the bottom half of the last scrolls
/// down, faster the closer the pointer is to the edge.
fn auto_scroll_speed(relative: f32, at_top: bool, at_bottom: bool) -> Option<(bool, f32)> {
    let relative = relative.clamp(0.0, 1.0);
    if at_top && relative < 0.5 {
        Some((false, (1.0 - relative).clamp(0.1, 1.0)))
    } else if at_bottom && relative > 0.5 {
        Some((true, relative.clamp(0.1, 1.0)))
    } else {
        None
    }
}


/// Drop intent from the pointer's height in the row and whether the target
/// can contain children.
fn drop_position(relative: f32, can_contain: bool) -> DropPosition {
    let relative = relative.clamp(0.0, 1.0);
    if relative < 0.3 {
        DropPosition::Before
    } else if relative > 0.7 || !can_contain {
        DropPosition::After
    } else {
        DropPosition::Into
    }
}

fn menu_labels(action: MenuAction) -> (&'static str, &'static str) {
    match action {
        MenuAction::BringToFront => ("Bring to front", "置顶"),
        MenuAction::SendToBack => ("Send to back", "置底"),
        MenuAction::Group => ("Group", "编组"),
        MenuAction::Ungroup => ("Ungroup", "解组"),
        MenuAction::CreateComponent => ("Create component", "创建组件"),
        MenuAction::Detach => ("Detach instance", "脱离实例"),
        MenuAction::Duplicate => ("Duplicate", "复制"),
        MenuAction::Delete => ("Delete", "删除"),
    }
}

/// Menu entries with their enabled state for the current selection.
fn context_menu_items(selected: usize, instance: bool) -> Vec<(MenuAction, bool)> {
    vec![
        (MenuAction::BringToFront, selected >= 1),
        (MenuAction::SendToBack, selected >= 1),
        (MenuAction::Group, selected >= 2),
        (MenuAction::Ungroup, selected == 1),
        (MenuAction::CreateComponent, selected >= 1),
        (MenuAction::Detach, instance),
        (MenuAction::Duplicate, selected >= 1),
        (MenuAction::Delete, selected >= 1),
    ]
}

fn align_edge(key: &str) -> Option<&'static str> {
    Some(match key {
        "l" => "left",
        "r" => "right",
        "t" => "top",
        "b" => "bottom",
        "c" => "center",
        "m" => "middle",
        _ => return None,
    })
}

/// Alignment buttons: (glyph, edge, short label).
const ALIGN_BUTTONS: &[(&str, &str, &str)] = &[
    ("\u{21e4}", "left", "L"),
    ("\u{2194}", "center", "C"),
    ("\u{21e5}", "right", "R"),
    ("\u{21e1}", "top", "T"),
    ("\u{2195}", "middle", "M"),
    ("\u{21e3}", "bottom", "B"),
];

/// Display label of a layer row, also used by the search filter.
fn layer_label(node: &Node) -> String {
    node.extra.get("name").and_then(Value::as_str).map(str::to_owned).unwrap_or_else(|| {
        if node.is_frame { format!("Frame · {}", &node.id[..6.min(node.id.len())]) }
        else { format!("{} · {}", node.kind, &node.id[..6.min(node.id.len())]) }
    })
}

/// Case-insensitive, CJK-safe name match. An empty query matches everything.
fn layer_matches(node: &Node, query: &str) -> bool {
    if query.is_empty() { return true; }
    layer_label(node).to_lowercase().contains(query)
}

/// Byte ranges of each line: (start, end) without the newline.
fn line_ranges(text: &str) -> Vec<(usize, usize)> {
    let mut ranges = Vec::new();
    let mut start = 0;
    for (index, character) in text.char_indices() {
        if character == '\n' {
            ranges.push((start, index));
            start = index + 1;
        }
    }
    ranges.push((start, text.len()));
    ranges
}

/// Move the caret one line up or down, keeping the horizontal position when
/// possible. Returns the new byte offset and the column to keep for the next
/// move. `measure` is the shaped width of a line prefix.
fn move_caret_line(text: &str, caret: usize, up: bool, preferred_x: Option<f32>, measure: impl Fn(&str) -> f32) -> (usize, f32) {
    let ranges = line_ranges(text);
    let current = ranges.iter().position(|(start, end)| caret >= *start && caret <= *end).unwrap_or(0);
    let prefix_width = |line: (usize, usize), offset: usize| {
        measure(&text[line.0..(line.0 + offset).min(line.1)])
    };
    let x = preferred_x.unwrap_or_else(|| prefix_width(ranges[current], caret - ranges[current].0));
    let target = if up {
        current.checked_sub(1)
    } else if current + 1 < ranges.len() {
        Some(current + 1)
    } else {
        None
    };
    let Some(target) = target else { return (caret, x) };
    let range = ranges[target];
    let mut best = range.0;
    let mut best_distance = f32::INFINITY;
    let mut offset = 0;
    loop {
        let width = prefix_width(range, offset);
        let distance = (width - x).abs();
        if distance < best_distance {
            best_distance = distance;
            best = range.0 + offset;
        }
        if range.0 + offset >= range.1 { break; }
        offset += text[range.0 + offset..].chars().next().map(char::len_utf8).unwrap_or(1);
    }
    (best, x)
}

/// Apply a key to a simple single-buffer editor. Returns whether the text
/// changed; `anchor` follows the caret unless shift is held.
fn apply_edit_key(text: &mut String, caret: &mut usize, anchor: &mut usize, key: &str, shift: bool) -> bool {
    let mut changed = false;
    let selection = (*anchor != *caret)
        .then(|| ((*anchor).min(*caret), (*anchor).max(*caret)));
    let replaces = matches!(key, "backspace" | "delete") || key.chars().count() == 1;
    if let (Some((start, end)), true) = (selection, replaces) {
        text.replace_range(start..end, "");
        *caret = start;
        *anchor = start;
        changed = true;
        // Backspace/delete with a selection only remove that selection.
        if matches!(key, "backspace" | "delete") {
            return true;
        }
    }
    match key {
        "left" => *caret = previous_boundary(text, *caret),
        "right" => *caret = next_boundary(text, *caret),
        "home" => *caret = 0,
        "end" => *caret = text.len(),
        "backspace" => {
            let start = previous_boundary(text, *caret);
            if start < *caret {
                text.replace_range(start..*caret, "");
                *caret = start;
                changed = true;
            }
        }
        "delete" => {
            let end = next_boundary(text, *caret);
            if end > *caret {
                text.replace_range(*caret..end, "");
                changed = true;
            }
        }
        key if key.chars().count() == 1 => {
            text.insert_str(*caret, key);
            *caret += key.len();
            changed = true;
        }
        _ => {}
    }
    if !shift {
        *anchor = *caret;
    }
    changed
}

fn previous_boundary(text: &str, index: usize) -> usize {
    text[..index.min(text.len())].char_indices().next_back().map(|(index, _)| index).unwrap_or(0)
}

fn next_boundary(text: &str, index: usize) -> usize {
    text[index.min(text.len())..].char_indices().nth(1)
        .map(|(offset, _)| index + offset).unwrap_or(text.len())
}

/// Horizontal inset of a rounded corner at `dy` pixels from its edge.
fn corner_inset(radius: f32, dy: f32) -> f32 {
    let radius = radius.max(0.0);
    let dy = dy.clamp(0.0, radius);
    radius - (radius * radius - (radius - dy).powi(2)).max(0.0).sqrt()
}

/// Sub-image for a crop and/or opacity, cached by all three inputs. The
/// decoded buffer is BGRA, so the alpha channel is byte 3.
fn styled_image(
    cache: &RefCell<HashMap<String, Arc<RenderImage>>>,
    asset_id: &str,
    image: &Arc<RenderImage>,
    crop: Option<(f32, f32, f32, f32)>,
    opacity: f32,
) -> Option<Arc<RenderImage>> {
    let opacity = opacity.clamp(0.0, 1.0);
    if crop.is_none() && opacity >= 0.999 {
        return Some(image.clone());
    }
    let key = format!("{asset_id}:{crop:?}:{opacity:.2}");
    if let Some(cached) = cache.borrow().get(&key) {
        return Some(cached.clone());
    }
    let size = image.size(0);
    let (width, height) = (size.width.0, size.height.0);
    if width <= 0 || height <= 0 {
        return None;
    }
    let (left, top, crop_width, crop_height) = match crop {
        Some((x, y, w, h)) => {
            let left = (x.round() as i32).clamp(0, width - 1);
            let top = (y.round() as i32).clamp(0, height - 1);
            (left, top, (w.round() as i32).clamp(1, width - left), (h.round() as i32).clamp(1, height - top))
        }
        None => (0, 0, width, height),
    };
    let source = image.as_bytes(0)?;
    let mut pixels = Vec::with_capacity((crop_width * crop_height * 4) as usize);
    for row in 0..crop_height {
        let start = (((top + row) * width + left) * 4) as usize;
        let end = start + (crop_width * 4) as usize;
        pixels.extend_from_slice(source.get(start..end)?);
    }
    if opacity < 0.999 {
        for pixel in pixels.chunks_exact_mut(4) {
            pixel[3] = (f32::from(pixel[3]) * opacity).round() as u8;
        }
    }
    let buffer = image::RgbaImage::from_raw(crop_width as u32, crop_height as u32, pixels)?;
    let result = Arc::new(RenderImage::new([Frame::new(buffer)]));
    cache.borrow_mut().insert(key, result.clone());
    Some(result)
}

/// Paint an image clipped to a rounded rect. GPUI masks are rectangular, so
/// the corner zones are painted in horizontal bands inset by the corner
/// profile; the middle is a single masked paint.
fn paint_rounded_image(window: &mut Window, bounds: Bounds<Pixels>, image: &Arc<RenderImage>, radius: f32) {
    let radius = radius
        .min(f32::from(bounds.size.width) / 2.0)
        .min(f32::from(bounds.size.height) / 2.0)
        .max(0.0);
    let paint_band = |window: &mut Window, band: Bounds<Pixels>| {
        window.with_content_mask(Some(ContentMask { bounds: band }), |window| {
            let _ = window.paint_image(bounds, Default::default(), image.clone(), 0, false);
        });
    };
    if radius <= 0.5 {
        let _ = window.paint_image(bounds, Default::default(), image.clone(), 0, false);
        return;
    }
    paint_band(window, Bounds::new(
        point(bounds.origin.x, bounds.origin.y + px(radius)),
        size(bounds.size.width, bounds.size.height - px(radius * 2.0)),
    ));
    let step = 2.0f32;
    let mut dy = 0.0;
    while dy < radius {
        let height = step.min(radius - dy);
        let inset = corner_inset(radius, dy + height / 2.0);
        let width = bounds.size.width - px(inset * 2.0);
        paint_band(window, Bounds::new(
            point(bounds.origin.x + px(inset), bounds.origin.y + px(dy)),
            size(width, px(height))));
        paint_band(window, Bounds::new(
            point(bounds.origin.x + px(inset), bounds.origin.y + bounds.size.height - px(dy + height)),
            size(width, px(height))));
        dy += height;
    }
}

/// Snap one axis to the closest target or grid line within tolerance.
/// Returns the (possibly snapped) value and the line that was used.
fn snap_axis(value: f32, targets: &[f32], tolerance: f32, grid_origin: f32, grid_step: f32) -> (f32, Option<f32>) {
    let mut best: Option<(f32, f32)> = None;
    for target in targets {
        let distance = (target - value).abs();
        if distance <= tolerance && best.is_none_or(|(best_distance, _)| distance < best_distance) {
            best = Some((distance, *target));
        }
    }
    if grid_step > 0.0 {
        let grid = ((value - grid_origin) / grid_step).round() * grid_step + grid_origin;
        let distance = (grid - value).abs();
        if distance <= tolerance && best.is_none_or(|(best_distance, _)| distance < best_distance) {
            best = Some((distance, grid));
        }
    }
    match best {
        Some((_, target)) => (target, Some(target)),
        None => (value, None),
    }
}

/// Screen-space snap lines while dragging an anchor: the path's other anchors
/// plus every visible node's edges and centers.
fn anchor_snap_targets(path: &Node, document: &Document, bounds: Bounds<Pixels>, origin: Bounds<Pixels>, pan: Point<Pixels>, zoom: f32) -> (Vec<f32>, Vec<f32>) {
    let mut xs = Vec::new();
    let mut ys = Vec::new();
    for anchor in path.pen_anchors() {
        let position = EditorView::anchor_screen(path, anchor.x, anchor.y, bounds, zoom);
        xs.push(f32::from(position.x));
        ys.push(f32::from(position.y));
    }
    for node in &document.nodes {
        if !node.visible || node.is_mask() {
            continue;
        }
        let left = f32::from(origin.origin.x + pan.x) + node.x * zoom;
        let top = f32::from(origin.origin.y + pan.y) + node.y * zoom;
        let width = node.width * zoom;
        let height = node.height * zoom;
        xs.extend([left, left + width / 2.0, left + width]);
        ys.extend([top, top + height / 2.0, top + height]);
    }
    (xs, ys)
}

/// Rows of the layer list to build: (first, end, spacer above, spacer below).
const MAX_VISIBLE_ROWS: usize = 40;

fn visible_row_window(total: usize, scroll: f32, row_height: f32, max_visible: usize) -> (usize, usize, f32, f32) {
    if total == 0 {
        return (0, 0, 0.0, 0.0);
    }
    let row_height = row_height.max(1.0);
    let scroll = scroll.max(0.0);
    let start = ((scroll / row_height).floor() as usize).min(total - 1);
    let end = (start + max_visible.max(1)).min(total);
    let top = start as f32 * row_height;
    let bottom = (total - end) as f32 * row_height;
    (start, end, top, bottom)
}

fn caret_line(lines: &[(String, usize)], caret: usize) -> Option<usize> {
    lines.iter().position(|(line, start)| caret >= *start && caret <= start + line.len())
}

/// Split a buffer at the IME marked range: (before, marked, after).
fn marked_parts<'a>(text: &'a str, marked: Option<&std::ops::Range<usize>>) -> (&'a str, &'a str, &'a str) {
    match marked {
        Some(range) if range.start <= range.end && range.end <= text.len()
            && text.is_char_boundary(range.start) && text.is_char_boundary(range.end) =>
        {
            (&text[..range.start], &text[range.start..range.end], &text[range.end..])
        }
        _ => (text, "", ""),
    }
}

/// Text with the composing part tinted, like the canvas marked range.
fn marked_text_element(text: &str, marked: Option<&std::ops::Range<usize>>) -> Div {
    let (before, composing, after) = marked_parts(text, marked);
    div()
        .flex()
        .items_center()
        .when(!before.is_empty(), |this| this.child(before.to_owned()))
        .when(!composing.is_empty(), |this| {
            this.child(div().bg(rgb(0x5a3a2a)).child(composing.to_owned()))
        })
        .when(!after.is_empty(), |this| this.child(after.to_owned()))
}

/// Stable key for a shaped line: text plus everything that changes its layout.
fn shape_key(text: &str, font_size: f32, family: &str, weight: f32, italic: bool, variant: u64) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    font_size.to_bits().hash(&mut hasher);
    family.hash(&mut hasher);
    weight.to_bits().hash(&mut hasher);
    italic.hash(&mut hasher);
    variant.hash(&mut hasher);
    hasher.finish()
}

/// Variant half of the cache key for an unsegmented canvas text line. The text,
/// font size, family, weight and italic flag are shape_key arguments, so this
/// covers what is left: the resolved colour and the decoration flags. A zoom,
/// an edit, a colour change or toggling underline therefore all invalidate it.
fn plain_text_variant(color: Hsla, underline: bool, strikethrough: bool, scale: f32) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    "plain".hash(&mut hasher);
    for part in [color.h, color.s, color.l, color.a] { part.to_bits().hash(&mut hasher); }
    underline.hash(&mut hasher);
    strikethrough.hash(&mut hasher);
    // A shaped line is tied to the window's text system, so a scale change
    // (DPI move) must miss instead of painting an old rasterization.
    scale.to_bits().hash(&mut hasher);
    hasher.finish()
}

/// Bounded cache of shaped lines so a repaint does not re-shape unchanged text.
struct ShapeCache {
    entries: RefCell<HashMap<u64, gpui::ShapedLine>>,
    hits: std::cell::Cell<usize>,
    misses: std::cell::Cell<usize>,
    /// Full-map clears caused by the size limit; each clear forces reshaping.
    clears: std::cell::Cell<usize>,
    limit: usize,
}

/// Counters of the direct-window text path. Only what the editor can see is
/// counted: GPUI's font lookup, glyph raster and submission are internal.
#[derive(Default)]
struct TextStats {
    /// Lines painted through the plain (undecorated, unselected) path.
    plain_lines: std::cell::Cell<usize>,
    /// Plain lines shaped without the cache because zoom had just changed.
    zoom_bypass: std::cell::Cell<usize>,
    /// Line-cache lookups (wrapped layout) and their measured time.
    layout_ns: std::cell::Cell<u64>,
    /// Time spent obtaining a shaped line for the plain text path (cache hit
    /// or a fresh shape_line).
    shape_ns: std::cell::Cell<u64>,
    /// Time spent in GPUI's line paint (glyph placement, raster and submit).
    paint_ns: std::cell::Cell<u64>,
}

impl Default for ShapeCache {
    fn default() -> Self { Self::with_limit(SHAPE_CACHE_LIMIT) }
}

const SHAPE_CACHE_LIMIT: usize = 512;
/// The plain canvas text path can cache every visible line, so a pan frame is
/// all hits; the editing/shadow/stroke caches stay at the smaller limit.
const PLAIN_SHAPE_CACHE_LIMIT: usize = 4096;

/// Identity of a cached page raster. Zoom is part of the key, so a stretched
/// preview can never pass as the settled image.
#[derive(Clone, Debug, PartialEq, Eq)]
struct RasterKey {
    revision: u64,
    assets: u64,
    dpr: u32,
    page: Option<String>,
    zoom: u32,
}

/// Content identity of the installed assets. Hashing happens when assets are
/// installed, never on a paint.
fn asset_fingerprint(assets: &[Asset]) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    for asset in assets {
        asset.id.hash(&mut hasher);
        asset.mime.hash(&mut hasher);
        asset.bytes.hash(&mut hasher);
    }
    std::hash::Hasher::finish(&hasher)
}

impl RasterKey {
    fn new(document: &Document, assets: u64, dpr: f32, zoom: f32) -> Self {
        Self {
            revision: document.revision(),
            assets,
            dpr: dpr.to_bits(),
            page: document.active_page_id(),
            zoom: zoom.to_bits(),
        }
    }

    /// Same document content, assets and page: a parsed scene survives zoom,
    /// pan and display-density changes.
    fn same_scene(&self, other: &Self) -> bool {
        self.revision == other.revision && self.assets == other.assets && self.page == other.page
    }

    /// Same document, page and display density, only the zoom differs.
    #[allow(dead_code)] // used by the preview tests
    fn same_view(&self, other: &Self) -> bool {
        self.same_scene(other) && self.dpr == other.dpr
    }
}

/// Device-pixel size of one preview tile.
const TILE_SIZE: u32 = 512;
/// Tiles kept at once; one 512² RGBA tile is 1 MiB.
const MAX_TILES: usize = 96;

/// High-resolution tiles for one camera identity, in document space.
struct TileSet {
    key: RasterKey,
    /// Bitmap pixels per document unit.
    scale: f32,
    tiles: HashMap<(i32, i32), Arc<RenderImage>>,
}

/// Tile indices covering the visible viewport, clamped to the page.
fn visible_tiles(width: f32, height: f32, viewport: (f32, f32, f32, f32), scale: f32) -> Vec<(i32, i32)> {
    let (x, y, w, h) = viewport;
    let tile = TILE_SIZE as f32;
    let max_col = ((width * scale) / tile).ceil() as i32;
    let max_row = ((height * scale) / tile).ceil() as i32;
    if max_col <= 0 || max_row <= 0 { return Vec::new(); }
    let col0 = ((x * scale) / tile).floor() as i32;
    let row0 = ((y * scale) / tile).floor() as i32;
    let col1 = (((x + w) * scale) / tile).floor() as i32;
    let row1 = (((y + h) * scale) / tile).floor() as i32;
    let mut tiles = Vec::new();
    for row in row0.max(0)..=row1.min(max_row - 1) {
        for col in col0.max(0)..=col1.min(max_col - 1) {
            tiles.push((col, row));
        }
    }
    tiles
}

/// Scheduling state for the debounced tile renderer. At most one render is in
/// flight; a failed key is not retried until the camera or content changes.
#[derive(Default)]
struct RasterPending {
    pending: Option<RasterKey>,
    failed: Option<RasterKey>,
}

impl RasterPending {
    /// Reserve the key for one render. `false` means a render is already in
    /// flight or the last attempt for this key failed.
    fn begin(&mut self, key: &RasterKey) -> bool {
        if self.pending.as_ref() == Some(key) { return false; }
        if self.failed.as_ref() == Some(key) { return false; }
        self.failed = None;
        self.pending = Some(key.clone());
        true
    }

    /// Release the reservation. A stale task (older generation) must not clear
    /// a newer reservation, even when an A-B-A camera sequence reuses the key.
    fn finish(&mut self, key: &RasterKey, task_generation: u64, current_generation: u64, outcome: TileOutcome) -> bool {
        if task_generation != current_generation { return false; }
        if self.pending.as_ref() == Some(key) { self.pending = None; }
        match outcome {
            TileOutcome::Failed => self.failed = Some(key.clone()),
            TileOutcome::Empty | TileOutcome::Installed => {
                if self.failed.as_ref() == Some(key) { self.failed = None; }
            }
        }
        true
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum TileOutcome { Installed, Empty, Failed }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum TileCoverage { None, Partial, Full }

/// What the cached tiles cover of the current viewport. `any_visible` is a
/// cached tile intersecting the viewport; `needed_present` counts current
/// camera tiles already cached.
fn tile_coverage(any_visible: bool, needed_present: usize, needed_total: usize) -> TileCoverage {
    if !any_visible { TileCoverage::None }
    else if needed_present == needed_total { TileCoverage::Full }
    else { TileCoverage::Partial }
}

/// Whether cached tiles may be shown this frame, and whether they are sharp.
/// At the exact camera a partial set leaves holes, so the direct painter takes
/// over; a stretched set may show partial coverage while zooming.
fn tile_frame(coverage: TileCoverage, exact_camera: bool) -> (bool, bool) {
    let painted = coverage == TileCoverage::Full
        || (coverage == TileCoverage::Partial && !exact_camera);
    (painted, coverage == TileCoverage::Full)
}

/// One parsed SVG scene, valid for a document revision, asset set and page.
struct RasterScene {
    key: RasterKey,
    tree: std::sync::Arc<resvg::usvg::Tree>,
}

/// The cached scene when it still matches this camera's content identity.
fn cached_scene_tree(scene: Option<&RasterScene>, key: &RasterKey) -> Option<std::sync::Arc<resvg::usvg::Tree>> {
    scene.filter(|scene| scene.key.same_scene(key)).map(|scene| scene.tree.clone())
}

/// One-entry cache for the flattened layer tree. Keyed by document revision,
/// collapsed set and query: selection, hover and focus never invalidate it.
#[derive(Default)]
struct TreeRowsCache {
    entry: RefCell<Option<(u64, std::rc::Rc<Vec<LayerRowData>>)>>,
    hits: std::cell::Cell<usize>,
    misses: std::cell::Cell<usize>,
}

impl TreeRowsCache {
    fn get(&self, key: u64, build: impl FnOnce() -> Vec<LayerRowData>) -> std::rc::Rc<Vec<LayerRowData>> {
        if let Some((cached, rows)) = self.entry.borrow().as_ref() {
            if *cached == key {
                self.hits.set(self.hits.get() + 1);
                return rows.clone();
            }
        }
        self.misses.set(self.misses.get() + 1);
        let rows = std::rc::Rc::new(build());
        *self.entry.borrow_mut() = Some((key, rows.clone()));
        rows
    }
}
const LINE_CACHE_LIMIT: usize = 128;

/// Wrapped line splits keyed by content and layout. Selection and caret are
/// not part of the key, so moving them reuses the lines.
/// Resolved style of one segment of a rich text line.
#[derive(Clone, Debug, PartialEq)]
struct SegmentDescriptor {
    text: String,
    family: String,
    size: f32,
    weight: f32,
    italic: bool,
    color: Rgba,
    underline: bool,
    strikethrough: bool,
    selected: bool,
}

/// Split a line at run and selection edges and resolve each segment's style.
/// This is the cheap half of drawing; shaping is cached separately.
#[allow(clippy::too_many_arguments)]
fn segment_descriptors(node: &Node, runs: &[crate::document::TextRun], content: &str,
    line_start: usize, line_end: usize, selection: (usize, usize)) -> Vec<SegmentDescriptor>
{
    let mut boundaries = vec![line_start, line_end];
    for run in runs {
        for edge in [run.start, run.end] {
            if edge > line_start && edge < line_end { boundaries.push(edge); }
        }
    }
    if selection.0 < selection.1 {
        for edge in [selection.0, selection.1] {
            if edge > line_start && edge < line_end { boundaries.push(edge); }
        }
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    boundaries.windows(2).filter(|pair| pair[1] > pair[0]).map(|pair| {
        let (start, end) = (pair[0], pair[1]);
        let style = runs.iter().find(|run| start >= run.start && start < run.end).map(|run| run.style.clone());
        let value = |key: &str| style.as_ref().and_then(|style| style.get(key));
        let text = apply_text_case(content.get(start..end).unwrap_or(""),
            node.extra.get("textCase").and_then(Value::as_str));
        let family = value("fontFamily").and_then(Value::as_str).map(str::to_owned)
            .or_else(|| node.extra.get("fontFamily").and_then(Value::as_str).map(str::to_owned))
            .unwrap_or_else(|| ".SystemUIFont".to_owned());
        let family = emoji_fallback_family(&text, &family);
        let size = value("fontSize").and_then(Value::as_f64).map(|value| value as f32)
            .or_else(|| node.extra.get("fontSize").and_then(Value::as_f64).map(|value| value as f32))
            .unwrap_or(16.0);
        let weight = font_weight_value(value("fontWeight"), font_weight(node));
        let italic = value("italic").and_then(Value::as_bool)
            .unwrap_or_else(|| node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false));
        let color = value("fill").and_then(Value::as_str).map(|value| color(value))
            .or_else(|| node.fill.as_deref().map(|value| color(value)))
            .unwrap_or_else(|| color("#191919"));
        SegmentDescriptor {
            text,
            family,
            size,
            weight,
            italic,
            color,
            underline: value("underline").and_then(Value::as_bool)
                .unwrap_or_else(|| node.extra.get("underline").and_then(Value::as_bool).unwrap_or(false)),
            strikethrough: value("strikethrough").and_then(Value::as_bool)
                .unwrap_or_else(|| node.extra.get("strikethrough").and_then(Value::as_bool).unwrap_or(false)),
            selected: selection.0 < selection.1 && start >= selection.0 && start < selection.1,
        }
    }).collect()
}

/// Bounded cache of segment descriptors, separate from the shaped lines.
#[derive(Default)]
struct SegmentCache {
    entries: RefCell<HashMap<u64, Vec<SegmentDescriptor>>>,
    order: RefCell<std::collections::VecDeque<u64>>,
    hits: std::cell::Cell<usize>,
    misses: std::cell::Cell<usize>,
}

const SEGMENT_CACHE_LIMIT: usize = 128;

impl SegmentCache {
    fn get_or_insert(&self, key: u64, build: impl FnOnce() -> Vec<SegmentDescriptor>) -> Vec<SegmentDescriptor> {
        if let Some(cached) = self.entries.borrow().get(&key) {
            self.hits.set(self.hits.get() + 1);
            return cached.clone();
        }
        self.misses.set(self.misses.get() + 1);
        let value = build();
        let mut entries = self.entries.borrow_mut();
        let mut order = self.order.borrow_mut();
        if entries.len() >= SEGMENT_CACHE_LIMIT {
            if let Some(oldest) = order.pop_front() { entries.remove(&oldest); }
        }
        order.push_back(key);
        entries.insert(key, value.clone());
        value
    }
}

#[derive(Default)]
struct LineCache {
    entries: RefCell<HashMap<u64, std::rc::Rc<Vec<(String, usize)>>>>,
    order: RefCell<std::collections::VecDeque<u64>>,
    hits: std::cell::Cell<usize>,
    misses: std::cell::Cell<usize>,
}

impl LineCache {
    fn get_or_insert(&self, key: u64, build: impl FnOnce() -> Vec<(String, usize)>) -> std::rc::Rc<Vec<(String, usize)>> {
        if let Some(cached) = self.entries.borrow().get(&key) {
            self.hits.set(self.hits.get() + 1);
            return cached.clone();
        }
        self.misses.set(self.misses.get() + 1);
        let value = std::rc::Rc::new(build());
        let mut entries = self.entries.borrow_mut();
        let mut order = self.order.borrow_mut();
        if entries.len() >= LINE_CACHE_LIMIT {
            if let Some(oldest) = order.pop_front() { entries.remove(&oldest); }
        }
        order.push_back(key);
        entries.insert(key, value.clone());
        value
    }
}

/// Per-frame clip results keyed by node for one generation (content plus
/// viewport). A new generation drops everything, so stale clips never survive.
#[derive(Default)]
struct ClipCache {
    entries: RefCell<HashMap<u64, Option<Bounds<Pixels>>>>,
    generation: std::cell::Cell<u64>,
    hits: std::cell::Cell<usize>,
    misses: std::cell::Cell<usize>,
}

impl ClipCache {
    fn get(&self, key: u64, generation: u64, build: impl FnOnce() -> Option<Bounds<Pixels>>) -> Option<Bounds<Pixels>> {
        if self.generation.get() != generation {
            self.entries.borrow_mut().clear();
            self.generation.set(generation);
        }
        if let Some(cached) = self.entries.borrow().get(&key) {
            self.hits.set(self.hits.get() + 1);
            return *cached;
        }
        self.misses.set(self.misses.get() + 1);
        let value = build();
        self.entries.borrow_mut().insert(key, value);
        value
    }
}

impl ShapeCache {
    fn with_limit(limit: usize) -> Self {
        Self {
            entries: RefCell::new(HashMap::new()),
            hits: std::cell::Cell::new(0),
            misses: std::cell::Cell::new(0),
            clears: std::cell::Cell::new(0),
            limit,
        }
    }

    fn get_or_insert(&self, key: u64, shape: impl FnOnce() -> gpui::ShapedLine) -> gpui::ShapedLine {
        if let Some(cached) = self.entries.borrow().get(&key) {
            self.hits.set(self.hits.get() + 1);
            return cached.clone();
        }
        self.misses.set(self.misses.get() + 1);
        let line = shape();
        let mut entries = self.entries.borrow_mut();
        if entries.len() >= self.limit {
            entries.clear();
            self.clears.set(self.clears.get() + 1);
        }
        entries.insert(key, line.clone());
        line
    }
}

/// Zoom around a screen point: the document point under it must not move.
fn zoom_around(zoom: f32, pan: (f32, f32), position: (f32, f32), origin: (f32, f32), factor: f32) -> (f32, (f32, f32)) {
    let document_x = (position.0 - origin.0 - pan.0) / zoom.max(f32::EPSILON);
    let document_y = (position.1 - origin.1 - pan.1) / zoom.max(f32::EPSILON);
    let next_zoom = (zoom * factor).clamp(0.05, 16.0);
    (
        next_zoom,
        (position.0 - origin.0 - document_x * next_zoom,
         position.1 - origin.1 - document_y * next_zoom),
    )
}

/// Autosave only when the document changed and the last write is old enough.
fn should_autosave(last_revision: Option<u64>, revision: u64, elapsed: std::time::Duration) -> bool {
    last_revision != Some(revision) && elapsed >= std::time::Duration::from_secs(5)
}

/// One documented binding. The key string is what the handler listens for;
/// the labels are shown in both languages.
pub(crate) struct Shortcut {
    pub keys: &'static str,
    pub group: &'static str,
    pub label_en: &'static str,
    pub label_zh: &'static str,
}

pub(crate) const SHORTCUTS: &[Shortcut] = &[
    Shortcut { keys: "?", group: "View", label_en: "Shortcut panel", label_zh: "快捷键面板" },
    Shortcut { keys: "Cmd+/", group: "View", label_en: "Shortcut panel", label_zh: "快捷键面板" },
    Shortcut { keys: "Cmd+F", group: "View", label_en: "Search layers", label_zh: "搜索图层" },
    Shortcut { keys: "Cmd+S", group: "File", label_en: "Save", label_zh: "保存" },
    Shortcut { keys: "Cmd+O", group: "File", label_en: "Open", label_zh: "打开" },
    Shortcut { keys: "Cmd+E", group: "File", label_en: "Export SVG", label_zh: "导出 SVG" },
    Shortcut { keys: "Cmd+Shift+E", group: "File", label_en: "Export PNG", label_zh: "导出 PNG" },
    Shortcut { keys: "Cmd+Z", group: "Edit", label_en: "Undo", label_zh: "撤销" },
    Shortcut { keys: "Cmd+Shift+Z", group: "Edit", label_en: "Redo", label_zh: "重做" },
    Shortcut { keys: "Cmd+A", group: "Layers", label_en: "Select all", label_zh: "全选" },
    Shortcut { keys: "Cmd+D", group: "Edit", label_en: "Duplicate", label_zh: "复制" },
    Shortcut { keys: "Cmd+C", group: "Edit", label_en: "Copy", label_zh: "拷贝" },
    Shortcut { keys: "Cmd+V", group: "Edit", label_en: "Paste", label_zh: "粘贴" },
    Shortcut { keys: "Cmd+X", group: "Edit", label_en: "Cut", label_zh: "剪切" },
    Shortcut { keys: "Cmd+G", group: "Layers", label_en: "Group", label_zh: "编组" },
    Shortcut { keys: "Cmd+Shift+G", group: "Layers", label_en: "Ungroup", label_zh: "解组" },
    Shortcut { keys: "Cmd+]", group: "Layers", label_en: "Bring forward", label_zh: "上移一层" },
    Shortcut { keys: "Cmd+[", group: "Layers", label_en: "Send backward", label_zh: "下移一层" },
    Shortcut { keys: "Alt+L/R/T/B", group: "Layers", label_en: "Align edges", label_zh: "对齐边缘" },
    Shortcut { keys: "Alt+C/M", group: "Layers", label_en: "Align centers", label_zh: "对齐中心" },
    Shortcut { keys: "Alt+H/V", group: "Layers", label_en: "Distribute", label_zh: "等间距分布" },
    Shortcut { keys: "Alt+,/", group: "Layers", label_en: "Rotate 15 degrees", label_zh: "旋转 15 度" },
    Shortcut { keys: "Alt+U/S/I/X", group: "Layers", label_en: "Boolean ops", label_zh: "布尔运算" },
    Shortcut { keys: "Cmd+Alt+K", group: "Layers", label_en: "Create component", label_zh: "创建组件" },
    Shortcut { keys: "Cmd+Alt+D", group: "Layers", label_en: "Detach instance", label_zh: "脱离实例" },
    Shortcut { keys: "R", group: "Tools", label_en: "Rectangle", label_zh: "矩形" },
    Shortcut { keys: "F", group: "Tools", label_en: "Frame", label_zh: "画板" },
    Shortcut { keys: "E", group: "Tools", label_en: "Ellipse", label_zh: "椭圆" },
    Shortcut { keys: "T", group: "Tools", label_en: "Text", label_zh: "文字" },
    Shortcut { keys: "P", group: "Tools", label_en: "Pen tool", label_zh: "钢笔" },
    Shortcut { keys: "Enter", group: "Text", label_en: "Edit text or finish path", label_zh: "编辑文字/结束路径" },
    Shortcut { keys: "C", group: "Layers", label_en: "Close or reopen path", label_zh: "闭合或重开路径" },
    Shortcut { keys: "Delete", group: "Layers", label_en: "Delete selection", label_zh: "删除" },
    Shortcut { keys: "Arrows", group: "Layers", label_en: "Nudge (Shift 10px)", label_zh: "微移（Shift 10 像素）" },
    Shortcut { keys: "Space", group: "View", label_en: "Play or pause video", label_zh: "播放/暂停视频" },
    Shortcut { keys: "0", group: "View", label_en: "Fit page", label_zh: "适应页面" },
    Shortcut { keys: "1", group: "View", label_en: "Zoom 100%", label_zh: "缩放 100%" },
    Shortcut { keys: "2", group: "View", label_en: "Zoom to selection", label_zh: "缩放到选区" },
    Shortcut { keys: "[", group: "View", label_en: "Smaller snap tolerance", label_zh: "减小吸附容差" },
    Shortcut { keys: "]", group: "View", label_en: "Larger snap tolerance", label_zh: "增大吸附容差" },
    Shortcut { keys: "Esc", group: "View", label_en: "Cancel current mode", label_zh: "取消当前模式" },
];

/// Commands resolved from the shared binding table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Command {
    Save,
    Open,
    ExportSvg,
    ExportPng,
    Undo,
    Redo,
    SelectAll,
    Duplicate,
    Detach,
    Copy,
    Cut,
    Paste,
    Group,
    Ungroup,
    Search,
    Palette,
    AddRect,
    AddFrame,
    AddEllipse,
    AddText,
    TogglePen,
    TogglePlayback,
    ZoomFit,
    Zoom100,
    ZoomSelection,
    SnapLess,
    SnapMore,
}

/// A key plus modifiers that resolves to a command. This is the single source
/// for both dispatch and the documented key string.
pub(crate) struct Binding {
    pub key: &'static str,
    pub platform: bool,
    pub shift: bool,
    pub alt: bool,
    pub command: Command,
}

pub(crate) const BINDINGS: &[Binding] = &[
    Binding { key: "s", platform: true, shift: false, alt: false, command: Command::Save },
    Binding { key: "o", platform: true, shift: false, alt: false, command: Command::Open },
    Binding { key: "e", platform: true, shift: false, alt: false, command: Command::ExportSvg },
    Binding { key: "e", platform: true, shift: true, alt: false, command: Command::ExportPng },
    Binding { key: "z", platform: true, shift: false, alt: false, command: Command::Undo },
    Binding { key: "z", platform: true, shift: true, alt: false, command: Command::Redo },
    Binding { key: "a", platform: true, shift: false, alt: false, command: Command::SelectAll },
    Binding { key: "d", platform: true, shift: false, alt: false, command: Command::Duplicate },
    Binding { key: "d", platform: true, shift: false, alt: true, command: Command::Detach },
    Binding { key: "c", platform: true, shift: false, alt: false, command: Command::Copy },
    Binding { key: "x", platform: true, shift: false, alt: false, command: Command::Cut },
    Binding { key: "v", platform: true, shift: false, alt: false, command: Command::Paste },
    Binding { key: "g", platform: true, shift: false, alt: false, command: Command::Group },
    Binding { key: "g", platform: true, shift: true, alt: false, command: Command::Ungroup },
    Binding { key: "f", platform: true, shift: false, alt: false, command: Command::Search },
    Binding { key: "/", platform: true, shift: false, alt: false, command: Command::Palette },
    Binding { key: "r", platform: false, shift: false, alt: false, command: Command::AddRect },
    Binding { key: "f", platform: false, shift: false, alt: false, command: Command::AddFrame },
    Binding { key: "e", platform: false, shift: false, alt: false, command: Command::AddEllipse },
    Binding { key: "t", platform: false, shift: false, alt: false, command: Command::AddText },
    Binding { key: "p", platform: false, shift: false, alt: false, command: Command::TogglePen },
    Binding { key: "space", platform: false, shift: false, alt: false, command: Command::TogglePlayback },
    Binding { key: "0", platform: false, shift: false, alt: false, command: Command::ZoomFit },
    Binding { key: "1", platform: false, shift: false, alt: false, command: Command::Zoom100 },
    Binding { key: "2", platform: false, shift: false, alt: false, command: Command::ZoomSelection },
    Binding { key: "[", platform: false, shift: false, alt: false, command: Command::SnapLess },
    Binding { key: "]", platform: false, shift: false, alt: false, command: Command::SnapMore },
];

/// Human readable key string for a binding, used by the panel.
pub(crate) fn binding_display(binding: &Binding) -> String {
    // Single characters are shown upper case; named keys keep their spelling.
    let key = if binding.key.chars().count() == 1 {
        binding.key.to_uppercase()
    } else {
        binding.key.to_owned()
    };
    format!("{}{}{}{}",
        if binding.platform { "Cmd+" } else { "" },
        if binding.shift { "Shift+" } else { "" },
        if binding.alt { "Alt+" } else { "" },
        key)
}

/// Resolve a key press against the shared table. Shifted letters arrive
/// lowercase here, so the key is compared as given.
pub(crate) fn command_for(key: &str, modifiers: &gpui::Modifiers) -> Option<Command> {
    let platform = modifiers.platform || modifiers.control;
    BINDINGS.iter().find(|binding| {
        binding.key == key
            && binding.platform == platform
            && binding.shift == modifiers.shift
            && binding.alt == modifiers.alt
    }).map(|binding| binding.command)
}

/// Display order of the shortcut groups.
pub(crate) const SHORTCUT_GROUPS: &[&str] = &["File", "Edit", "View", "Layers", "Text", "Tools"];

/// One palette row: a group header or a shortcut.
pub(crate) enum PaletteEntry {
    Header(&'static str),
    Shortcut(&'static Shortcut),
}

/// Grouped palette rows for a query. The shortcut order inside is exactly
/// `palette_shortcuts()`, which is what the highlight indexes.
pub(crate) fn palette_entries(query: &str) -> Vec<PaletteEntry> {
    let mut entries = Vec::new();
    for group in SHORTCUT_GROUPS {
        let matches: Vec<&'static Shortcut> = filter_shortcuts(query).into_iter()
            .filter(|shortcut| shortcut.group == *group)
            .collect();
        if matches.is_empty() { continue; }
        entries.push(PaletteEntry::Header(group));
        entries.extend(matches.into_iter().map(PaletteEntry::Shortcut));
    }
    entries
}

/// Flat shortcut order of the palette, used for Enter/click indices.
pub(crate) fn palette_shortcuts(query: &str) -> Vec<&'static Shortcut> {
    palette_entries(query).into_iter().filter_map(|entry| match entry {
        PaletteEntry::Shortcut(shortcut) => Some(shortcut),
        PaletteEntry::Header(_) => None,
    }).collect()
}

/// The command a documented shortcut maps to, if the binding table has one.
fn shortcut_command(shortcut: &Shortcut) -> Option<Command> {
    BINDINGS.iter()
        .find(|binding| binding_display(binding).eq_ignore_ascii_case(shortcut.keys))
        .map(|binding| binding.command)
}

/// Case-insensitive match over the key string and both labels.
pub(crate) fn filter_shortcuts(query: &str) -> Vec<&'static Shortcut> {
    let query = query.trim().to_lowercase();
    SHORTCUTS.iter().filter(|shortcut| {
        query.is_empty()
            || shortcut.keys.to_lowercase().contains(&query)
            || shortcut.label_en.to_lowercase().contains(&query)
            || shortcut.label_zh.contains(&query)
    }).collect()
}


/// One edge band of the inner shadow/glow approximation.
#[derive(Debug, PartialEq)]
struct InnerBand {
    bounds: Bounds<Pixels>,
    angle: f32,
}

/// Four edge bands whose thickness is the blur plus the offset towards that
/// edge. GPUI has no inner shadow primitive, so a fading gradient band along
/// each edge is the closest approximation.
fn inner_effect_bands(bounds: Bounds<Pixels>, offset_x: f32, offset_y: f32, blur: f32) -> Vec<InnerBand> {
    let width = f32::from(bounds.size.width);
    let height = f32::from(bounds.size.height);
    let blur = blur.max(0.0);
    // The near edge thickens with the offset, the far one thins.
    let thickness = |offset: f32, limit: f32| (blur + offset).clamp(0.0, limit);
    let top = thickness(offset_y, height);
    let bottom = thickness(-offset_y, height);
    let left = thickness(offset_x, width);
    let right = thickness(-offset_x, width);
    let mut bands = Vec::new();
    if top > 0.0 {
        bands.push(InnerBand { bounds: Bounds::new(bounds.origin, size(bounds.size.width, px(top))), angle: 180.0 });
    }
    if bottom > 0.0 {
        bands.push(InnerBand {
            bounds: Bounds::new(point(bounds.origin.x, bounds.origin.y + bounds.size.height - px(bottom)),
                size(bounds.size.width, px(bottom))),
            angle: 0.0,
        });
    }
    if left > 0.0 {
        bands.push(InnerBand { bounds: Bounds::new(bounds.origin, size(px(left), bounds.size.height)), angle: 90.0 });
    }
    if right > 0.0 {
        bands.push(InnerBand {
            bounds: Bounds::new(point(bounds.origin.x + bounds.size.width - px(right), bounds.origin.y),
                size(px(right), bounds.size.height)),
            angle: 270.0,
        });
    }
    bands
}

/// Paint the inner effect bands over a node.
fn paint_inner_effects(window: &mut Window, node: &Node, bounds: Bounds<Pixels>) {
    let effects = node.extra.get("effects");
    for key in ["innerShadow", "innerGlow", "satin"] {
        let Some(effect) = effects.and_then(|effects| effects.get(key))
            .filter(|effect| effect.get("enabled").and_then(Value::as_bool) == Some(true)) else { continue };
        let (offset_x, offset_y) = if key == "innerGlow" {
            (0.0, 0.0)
        } else {
            (effect.get("offsetX").and_then(Value::as_f64).unwrap_or(0.0) as f32,
             effect.get("offsetY").and_then(Value::as_f64).unwrap_or(0.0) as f32)
        };
        let blur = effect.get("blur").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        let opacity = effect.get("opacity").and_then(Value::as_f64)
            .map(|value| (value / 100.0) as f32).unwrap_or(1.0);
        let color_value = effect.get("color").and_then(Value::as_str).unwrap_or("#000000");
        let tint = with_opacity(color(color_value), node.opacity * opacity);
        for band in inner_effect_bands(bounds, offset_x, offset_y, blur) {
            let background = linear_gradient(
                band.angle,
                linear_color_stop(gpui::Hsla::from(tint), 0.0),
                linear_color_stop(gpui::Hsla::from(with_opacity(tint, 0.0)), 1.0),
            );
            window.paint_quad(fill(band.bounds, background));
        }
    }
}

fn near(a: Point<Pixels>, b: Point<Pixels>) -> bool {
    let (dx, dy) = (f32::from(a.x - b.x), f32::from(a.y - b.y));
    dx * dx + dy * dy <= 100.0
}

fn marquee_bounds(start: Point<Pixels>, end: Point<Pixels>) -> Bounds<Pixels> {
    let x = f32::from(start.x).min(f32::from(end.x));
    let y = f32::from(start.y).min(f32::from(end.y));
    let width = (f32::from(start.x) - f32::from(end.x)).abs();
    let height = (f32::from(start.y) - f32::from(end.y)).abs();
    Bounds::new(point(px(x), px(y)), size(px(width), px(height)))
}

/// Next layer in an Alt+deep-click hit stack: the one below the current
/// selection, wrapping to the top. With nothing selected (or a selection
/// outside the stack) it starts at the topmost layer, as in the web editor.
fn cycle_hit_stack(stack: &[String], selected: &[String]) -> Option<String> {
    if stack.is_empty() { return None; }
    let index = stack.iter().position(|id| selected.iter().any(|layer| layer == id));
    let next = (index.map_or(0, |index| index + 1)) % stack.len();
    Some(stack[next].clone())
}

/// New selection after a canvas click. A plain click on an already selected
/// layer keeps the whole selection so the following drag moves it; Shift
/// toggles one layer; an empty press clears unless it is additive.
fn click_selection(selected: &mut Vec<String>, hit: Option<&str>, additive: bool) {
    match hit {
        Some(id) if additive => {
            if let Some(index) = selected.iter().position(|layer| layer == id) {
                selected.remove(index);
            } else {
                selected.push(id.to_owned());
            }
        }
        Some(id) if !selected.iter().any(|layer| layer == id) => *selected = vec![id.to_owned()],
        Some(_) => {}
        None if !additive => selected.clear(),
        None => {}
    }
}

/// New selection box while dragging a resize handle. Alt grows both sides
/// around the centre and Shift keeps the original aspect ratio.
fn resize_box(handle: Handle, left: f32, top: f32, width: f32, height: f32,
    dx: f32, dy: f32, from_center: bool, keep_aspect: bool) -> (f32, f32, f32, f32)
{
    let (width, height) = (width.max(1.0), height.max(1.0));
    let west = matches!(handle, Handle::NorthWest | Handle::West | Handle::SouthWest);
    let east = matches!(handle, Handle::NorthEast | Handle::East | Handle::SouthEast);
    let north = matches!(handle, Handle::NorthWest | Handle::North | Handle::NorthEast);
    let south = matches!(handle, Handle::SouthWest | Handle::South | Handle::SouthEast);
    let (mut left, mut top) = (left, top);
    let (mut right, mut bottom) = (left + width, top + height);
    if west { left += dx; }
    if east { right += dx; }
    if north { top += dy; }
    if south { bottom += dy; }
    if from_center {
        if west { right -= dx; }
        if east { left -= dx; }
        if north { bottom -= dy; }
        if south { top -= dy; }
    }
    if keep_aspect {
        let scale_x = (right - left).max(1.0) / width;
        let scale_y = (bottom - top).max(1.0) / height;
        // Follow the axis the pointer changed most, like Figma's corner drag.
        let scale = if (scale_x - 1.0).abs() >= (scale_y - 1.0).abs() { scale_x } else { scale_y };
        let (scaled_width, scaled_height) = ((width * scale).max(1.0), (height * scale).max(1.0));
        if from_center {
            let (center_x, center_y) = ((left + right) / 2.0, (top + bottom) / 2.0);
            left = center_x - scaled_width / 2.0;
            right = center_x + scaled_width / 2.0;
            top = center_y - scaled_height / 2.0;
            bottom = center_y + scaled_height / 2.0;
        } else {
            // Keep the edge opposite the dragged handle in place.
            if west { left = right - scaled_width; } else if east { right = left + scaled_width; }
            else {
                let center_x = (left + right) / 2.0;
                left = center_x - scaled_width / 2.0;
                right = center_x + scaled_width / 2.0;
            }
            if north { top = bottom - scaled_height; } else if south { bottom = top + scaled_height; }
            else {
                let center_y = (top + bottom) / 2.0;
                top = center_y - scaled_height / 2.0;
                bottom = center_y + scaled_height / 2.0;
            }
        }
    }
    // Keep at least one pixel, holding the fixed edge or the centre.
    if right - left < 1.0 {
        if from_center {
            let center = (left + right) / 2.0;
            left = center - 0.5;
            right = center + 0.5;
        } else if west { left = right - 1.0; } else { right = left + 1.0; }
    }
    if bottom - top < 1.0 {
        if from_center {
            let center = (top + bottom) / 2.0;
            top = center - 0.5;
            bottom = center + 0.5;
        } else if north { top = bottom - 1.0; } else { bottom = top + 1.0; }
    }
    (left, top, right - left, bottom - top)
}

/// Rotation grab zones in screen space around a selection box: the handle
/// above the top edge and the area just outside each corner. Returns the
/// centre to rotate around.
fn rotation_zone(x: f32, y: f32, width: f32, height: f32) -> Option<(f32, f32)> {
    let center = (width / 2.0, height / 2.0);
    if (x - center.0).abs() <= 10.0 && (-30.0..=-10.0).contains(&y) {
        return Some(center);
    }
    let reach = 16.0;
    let outside = x < 0.0 || x > width || y < 0.0 || y > height;
    if !outside { return None; }
    for (corner_x, corner_y) in [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)] {
        if (x - corner_x).abs() <= reach && (y - corner_y).abs() <= reach {
            return Some(center);
        }
    }
    None
}

/// Distance between two boxes, zero when they overlap.
fn box_gap(a: (f32, f32, f32, f32), b: (f32, f32, f32, f32)) -> f32 {
    let dx = (a.0 - (b.0 + b.2)).max(b.0 - (a.0 + a.2)).max(0.0);
    let dy = (a.1 - (b.1 + b.3)).max(b.1 - (a.1 + a.3)).max(0.0);
    (dx * dx + dy * dy).sqrt()
}

fn node_box(node: &Node) -> (f32, f32, f32, f32) {
    node.visual_box()
}

/// Alt-hover measurement: the selection box against the layer under the
/// pointer, matching the web editor's `computeAltDistanceGuides`. Nothing is
/// measured when the pointer is over the selection itself or empty space.
fn hover_measure(document: &Document, selected: &[String], hovered: Option<&str>) -> Vec<MeasureGuide> {
    let Some(hovered) = hovered else { return Vec::new() };
    if selected.iter().any(|id| id == hovered) { return Vec::new(); }
    let Some(node) = document.nodes.iter().find(|node| node.id == hovered) else { return Vec::new() };
    let ids: HashSet<String> = selected.iter().cloned().collect();
    let Some(selection) = roots_box(document, &document.selection_roots(&ids)) else { return Vec::new() };
    crate::document::measure_gaps(selection, node_box(node))
}

/// Union box of the selected roots.
fn roots_box(document: &Document, roots: &HashSet<String>) -> Option<(f32, f32, f32, f32)> {
    let nodes: Vec<&Node> = document.nodes.iter().filter(|node| roots.contains(&node.id)).collect();
    if nodes.is_empty() { return None; }
    // Measure what each root paints: a rotated layer covers more than its
    // stored rect, so a gap to it would start at an edge nobody sees.
    let boxes: Vec<(f32, f32, f32, f32)> = nodes.iter().map(|node| node.visual_box()).collect();
    let left = boxes.iter().map(|b| b.0).fold(f32::INFINITY, f32::min);
    let top = boxes.iter().map(|b| b.1).fold(f32::INFINITY, f32::min);
    let right = boxes.iter().map(|b| b.0 + b.2).fold(f32::NEG_INFINITY, f32::max);
    let bottom = boxes.iter().map(|b| b.1 + b.3).fold(f32::NEG_INFINITY, f32::max);
    Some((left, top, right - left, bottom - top))
}

fn clipping_ancestors<'a>(node: &'a Node, document: &'a Document) -> Vec<&'a Node> {
    let mut clips = Vec::new();
    let mut parent = node.parent_id.as_deref();
    let mut visited = HashSet::new();
    while let Some(id) = parent {
        if !visited.insert(id) { break; }
        let Some(frame) = document.nodes.iter().find(|candidate| candidate.id == id) else { break; };
        if frame.is_frame && frame.extra.get("clipContent").and_then(Value::as_bool) != Some(false) {
            clips.push(frame);
        }
        parent = frame.parent_id.as_deref();
    }
    clips.reverse();
    clips
}

/// Pixel size of an encoded image, reading only its header.
/// usvg renders a whole line as .notdef boxes when the first family lacks an
/// emoji glyph, so text containing emoji lists the emoji fonts first.
fn emoji_fallback_family(text: &str, family: &str) -> String {
    if text.chars().any(is_emoji) {
        format!("Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, {family}")
    } else {
        family.to_owned()
    }
}

/// Characters that need an emoji-capable font: pictographs, variation
/// selectors and zero-width joiners used by emoji sequences.
fn is_emoji(character: char) -> bool {
    let code = character as u32;
    matches!(code,
        0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0x2B00..=0x2BFF | 0xFE0F | 0x200D)
}

/// Rough advance width for positioning exported inline runs. resvg measures
/// the real glyphs; this only decides where each run starts.
fn estimated_text_width(text: &str, font_size: f32) -> f32 {
    text.chars().map(|character| {
        let code = character as u32;
        if is_emoji(character) || code >= 0x2E80 { 1.0 }
        else if character.is_whitespace() { 0.3 }
        else { 0.55 }
    }).sum::<f32>() * font_size
}

/// Resolved inline style at a byte offset: (font, size, colour, underline,
/// strikethrough). Fonts fall back to the node's and include emoji families
/// when the text needs them.
fn inline_style(node: &Node, runs: &[crate::document::TextRun], offset: usize, fallback_size: f32)
    -> (gpui::Font, f32, Rgba, bool, bool)
{
    let style = runs.iter().find(|run| offset >= run.start && offset < run.end).map(|run| &run.style);
    let value = |key: &str| style.and_then(|style| style.get(key));
    let family = value("fontFamily").and_then(Value::as_str)
        .or_else(|| node.extra.get("fontFamily").and_then(Value::as_str))
        .unwrap_or(".SystemUIFont").to_owned();
    let family = if node.extra.get("text").and_then(Value::as_str)
        .map(|text| text.chars().any(is_emoji)).unwrap_or(false)
    {
        format!("Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, {family}")
    } else {
        family
    };
    let mut font = gpui::font(SharedString::from(family));
    font.weight = FontWeight(font_weight_value(value("fontWeight"), 400.0));
    if value("italic").and_then(Value::as_bool)
        .unwrap_or_else(|| node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false))
    {
        font.style = gpui::FontStyle::Italic;
    }
    let size = value("fontSize").and_then(Value::as_f64)
        .map(|size| size as f32).unwrap_or(fallback_size);
    let color_value = value("fill").and_then(Value::as_str)
        .or_else(|| node.fill.as_deref()).unwrap_or("#191919");
    (
        font,
        size,
        color(color_value),
        value("underline").and_then(Value::as_bool).unwrap_or(false),
        value("strikethrough").and_then(Value::as_bool).unwrap_or(false),
    )
}

fn is_cjk(character: char) -> bool {
    matches!(character as u32,
        0x2E80..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x2FA1F | 0xFF00..=0xFFEF)
}

/// Whether a character stands upright in vertical text. CJK, emoji and
/// whitespace do; Latin letters and digits rotate a quarter turn.
fn vertical_upright(character: char) -> bool {
    character.is_whitespace() || is_cjk(character) || is_emoji(character)
}

/// One placed glyph of vertical text: (character, source byte offset, x, y,
/// rotate). Lines become columns, the first line is the rightmost, and
/// characters advance downwards.
pub(crate) fn vertical_glyphs(lines: &[(String, usize)], font_size: f32, line_height: f32, letter_spacing: f32, x: f32, y: f32) -> Vec<(char, usize, f32, f32, bool)> {
    let advance = font_size + letter_spacing;
    let mut glyphs = Vec::new();
    for (index, (line, line_start)) in lines.iter().enumerate() {
        let column_x = x + (lines.len() as f32 - 1.0 - index as f32) * line_height;
        for (step, (byte_index, character)) in line.char_indices().enumerate() {
            glyphs.push((
                character,
                line_start + byte_index,
                column_x,
                y + step as f32 * advance,
                !vertical_upright(character),
            ));
        }
    }
    glyphs
}

/// Rounded rectangle as SVG path commands (per-corner radii).
fn rounded_rect_path(x: f32, y: f32, width: f32, height: f32, tl: f32, tr: f32, br: f32, bl: f32) -> String {
    let width = width.max(1.0);
    let height = height.max(1.0);
    let clamp = |radius: f32| radius.max(0.0).min(width / 2.0).min(height / 2.0);
    let (tl, tr, br, bl) = (clamp(tl), clamp(tr), clamp(br), clamp(bl));
    format!(
        "M {} {} H {} A {tr},{tr} 0 0 1 {} {} V {} A {br},{br} 0 0 1 {} {} H {} A {bl},{bl} 0 0 1 {} {} V {} A {tl},{tl} 0 0 1 {} {} Z",
        x + tl, y,
        x + width - tr, x + width, y + tr,
        y + height - br, x + width - br, y + height,
        x + bl, x, y + height - bl,
        y + tl, x + tl, y,
    )
}

fn image_dimensions(bytes: &[u8]) -> Option<(f32, f32)> {
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format().ok()?;
    let (width, height) = reader.into_dimensions().ok()?;
    (width > 0 && height > 0).then_some((width as f32, height as f32))
}

fn svg_escape(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn svg_pen_path(node: &Node) -> Option<String> {
    let points = node.extra.get("points").and_then(Value::as_array)?;
    let base_width = node.extra.get("baseWidth").and_then(Value::as_f64).unwrap_or(node.width as f64) as f32;
    let scale_x = if base_width > 0.0 { node.width / base_width } else { 1.0 };
    let mut path = String::new();
    let mut previous_out: Option<(f32, f32)> = None;
    let mut started = false;
    for anchor in points {
        let x = anchor.get("x").and_then(Value::as_f64)? as f32;
        let y = anchor.get("y").and_then(Value::as_f64)? as f32;
        let control = |name: &str, fallback: (f32, f32)| {
            anchor.get(name).and_then(Value::as_array).and_then(|offset| {
                Some((fallback.0 + offset.first()?.as_f64()? as f32,
                    fallback.1 + offset.get(1)?.as_f64()? as f32))
            }).unwrap_or(fallback)
        };
        let (px, py) = (node.x + x * scale_x, node.y + y);
        if !started {
            path.push_str(&format!("M {px} {py} "));
            started = true;
        } else {
            let outgoing = previous_out.unwrap_or((x, y));
            let incoming = control("in", (x, y));
            path.push_str(&format!("C {} {} {} {} {px} {py} ",
                node.x + outgoing.0 * scale_x, node.y + outgoing.1,
                node.x + incoming.0 * scale_x, node.y + incoming.1));
        }
        if anchor.get("close").and_then(Value::as_bool) == Some(true) {
            path.push_str("Z ");
            started = false;
            previous_out = None;
            continue;
        }
        previous_out = Some(control("out", (x, y)));
    }
    if started { path.push('Z'); }
    Some(path)
}

/// Serialize the document to standalone SVG. Coordinates are absolute, so the
/// flat order maps directly to paint order; frame clipping is not emitted yet.

/// Color-matrix filter for an adjustment layer's enabled scalar adjustments.
fn adjustment_filter(node: &Node) -> Option<String> {
    let adjustments = node.extra.get("adjustments")?.as_object()?;
    let enabled = |key: &str| adjustments.get(key)
        .and_then(|value| value.get("enabled")).and_then(Value::as_bool).unwrap_or(false);
    let amount = |key: &str| adjustments.get(key)
        .and_then(|value| value.get("value")).and_then(Value::as_f64).unwrap_or(0.0) as f32;
    let mut primitives = String::new();
    if enabled("hue") {
        primitives.push_str(&format!(
            "      <feColorMatrix type=\"hueRotate\" values=\"{}\"/>\n", amount("hue")));
    }
    if enabled("saturation") {
        primitives.push_str(&format!(
            "      <feColorMatrix type=\"saturate\" values=\"{}\"/>\n",
            (1.0 + amount("saturation") / 100.0).max(0.0)));
    }
    if enabled("brightness") || enabled("contrast") {
        let brightness = if enabled("brightness") { amount("brightness") / 100.0 } else { 0.0 };
        let contrast = if enabled("contrast") { 1.0 + amount("contrast") / 100.0 } else { 1.0 };
        let offset = 0.5 * (1.0 - contrast) + brightness;
        primitives.push_str(&format!(
            "      <feColorMatrix type=\"matrix\" values=\"{c} 0 0 0 {o}  0 {c} 0 0 {o}  0 0 {c} 0 {o}  0 0 0 1 0\"/>\n",
            c = contrast, o = offset));
    }
    if primitives.is_empty() { return None; }
    Some(format!("    <filter id=\"adjust-{}\" x=\"-10%\" y=\"-10%\" width=\"120%\" height=\"120%\">\n{primitives}    </filter>\n", node.id))
}

/// An effect entry only when it is enabled.
fn effect_enabled(value: Option<&Value>) -> Option<&Value> {
    value.filter(|value| value.get("enabled").and_then(Value::as_bool) == Some(true))
}

fn svg_node_effects(node: &Node) -> Option<String> {
    let effects = node.extra.get("effects");
    let enabled = effect_enabled;
    let unit = |value: &Value, key: &str| value.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    let text = |value: &Value, key: &str| value.get(key).and_then(Value::as_str).unwrap_or("#000000").to_owned();
    let mut primitives = String::new();
    let mut layers: Vec<&str> = Vec::new();

    if let Some(shadow) = enabled(effects.and_then(|effects| effects.get("shadow"))
        .or_else(|| node.extra.get("shadow")))
    {
        primitives.push_str(&format!(
            "      <feDropShadow dx=\"{}\" dy=\"{}\" stdDeviation=\"{}\" flood-color=\"{}\" flood-opacity=\"{}\" result=\"outer\"/>\n",
            unit(shadow, "offsetX"), unit(shadow, "offsetY"), (unit(shadow, "blur") / 2.0).max(0.0),
            text(shadow, "color"),
            (unit(shadow, "opacity") / 100.0).clamp(0.0, 1.0)));
        layers.push("outer");
    }
    if let Some(glow) = enabled(effects.and_then(|effects| effects.get("glow"))) {
        primitives.push_str(&format!(
            "      <feDropShadow dx=\"0\" dy=\"0\" stdDeviation=\"{}\" flood-color=\"{}\" flood-opacity=\"{}\" result=\"glow\"/>\n",
            (unit(glow, "blur") / 2.0).max(0.0), text(glow, "color"),
            (unit(glow, "opacity") / 100.0).clamp(0.0, 1.0)));
        layers.push("glow");
    }
    // Inner effects: shape alpha minus the offset/blurred alpha, tinted and
    // composited over the graphic.
    let inner_pass = |primitives: &mut String, name: &str, color_value: &str, opacity: f32,
                          dx: f64, dy: f64, blur: f64, spread: f64| {
        primitives.push_str(&format!(
            "      <feOffset dx=\"{dx}\" dy=\"{dy}\" in=\"SourceAlpha\" result=\"{name}-off\"/>\n"));
        let mut source = format!("{name}-off");
        if spread > 0.0 {
            primitives.push_str(&format!(
                "      <feMorphology operator=\"dilate\" radius=\"{spread}\" in=\"{source}\" result=\"{name}-spread\"/>\n"));
            source = format!("{name}-spread");
        }
        primitives.push_str(&format!(
            "      <feGaussianBlur stdDeviation=\"{blur}\" in=\"{source}\" result=\"{name}-blur\"/>\n"));
        primitives.push_str(&format!(
            "      <feComposite in=\"SourceAlpha\" in2=\"{name}-blur\" operator=\"out\" result=\"{name}-mask\"/>\n"));
        primitives.push_str(&format!(
            "      <feFlood flood-color=\"{color_value}\" flood-opacity=\"{}\"/>\n", opacity.clamp(0.0, 1.0)));
        primitives.push_str(&format!(
            "      <feComposite in2=\"{name}-mask\" operator=\"in\" result=\"{name}-paint\"/>\n"));
    };
    if let Some(inner) = enabled(effects.and_then(|effects| effects.get("innerShadow"))) {
        let opacity = if inner.get("opacity").is_some() { unit(inner, "opacity") / 100.0 } else { 1.0 };
        inner_pass(&mut primitives, "innerShadow", &text(inner, "color"), opacity as f32,
            unit(inner, "offsetX"), unit(inner, "offsetY"),
            (unit(inner, "blur") / 2.0).max(0.0), unit(inner, "spread").max(0.0));
        layers.push("innerShadow");
    }
    if let Some(inner) = enabled(effects.and_then(|effects| effects.get("innerGlow"))) {
        let opacity = if inner.get("opacity").is_some() { unit(inner, "opacity") / 100.0 } else { 1.0 };
        inner_pass(&mut primitives, "innerGlow", &text(inner, "color"), opacity as f32,
            0.0, 0.0,
            (unit(inner, "blur") / 2.0).max(0.0), unit(inner, "spread").max(0.0));
        layers.push("innerGlow");
    }
    if let Some(satin) = enabled(effects.and_then(|effects| effects.get("satin"))) {
        // Satin is a soft highlight/shadow pair; two opposing inner passes
        // approximate it.
        let angle = f64::from(unit(satin, "angle")).to_radians();
        let distance = unit(satin, "distance");
        let blur = (unit(satin, "blur") / 2.0).max(0.0);
        let opacity = (unit(satin, "opacity") / 100.0) as f32;
        let (dx, dy) = (distance * angle.cos(), -distance * angle.sin());
        inner_pass(&mut primitives, "satinA", &text(satin, "color"), opacity, dx, dy, blur, 0.0);
        inner_pass(&mut primitives, "satinB", &text(satin, "color"), opacity, -dx, -dy, blur, 0.0);
        layers.push("satinA");
        layers.push("satinB");
    }
    if let Some(texture) = enabled(effects.and_then(|effects| effects.get("texture"))) {
        // Approximation: procedural grain, not Photoshop's exact noise.
        let size = unit(texture, "size").clamp(1.0, 12.0) as f32;
        let density = unit(texture, "density").clamp(0.0, 1.0);
        let seed = unit(texture, "seed");
        let opacity = unit(texture, "opacity").clamp(0.0, 1.0);
        // Rounded so the exported attribute is stable.
        let frequency = (0.9 / size.max(1.0) * 100.0).round() / 100.0;
        let octaves = (1.0 + density * 3.0).round() as u32;
        let tint = color(&text(texture, "color"));
        primitives.push_str(&format!(
            "      <feTurbulence type=\"fractalNoise\" baseFrequency=\"{frequency}\" numOctaves=\"{octaves}\" seed=\"{seed}\" stitchTiles=\"stitch\" result=\"tex-noise\"/>\n"));
        primitives.push_str(&format!(
            "      <feColorMatrix in=\"tex-noise\" type=\"matrix\" values=\"0 0 0 0 {r}  0 0 0 0 {g}  0 0 0 0 {b}  1 0 0 0 0\" result=\"tex-tint\"/>\n",
            r = tint.r, g = tint.g, b = tint.b));
        primitives.push_str(
            "      <feComposite in=\"tex-tint\" in2=\"SourceAlpha\" operator=\"in\" result=\"tex-mask\"/>\n");
        primitives.push_str(&format!(
            "      <feComponentTransfer in=\"tex-mask\" result=\"tex\"><feFuncA type=\"linear\" slope=\"{opacity}\"/></feComponentTransfer>\n"));
        layers.push("tex");
    }
    if layers.is_empty() { return None; }
    primitives.push_str("      <feMerge>\n");
    for layer in &layers {
        if matches!(*layer, "outer" | "glow") {
            primitives.push_str(&format!("        <feMergeNode in=\"{layer}\"/>\n"));
        }
    }
    primitives.push_str("        <feMergeNode in=\"SourceGraphic\"/>\n");
    for layer in &layers {
        if !matches!(*layer, "outer" | "glow") {
            primitives.push_str(&format!("        <feMergeNode in=\"{layer}\"/>\n"));
        }
    }
    primitives.push_str("      </feMerge>\n");
    Some(format!("    <filter id=\"fx-{}\" x=\"-50%\" y=\"-50%\" width=\"200%\" height=\"200%\">\n{primitives}    </filter>\n", node.id))
}

/// The node's silhouette as an SVG element without paint attributes.
fn svg_shape_markup(node: &Node) -> Option<String> {
    match node.kind.as_str() {
        "ellipse" => Some(format!(
            "<ellipse cx=\"{}\" cy=\"{}\" rx=\"{}\" ry=\"{}\"",
            node.x + node.width / 2.0, node.y + node.height / 2.0,
            node.width / 2.0, node.height / 2.0)),
        "path" => {
            let data = node.extra.get("svgPath").and_then(Value::as_array)
                .map(|segments| svg_commands(segments))
                .or_else(|| svg_pen_path(node))?;
            Some(format!("<path d=\"{}\"", data.trim_end()))
        }
        "rect" | "group" => Some(format!(
            "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"",
            node.x, node.y, node.width, node.height)),
        _ => None,
    }
}

fn svg_commands(segments: &[Value]) -> String {
    let mut out = String::new();
    for segment in segments {
        let Some(command) = segment.get(0).and_then(Value::as_str) else { continue };
        let value = |index: usize| segment.get(index).and_then(Value::as_f64).unwrap_or(0.0);
        match command {
            "M" => out.push_str(&format!("M {} {} ", value(1), value(2))),
            "L" => out.push_str(&format!("L {} {} ", value(1), value(2))),
            "C" => out.push_str(&format!("C {} {} {} {} {} {} ",
                value(1), value(2), value(3), value(4), value(5), value(6))),
            "Z" => out.push_str("Z "),
            _ => {}
        }
    }
    out
}

fn svg_image_href(asset: &Asset) -> String {
    format!("data:{};base64,{}", asset.mime, STANDARD.encode(&asset.bytes))
}

fn svg_node_transform(node: &Node) -> String {
    let rotation = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32;
    if rotation == 0.0 { String::new() } else {
        format!(" transform=\"rotate({} {} {})\"", rotation,
            node.x + node.width / 2.0, node.y + node.height / 2.0)
    }
}

/// Mask definition for a node masked by an image asset. Everything outside the
/// mask image's box stays opaque, matching canvas `destination-in` semantics.
fn svg_node_mask(node: &Node, assets: &[Asset]) -> Option<String> {
    let mask_id = node.mask_id()?;
    let asset = assets.iter().find(|asset| asset.id == mask_id)?;
    let (x, y, width, height) = node.mask_box();
    let left = node.x.min(x);
    let top = node.y.min(y);
    let right = (node.x + node.width).max(x + width);
    let bottom = (node.y + node.height).max(y + height);
    let region_width = (right - left).max(1.0);
    let region_height = (bottom - top).max(1.0);
    let kind = node.mask_type();
    let mut out = format!(
        "    <mask id=\"mask-{}\" maskUnits=\"userSpaceOnUse\" maskContentUnits=\"userSpaceOnUse\" x=\"{left}\" y=\"{top}\" width=\"{region_width}\" height=\"{region_height}\" mask-type=\"{kind}\" style=\"mask-type:{kind}\">\n",
        node.id);
    // Opaque white around the image box; the image supplies coverage inside it.
    let rect = |x: f32, y: f32, width: f32, height: f32| {
        if width > 0.0 && height > 0.0 {
            format!("      <rect x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\" fill=\"#ffffff\"/>\n")
        } else { String::new() }
    };
    out.push_str(&rect(left, top, region_width, y - top));
    out.push_str(&rect(left, y + height, region_width, top + region_height - (y + height)));
    out.push_str(&rect(left, y, x - left, height));
    out.push_str(&rect(x + width, y, left + region_width - (x + width), height));
    out.push_str(&format!(
        "      <image x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\" preserveAspectRatio=\"none\" href=\"{}\"/>\n",
        svg_image_href(asset)));
    out.push_str("    </mask>\n");
    Some(out)
}

/// Mask definition clipping `node` to the rendered coverage of `container`.
fn svg_container_mask(document: &Document, node: &Node, container_id: &str, assets: &[Asset]) -> Option<String> {
    let container = document.nodes.iter().find(|candidate| candidate.id == container_id)?;
    let ids = document.subtree_ids(&HashSet::from([container_id.to_owned()]));
    let mut content = String::new();
    let mut left = node.x.min(container.x);
    let mut top = node.y.min(container.y);
    let mut right = (node.x + node.width).max(container.x + container.width);
    let mut bottom = (node.y + node.height).max(container.y + container.height);
    for candidate in &document.nodes {
        if !ids.contains(&candidate.id) || !candidate.visible || candidate.opacity <= 0.0 { continue; }
        if let Some(shape) = svg_mask_shape(candidate, assets) {
            content.push_str(&shape);
            left = left.min(candidate.x);
            top = top.min(candidate.y);
            right = right.max(candidate.x + candidate.width);
            bottom = bottom.max(candidate.y + candidate.height);
        }
    }
    if content.is_empty() { return None; }
    let kind = container.mask_type();
    Some(format!(
        "    <mask id=\"clipmask-{}\" maskUnits=\"userSpaceOnUse\" maskContentUnits=\"userSpaceOnUse\" x=\"{left}\" y=\"{top}\" width=\"{}\" height=\"{}\" mask-type=\"{kind}\" style=\"mask-type:{kind}\">\n{content}    </mask>\n",
        node.id, (right - left).max(1.0), (bottom - top).max(1.0)))
}

/// Shape-only rendering used inside masks: no text or embedded effects.
fn svg_mask_shape(node: &Node, assets: &[Asset]) -> Option<String> {
    let fill = node.fill.as_deref().unwrap_or("#808080");
    let transform = svg_node_transform(node);
    match node.kind.as_str() {
        "image" => {
            let asset = node.extra.get("imageId").and_then(Value::as_str)
                .and_then(|id| assets.iter().find(|asset| asset.id == id))?;
            Some(format!(
                "      <image x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" preserveAspectRatio=\"none\" href=\"{}\"{transform}/>\n",
                node.x, node.y, node.width, node.height, svg_image_href(asset)))
        }
        "ellipse" => Some(format!(
            "      <ellipse cx=\"{}\" cy=\"{}\" rx=\"{}\" ry=\"{}\" fill=\"{}\"{transform}/>\n",
            node.x + node.width / 2.0, node.y + node.height / 2.0,
            node.width / 2.0, node.height / 2.0, svg_escape(fill))),
        "path" => {
            let data = node.extra.get("svgPath").and_then(Value::as_array)
                .map(|segments| svg_commands(segments))
                .or_else(|| svg_pen_path(node))?;
            Some(format!("      <path d=\"{}\" fill=\"{}\"{transform}/>\n",
                data.trim_end(), svg_escape(fill)))
        }
        "text" | "video" | "model3d" | "adjustment" | "boolean" => None,
        // A plain group has no paint of its own; only its children cover area.
        "group" if !node.is_frame => None,
        _ => Some(format!(
            "      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\"{transform}/>\n",
            node.x, node.y, node.width, node.height, svg_escape(fill))),
    }
}

pub(crate) fn document_to_svg(document: &Document, assets: &[Asset]) -> String {
    document_to_svg_with(document, assets, None)
}

/// Renders the document as SVG. `measurer` supplies real glyph advances for
/// positioning inline runs; without it a character estimate is used.
pub(crate) fn document_to_svg_with(
    document: &Document,
    assets: &[Asset],
    measurer: Option<&crate::text_measure::TextMeasurer>,
) -> String {
    document_to_svg_with_text(document, assets, measurer, false)
}

/// `outline_text` turns simple text layers into glyph paths, so the rasterizer
/// does not re-lay out every string through usvg. Complex text (inline runs,
/// decorations, strokes) keeps the text element.
pub(crate) fn document_to_svg_with_text(
    document: &Document,
    assets: &[Asset],
    measurer: Option<&crate::text_measure::TextMeasurer>,
    outline_text: bool,
) -> String {
    let expanded = document.has_instances().then(|| document.expanded());
    let document = expanded.as_ref().unwrap_or(document);
    let mut out = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\">\n",
        document.width, document.height, document.width, document.height);
    out.push_str(&format!("  <rect width=\"{}\" height=\"{}\" fill=\"{}\"/>\n",
        document.width, document.height, svg_escape(&document.background_color)));
    let mut gradient_defs = String::new();
    let mut gradient_ids = std::collections::HashSet::new();
    for node in &document.nodes {
        if !node.visible || node.opacity <= 0.0 { continue; }
        if let Some(gradient) = node_paints(node).iter().find_map(|paint| gradient::parse(paint)) {
            gradient.append_svg(node, &mut gradient_defs);
            gradient_ids.insert(&node.id);
        }
    }
    if !gradient_defs.is_empty() {
        out.push_str("  <defs>\n");
        out.push_str(&gradient_defs);
        out.push_str("  </defs>\n");
    }
    let mut crop_defs = String::new();
    // Inside/outside strokes paint a clipped or masked doubled stroke.
    for node in &document.nodes {
        let effect_stroke = node.extra.get("stroke").and_then(Value::as_str).is_none()
            && node.extra.get("effects").and_then(|effects| effects.get("stroke"))
                .filter(|stroke| stroke.get("enabled").and_then(Value::as_bool) == Some(true))
                .is_some();
        if !effect_stroke { continue; }
        let Some(shape) = svg_shape_markup(node) else { continue };
        match stroke_position(node) {
            "inside" => crop_defs.push_str(&format!(
                "    <clipPath id=\"self-{}\">{shape}/></clipPath>\n", node.id)),
            "outside" => crop_defs.push_str(&format!(
                "    <mask id=\"outside-{}\" maskUnits=\"userSpaceOnUse\" x=\"-10000\" y=\"-10000\" width=\"20000\" height=\"20000\"><rect x=\"-10000\" y=\"-10000\" width=\"20000\" height=\"20000\" fill=\"white\"/>{shape} fill=\"black\"/></mask>\n",
                node.id)),
            _ => {}
        }
    }
    // Gradient overlays clip to the node's own silhouette.
    for node in &document.nodes {
        if let Some(overlay) = effect_enabled(node.extra.get("effects").and_then(|effects| effects.get("gradientOverlay"))) {
            let angle = overlay.get("angle").and_then(Value::as_f64).unwrap_or(90.0) as f32;
            let radians = angle.to_radians();
            let (dx, dy) = (radians.sin(), -radians.cos());
            let stops: String = overlay.get("stops").and_then(Value::as_array)
                .map(|stops| stops.iter().filter_map(|stop| {
                    let color = stop.get("color").and_then(Value::as_str)?;
                    let location = stop.get("location").and_then(Value::as_f64).unwrap_or(0.0);
                    Some(format!("      <stop offset=\"{}\" stop-color=\"{}\"/>\n", location, svg_escape(color)))
                }).collect()).unwrap_or_default();
            if !stops.is_empty() {
                crop_defs.push_str(&format!(
                    "    <linearGradient id=\"go-{}\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">\n{stops}    </linearGradient>\n",
                    node.id, 0.5 - dx * 0.5, 0.5 - dy * 0.5, 0.5 + dx * 0.5, 0.5 + dy * 0.5));
            }
            if let Some(shape) = svg_shape_markup(node) {
                crop_defs.push_str(&format!(
                    "    <clipPath id=\"cover-{}\">{shape}/></clipPath>\n", node.id));
            }
        }
    }
    for node in &document.nodes {
        if node.kind != "image" { continue; }
        let radii = node_corner_radii(node, 1.0);
        let (tl, tr, br, bl) = (
            f32::from(radii.top_left), f32::from(radii.top_right),
            f32::from(radii.bottom_right), f32::from(radii.bottom_left));
        if tl.max(tr).max(br).max(bl) > 0.0 {
            crop_defs.push_str(&format!(
                "    <clipPath id=\"round-{}\"><path d=\"{}\"/></clipPath>\n",
                node.id, rounded_rect_path(node.x, node.y, node.width, node.height, tl, tr, br, bl)));
        }
        if node.image_crop().is_some() {
            crop_defs.push_str(&format!(
                "    <clipPath id=\"crop-{}\"><rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"/></clipPath>\n",
                node.id, node.x, node.y, node.width, node.height));
        }
    }
    if !crop_defs.is_empty() {
        out.push_str("  <defs>\n");
        out.push_str(&crop_defs);
        out.push_str("  </defs>\n");
    }
    let mut effect_defs = String::new();
    for node in &document.nodes {
        if !node.visible || node.opacity <= 0.0 { continue; }
        if let Some(filter) = svg_node_effects(node) { effect_defs.push_str(&filter); }
    }
    if !effect_defs.is_empty() {
        out.push_str("  <defs>\n");
        out.push_str(&effect_defs);
        out.push_str("  </defs>\n");
    }
    let mut adjustment_defs = String::new();
    for node in &document.nodes {
        if let Some(filter) = adjustment_filter(node) { adjustment_defs.push_str(&filter); }
    }
    if !adjustment_defs.is_empty() {
        out.push_str("  <defs>\n");
        out.push_str(&adjustment_defs);
        out.push_str("  </defs>\n");
    }
    let clipping: Vec<&Node> = document.nodes.iter()
        .filter(|node| node.is_frame && node.extra.get("clipContent").and_then(Value::as_bool) != Some(false))
        .collect();
    let mut defs = String::new();
    for frame in &clipping {
        defs.push_str(&format!(
            "    <clipPath id=\"clip-{}\"><rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"/></clipPath>\n",
            frame.id, frame.x, frame.y, frame.width, frame.height));
    }
    for node in &document.nodes {
        if !node.visible || node.opacity <= 0.0 { continue; }
        if let Some(mask) = svg_node_mask(node, assets) { defs.push_str(&mask); }
        if let Some(container) = node.clip_to() {
            if let Some(mask) = svg_container_mask(document, node, container, assets) { defs.push_str(&mask); }
        }
    }
    if !defs.is_empty() {
        out.push_str("  <defs>\n");
        out.push_str(&defs);
        out.push_str("  </defs>\n");
    }
    let mut group_start = out.len();
    for node in &document.nodes {
        if !node.visible || node.opacity <= 0.0 || document.is_mask_related(node) { continue; }
        if node.kind == "adjustment" {
            // An adjustment filters the backdrop painted so far.
            if adjustment_filter(node).is_some() {
                let inner = out.split_off(group_start);
                out.push_str(&format!("  <g filter=\"url(#adjust-{})\">\n{inner}  </g>\n", node.id));
                group_start = out.len();
            }
            continue;
        }
        if node.kind == "group" && !node.is_frame { continue; }
        let clips = clipping_ancestors(node, document);
        for frame in &clips {
            out.push_str(&format!("  <g clip-path=\"url(#clip-{})\">\n", frame.id));
        }
        // The node is masked first, then composited onto the backdrop with its
        // blend mode, mirroring the canvas renderer's order.
        let mask_asset = node.mask_id()
            .is_some_and(|id| assets.iter().any(|asset| asset.id == id));
        let container_exists = node.clip_to()
            .is_some_and(|id| document.nodes.iter().any(|candidate| candidate.id == id));
        let mut wrappers = 0;
        if node.has_blend_mode() {
            out.push_str(&format!("  <g style=\"mix-blend-mode: {}\">\n", node.blend_mode()));
            wrappers += 1;
        }
        if container_exists {
            out.push_str(&format!("  <g mask=\"url(#clipmask-{})\">\n", node.id));
            wrappers += 1;
        }
        if mask_asset {
            out.push_str(&format!("  <g mask=\"url(#mask-{})\">\n", node.id));
            wrappers += 1;
        }
        let fill = if gradient_ids.contains(&node.id) {
            format!("url(#grad-{})", node.id)
        } else {
            node.fill.as_deref()
                .filter(|paint| !paint.trim_start().starts_with("linear-gradient("))
                .unwrap_or("#808080").to_owned()
        };
        let fill = fill.as_str();
        let opacity = if node.opacity < 1.0 { format!(" opacity=\"{}\"", node.opacity) } else { String::new() };
        let rotation = node.extra.get("rotation").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        let transform = if rotation != 0.0 {
            format!(" transform=\"rotate({} {} {})\"", rotation,
                node.x + node.width / 2.0, node.y + node.height / 2.0)
        } else { String::new() };
        let effect = if svg_node_effects(node).is_some() {
            format!(" filter=\"url(#fx-{})\"", node.id)
        } else { String::new() };
        let node_stroke = node.extra.get("stroke").and_then(Value::as_str).map(|stroke| {
            (stroke.to_owned(), node.extra.get("strokeWidth").and_then(Value::as_f64).unwrap_or(1.0) as f32)
        });
        let effect_stroke = node.extra.get("effects").and_then(|effects| effects.get("stroke"))
            .filter(|stroke| stroke.get("enabled").and_then(Value::as_bool) == Some(true))
            .and_then(|stroke| {
                let color = stroke.get("color").and_then(Value::as_str)?;
                let width = stroke.get("width").and_then(Value::as_f64).unwrap_or(0.0) as f32;
                (width > 0.0).then(|| (color.to_owned(), width))
            });
        // The node's own stroke wins so nothing is stroked twice. Only the
        // effect carries an inside/outside position; SVG strokes are centered.
        let stroke_info: Option<(String, f32, &str)> = match node_stroke {
            Some((color, width)) => Some((color, width, "center")),
            None => effect_stroke.map(|(color, width)| (
                color,
                width,
                node.extra.get("effects").and_then(|effects| effects.get("stroke"))
                    .and_then(|stroke| stroke.get("position")).and_then(Value::as_str)
                    .unwrap_or("inside"),
            )),
        };
        let mut stroke_attrs = match &stroke_info {
            Some((color, width, _)) => format!(" stroke=\"{}\" stroke-width=\"{}\"" , svg_escape(color), width),
            None => String::new(),
        };
        // A centered SVG stroke cannot express inside/outside, so those are
        // painted as a doubled stroke clipped to (or masked away from) the shape.
        let stroke_overlay = match &stroke_info {
            Some((color, width, position)) if *position != "center" => {
                svg_shape_markup(node).map(|shape| {
                    let wrapper = if *position == "inside" {
                        format!("  <g clip-path=\"url(#self-{})\">\n", node.id)
                    } else {
                        format!("  <g mask=\"url(#outside-{})\">\n", node.id)
                    };
                    format!("{wrapper}    {shape} fill=\"none\" stroke=\"{}\" stroke-width=\"{}\"{transform}/>\n  </g>\n",
                        svg_escape(color), width * 2.0)
                }).unwrap_or_default()
            }
            _ => String::new(),
        };
        if !stroke_overlay.is_empty() {
            stroke_attrs = String::new();
        }
        match node.kind.as_str() {
            "image" => {
                let radii = node_corner_radii(node, 1.0);
                let rounded = f32::from(radii.top_left).max(f32::from(radii.top_right))
                    .max(f32::from(radii.bottom_right)).max(f32::from(radii.bottom_left)) > 0.0;
                if rounded {
                    out.push_str(&format!("  <g clip-path=\"url(#round-{})\">\n", node.id));
                }
                let asset = node.extra.get("imageId").and_then(Value::as_str)
                    .and_then(|id| assets.iter().find(|asset| asset.id == id));
                match asset {
                    Some(asset) => {
                        let href = format!("data:{};base64,{}", asset.mime, STANDARD.encode(&asset.bytes));
                        match node.image_crop().and_then(|crop| image_dimensions(&asset.bytes).map(|size| (crop, size))) {
                            Some(((crop_x, crop_y, crop_width, _crop_height), (natural_width, natural_height))) => {
                                // Draw the whole bitmap scaled for the crop and clip
                                // it to the layer box.
                                let scale = node.width / crop_width.max(1.0);
                                let draw_x = node.x - crop_x * scale;
                                let draw_y = node.y - crop_y * scale;
                                out.push_str(&format!(
                                    "  <g clip-path=\"url(#crop-{})\"{opacity}{transform}{effect}>\n    <image x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" preserveAspectRatio=\"none\" href=\"{}\"/>\n  </g>\n",
                                    node.id, draw_x, draw_y, natural_width * scale, natural_height * scale, href));
                            }
                            None => out.push_str(&format!(
                                "  <image x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" preserveAspectRatio=\"none\" href=\"{}\"{opacity}{transform}{effect}/>\n",
                                node.x, node.y, node.width, node.height, href)),
                        }
                        if rounded { out.push_str("  </g>\n"); }
                        if let Some((_, width, position)) = &stroke_info {
                            // Inset/expand so a centered SVG stroke lands inside
                            // or outside the node box like the PSD original.
                            let inset = match *position {
                                "inside" => *width / 2.0,
                                "outside" => -*width / 2.0,
                                _ => 0.0,
                            };
                            out.push_str(&format!(
                                "  <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"none\"{stroke_attrs}{transform}/>\n",
                                node.x + inset, node.y + inset,
                                (node.width - inset * 2.0).max(1.0), (node.height - inset * 2.0).max(1.0)));
                        }
                    }
                    None => out.push_str(&format!("  <!-- missing image asset for {} -->\n", node.id)),
                }
                if rounded && asset.is_none() { out.push_str("  </g>\n"); }
            }
            "video" => {
                out.push_str(&format!("  <g{opacity}{transform}{effect}>\n"));
                out.push_str(&format!(
                    "    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"#1a1a1a\" stroke=\"#666666\"/>\n",
                    node.x, node.y, node.width, node.height));
                out.push_str(&format!(
                    "    <text x=\"{}\" y=\"{}\" fill=\"#dddddd\" font-family=\"sans-serif\" font-size=\"14\">VIDEO (not exported)</text>\n",
                    node.x + 8.0, node.y + 20.0));
                out.push_str("  </g>\n");
            }
            "model3d" => {
                out.push_str(&format!("  <g{opacity}{transform}{effect}>\n"));
                out.push_str(&format!(
                    "    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"#141c22\" stroke=\"#4f6b7a\"/>\n",
                    node.x, node.y, node.width, node.height));
                out.push_str(&format!(
                    "    <text x=\"{}\" y=\"{}\" fill=\"#cfe4ef\" font-family=\"sans-serif\" font-size=\"14\">3D (not exported)</text>\n",
                    node.x + 8.0, node.y + 20.0));
                out.push_str("  </g>\n");
            }
            "adjustment" | "boolean" => {
                out.push_str(&format!("  <!-- skipped {} node {} -->\n", node.kind, node.id));
            }
            "text" => {
                let raw = node.extra.get("text").and_then(Value::as_str).unwrap_or("");
                let content = apply_text_case(raw, node.extra.get("textCase").and_then(Value::as_str));
                if content.is_empty() {
                    for _ in &clips { out.push_str("  </g>\n"); }
                    continue;
                }
                let font_size = node.extra.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0) as f32;
                let family = node.extra.get("fontFamily").and_then(Value::as_str).unwrap_or("sans-serif").to_owned();
                let weight = font_weight(node);
                let italic = if node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false) {
                    " font-style=\"italic\""
                } else { "" };

                let decoration = {
                    let underline = node.extra.get("underline").and_then(Value::as_bool).unwrap_or(false);
                    let strikethrough = node.extra.get("strikethrough").and_then(Value::as_bool).unwrap_or(false);
                    match (underline, strikethrough) {
                        (true, true) => " text-decoration=\"underline line-through\"",
                        (true, false) => " text-decoration=\"underline\"",
                        (false, true) => " text-decoration=\"line-through\"",
                        _ => "",
                    }
                };
                let line_height = text_line_height(node);
                let paragraph_spacing = node.extra.get("paragraphSpacing")
                    .and_then(Value::as_f64).unwrap_or(0.0).max(0.0) as f32;
                // Real ascent/descent when a measurer is available, so the
                // baseline matches the canvas half-leading formula.
                let metrics = measurer.and_then(|measurer| measurer.metrics(
                    &family, font_size, weight as u16,
                    node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false)));
                let align = node.extra.get("align").and_then(Value::as_str).unwrap_or("left");
                let (x, anchor) = match align {
                    "center" => (node.x + node.width / 2.0, "middle"),
                    "right" => (node.x + node.width, "end"),
                    _ => (node.x, "start"),
                };
                out.push_str(&format!("  <g{opacity}{transform}{effect}>\n"));
                let runs = node.text_runs();
                if node.extra.get("direction").and_then(Value::as_str) == Some("vertical") {
                    let source: Vec<(String, usize)> = {
                        let mut lines = Vec::new();
                        let mut offset = 0;
                        for line in content.split('\n') {
                            lines.push((line.to_owned(), offset));
                            offset += line.len() + 1;
                        }
                        lines
                    };
                    let letter_spacing = node.extra.get("letterSpacing").and_then(Value::as_f64).unwrap_or(0.0) as f32;
                    for (character, offset, gx, gy, rotate) in vertical_glyphs(
                        &source, font_size, line_height, letter_spacing, node.x, node.y)
                    {
                        let glyph = character.to_string();
                        let style = runs.iter().find(|run| offset >= run.start && offset < run.end)
                            .map(|run| run.style.clone());
                        let style_value = |key: &str| style.as_ref().and_then(|style| style.get(key));
                        let glyph_size = style_value("fontSize").and_then(Value::as_f64)
                            .map(|value| value as f32).unwrap_or(font_size);
                        let glyph_fill = style_value("fill").and_then(Value::as_str)
                            .map(str::to_owned).unwrap_or_else(|| fill.to_owned());
                        let glyph_family = style_value("fontFamily").and_then(Value::as_str)
                            .map(str::to_owned).unwrap_or_else(|| family.clone());
                        let glyph_family = emoji_fallback_family(&glyph, &glyph_family);
                        let glyph_weight = style_value("fontWeight").and_then(Value::as_f64)
                            .map(|value| value as f32).unwrap_or(weight);
                        let baseline = gy + glyph_size * 0.8;
                        let rotation = if rotate {
                            format!(" transform=\"rotate(90 {} {})\"", gx, baseline)
                        } else {
                            String::new()
                        };
                        out.push_str(&format!(
                            "    <text x=\"{gx}\" y=\"{baseline}\" fill=\"{}\" font-family=\"{}\" font-size=\"{glyph_size}\" font-weight=\"{glyph_weight}\"{rotation}>{}</text>\n",
                            svg_escape(&glyph_fill), svg_escape(&glyph_family), svg_escape(&glyph)));
                    }
                    out.push_str("  </g>\n");
                    for _ in &clips { out.push_str("  </g>\n"); }
                    continue;
                }
                let mut line_start = 0;
                let mut line_top = 0.0;
                for (index, line) in content.split('\n').enumerate() {
                    let line_end = line_start + line.len();
                    if index > 0 { line_top += line_height + paragraph_spacing; }
                    let baseline = node.y + line_top + match metrics {
                        Some((ascent, descent)) => (line_height - ascent - descent) / 2.0 + ascent,
                        None => font_size * 0.8,
                    };
                    if runs.is_empty() {
                        let outlined = if outline_text && stroke_attrs.is_empty() && decoration.is_empty() {
                            measurer.and_then(|measurer| {
                                let family = emoji_fallback_family(line, &family);
                                let italic_flag = !italic.is_empty();
                                // Shape once: the outline returns the advance too.
                                let (markup, advance) = measurer.outline(line, &family, font_size,
                                    weight as u16, italic_flag, 0.0, baseline)?;
                                let shift = match anchor {
                                    "middle" => x - advance / 2.0,
                                    "end" => x - advance,
                                    _ => x,
                                };
                                let markup = if shift == 0.0 { markup } else {
                                    format!("<g transform=\"translate({shift:.2} 0)\">{markup}</g>")
                                };
                                Some((markup, advance))
                            })
                        } else {
                            None
                        };
                        match outlined {
                            Some((markup, _)) if !markup.is_empty() => out.push_str(&format!(
                                "    <g fill=\"{}\">{}</g>\n", svg_escape(fill), markup)),
                            _ => out.push_str(&format!(
                                "    <text x=\"{x}\" y=\"{baseline}\" fill=\"{}\" font-family=\"{}\" font-size=\"{font_size}\" font-weight=\"{weight}\"{italic}{stroke_attrs}{decoration} text-anchor=\"{anchor}\">{}</text>\n",
                                svg_escape(fill), svg_escape(&emoji_fallback_family(line, &family)), svg_escape(line))),
                        }
                    } else {
                        // Inline runs become one text element each; resvg
                        // ignores style attributes on tspans. Positions are
                        // estimated from character advances.
                        let segments = text_segments(&runs, line_start, line_end);
                        let width_of = |text: &str, size: f32, family: &str, weight: f32, italic: bool| {
                            measurer.and_then(|measurer| measurer.measure(
                                text, family, size, weight as u16, italic))
                                .unwrap_or_else(|| estimated_text_width(text, size))
                        };
                        let total: f32 = segments.iter()
                            .map(|(start, end, _)| width_of(&content[*start..*end], font_size, &family, weight,
                                node.extra.get("italic").and_then(Value::as_bool).unwrap_or(false)))
                            .sum();
                        let mut pen = match align {
                            "center" => node.x + (node.width - total) / 2.0,
                            "right" => node.x + node.width - total,
                            _ => node.x,
                        };
                        for (start, end, style) in segments {
                            let segment = apply_text_case(&content[start..end],
                                node.extra.get("textCase").and_then(Value::as_str));
                            if segment.is_empty() { continue; }
                            let style_value = |key: &str| style.as_ref().and_then(|style| style.get(key));
                            let segment_size = style_value("fontSize").and_then(Value::as_f64)
                                .map(|value| value as f32).unwrap_or(font_size);
                            let segment_weight = font_weight_value(style_value("fontWeight"), weight);
                            let segment_family = style_value("fontFamily").and_then(Value::as_str)
                                .map(str::to_owned).unwrap_or_else(|| family.clone());
                            let segment_family = emoji_fallback_family(&segment, &segment_family);
                            let segment_fill = style_value("fill").and_then(Value::as_str)
                                .map(str::to_owned).unwrap_or_else(|| fill.to_owned());
                            let segment_italic = style_value("italic").and_then(Value::as_bool)
                                .unwrap_or(!italic.is_empty());
                            let segment_underline = style_value("underline").and_then(Value::as_bool).unwrap_or(false);
                            let segment_strike = style_value("strikethrough").and_then(Value::as_bool).unwrap_or(false);
                            let segment_decoration = match (segment_underline, segment_strike) {
                                (true, true) => " text-decoration=\"underline line-through\"",
                                (true, false) => " text-decoration=\"underline\"",
                                (false, true) => " text-decoration=\"line-through\"",
                                _ => "",
                            };
                            out.push_str(&format!(
                                "    <text x=\"{pen}\" y=\"{baseline}\" fill=\"{}\" font-family=\"{}\" font-size=\"{segment_size}\" font-weight=\"{segment_weight}\"{}{segment_decoration} text-anchor=\"start\">{}</text>\n",
                                svg_escape(&segment_fill), svg_escape(&segment_family),
                                if segment_italic { " font-style=\"italic\"" } else { "" },
                                svg_escape(&segment)));
                            pen += width_of(&segment, segment_size, &segment_family, segment_weight, segment_italic);
                        }
                    }
                    line_start = line_end + 1;
                }
                out.push_str("  </g>\n");
            }
            "ellipse" => {
                out.push_str(&format!(
                    "  <ellipse cx=\"{}\" cy=\"{}\" rx=\"{}\" ry=\"{}\" fill=\"{}\"{opacity}{transform}{effect}{stroke_attrs}/>\n",
                    node.x + node.width / 2.0, node.y + node.height / 2.0,
                    node.width / 2.0, node.height / 2.0, svg_escape(fill), stroke_attrs = stroke_attrs));
            }
            "path" => {
                let data = node.extra.get("svgPath").and_then(Value::as_array)
                    .map(|segments| svg_commands(segments))
                    .or_else(|| svg_pen_path(node));
                if let Some(path) = data {
                    let rule = if node.extra.get("fillRule").and_then(Value::as_str) == Some("evenodd") {
                        " fill-rule=\"evenodd\""
                    } else { "" };
                    out.push_str(&format!("  <path d=\"{}\" fill=\"{}\"{rule}{opacity}{transform}{effect}{stroke_attrs}/>\n",
                        path.trim_end(), svg_escape(fill)));
                }
            }
            _ => {
                out.push_str(&format!(
                    "  <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\"{opacity}{transform}{effect}{stroke_attrs}/>\n",
                    node.x, node.y, node.width, node.height, svg_escape(fill)));
            }
        }
        out.push_str(&stroke_overlay);
        if let Some(overlay) = effect_enabled(node.extra.get("effects").and_then(|effects| effects.get("gradientOverlay"))) {
            if svg_shape_markup(node).is_some() {
                let opacity = (overlay.get("opacity").and_then(Value::as_f64).unwrap_or(100.0) / 100.0).clamp(0.0, 1.0);
                out.push_str(&format!(
                    "  <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"url(#go-{})\" opacity=\"{}\" clip-path=\"url(#cover-{})\"{transform}/>\n",
                    node.x, node.y, node.width, node.height, node.id, opacity, node.id));
            }
        }
        for _ in 0..wrappers {
            out.push_str("  </g>\n");
        }
        for _ in &clips {
            out.push_str("  </g>\n");
        }
    }
    if outline_text {
        if let Some(measurer) = measurer {
            let defs = measurer.outline_defs();
            if !defs.is_empty() {
                out.push_str("  <defs>\n");
                out.push_str(&defs);
                out.push_str("  </defs>\n");
            }
        }
    }
    out.push_str("</svg>\n");
    out
}

/// Rasterize the SVG export with system fonts. GPUI cannot render offscreen,
/// so the document is drawn through the same serializer the CLI uses.
pub(crate) fn document_to_png(document: &Document, assets: &[Asset], scale: f32) -> Result<Vec<u8>, String> {
    let scale = scale.clamp(0.1, 8.0);
    let measurer = crate::text_measure::TextMeasurer::new();
    let svg = document_to_svg_with_text(document, assets, Some(&measurer), true);
    let mut options = resvg::usvg::Options::default();
    *options.fontdb_mut() = measurer.database().clone();
    let tree = resvg::usvg::Tree::from_str(&svg, &options).map_err(|error| error.to_string())?;
    let width = (document.width * scale).round().max(1.0) as u32;
    let height = (document.height * scale).round().max(1.0) as u32;
    let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height)
        .ok_or_else(|| format!("invalid bitmap size {width}x{height}"))?;
    resvg::render(&tree, resvg::tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
    pixmap.encode_png().map_err(|error| error.to_string())
}

pub(crate) fn text_line_height(node: &Node) -> f32 {
    let font_size = node.extra.get("fontSize").and_then(|value| value.as_f64()).unwrap_or(16.0) as f32;
    let value = node.extra.get("lineHeight").and_then(|value| value.as_f64())
        .map(|value| value as f32).unwrap_or(1.25);
    let ratio = if value > 3.0 && font_size > 0.0 { value / font_size } else { value };
    font_size * ratio
}

/// One mapping for every renderer: CSS-style keywords and numeric weights.
pub(crate) fn font_weight_value(value: Option<&Value>, fallback: f32) -> f32 {
    match value {
        Some(Value::Number(number)) => number.as_f64().unwrap_or(f64::from(fallback)) as f32,
        Some(Value::String(text)) => match text.trim() {
            "bold" => 700.0,
            "semibold" => 600.0,
            "medium" => 500.0,
            "normal" => 400.0,
            other => other.parse().unwrap_or(fallback),
        },
        _ => fallback,
    }
}

fn font_weight(node: &Node) -> f32 {
    font_weight_value(node.extra.get("fontWeight"), 400.0)
}

pub(crate) fn apply_text_case(text: &str, case: Option<&str>) -> String {
    match case {
        Some("upper") => text.to_uppercase(),
        Some("lower") => text.to_lowercase(),
        Some("title") => {
            let mut out = String::with_capacity(text.len());
            let mut word = String::new();
            for character in text.chars() {
                if character.is_whitespace() {
                    push_title_word(&mut out, &word);
                    word.clear();
                    out.push(character);
                } else {
                    word.push(character);
                }
            }
            push_title_word(&mut out, &word);
            out
        }
        _ => text.to_owned(),
    }
}

fn push_title_word(out: &mut String, word: &str) {
    let mut characters = word.chars();
    if let Some(first) = characters.next() {
        out.extend(first.to_uppercase());
        out.extend(characters.flat_map(char::to_lowercase));
    }
}

pub(crate) fn with_opacity(color: Rgba, opacity: f32) -> Rgba {
    let value = u32::from(color);
    let alpha = ((value & 0xff) as f32 * opacity.clamp(0.0, 1.0)).round() as u32;
    rgba((value & 0xffffff00) | alpha)
}

pub(crate) fn color(value: &str) -> Rgba {
    let hex = value.trim().trim_start_matches('#');
    let value = u32::from_str_radix(hex.get(..6).unwrap_or("808080"), 16).unwrap_or(0x808080);
    let alpha = hex.get(6..8).and_then(|alpha| u8::from_str_radix(alpha, 16).ok()).unwrap_or(255);
    rgba((value << 8) | u32::from(alpha))
}

#[cfg(test)]
mod gradient_tests;

#[cfg(test)]
mod tests {
    use super::*;

    fn text_node(extra: Value) -> Node {
        let mut node = Node::rect(0.0, 0.0, 10.0, 10.0);
        node.kind = "text".into();
        if let Value::Object(map) = extra {
            node.extra = map;
        }
        node
    }

    #[test]
    fn line_height_accepts_ratio_and_pixel_values() {
        let ratio = text_node(serde_json::json!({ "fontSize": 20 }));
        assert_eq!(text_line_height(&ratio), 25.0);
        let pixel = text_node(serde_json::json!({ "fontSize": 20, "lineHeight": 30 }));
        assert_eq!(text_line_height(&pixel), 30.0);
        let multiplier = text_node(serde_json::json!({ "fontSize": 20, "lineHeight": 2 }));
        assert_eq!(text_line_height(&multiplier), 40.0);
    }

    #[test]
    fn text_case_and_weight_match_the_canvas_renderer() {
        assert_eq!(apply_text_case("hello world", Some("upper")), "HELLO WORLD");
        assert_eq!(apply_text_case("Hello World", Some("lower")), "hello world");
        assert_eq!(apply_text_case("hello wORLD", Some("title")), "Hello World");
        assert_eq!(apply_text_case("Keep as is", None), "Keep as is");
        let bold = text_node(serde_json::json!({ "fontWeight": "bold" }));
        assert_eq!(font_weight(&bold), 700.0);
        let numeric = text_node(serde_json::json!({ "fontWeight": 550 }));
        assert_eq!(font_weight(&numeric), 550.0);
    }

    #[test]
    fn svg_export_serializes_shapes_text_and_escapes_markup() {
        let mut document = Document::new(200.0, 100.0);
        document.add(Node::rect(10.0, 20.0, 30.0, 40.0));
        let mut ellipse = Node::rect(100.0, 10.0, 50.0, 20.0);
        ellipse.kind = "ellipse".into();
        document.add(ellipse);
        let mut text = Node::rect(5.0, 60.0, 120.0, 20.0);
        text.kind = "text".into();
        text.fill = Some("#112233".into());
        text.extra.insert("text".into(), Value::String("a & <b>".into()));
        text.extra.insert("fontSize".into(), Value::from(12.0));
        document.add(text);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.starts_with("<svg xmlns"));
        assert!(svg.trim_end().ends_with("</svg>"));
        assert!(svg.contains("<rect x=\"10\" y=\"20\" width=\"30\" height=\"40\""));
        assert!(svg.contains("<ellipse cx=\"125\" cy=\"20\" rx=\"25\" ry=\"10\""));
        assert!(svg.contains("a &amp; &lt;b&gt;"));
        assert!(svg.contains("font-size=\"12\""));
    }

    #[test]
    fn png_export_encodes_the_document_size_and_scale() {
        let mut document = Document::new(100.0, 50.0);
        document.add(Node::rect(10.0, 10.0, 30.0, 20.0));
        let png = document_to_png(&document, &[], 2.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        let width = u32::from_be_bytes(png[16..20].try_into().unwrap());
        let height = u32::from_be_bytes(png[20..24].try_into().unwrap());
        assert_eq!((width, height), (200, 100));
    }

    #[test]
    fn text_boundaries_walk_utf8_characters() {
        let text = "aé中";
        assert_eq!(previous_boundary(text, 3), 1);
        assert_eq!(previous_boundary(text, 1), 0);
        assert_eq!(previous_boundary(text, 0), 0);
        assert_eq!(next_boundary(text, 0), 1);
        assert_eq!(next_boundary(text, 1), 3);
        assert_eq!(next_boundary(text, 3), 6);
        assert_eq!(next_boundary(text, 6), 6);
    }

    #[test]
    fn svg_export_embeds_images_and_clips_frame_children() {
        let mut document = Document::new(200.0, 100.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let mut image = Node::rect(10.0, 10.0, 20.0, 20.0);
        image.kind = "image".into();
        image.extra.insert("imageId".into(), Value::String("asset-1".into()));
        document.add_to(image, &frame).unwrap();
        let assets = [Asset { id: "asset-1".into(), mime: "image/png".into(), bytes: vec![0x89, 0x50] }];
        let svg = document_to_svg(&document, &assets);
        assert!(svg.contains(&format!("<clipPath id=\"clip-{frame}\">")));
        assert!(svg.contains(&format!("clip-path=\"url(#clip-{frame})\"")));
        assert!(svg.contains("href=\"data:image/png;base64,iVA=\""));
        assert!(!svg.contains("missing image asset"));
        let missing = document_to_svg(&document, &[]);
        assert!(missing.contains("missing image asset"));
    }

    #[test]
    fn svg_export_applies_blend_modes_and_image_masks() {
        let mut document = Document::new(200.0, 100.0);
        let mut node = Node::rect(10.0, 10.0, 50.0, 50.0);
        node.extra.insert("blendMode".into(), Value::String("multiply".into()));
        node.extra.insert("maskId".into(), Value::String("mask-asset".into()));
        node.extra.insert("maskBox".into(), serde_json::json!({"dx": 5, "dy": 5, "width": 20, "height": 20}));
        document.add(node);
        let assets = [Asset { id: "mask-asset".into(), mime: "image/png".into(), bytes: vec![1, 2, 3] }];
        let svg = document_to_svg(&document, &assets);
        assert!(svg.contains("mix-blend-mode: multiply"));
        assert!(svg.contains("<mask id=\"mask-"));
        assert!(svg.contains("mask-type=\"alpha\""));
        assert!(svg.contains("mask=\"url(#mask-"));
        assert!(svg.contains("href=\"data:image/png;base64,AQID\""));
    }

    #[test]
    fn svg_export_clips_to_container_coverage() {
        let mut document = Document::new(200.0, 100.0);
        let base = document.add(Node::ellipse(0.0, 0.0, 80.0, 80.0));
        let mut child = Node::rect(10.0, 10.0, 100.0, 100.0);
        child.extra.insert("clipTo".into(), Value::String(base));
        document.add(child);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("<mask id=\"clipmask-"));
        assert!(svg.contains("mask=\"url(#clipmask-"));
        assert!(svg.contains("<ellipse"));
    }

    #[test]
    fn png_export_hides_pixels_outside_an_image_mask() {
        let mut document = Document::new(40.0, 40.0);
        document.background_color = "#ffffff".into();
        let mut node = Node::rect(0.0, 0.0, 40.0, 40.0);
        node.fill = Some("#ff0000".into());
        node.extra.insert("maskId".into(), Value::String("mask-asset".into()));
        document.add(node);
        // A 1x1 opaque mask stretched over the node would mask everything in;
        // use a small centered box instead so the corners stay unmasked-opaque
        // and the middle is covered by the mask.
        document.nodes[0].extra.insert("maskBox".into(),
            serde_json::json!({"dx": 10, "dy": 10, "width": 20, "height": 20}));
        let mut mask = image::RgbaImage::new(2, 2);
        mask.put_pixel(0, 0, image::Rgba([0, 0, 0, 0]));
        mask.put_pixel(1, 0, image::Rgba([0, 0, 0, 0]));
        mask.put_pixel(0, 1, image::Rgba([0, 0, 0, 0]));
        mask.put_pixel(1, 1, image::Rgba([0, 0, 0, 0]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(mask)
            .write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let assets = [Asset { id: "mask-asset".into(), mime: "image/png".into(), bytes: bytes.into_inner() }];
        let png = document_to_png(&document, &assets, 1.0).unwrap();
        let rendered = image::load_from_memory(&png).unwrap().to_rgba8();
        // Inside the mask box the fully transparent mask clears the red node,
        // so the white page shows through.
        let inside = rendered.get_pixel(20, 20);
        assert!(inside[0] > 240 && inside[1] > 240 && inside[2] > 240, "inside mask: {inside:?}");
        // Outside the mask box the node stays opaque red.
        let outside = rendered.get_pixel(2, 2);
        assert!(outside[0] > 240 && outside[1] < 20 && outside[2] < 20, "outside mask: {outside:?}");
    }

    #[test]
    fn corner_radius_reads_scalars_and_per_corner_objects() {
        let scalar = text_node(serde_json::json!({ "cornerRadius": 8 }));
        let radii = node_corner_radii(&scalar, 2.0);
        assert_eq!(f32::from(radii.top_left), 16.0);
        assert_eq!(f32::from(radii.bottom_right), 16.0);
        let per_corner = text_node(serde_json::json!({
            "cornerRadius": { "tl": 1, "tr": 2, "br": 3, "bl": 4 }
        }));
        let radii = node_corner_radii(&per_corner, 1.0);
        assert_eq!(f32::from(radii.top_right), 2.0);
        assert_eq!(f32::from(radii.bottom_left), 4.0);
        let none = text_node(serde_json::json!({}));
        assert_eq!(f32::from(node_corner_radii(&none, 1.0).top_left), 0.0);
    }

    #[test]
    fn greedy_wrap_breaks_on_words_that_do_not_fit() {
        let measure = |line: &str| line.chars().count() as f32 * 10.0;
        assert_eq!(wrap_text("one two three", 70.0, measure), vec!["one two", "three"]);
        assert_eq!(wrap_text("one two three", 0.0, measure), vec!["one two three"]);
        // A single over-long word stays whole instead of being split.
        assert_eq!(wrap_text("elephant", 30.0, measure), vec!["elephant"]);
        assert_eq!(wrap_text("", 30.0, measure), vec![""]);
        assert_eq!(wrap_text("a b c", 100.0, measure), vec!["a b c"]);
    }

    #[test]
    fn shadows_read_the_effects_map() {
        let node = text_node(serde_json::json!({
            "effects": {
                "shadow": { "enabled": true, "color": "#000000", "blur": 10,
                    "offsetX": 4, "offsetY": 6, "spread": 2, "opacity": 50 },
                "glow": { "enabled": true, "color": "#ffd166", "blur": 12,
                    "spread": 3, "opacity": 100 }
            }
        }));
        let shadows = node_shadows(&node, 2.0);
        assert_eq!(shadows.len(), 2);
        assert_eq!(f32::from(shadows[0].offset.x), 8.0);
        assert_eq!(f32::from(shadows[0].offset.y), 12.0);
        assert_eq!(f32::from(shadows[0].blur_radius), 20.0);
        assert_eq!(f32::from(shadows[0].spread_radius), 4.0);
        assert!((shadows[0].color.a - 0.5).abs() < 0.01);
        assert_eq!(f32::from(shadows[1].offset.x), 0.0);
        assert_eq!(f32::from(shadows[1].spread_radius), 6.0);
        let plain = text_node(serde_json::json!({ "effects": { "shadow": { "enabled": false } } }));
        assert!(node_shadows(&plain, 1.0).is_empty());
    }

    #[test]
    fn svg_export_paints_instance_layers() {
        let mut document = Document::new(200.0, 200.0);
        let component = serde_json::json!({
            "canvasId": "component-1", "width": 100.0, "height": 100.0,
            "nodes": [{ "id": "c-rect", "kind": "rect", "x": 0, "y": 0,
                "width": 50, "height": 50, "fill": "#123456" }]
        });
        document.extra.insert("components".into(), serde_json::json!({ "component-1": component }));
        let mut instance = Node::rect(10.0, 10.0, 100.0, 100.0);
        instance.kind = "canvasInstance".into();
        instance.extra.insert("sourceCanvasId".into(), Value::String("component-1".into()));
        document.add(instance);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("fill=\"#123456\""));
        assert!(!svg.contains("canvasInstance"));
    }

    #[test]
    fn utf16_offsets_round_trip_across_multibyte_text() {
        let text = "aé中😀b";
        for boundary in [0, 1, 3, 6, 10, 11] {
            let utf16 = offset_to_utf16(text, boundary);
            assert_eq!(offset_from_utf16(text, utf16), boundary, "boundary {boundary}");
        }
        assert_eq!(offset_to_utf16(text, 3), 2);
        assert_eq!(offset_from_utf16(text, 5), 10);
        assert_eq!(offset_from_utf16(text, 999), text.len());
    }

    #[test]
    fn linear_gradients_parse_angles_and_extreme_stops() {
        let (angle, from, to) = parse_linear_gradient("linear-gradient(135deg, #ff0000 0%, #0000ff 100%)").unwrap();
        assert_eq!(angle, 135.0);
        assert_eq!(from, (0.0, rgba(0xff0000ff)));
        assert_eq!(to, (1.0, rgba(0x0000ffff)));
        let (angle, from, to) = parse_linear_gradient("linear-gradient(#abc, #def 40%)").unwrap();
        assert_eq!(angle, 180.0);
        assert_eq!(from, (0.0, rgba(0xaabbccff)));
        assert_eq!(to, (0.4, rgba(0xddeeffff)));
        assert!(parse_linear_gradient("radial-gradient(#fff, #000)").is_none());
        assert!(parse_linear_gradient("linear-gradient(#fff)").is_none());
        assert!(parse_linear_gradient("linear-gradient(90deg, not-a-color, #000)").is_none());
        assert_eq!(split_gradient_arguments("a, rgba(1, 2, 3), b"), vec!["a", "rgba(1, 2, 3)", "b"]);
    }

    #[test]
    fn node_paints_prefers_the_fill_stack() {
        let node = text_node(serde_json::json!({
            "fills": [
                { "fill": "#111111", "visible": false },
                { "fill": "linear-gradient(90deg, #ff0000 0%, #00ff00 100%)" }
            ],
            "fill": "#000000"
        }));
        let paints = node_paints(&node);
        assert_eq!(paints, vec!["linear-gradient(90deg, #ff0000 0%, #00ff00 100%)"]);
        let mut legacy = text_node(serde_json::json!({}));
        legacy.fill = Some("#123456".into());
        assert_eq!(node_paints(&legacy), vec!["#123456"]);
        assert_eq!(hex_color(rgba(0x123456ff)), "#123456");
    }

    #[test]
    fn svg_export_emits_effects_and_text_decoration() {
        let mut document = Document::new(200.0, 100.0);
        let mut node = Node::rect(10.0, 10.0, 40.0, 20.0);
        node.kind = "text".into();
        node.extra.insert("text".into(), Value::String("Glow".into()));
        node.extra.insert("fontSize".into(), Value::from(12.0));
        node.extra.insert("underline".into(), Value::Bool(true));
        node.extra.insert("stroke".into(), Value::String("#ff0000".into()));
        node.extra.insert("strokeWidth".into(), Value::from(2.0));
        node.extra.insert("effects".into(), serde_json::json!({
            "shadow": { "enabled": true, "color": "#000000", "blur": 8, "offsetX": 2, "offsetY": 3, "opacity": 50 },
            "glow": { "enabled": true, "color": "#ffd166", "blur": 6, "opacity": 100 }
        }));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("<filter id=\"fx-"));
        assert!(svg.contains("<feDropShadow dx=\"2\" dy=\"3\""));
        assert!(svg.contains("filter=\"url(#fx-"));
        assert!(svg.contains("text-decoration=\"underline\""));
        assert!(svg.contains("stroke=\"#ff0000\" stroke-width=\"2\""));
    }

    #[test]
    fn adjustment_layers_wrap_the_backdrop_and_darken_raster_export() {
        let mut document = Document::new(40.0, 20.0);
        let mut rect = Node::rect(0.0, 0.0, 40.0, 20.0);
        rect.fill = Some("#ffffff".into());
        document.add(rect);
        let average = |png: &[u8]| -> f64 {
            let decoded = image::load_from_memory(png).unwrap().to_rgba8();
            decoded.pixels()
                .map(|pixel| pixel[0] as f64 + pixel[1] as f64 + pixel[2] as f64)
                .sum::<f64>() / (decoded.pixels().len() as f64 * 3.0)
        };
        let plain = average(&document_to_png(&document, &[], 1.0).unwrap());

        let mut adjustment = Node::rect(0.0, 0.0, 40.0, 20.0);
        adjustment.kind = "adjustment".into();
        adjustment.extra.insert("adjustments".into(), serde_json::json!({
            "brightness": { "enabled": true, "value": -50 }
        }));
        document.add(adjustment);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("<feColorMatrix type=\"matrix\""));
        assert!(svg.contains("filter=\"url(#adjust-"));
        let adjusted = average(&document_to_png(&document, &[], 1.0).unwrap());
        assert!(adjusted < plain - 5.0, "adjusted {adjusted} vs plain {plain}");
    }

    #[test]
    fn boolean_holes_render_unfilled() {
        let mut document = Document::new(20.0, 20.0);
        let outer = document.add(Node::rect(0.0, 0.0, 20.0, 20.0));
        let inner = document.add(Node::rect(5.0, 5.0, 10.0, 10.0));
        document.boolean_selection(&HashSet::from([outer, inner]), "subtract").unwrap();
        let png = document_to_png(&document, &[], 1.0).unwrap();
        let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
        let pixel = |x: u32, y: u32| decoded.get_pixel(x, y).0;
        // The hole is transparent over the page background, the ring is filled.
        assert_ne!(pixel(10, 10), pixel(2, 2));
        assert_eq!(pixel(2, 2)[3], 255);
    }

    #[test]
    fn video_placeholders_export_visibly_and_times_format() {
        assert_eq!(format_time(0.0), "0:00");
        assert_eq!(format_time(65.9), "1:05");
        assert_eq!(format_time(-2.0), "0:00");
        let mut document = Document::new(320.0, 180.0);
        let mut video = Node::rect(10.0, 10.0, 200.0, 100.0);
        video.kind = "video".into();
        video.extra.insert("media".into(), serde_json::json!({ "outPoint": 8.0 }));
        document.add(video);
        let svg = document_to_svg(&document, &[]);
        // Not silently dropped: a visible box with an explicit notice.
        assert!(svg.contains("VIDEO (not exported)"));
        assert!(svg.contains("fill=\"#1a1a1a\""));
        let png = document_to_png(&document, &[], 1.0).unwrap();
        let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_ne!(decoded.get_pixel(100, 60).0, decoded.get_pixel(315, 5).0);
    }

    #[test]
    fn model3d_placeholders_export_visibly() {
        let mut document = Document::new(300.0, 200.0);
        let mut model = Node::rect(20.0, 20.0, 200.0, 150.0);
        model.kind = "model3d".into();
        model.extra.insert("model".into(), serde_json::json!({ "format": "glb", "vertices": 42 }));
        document.add(model);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("3D (not exported)"));
        assert!(svg.contains("fill=\"#141c22\""));
        let png = document_to_png(&document, &[], 1.0).unwrap();
        let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_ne!(decoded.get_pixel(100, 80).0, decoded.get_pixel(295, 5).0);
    }

    #[test]
    fn text_boxes_measure_and_fall_back_when_no_font_is_found() {
        let (width, height) = text_box(&["hello", "hi"], 20.0, |line| line.len() as f32 * 10.0);
        assert_eq!(width, 50.0);
        assert_eq!(height, 40.0);
        // A missing font measures zero; the fallback still yields a real box.
        let (width, height) = text_box(&["abc"], 25.0, |_| 0.0);
        assert!(width > 0.0);
        assert_eq!(height, 25.0);
        assert_eq!(fallback_text_width("", 20.0), 0.0);
        assert!(fallback_text_width("a b", 20.0) > fallback_text_width("ab", 20.0) - 0.001);
        let (_, height) = text_box(&[], 20.0, |_| 0.0);
        assert_eq!(height, 20.0);
    }

    #[test]
    fn svg_export_strokes_effects_once() {
        let mut document = Document::new(100.0, 100.0);
        let mut node = Node::rect(10.0, 10.0, 40.0, 40.0);
        node.extra.insert("effects".into(), serde_json::json!({
            "stroke": { "enabled": true, "color": "#0000ff", "width": 5, "position": "inside", "opacity": 80 }
        }));
        document.add(node.clone());
        let svg = document_to_svg(&document, &[]);
        // Inside strokes export as a doubled stroke clipped to the shape.
        assert!(svg.contains("stroke=\"#0000ff\" stroke-width=\"10\""), "{svg}");
        assert!(svg.contains("<clipPath id=\"self-"));
        // A node stroke takes precedence, so the effect never strokes twice.
        node.fill = Some("#123456".into());
        node.extra.insert("stroke".into(), Value::String("#ff0000".into()));
        node.extra.insert("strokeWidth".into(), Value::from(2.0));
        let mut document = Document::new(100.0, 100.0);
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert_eq!(svg.matches("stroke-width").count(), 1);
        assert!(svg.contains("stroke=\"#ff0000\" stroke-width=\"2\""));
    }

    #[test]
    fn svg_export_crops_images_to_the_source_viewport() {
        let mut document = Document::new(200.0, 100.0);
        let mut image = Node::rect(20.0, 10.0, 100.0, 60.0);
        image.kind = "image".into();
        image.fill = None;
        image.extra.insert("imageId".into(), Value::String("asset-1".into()));
        image.extra.insert("crop".into(), serde_json::json!({ "x": 4.0, "y": 2.0, "width": 8.0, "height": 6.0 }));
        document.add(image);
        // A 16x12 PNG ensures the drawn bitmap is twice the crop box.
        let png = {
            let buffer = image::RgbaImage::from_pixel(16, 12, image::Rgba([200, 80, 40, 255]));
            let mut cursor = std::io::Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(buffer)
                .write_to(&mut cursor, image::ImageFormat::Png).unwrap();
            cursor.into_inner()
        };
        let asset = Asset { id: "asset-1".into(), mime: "image/png".into(), bytes: png };
        let svg = document_to_svg(&document, &[asset]);
        assert!(svg.contains("clipPath id=\"crop-"));
        assert!(svg.contains("clip-path=\"url(#crop-"));
        // scale = 100 / 8 = 12.5; draw x = 20 - 4 * 12.5 = -30.
        assert!(svg.contains("x=\"-30\""), "{svg}");
        let png = document_to_png(&document, &[], 1.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    }

    #[test]
    fn text_shadow_and_stroke_read_effects_with_precedence() {
        let mut node = Node::text(0.0, 0.0, "Hi");
        assert_eq!(text_shadow(&node, 1.0), None);
        assert_eq!(text_stroke(&node, 1.0), None);
        node.extra.insert("effects".into(), serde_json::json!({
            "shadow": { "enabled": true, "color": "#000000", "offsetX": 4, "offsetY": -2, "opacity": 50 },
            "stroke": { "enabled": true, "color": "#0000ff", "width": 3 }
        }));
        let (dx, dy, _, opacity) = text_shadow(&node, 2.0).unwrap();
        assert_eq!((dx, dy), (8.0, -4.0));
        assert!((opacity - 0.5).abs() < 0.001);
        let (_, width) = text_stroke(&node, 2.0).unwrap();
        assert_eq!(width, 6.0);
        // A node stroke wins over the effect.
        node.extra.insert("stroke".into(), Value::String("#ff0000".into()));
        node.extra.insert("strokeWidth".into(), Value::from(1.0));
        let (color_value, width) = text_stroke(&node, 1.0).unwrap();
        assert_eq!(width, 1.0);
        assert_eq!(u32::from(color_value) >> 8, 0xff0000);
        node.extra.insert("effects".into(), serde_json::json!({
            "shadow": { "enabled": false }
        }));
        assert_eq!(text_shadow(&node, 1.0), None);
    }

    #[test]
    fn emoji_text_lists_the_emoji_fonts_first() {
        assert!(is_emoji('🎨'));
        assert!(is_emoji('\u{fe0f}'));
        assert!(!is_emoji('中'));
        assert!(!is_emoji('A'));
        let mut document = Document::new(200.0, 100.0);
        let mut emoji = Node::text(0.0, 0.0, "Hi 🎨");
        emoji.extra.insert("fontFamily".into(), Value::String("Inter".into()));
        document.add(emoji);
        document.add(Node::text(0.0, 40.0, "Plain"));
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("font-family=\"Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, Inter\""), "{svg}");
        assert!(svg.contains("font-family=\"sans-serif\""));
    }

    #[test]
    fn inline_runs_export_one_text_per_segment() {
        let mut document = Document::new(300.0, 100.0);
        let mut node = Node::text(20.0, 20.0, "red bold");
        node.extra.insert("fontSize".into(), Value::from(20.0));
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 0, "end": 3, "fill": "#ff0000" },
            { "start": 4, "end": 8, "fontWeight": "bold", "italic": true }
        ]));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("fill=\"#ff0000\""), "{svg}");
        assert!(svg.contains("font-weight=\"700\""));
        assert!(svg.contains("font-style=\"italic\""));
        // Two runs plus the unstyled space between them.
        assert_eq!(svg.matches("<text").count(), 3);
        // The first segment starts at the node origin.
        assert!(svg.contains("<text x=\"20\""));
        assert!(estimated_text_width("中文", 10.0) > estimated_text_width("ab", 10.0));
    }

    #[test]
    fn inline_run_positions_use_measured_advances() {
        let mut document = Document::new(300.0, 100.0);
        let mut node = Node::text(20.0, 20.0, "ab CD");
        node.extra.insert("fontSize".into(), Value::from(20.0));
        node.extra.insert("fontFamily".into(), Value::String("Helvetica".into()));
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 0, "end": 2, "fill": "#ff0000" },
            { "start": 3, "end": 5, "fontWeight": "bold" }
        ]));
        document.add(node);
        let measurer = crate::text_measure::TextMeasurer::new();
        let svg = document_to_svg_with(&document, &[], Some(&measurer));
        let first = measurer.measure("ab", "Helvetica", 20.0, 400, false).unwrap();
        let space = measurer.measure(" ", "Helvetica", 20.0, 400, false).unwrap();
        let expected = 20.0 + first + space;
        assert!(svg.contains(&format!("<text x=\"{expected}\"")), "missing measured x {expected}\n{svg}");
        // The estimate is still used without a measurer.
        let estimated = document_to_svg(&document, &[]);
        assert!(estimated.contains("<text"));
    }

    #[test]
    fn vertical_glyphs_stack_columns_right_to_left() {
        let lines = vec![("中文".to_string(), 0usize), ("AB".to_string(), 3usize)];
        let glyphs = vertical_glyphs(&lines, 20.0, 30.0, 4.0, 100.0, 50.0);
        assert_eq!(glyphs.len(), 4);
        // First line is the rightmost column.
        assert_eq!((glyphs[0].0, glyphs[0].2, glyphs[0].3), ('中', 130.0, 50.0));
        assert!(!glyphs[0].4, "CJK stays upright");
        assert_eq!((glyphs[1].0, glyphs[1].3), ('文', 74.0));
        assert_eq!((glyphs[2].0, glyphs[2].2, glyphs[2].1), ('A', 100.0, 3));
        assert!(glyphs[2].4, "Latin rotates");
        assert!(is_cjk('中'));
        assert!(!is_cjk('A'));
    }

    #[test]
    fn vertical_text_exports_rotated_latin_and_upright_cjk() {
        let mut document = Document::new(300.0, 300.0);
        let mut node = Node::text(150.0, 20.0, "中文AB");
        node.extra.insert("direction".into(), Value::String("vertical".into()));
        node.extra.insert("fontSize".into(), Value::from(20.0));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("rotate(90"), "{svg}");
        // Two upright CJK glyphs and two rotated Latin ones.
        assert_eq!(svg.matches("<text").count(), 4);
        let first = svg.find('中').unwrap();
        let latin = svg.find('A').unwrap();
        assert!(first < latin);
    }

    #[test]
    fn font_weight_mapping_is_shared_and_total() {
        let cases = [
            (serde_json::json!(100), 100.0),
            (serde_json::json!("bold"), 700.0),
            (serde_json::json!("semibold"), 600.0),
            (serde_json::json!("medium"), 500.0),
            (serde_json::json!("normal"), 400.0),
            (serde_json::json!("550"), 550.0),
            (serde_json::json!("not-a-weight"), 400.0),
        ];
        for (value, expected) in cases {
            assert_eq!(font_weight_value(Some(&value), 400.0), expected, "{value}");
        }
        assert_eq!(font_weight_value(None, 400.0), 400.0);
        let mut node = Node::text(0.0, 0.0, "x");
        node.extra.insert("fontWeight".into(), serde_json::json!("bold"));
        assert_eq!(font_weight(&node), 700.0);
    }

    #[test]
    fn path_stroke_prefers_the_node_stroke() {
        let mut node = Node::rect(0.0, 0.0, 10.0, 10.0);
        node.kind = "path".into();
        assert_eq!(path_stroke(&node, 1.0), None);
        node.extra.insert("effects".into(), serde_json::json!({
            "stroke": { "enabled": true, "color": "#0000ff", "width": 2 }
        }));
        let (color_value, width) = path_stroke(&node, 2.0).unwrap();
        assert_eq!(width, 4.0);
        assert_eq!(u32::from(color_value) >> 8, 0x0000ff);
        node.extra.insert("stroke".into(), Value::String("#ff0000".into()));
        node.extra.insert("strokeWidth".into(), Value::from(1.0));
        let (color_value, width) = path_stroke(&node, 2.0).unwrap();
        assert_eq!(width, 2.0);
        assert_eq!(u32::from(color_value) >> 8, 0xff0000);
    }

    #[test]
    fn stroke_position_and_pen_scale_are_shared() {
        let mut node = Node::rect(0.0, 0.0, 10.0, 10.0);
        assert_eq!(stroke_position(&node), "center");
        node.extra.insert("effects".into(), serde_json::json!({
            "stroke": { "enabled": true, "width": 2, "position": "outside" }
        }));
        assert_eq!(stroke_position(&node), "outside");
        // A node stroke always wins and is centered.
        node.extra.insert("stroke".into(), Value::String("#ff0000".into()));
        assert_eq!(stroke_position(&node), "center");
        // Imported paths scale anchors by baseWidth when it differs from width.
        let mut path = Node::rect(0.0, 0.0, 200.0, 100.0);
        path.kind = "path".into();
        path.extra.insert("baseWidth".into(), Value::from(100.0));
        assert_eq!(EditorView::pen_scale(&path), (2.0, 1.0));
    }

    #[test]
    fn rounded_rect_paths_clamp_and_emit_arcs() {
        let uniform = rounded_rect_path(0.0, 0.0, 100.0, 50.0, 10.0, 10.0, 10.0, 10.0);
        assert!(uniform.starts_with("M 10 0 H 90 A 10,10 0 0 1 100 10 V 40"));
        assert!(uniform.ends_with("A 10,10 0 0 1 10 0 Z"));
        // Radii are clamped to half the smaller side.
        let clamped = rounded_rect_path(0.0, 0.0, 100.0, 50.0, 400.0, 0.0, 0.0, 0.0);
        assert!(clamped.starts_with("M 25 0"));
        let square = rounded_rect_path(0.0, 0.0, 10.0, 10.0, 0.0, 0.0, 0.0, 0.0);
        assert!(square.contains("A 0,0"));
    }

    #[test]
    fn corner_insets_follow_a_circle() {
        assert_eq!(corner_inset(10.0, 0.0), 10.0);
        assert!((corner_inset(10.0, 10.0) - 0.0).abs() < 0.001);
        assert!((corner_inset(10.0, 5.0) - (10.0 - 75.0f32.sqrt())).abs() < 0.001);
        assert_eq!(corner_inset(0.0, 5.0), 0.0);
        // Beyond the radius the inset stays zero.
        assert_eq!(corner_inset(10.0, 20.0), 0.0);
    }

    #[test]
    fn snapping_prefers_the_closest_target_then_the_grid() {
        // A target 3px away wins over the grid line 5px away.
        let (value, guide) = snap_axis(103.0, &[100.0], 8.0, 0.0, 10.0);
        assert_eq!(value, 100.0);
        assert_eq!(guide, Some(100.0));
        // No target nearby: the grid snaps.
        let (value, guide) = snap_axis(48.0, &[], 8.0, 0.0, 10.0);
        assert_eq!(value, 50.0);
        assert_eq!(guide, Some(50.0));
        // Outside tolerance nothing changes.
        let (value, guide) = snap_axis(64.0, &[100.0], 8.0, 0.0, 100.0);
        assert_eq!(value, 64.0);
        assert_eq!(guide, None);
        // A zero grid step disables the grid.
        let (value, guide) = snap_axis(48.0, &[], 8.0, 0.0, 0.0);
        assert_eq!(value, 48.0);
        assert_eq!(guide, None);
    }

    #[test]
    fn caret_line_resolves_line_breaks_to_the_earlier_line() {
        let lines = vec![("ab".to_string(), 0usize), ("cd".to_string(), 3usize), ("".to_string(), 6usize)];
        assert_eq!(caret_line(&lines, 0), Some(0));
        assert_eq!(caret_line(&lines, 2), Some(0));
        // Offset 2 is the newline (end of line 0), 3 starts line 1.
        assert_eq!(caret_line(&lines, 2), Some(0));
        assert_eq!(caret_line(&lines, 3), Some(1));
        assert_eq!(caret_line(&lines, 4), Some(1));
        assert_eq!(caret_line(&lines, 5), Some(1));
        // Offset 6 starts the trailing empty line.
        assert_eq!(caret_line(&lines, 6), Some(2));
        assert_eq!(caret_line(&lines, 99), None);
    }

    #[test]
    fn visible_row_window_only_builds_the_viewport() {
        assert_eq!(visible_row_window(0, 0.0, 30.0, 40), (0, 0, 0.0, 0.0));
        let (start, end, top, bottom) = visible_row_window(500, 0.0, 30.0, 40);
        assert_eq!((start, end), (0, 40));
        assert_eq!(top, 0.0);
        assert_eq!(bottom, 460.0 * 30.0);
        // Scrolled by two rows.
        let (start, end, top, _) = visible_row_window(500, 75.0, 30.0, 40);
        assert_eq!((start, end), (2, 42));
        assert_eq!(top, 60.0);
        // Near the end the window clamps.
        let (start, end, _, bottom) = visible_row_window(500, 1e9, 30.0, 40);
        assert_eq!((start, end), (499, 500));
        assert_eq!(bottom, 0.0);
        // Fewer rows than the window.
        assert_eq!(visible_row_window(5, 0.0, 30.0, 40), (0, 5, 0.0, 0.0));
    }

    #[test]
    fn svg_export_stays_well_formed_for_early_continue_branches() {
        // Regression: vertical and empty text used to skip the clip group close.
        let mut document = Document::new(200.0, 100.0);
        let frame = document.add(Node::frame(0.0, 0.0, 200.0, 100.0));
        let mut vertical = Node::text(20.0, 20.0, "竖排AB");
        vertical.extra.insert("direction".into(), Value::String("vertical".into()));
        document.add_to(vertical, &frame).unwrap();
        document.add_to(Node::text(20.0, 60.0, ""), &frame).unwrap();
        let svg = document_to_svg(&document, &[]);
        assert_eq!(svg.matches("<g").count(), svg.matches("</g>").count(), "{svg}");
        let options = resvg::usvg::Options::default();
        assert!(resvg::usvg::Tree::from_str(&svg, &options).is_ok(), "invalid SVG:\n{svg}");
    }

    #[test]
    fn decoded_assets_are_cached_by_content() {
        let encode = |width: u32, color: [u8; 4]| {
            let mut cursor = std::io::Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(width, 1, image::Rgba(color)))
                .write_to(&mut cursor, image::ImageFormat::Png).unwrap();
            cursor.into_inner()
        };
        let asset = Asset { id: "cached".into(), mime: "image/png".into(), bytes: encode(2, [10, 20, 30, 255]) };
        let mut cache = DecodeCache::default();
        let first = cache.images(std::slice::from_ref(&asset));
        assert_eq!((cache.hits, cache.misses), (0, 1));
        let second = cache.images(std::slice::from_ref(&asset));
        assert_eq!((cache.hits, cache.misses), (1, 1));
        assert!(Arc::ptr_eq(first.get("cached").unwrap(), second.get("cached").unwrap()));
        // Natural pixel size is kept (no DPR scaling in the decoded bitmap).
        assert_eq!(first.get("cached").unwrap().size(0).width.0, 2);
        // Different content is a different entry: format/size/alpha changes
        // all change the payload bytes.
        let changed = Asset { bytes: encode(3, [10, 20, 30, 128]), ..asset.clone() };
        let third = cache.images(std::slice::from_ref(&changed));
        assert_eq!((cache.hits, cache.misses), (1, 2));
        assert!(!Arc::ptr_eq(first.get("cached").unwrap(), third.get("cached").unwrap()));
        // Corrupt payloads are skipped and not cached.
        let invalid = Asset { id: "bad".into(), mime: "image/png".into(), bytes: vec![1, 2, 3] };
        assert!(cache.images(std::slice::from_ref(&invalid)).is_empty());
        let truncated = Asset { id: "cut".into(), mime: "image/png".into(), bytes: asset.bytes[..8].to_vec() };
        assert!(cache.images(std::slice::from_ref(&truncated)).is_empty());
        assert_eq!((cache.hits, cache.misses), (1, 2));
    }

    #[test]
    fn decoding_a_large_asset_reuses_the_cache() {
        let mut cursor = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(1024, 1024, image::Rgba([90, 140, 60, 255])))
            .write_to(&mut cursor, image::ImageFormat::Png).unwrap();
        let asset = Asset { id: "large".into(), mime: "image/png".into(), bytes: cursor.into_inner() };
        let mut cache = DecodeCache::default();
        let start = std::time::Instant::now();
        let first = cache.images(std::slice::from_ref(&asset));
        let cold = start.elapsed();
        let start = std::time::Instant::now();
        let second = cache.images(std::slice::from_ref(&asset));
        let warm = start.elapsed();
        println!("1024x1024 decode: cold {cold:?}, cached {warm:?}");
        assert!(cold < std::time::Duration::from_secs(5), "{cold:?}");
        assert!(Arc::ptr_eq(first.get("large").unwrap(), second.get("large").unwrap()));
        assert_eq!(cache.hits, 1);
    }

    #[test]
    fn styled_images_apply_crop_and_opacity_and_cache_the_result() {
        let cache: RefCell<HashMap<String, Arc<RenderImage>>> = RefCell::new(HashMap::new());
        let pixels = image::RgbaImage::from_pixel(4, 2, image::Rgba([10, 20, 30, 255]));
        let source = Arc::new(RenderImage::new([Frame::new(pixels)]));
        let faded = styled_image(&cache, "asset", &source, None, 0.5).unwrap();
        let bytes = faded.as_bytes(0).unwrap();
        assert_eq!(bytes[3], 128);
        assert_eq!((faded.size(0).width.0, faded.size(0).height.0), (4, 2));
        // Same inputs hit the cache, different inputs miss it.
        let again = styled_image(&cache, "asset", &source, None, 0.5).unwrap();
        assert!(Arc::ptr_eq(&faded, &again));
        let cropped = styled_image(&cache, "asset", &source, Some((1.0, 0.0, 2.0, 2.0)), 1.0).unwrap();
        assert_eq!((cropped.size(0).width.0, cropped.size(0).height.0), (2, 2));
        assert!(!Arc::ptr_eq(&faded, &cropped));
        // Full opacity without a crop reuses the decoded image.
        let full = styled_image(&cache, "asset", &source, None, 1.0).unwrap();
        assert!(Arc::ptr_eq(&full, &source));
    }

    #[test]
    fn styled_images_scale_a_real_decoded_png_once() {
        let mut encoded = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(3, 2, image::Rgba([200, 100, 50, 255])))
            .write_to(&mut encoded, image::ImageFormat::Png).unwrap();
        let assets = [Asset { id: "a".into(), mime: "image/png".into(), bytes: encoded.into_inner() }];
        let images = decode_images(&assets);
        let source = images.get("a").unwrap();
        let cache: RefCell<HashMap<String, Arc<RenderImage>>> = RefCell::new(HashMap::new());
        let half = styled_image(&cache, "a", source, None, 0.5).unwrap();
        assert_eq!(half.as_bytes(0).unwrap()[3], 128);
        // The cached bitmap is reused, not rebuilt every frame.
        let same = styled_image(&cache, "a", source, None, 0.5).unwrap();
        assert!(Arc::ptr_eq(&half, &same));
        // A different opacity is a different entry, so undo repaints at once.
        let opaque = styled_image(&cache, "a", source, None, 1.0).unwrap();
        assert!(Arc::ptr_eq(&opaque, source));
    }

    #[test]
    fn inside_and_outside_strokes_export_exact_geometry() {
        let mut document = Document::new(200.0, 200.0);
        let mut inside = Node::rect(20.0, 20.0, 60.0, 60.0);
        inside.extra.insert("effects".into(), serde_json::json!({
            "stroke": { "enabled": true, "color": "#0000ff", "width": 4, "position": "inside" }
        }));
        document.add(inside);
        let mut outside = Node::rect(100.0, 20.0, 60.0, 60.0);
        outside.extra.insert("effects".into(), serde_json::json!({
            "stroke": { "enabled": true, "color": "#00ff00", "width": 4, "position": "outside" }
        }));
        document.add(outside);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("<clipPath id=\"self-"), "{svg}");
        assert!(svg.contains("<mask id=\"outside-"));
        // The doubled stroke is clipped, the main element carries no stroke.
        assert!(svg.contains("stroke-width=\"8\""));
        assert_eq!(svg.matches("stroke-width=\"8\"").count(), 2);
        assert_eq!(svg.matches("stroke-width=\"4\"").count(), 0);
    }

    #[test]
    fn outline_offsets_use_half_the_centered_width() {
        let offsets = outline_offsets(10.0);
        assert_eq!(offsets[0], (5.0, 0.0));
        assert_eq!(offsets[2], (0.0, 5.0));
        assert_eq!(offsets[4], (5.0, 5.0));
        assert_eq!(outline_offsets(0.0)[0], (0.0, 0.0));
    }

    #[test]
    fn vertical_caret_moves_keep_the_column_and_respect_boundaries() {
        let measure = |prefix: &str| prefix.chars().count() as f32 * 10.0;
        // caret after 'a' on the first line moves to the same column below
        let (index, x) = move_caret_line("ab\ncdef\n", 1, false, None, measure);
        assert_eq!((index, x), (4, 10.0));
        // the preferred column survives a short line and moves back up
        let (index, x) = move_caret_line("ab\nc\nxyzw", 1, false, Some(10.0), measure);
        assert_eq!((index, x), (4, 10.0));
        let (index, _) = move_caret_line("ab\nc\nxyzw", 4, true, Some(10.0), measure);
        assert_eq!(index, 1);
        // CJK and emoji stay on character boundaries
        // "中文" is six bytes: a caret after the first character keeps x=10,
        // which lands after 'a' on the next line (offset 1 from its start).
        let (index, _) = move_caret_line("中文\nabcd", 3, false, None, measure);
        assert_eq!(index, 8);
        assert!("中文\nabcd".is_char_boundary(index));
        let (index, _) = move_caret_line("🎨x\nabc", "🎨".len(), false, None, measure);
        assert_eq!(index, 7);
        // already on the first/last line: nothing changes
        assert_eq!(move_caret_line("ab\ncd", 0, true, None, measure).0, 0);
        assert_eq!(move_caret_line("ab\ncd", 5, false, None, measure).0, 5);
    }

    #[test]
    fn layer_search_is_case_insensitive_and_cjk_safe() {
        let mut named = Node::rect(0.0, 0.0, 10.0, 10.0);
        named.extra.insert("name".into(), Value::String("Hero 卡片".into()));
        assert!(layer_matches(&named, ""));
        assert!(layer_matches(&named, "hero"));
        assert!(layer_matches(&named, "卡片"));
        assert!(layer_matches(&named, "hero 卡"));
        assert!(!layer_matches(&named, "footer"));
        let unnamed = Node::rect(0.0, 0.0, 10.0, 10.0);
        assert!(layer_matches(&unnamed, "rect"));
        assert!(!layer_matches(&unnamed, "frame"));
        assert_eq!(layer_label(&unnamed), format!("rect · {}", &unnamed.id[..6.min(unnamed.id.len())]));
    }

    #[test]
    fn marked_parts_split_on_character_boundaries() {
        assert_eq!(marked_parts("hello", None), ("hello", "", ""));
        assert_eq!(marked_parts("hello", Some(&(1..3))), ("h", "el", "lo"));
        assert_eq!(marked_parts("中文", Some(&(0..3))), ("", "中", "文"));
        // Out-of-range or non-boundary ranges fall back to plain text.
        assert_eq!(marked_parts("中文", Some(&(1..3))), ("中文", "", ""));
        assert_eq!(marked_parts("abc", Some(&(2..9))), ("abc", "", ""));
        assert_eq!(marked_parts("abc", Some(&(3..1))), ("abc", "", ""));
    }

    #[test]
    fn field_editing_moves_and_edits_at_the_caret() {
        let mut text = String::from("abc");
        let (mut caret, mut anchor) = (3, 3);
        // move left twice, then type
        apply_edit_key(&mut text, &mut caret, &mut anchor, "left", false);
        apply_edit_key(&mut text, &mut caret, &mut anchor, "left", false);
        assert_eq!((caret, anchor), (1, 1));
        apply_edit_key(&mut text, &mut caret, &mut anchor, "X", false);
        assert_eq!(text, "aXbc");
        assert_eq!((caret, anchor), (2, 2));
        // delete forward and backspace
        apply_edit_key(&mut text, &mut caret, &mut anchor, "delete", false);
        assert_eq!(text, "aXc");
        apply_edit_key(&mut text, &mut caret, &mut anchor, "backspace", false);
        assert_eq!((text.as_str(), caret), ("ac", 1));
        // home/end
        apply_edit_key(&mut text, &mut caret, &mut anchor, "home", false);
        assert_eq!(caret, 0);
        apply_edit_key(&mut text, &mut caret, &mut anchor, "end", false);
        assert_eq!(caret, 2);
        // shift extends the selection; typing replaces it
        apply_edit_key(&mut text, &mut caret, &mut anchor, "left", true);
        assert_eq!((caret, anchor), (1, 2));
        apply_edit_key(&mut text, &mut caret, &mut anchor, "Z", false);
        assert_eq!((text.as_str(), caret, anchor), ("aZ", 2, 2));
        // CJK boundaries
        let mut text = String::from("中文");
        let (mut caret, mut anchor) = (0, 0);
        apply_edit_key(&mut text, &mut caret, &mut anchor, "right", false);
        assert_eq!(caret, 3);
        apply_edit_key(&mut text, &mut caret, &mut anchor, "backspace", false);
        assert_eq!((text.as_str(), caret), ("文", 0));
    }

    #[test]
    fn triangle_fast_path_matches_the_tessellator() {
        let (a, b, c) = (point(px(10.0), px(20.0)), point(px(42.0), px(20.0)), point(px(26.0), px(44.0)));
        let fast = triangle_path(a, b, c).expect("non-degenerate triangle");
        let mut builder = PathBuilder::fill();
        builder.move_to(a);
        builder.line_to(b);
        builder.line_to(c);
        builder.close();
        let tessellated = builder.build().expect("tessellates");
        // Path does not implement PartialEq and lyon may start the fan at any
        // vertex, so compare the vertices up to rotation plus the bounds.
        let vertices = |path: &gpui::Path<Pixels>| {
            let debug = format!("{path:?}");
            let list = debug.split("vertices: [").nth(1).unwrap().split("], color").next().unwrap().to_owned();
            let mut items: Vec<String> = list.split("PathVertex {").skip(1).map(|item| item.split(" }").next().unwrap().to_owned()).collect();
            let start = items.iter().position(|item| item.contains("x: 10px")).unwrap();
            items.rotate_left(start);
            (items, debug.split("bounds:").nth(1).unwrap().split("}, content_mask").next().unwrap().to_owned())
        };
        assert_eq!(vertices(&fast), vertices(&tessellated));
        assert!(triangle_path(a, b, point(px(24.0), px(20.0))).is_none());
    }

    #[test]
    fn shape_cache_reuses_entries_and_shape_keys_differ_by_style() {
        let cache = ShapeCache::default();
        let builds = std::cell::Cell::new(0);
        let shape = || {
            builds.set(builds.get() + 1);
            gpui::ShapedLine::default()
        };
        let first = cache.get_or_insert(7, shape);
        let second = cache.get_or_insert(7, shape);
        assert_eq!(builds.get(), 1, "second lookup must hit");
        assert_eq!(first.text, second.text);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 1));
        cache.get_or_insert(8, shape);
        assert_eq!(builds.get(), 2);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 2));
        let base = shape_key("abc", 20.0, "Inter", 400.0, false, 0);
        assert_eq!(base, shape_key("abc", 20.0, "Inter", 400.0, false, 0));
        assert_ne!(base, shape_key("abc", 20.0, "Inter", 700.0, false, 0));
        assert_ne!(base, shape_key("abc", 21.0, "Inter", 400.0, false, 0));
        assert_ne!(base, shape_key("abd", 20.0, "Inter", 400.0, false, 0));
        assert_ne!(base, shape_key("abc", 20.0, "Inter", 400.0, true, 0));
        assert_ne!(base, shape_key("abc", 20.0, "Inter", 400.0, false, 1));
    }

    #[test]
    fn plain_text_variant_tracks_color_and_decorations() {
        let white: Hsla = rgb(0xffffff).into();
        let red: Hsla = rgb(0xff0000).into();
        let base = plain_text_variant(white, false, false, 1.0);
        assert_eq!(base, plain_text_variant(white, false, false, 1.0));
        assert_ne!(base, plain_text_variant(red, false, false, 1.0));
        assert_ne!(base, plain_text_variant(white, true, false, 1.0));
        assert_ne!(base, plain_text_variant(white, false, true, 1.0));
        assert_ne!(base, plain_text_variant(white, false, false, 2.0));
    }

    #[test]
    fn clip_generation_tracks_revision_zoom_and_viewport() {
        let mut doc = Document::new(800.0, 600.0);
        let origin = Bounds::new(point(px(0.0), px(0.0)), size(px(100.0), px(100.0)));
        let first = clip_generation(&doc, origin, point(px(1.0), px(2.0)), 1.0);
        assert_eq!(first, clip_generation(&doc, origin, point(px(1.0), px(2.0)), 1.0));
        assert_ne!(first, clip_generation(&doc, origin, point(px(1.0), px(2.0)), 2.0));
        assert_ne!(first, clip_generation(&doc, origin, point(px(2.0), px(2.0)), 1.0));
        doc.add(Node::rect(0.0, 0.0, 1.0, 1.0));
        doc.touch();
        assert_ne!(first, clip_generation(&doc, origin, point(px(1.0), px(2.0)), 1.0));
    }

    #[test]
    fn zooming_keeps_the_document_point_under_the_cursor() {
        let origin = (10.0, 20.0);
        let position = (110.0, 120.0);
        let (zoom, pan) = (1.5, (30.0, -40.0));
        let before = ((position.0 - origin.0 - pan.0) / zoom, (position.1 - origin.1 - pan.1) / zoom);
        let (next_zoom, next_pan) = zoom_around(zoom, pan, position, origin, 1.25);
        assert!((next_zoom - 1.875).abs() < 0.001);
        let after = ((position.0 - origin.0 - next_pan.0) / next_zoom, (position.1 - origin.1 - next_pan.1) / next_zoom);
        assert!((before.0 - after.0).abs() < 0.001, "{before:?} vs {after:?}");
        assert!((before.1 - after.1).abs() < 0.001);
        // At the zoom limit the anchor still holds for the starting state.
        let (limit_zoom, limit_pan) = (16.0, pan);
        let before_limit = ((position.0 - origin.0 - limit_pan.0) / limit_zoom,
            (position.1 - origin.1 - limit_pan.1) / limit_zoom);
        let (clamped, clamped_pan) = zoom_around(limit_zoom, limit_pan, position, origin, 2.0);
        assert_eq!(clamped, 16.0);
        let after = ((position.0 - origin.0 - clamped_pan.0) / clamped,
            (position.1 - origin.1 - clamped_pan.1) / clamped);
        assert!((before_limit.0 - after.0).abs() < 0.001);
        assert!((before_limit.1 - after.1).abs() < 0.001);
    }

    #[test]
    fn autosave_runs_once_per_revision_after_the_delay() {
        let slow = std::time::Duration::from_secs(6);
        let fast = std::time::Duration::from_secs(1);
        assert!(should_autosave(None, 5, slow));
        // Unchanged revision never writes again.
        assert!(!should_autosave(Some(5), 5, slow));
        // A new revision waits for the delay.
        assert!(!should_autosave(Some(5), 6, fast));
        assert!(should_autosave(Some(5), 6, slow));
        // Any different revision triggers; revisions never repeat in practice.
        assert!(should_autosave(Some(6), 5, slow));
    }

    #[test]
    fn shortcut_table_filters_and_has_no_duplicate_keys() {
        assert_eq!(filter_shortcuts("").len(), SHORTCUTS.len());
        assert!(filter_shortcuts("保存").iter().any(|shortcut| shortcut.keys == "Cmd+S"));
        assert!(filter_shortcuts("undo").iter().any(|shortcut| shortcut.keys == "Cmd+Z"));
        assert!(filter_shortcuts("cmd+shift+e").iter().any(|shortcut| shortcut.keys == "Cmd+Shift+E"));
        assert!(filter_shortcuts("撤销").iter().any(|shortcut| shortcut.keys == "Cmd+Z"));
        assert!(filter_shortcuts("no such binding").is_empty());
        // Every documented key is listed once.
        let mut keys: Vec<&str> = SHORTCUTS.iter().map(|shortcut| shortcut.keys).collect();
        let count = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), count, "duplicate shortcut key in the table");
        assert!(SHORTCUTS.iter().all(|shortcut| {
            !shortcut.keys.is_empty() && !shortcut.label_en.is_empty() && !shortcut.label_zh.is_empty()
        }));
    }

    #[test]
    fn binding_table_resolves_every_documented_command() {
        let modifiers = |platform: bool, shift: bool, alt: bool| gpui::Modifiers {
            control: false, platform, shift, alt, ..gpui::Modifiers::default()
        };
        for binding in BINDINGS {
            let resolved = command_for(binding.key, &modifiers(binding.platform, binding.shift, binding.alt));
            assert_eq!(resolved, Some(binding.command), "{}", binding_display(binding));
        }
        // No two bindings resolve the same press.
        for (index, left) in BINDINGS.iter().enumerate() {
            for right in &BINDINGS[index + 1..] {
                assert!(!(left.key == right.key && left.platform == right.platform
                    && left.shift == right.shift && left.alt == right.alt));
            }
        }
        assert_eq!(command_for("s", &modifiers(false, false, false)), None);
        assert_eq!(command_for("e", &modifiers(true, true, false)), Some(Command::ExportPng));
        assert_eq!(command_for("d", &modifiers(true, false, true)), Some(Command::Detach));
        assert_eq!(command_for("g", &modifiers(true, true, false)), Some(Command::Ungroup));
        // Every binding is also listed in the documented panel table.
        for binding in BINDINGS {
            let display = binding_display(binding);
            assert!(SHORTCUTS.iter().any(|shortcut| shortcut.keys.eq_ignore_ascii_case(&display)), "{display}");
        }
    }

    #[test]
    fn text_case_applies_inside_inline_runs() {
        let mut document = Document::new(200.0, 100.0);
        let mut node = Node::text(10.0, 10.0, "hello world");
        node.extra.insert("textCase".into(), Value::String("upper".into()));
        node.extra.insert("textRuns".into(), serde_json::json!([
            { "start": 0, "end": 5, "fontWeight": "bold" },
            { "start": 6, "end": 11, "fill": "#ff0000" }
        ]));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains(">HELLO</text>"), "{svg}");
        assert!(svg.contains(">WORLD</text>"), "{svg}");
        assert!(!svg.contains("hello"), "{svg}");
    }

    #[test]
    fn inner_shadow_and_glow_export_as_filter_primitives() {
        let mut document = Document::new(100.0, 100.0);
        let mut node = Node::rect(10.0, 10.0, 80.0, 80.0);
        node.fill = Some("#ffffff".into());
        node.extra.insert("effects".into(), serde_json::json!({
            "innerShadow": { "enabled": true, "color": "#000000", "blur": 8, "offsetX": 3, "offsetY": 3, "opacity": 60 },
            "innerGlow": { "enabled": true, "color": "#ff0000", "blur": 6, "spread": 2, "opacity": 100 }
        }));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("feOffset dx=\"3\" dy=\"3\""), "{svg}");
        assert!(svg.contains("operator=\"out\""));
        assert!(svg.contains("feMorphology operator=\"dilate\" radius=\"2\""));
        assert!(svg.contains("flood-color=\"#ff0000\""));
        assert!(svg.contains("feMergeNode in=\"innerShadow\""));
        assert!(svg.contains("feMergeNode in=\"SourceGraphic\""));
        // The rendered pixels darken inside the shape.
        let png = document_to_png(&document, &[], 1.0).unwrap();
        let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
        let edge = decoded.get_pixel(13, 40).0;
        let center = decoded.get_pixel(50, 50).0;
        assert!(edge[0] < center[0] || edge[1] < center[1], "{edge:?} vs {center:?}");
    }

    #[test]
    fn gradient_overlay_and_satin_export() {
        let mut document = Document::new(100.0, 100.0);
        let mut node = Node::rect(10.0, 10.0, 60.0, 60.0);
        node.fill = Some("#ffffff".into());
        node.extra.insert("effects".into(), serde_json::json!({
            "gradientOverlay": { "enabled": true, "angle": 90, "opacity": 50, "stops": [
                { "color": "#ff0000", "location": 0 },
                { "color": "#0000ff", "location": 1 }
            ]},
            "satin": { "enabled": true, "color": "#000000", "blur": 8, "distance": 5, "angle": 120, "opacity": 75 }
        }));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("linearGradient id=\"go-"));
        assert!(svg.contains("stop-color=\"#ff0000\""));
        assert!(svg.contains("clipPath id=\"cover-"));
        assert!(svg.contains("fill=\"url(#go-"));
        assert!(svg.contains("satinA-off") && svg.contains("satinB-off"), "{svg}");
        // The two satin passes offset in opposite directions.
        let offsets: Vec<f64> = svg.split("dx=\"").skip(1)
            .filter_map(|part| part.split('"').next()?.parse().ok()).collect();
        assert!(offsets.iter().any(|value| *value < -1.0), "{offsets:?}");
        assert!(offsets.iter().any(|value| *value > 1.0), "{offsets:?}");
        let png = document_to_png(&document, &[], 1.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    }

    #[test]
    fn inner_effect_bands_follow_blur_and_offset() {
        let bounds = Bounds::new(point(px(10.0), px(20.0)), size(px(100.0), px(60.0)));
        let centered = inner_effect_bands(bounds, 0.0, 0.0, 8.0);
        assert_eq!(centered.len(), 4);
        assert!(centered.iter().all(|band| f32::from(band.bounds.size.height) == 8.0
            || f32::from(band.bounds.size.width) == 8.0));
        // An offset towards the bottom-right widens the top and left bands.
        let offset = inner_effect_bands(bounds, 5.0, 4.0, 8.0);
        let top = offset.iter().find(|band| band.angle == 180.0).unwrap();
        assert_eq!(f32::from(top.bounds.size.height), 12.0);
        let left = offset.iter().find(|band| band.angle == 90.0).unwrap();
        assert_eq!(f32::from(left.bounds.size.width), 13.0);
        let right = offset.iter().find(|band| band.angle == 270.0).unwrap();
        assert_eq!(f32::from(right.bounds.size.width), 3.0);
        // The bands sit on the matching edges.
        assert_eq!(top.bounds.origin, bounds.origin);
        let bottom = offset.iter().find(|band| band.angle == 0.0).unwrap();
        assert_eq!(f32::from(bottom.bounds.origin.y) + f32::from(bottom.bounds.size.height), 80.0);
        // Zero blur and offset produce nothing.
        assert!(inner_effect_bands(bounds, 0.0, 0.0, 0.0).is_empty());
    }

    #[test]
    fn layer_tree_rows_nest_collapse_filter_and_survive_cycles() {
        let mut document = Document::new(400.0, 300.0);
        let frame = document.add(Node::frame(0.0, 0.0, 100.0, 100.0));
        let first = document.add_to(Node::rect(0.0, 0.0, 10.0, 10.0), &frame).unwrap();
        let second = document.add_to(Node::rect(0.0, 0.0, 10.0, 10.0), &frame).unwrap();
        let loose = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == frame) {
            node.extra.insert("name".into(), Value::String("Group".into()));
        }
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == second) {
            node.extra.insert("name".into(), Value::String("Needle".into()));
        }
        let rows = layer_tree_rows(&document, &HashSet::new(), "");
        assert_eq!(rows.len(), 4);
        // Top-first: the last added root is first, children follow their frame.
        assert_eq!(rows[0].id, loose);
        assert_eq!(rows[1].id, frame);
        assert_eq!((rows[1].depth, rows[1].expanded, rows[1].has_children), (0, true, true));
        assert_eq!(rows[2].depth, 1);
        assert_eq!(rows[3].depth, 1);
        // Children are top-first too.
        assert_eq!(rows[2].id, second);

        // Collapsing hides the children.
        let collapsed = HashSet::from([frame.clone()]);
        let rows = layer_tree_rows(&document, &collapsed, "");
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1].id, frame);
        assert!(!rows[1].expanded);

        // Filtering keeps ancestors of a match and ignores collapsing.
        let rows = layer_tree_rows(&document, &collapsed, "needle");
        assert_eq!(rows.iter().map(|row| row.id.clone()).collect::<Vec<_>>(), vec![frame.clone(), second.clone()]);
        assert!(rows[0].expanded);

        // Missing parent becomes a root.
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == first) {
            node.parent_id = Some("missing".into());
        }
        let rows = layer_tree_rows(&document, &HashSet::new(), "");
        assert!(rows.iter().any(|row| row.id == first && row.depth == 0));

        // A cycle terminates and lists each node once.
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == frame) {
            node.parent_id = Some(second.clone());
        }
        let rows = layer_tree_rows(&document, &HashSet::new(), "");
        let ids: Vec<String> = rows.iter().map(|row| row.id.clone()).collect();
        let mut unique = ids.clone();
        unique.sort();
        unique.dedup();
        // Terminates and never lists a node twice; unreachable cycle members
        // are simply not shown.
        assert_eq!(ids.len(), unique.len());
    }

    #[test]
    fn tree_navigation_scrolls_and_clamps() {
        let rows: Vec<LayerRowData> = (0..5).map(|index| LayerRowData {
            id: format!("row-{index}"), depth: 0, has_children: false, expanded: false,
        }).collect();
        assert_eq!(next_layer_index(&rows, "row-2", 1), Some(3));
        assert_eq!(next_layer_index(&rows, "row-2", -1), Some(1));
        assert_eq!(next_layer_index(&rows, "row-4", 1), Some(4));
        assert_eq!(next_layer_index(&rows, "row-0", -1), Some(0));
        // Unknown selection starts at an end.
        assert_eq!(next_layer_index(&rows, "missing", 1), Some(0));
        assert_eq!(next_layer_index(&rows, "missing", -1), Some(4));
        assert_eq!(next_layer_index(&[], "x", 1), None);

        // Inside the window: unchanged.
        assert_eq!(scroll_to_reveal(2, 0.0, 30.0, 5), 0.0);
        // Above the window: scroll up to the row.
        assert_eq!(scroll_to_reveal(1, 120.0, 30.0, 5), 30.0);
        // Below the window: scroll so the row is the last visible.
        assert_eq!(scroll_to_reveal(10, 0.0, 30.0, 5), 30.0 * 6.0);
    }

    #[test]
    fn alignment_buttons_map_to_document_edges() {
        assert_eq!(align_edge("l"), Some("left"));
        assert_eq!(align_edge("m"), Some("middle"));
        assert_eq!(align_edge("z"), None);
        for (_, edge, _) in ALIGN_BUTTONS {
            assert!(crate::document::ALIGN_EDGES.contains(edge), "{edge}");
        }
    }

    #[test]
    fn every_alignment_has_a_label_and_shortcut() {
        for edge in crate::document::ALIGN_EDGES {
            assert_ne!(align_label_zh(edge), "对齐", "{edge}");
            assert!(align_shortcut(edge).starts_with("Alt+"), "{edge}");
            assert_eq!(align_edge(&align_shortcut(edge)[4..].to_lowercase()), Some(*edge));
        }
    }

    #[test]
    fn context_menu_entries_follow_the_selection() {
        let none = context_menu_items(0, false);
        assert!(none.iter().all(|(_, enabled)| !enabled));
        let single = context_menu_items(1, false);
        let enabled = |items: &[(MenuAction, bool)], action: MenuAction| {
            items.iter().find(|(item, _)| *item == action).unwrap().1
        };
        assert!(enabled(&single, MenuAction::BringToFront));
        assert!(!enabled(&single, MenuAction::Group));
        assert!(enabled(&single, MenuAction::Ungroup));
        assert!(!enabled(&single, MenuAction::Detach));
        let instance = context_menu_items(1, true);
        assert!(enabled(&instance, MenuAction::Detach));
        let many = context_menu_items(3, false);
        assert!(enabled(&many, MenuAction::Group));
        assert!(!enabled(&many, MenuAction::Ungroup));
        // Every action has a label pair.
        for action in [MenuAction::BringToFront, MenuAction::SendToBack, MenuAction::Group,
            MenuAction::Ungroup, MenuAction::CreateComponent, MenuAction::Detach,
            MenuAction::Duplicate, MenuAction::Delete]
        {
            let (english, chinese) = menu_labels(action);
            assert!(!english.is_empty() && !chinese.is_empty());
        }
    }

    #[test]
    fn menu_navigation_skips_disabled_entries_and_wraps() {
        let items = context_menu_items(1, false);
        // Down from Create component (the last enabled) wraps to the first.
        let last_enabled = menu_edge_index(&items, true).unwrap();
        assert_eq!(menu_next_index(&items, Some(last_enabled), 1), Some(0));
        // Up from the first wraps back.
        assert_eq!(menu_next_index(&items, Some(0), -1), Some(last_enabled));
        // Disabled entries are never returned.
        for index in 0..items.len() {
            if let Some(next) = menu_next_index(&items, Some(index), 1) {
                assert!(items[next].1);
            }
        }
        // No current index starts at the corresponding end.
        assert_eq!(menu_next_index(&items, None, 1), Some(0));
        assert_eq!(menu_next_index(&items, None, -1), Some(last_enabled));
        // Home/End.
        assert_eq!(menu_edge_index(&items, false), Some(0));
        assert_eq!(menu_edge_index(&items, true), Some(last_enabled));
        // An empty selection has no enabled entry at all.
        let empty = context_menu_items(0, false);
        assert_eq!(menu_next_index(&empty, None, 1), None);
        assert_eq!(menu_edge_index(&empty, false), None);
    }

    #[test]
    fn rename_outcomes_distinguish_empty_duplicate_and_changed() {
        let mut document = Document::new(200.0, 100.0);
        let a = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        let b = document.add(Node::rect(0.0, 0.0, 10.0, 10.0));
        document.set_name(&a, "Card").unwrap();
        document.set_name(&b, "Badge").unwrap();
        let nodes = &document.nodes;
        assert_eq!(rename_outcome(nodes, &a, "   "), NameOutcome::Unchanged);
        assert_eq!(rename_outcome(nodes, &a, "Card"), NameOutcome::Unchanged);
        assert_eq!(rename_outcome(nodes, &a, "Badge"), NameOutcome::Duplicate);
        assert_eq!(rename_outcome(nodes, &a, "Hero"), NameOutcome::Renamed);
        assert_eq!(rename_outcome(nodes, "missing", "Hero"), NameOutcome::Renamed);
    }

    #[test]
    fn row_states_and_drop_intents_have_a_stable_priority() {
        use DropPosition::*;
        assert_eq!(row_state(false, false, None, false, false), RowState::Default);
        assert_eq!(row_state(false, true, None, false, false), RowState::Hover);
        assert_eq!(row_state(true, true, None, false, false), RowState::Selected);
        // Keyboard focus wins over hover but never over a drop intent.
        assert_eq!(row_state(true, true, None, false, true), RowState::Focused);
        assert_eq!(row_state(false, true, None, false, true), RowState::Hover);
        assert_eq!(row_state(true, true, Some(Into), false, true), RowState::DropInto);
        assert_eq!(row_state(true, true, Some(Before), false, false), RowState::DropBefore);
        assert_eq!(row_state(true, true, Some(After), true, true), RowState::Renaming);
        // Dragging over a row never changes selection by itself: the state is
        // derived from the intent, not from mutating the selection.
        assert_ne!(row_state(false, true, Some(Into), false, false), RowState::Selected);

        assert_eq!(drop_position(0.1, true), Before);
        assert_eq!(drop_position(0.5, true), Into);
        assert_eq!(drop_position(0.9, true), After);
        // A leaf target cannot contain, so the middle is an "after" insert.
        assert_eq!(drop_position(0.5, false), After);
        assert_eq!(drop_position(-1.0, true), Before);
        assert_eq!(drop_position(2.0, true), After);
    }

    #[test]
    fn auto_scroll_speeds_follow_the_edges() {
        assert_eq!(auto_scroll_speed(0.5, false, false), None);
        let (down, speed) = auto_scroll_speed(0.1, true, false).unwrap();
        assert!(!down);
        assert!(speed > 0.8);
        let (down, speed) = auto_scroll_speed(0.2, true, false).unwrap();
        assert!(!down && speed < 0.9);
        let (down, speed) = auto_scroll_speed(0.9, false, true).unwrap();
        assert!(down && speed > 0.8);
        // The middle of an edge row does not scroll.
        assert_eq!(auto_scroll_speed(0.6, true, false), None);
        assert_eq!(auto_scroll_speed(0.4, false, true), None);
    }

    #[test]
    fn palette_entries_map_to_their_commands() {
        let find = |keys: &str| SHORTCUTS.iter().find(|shortcut| shortcut.keys == keys).unwrap();
        assert_eq!(shortcut_command(find("Cmd+S")), Some(Command::Save));
        assert_eq!(shortcut_command(find("Cmd+Shift+E")), Some(Command::ExportPng));
        assert_eq!(shortcut_command(find("Cmd+G")), Some(Command::Group));
        assert_eq!(shortcut_command(find("Cmd+F")), Some(Command::Search));
        assert_eq!(shortcut_command(find("R")), Some(Command::AddRect));
        assert_eq!(shortcut_command(find("Space")), Some(Command::TogglePlayback));
        // Documented but not table-driven (contextual or punctuation).
        assert_eq!(shortcut_command(find("Cmd+]")), None);
        assert_eq!(shortcut_command(find("?")), None);
    }

    #[test]
    fn palette_groups_filter_and_keep_index_order() {
        // Headers appear once per non-empty group, in the documented order.
        let entries = palette_entries("");
        let headers: Vec<&str> = entries.iter().filter_map(|entry| match entry {
            PaletteEntry::Header(group) => Some(*group),
            _ => None,
        }).collect();
        assert_eq!(headers, SHORTCUT_GROUPS.to_vec());
        // The flat shortcut list is exactly the shortcut order in the entries.
        let from_entries: Vec<&str> = entries.iter().filter_map(|entry| match entry {
            PaletteEntry::Shortcut(shortcut) => Some(shortcut.keys),
            _ => None,
        }).collect();
        let flat: Vec<&str> = palette_shortcuts("").iter().map(|shortcut| shortcut.keys).collect();
        assert_eq!(from_entries, flat);
        // Chinese label, English label and key string all filter.
        assert!(palette_shortcuts("保存").iter().any(|shortcut| shortcut.keys == "Cmd+S"));
        assert!(palette_shortcuts("save").iter().any(|shortcut| shortcut.keys == "Cmd+S"));
        assert!(palette_shortcuts("cmd+shift+z").iter().any(|shortcut| shortcut.keys == "Cmd+Shift+Z"));
        // A query only keeps its groups.
        let entries = palette_entries("撤销");
        assert!(entries.iter().all(|entry| match entry {
            PaletteEntry::Header(group) => *group == "Edit",
            _ => true,
        }));
        // No results is empty, not a stray header.
        assert!(palette_entries("no such command").is_empty());
        assert!(palette_shortcuts("no such command").is_empty());
    }

    #[test]
    fn ellipse_cache_preserves_geometry_across_screen_changes() {
        let mut cache = EllipseCache::default();
        let bounds = |x, w| Bounds::new(point(px(x), px(3.25)), size(px(w), px(22.0)));
        for (x, w, angle) in [(0.0, 36.0, 0.0), (0.125, 36.0, 0.0),
                              (0.125, 36.5, 0.0), (0.125, 36.5, 45.0)] {
            let b = bounds(x, w);
            // GPUI keeps vertices private. Debug includes bounds and vertices.
            let fresh = ellipse_paths(b, angle, None).0.unwrap();
            for _ in 0..2 {
                let cached = cache.fill(b, angle, None).unwrap();
                assert_eq!(format!("{fresh:?}"), format!("{cached:?}"));
            }
        }
        assert_eq!(cache.paths.len(), 4);
        assert!(ellipse_paths(bounds(0.0, 36.0), 30.0, Some(2.0)).1.is_some());
        cache.fill(bounds(0.0, 800.0), 0.0, None).unwrap();
        assert_eq!(cache.paths.len(), 4);
        for i in 0..600 {
            cache.fill(bounds(i as f32, 40.0), 0.0, None).unwrap();
            assert!(cache.paths.len() <= 512);
        }
    }

    #[test]
    fn direct_and_layer_culling_agree_after_camera_and_effect_changes() {
        let mut doc = Document::new(800.0, 600.0);
        let frame = doc.add(Node::frame(300.0, 0.0, 80.0, 80.0));
        doc.add_to(Node::text(5.0, 5.0, "clipped"), &frame).unwrap();
        let mut shadow = Node::rect(110.0, 5.0, 20.0, 20.0);
        shadow.extra.insert("shadow".into(), serde_json::json!({"enabled": true, "offsetX": -15}));
        doc.add(shadow);
        let mut masked = Node::rect(500.0, 0.0, 12.0, 12.0);
        masked.extra.insert("clipTo".into(), Value::String(frame));
        doc.add(masked);
        let viewport = |x| Bounds::new(point(px(x), px(0.0)), size(px(100.0), px(100.0)));
        for (x, expected) in [(0.0, [true, true, false, false]), (300.0, [false, true, true, false])] {
            let flags = cull_flags(&doc, viewport(x), node_paint_margin);
            assert_eq!(flags, expected);
            let ids = culled_ids(&doc, &flags);
            for (node, skip) in doc.nodes.iter().zip(expected) {
                assert_eq!(ids.contains(&node.id), skip);
            }
        }
        doc.nodes[2].extra.remove("shadow");
        doc.nodes[0].extra.insert("clipContent".into(), Value::Bool(false));
        assert_eq!(cull_flags(&doc, viewport(0.0), node_paint_margin), [true, false, true, false]);
    }

    #[test]
    fn ellipse_admission_needs_in_frame_reuse_while_moving() {
        let mut cache = EllipseCache::default();
        let mut cost = FrameCosts::default();
        let origin = point(px(10.0), px(12.0));
        let b = Bounds::new(origin, size(px(24.0), px(18.0)));
        for _ in 0..2 {
            cache.begin_frame(origin, 1.0, Some(&mut cost));
            cache.fill(b, 0.0, Some(&mut cost)).unwrap();
        }
        assert_eq!(cost.hits, 1);
        cache.begin_frame(origin, 1.5, Some(&mut cost));
        assert!(cache.bypass);
        let fresh = ellipse_paths(b, 0.0, None).0.unwrap();
        let bypassed = cache.fill(b, 0.0, Some(&mut cost)).unwrap();
        assert_eq!(format!("{bypassed:?}"), format!("{fresh:?}"));
        assert!(cache.paths.is_empty());
        cache.begin_frame(origin, 1.5, Some(&mut cost));
        for _ in 0..2 { cache.fill(b, 0.0, Some(&mut cost)).unwrap(); }
        assert_eq!(cost.hits, 2);
        cache.begin_frame(point(px(11.0), px(12.0)), 1.5, Some(&mut cost));
        assert!(!cache.bypass);
        assert_eq!(cost.clears, 2);
    }

    #[test]
    fn inherited_clip_tracks_siblings_reorder_edits_and_undo() {
        let mut doc = Document::new(800.0, 600.0);
        let outer = doc.add(Node::frame(10.0, 10.0, 100.0, 100.0));
        let inner = doc.add_to(Node::frame(20.0, 20.0, 120.0, 120.0), &outer).unwrap();
        let a = doc.add_to(Node::text(25.0, 25.0, "A"), &inner).unwrap();
        let b = doc.add_to(Node::rect(30.0, 30.0, 12.0, 12.0), &inner).unwrap();
        let cache = ClipCache::default();
        let mut history = History::new(doc);
        let clip = |history: &History, id: &str, scale: f32| {
            let doc = history.document();
            let node = doc.nodes.iter().find(|n| n.id == id).unwrap();
            inherited_clip(node, doc,
                clip_generation(doc, Bounds::default(), Point::default(), scale), &cache, |frame| {
                Bounds::new(point(px(frame.x * scale), px(frame.y * scale)),
                    size(px(frame.width * scale), px(frame.height * scale)))
            })
        };
        assert!(clip(&history, &outer, 1.0).is_none());
        let initial = clip(&history, &a, 1.0).unwrap();
        assert_eq!(initial.size.width, px(90.0));
        assert_eq!(clip(&history, &b, 1.0), Some(initial));
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 1));
        assert_eq!(clip(&history, &inner, 1.0).unwrap().size.width, px(100.0));
        history.commit(|d| { assert!(d.reorder(&a, true)?); Ok(()) }).unwrap();
        assert_eq!(clip(&history, &b, 1.0), Some(initial));
        history.commit(|d| {
            d.nodes.iter_mut().find(|n| n.id == inner).unwrap().width = 42.0;
            d.nodes.iter_mut().find(|n| n.id == a).unwrap().parent_id = Some(outer.clone());
            Ok(())
        }).unwrap();
        assert_eq!(clip(&history, &a, 1.0).unwrap().size.width, px(100.0));
        assert_eq!(clip(&history, &b, 1.0).unwrap().size.width, px(42.0));
        assert_eq!(clip(&history, &b, 2.0).unwrap().size.width, px(84.0));
        assert!(history.undo());
        assert_eq!(clip(&history, &b, 1.0), Some(initial));
        assert_eq!(clip(&history, &a, 1.0), Some(initial));
        assert!(history.undo());
        assert_eq!(clip(&history, &a, 1.0), Some(initial));
        assert!(history.redo() && history.redo());
        assert_eq!(clip(&history, &b, 1.0).unwrap().size.width, px(42.0));
    }

    #[test]
    fn clip_cache_reuses_entries_until_the_generation_changes() {
        let cache = ClipCache::default();
        let builds = std::cell::Cell::new(0);
        let build = || { builds.set(builds.get() + 1); None };
        cache.get(1, 10, build);
        cache.get(1, 10, build);
        assert_eq!(builds.get(), 1);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 1));
        // Another node misses.
        cache.get(2, 10, build);
        assert_eq!(builds.get(), 2);
        // A new generation (content or viewport change) invalidates all.
        cache.get(1, 11, build);
        assert_eq!(builds.get(), 3);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 3));
        // Entries of the old generation are dropped, not reused.
        assert_eq!(cache.entries.borrow().len(), 1);
    }

    #[test]
    fn line_cache_hits_caps_and_evicts() {
        let cache = LineCache::default();
        let builds = std::cell::Cell::new(0);
        let builds_ref = &builds;
        let build = |text: &str| {
            let text = text.to_owned();
            move || { builds_ref.set(builds_ref.get() + 1); vec![(text, 0)] }
        };
        assert_eq!(cache.get_or_insert(1, build("a"))[0].0, "a");
        assert_eq!(cache.get_or_insert(1, build("b"))[0].0, "a");
        assert_eq!(builds.get(), 1);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 1));
        cache.get_or_insert(2, build("c"));
        assert_eq!(builds.get(), 2);
        // The oldest entry is evicted once the cap is reached.
        for key in 3..(LINE_CACHE_LIMIT as u64 + 2) {
            cache.get_or_insert(key, build("d"));
        }
        assert_eq!(cache.entries.borrow().len(), LINE_CACHE_LIMIT);
        cache.get_or_insert(1, build("e"));
        assert_eq!(cache.entries.borrow().get(&1).unwrap()[0].0, "e");
    }

    #[test]
    fn tree_rows_cache_reuses_one_entry_until_the_key_changes() {
        let cache = TreeRowsCache::default();
        let builds = std::cell::Cell::new(0);
        let build = || { builds.set(builds.get() + 1); Vec::new() };
        let first = cache.get(1, build);
        let second = cache.get(1, build);
        assert_eq!(builds.get(), 1);
        assert!(std::rc::Rc::ptr_eq(&first, &second));
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 1));
        cache.get(2, build);
        assert_eq!(builds.get(), 2);
        assert_eq!((cache.hits.get(), cache.misses.get()), (1, 2));
    }

    #[test]
    fn segment_descriptors_split_at_runs_and_selection() {
        let mut node = Node::text(0.0, 0.0, "hello");
        node.extra.insert("fontSize".into(), Value::from(20.0));
        let runs = vec![crate::document::TextRun {
            start: 0, end: 2,
            style: serde_json::json!({ "fill": "#ff0000" }).as_object().unwrap().clone(),
        }];
        let plain = segment_descriptors(&node, &runs, "hello", 0, 5, (0, 0));
        assert_eq!(plain.len(), 2);
        assert_eq!(plain[0].text, "he");
        assert_eq!(plain[0].color, color("#ff0000"));
        assert_eq!(plain[1].text, "llo");
        assert!(!plain[0].selected);

        let selected = segment_descriptors(&node, &runs, "hello", 0, 5, (1, 3));
        let texts: Vec<&str> = selected.iter().map(|segment| segment.text.as_str()).collect();
        assert_eq!(texts, vec!["h", "e", "l", "lo"]);
        assert!(selected[1].selected && selected[2].selected);
        assert!(!selected[0].selected);

        // CJK keeps its byte boundaries and emoji segments get the emoji family.
        let cjk = segment_descriptors(&node, &[], "中文🎨", 0, "中文🎨".len(), (0, 0));
        assert_eq!(cjk.len(), 1);
        assert!(cjk[0].family.starts_with("Apple Color Emoji"));
        assert_eq!(cjk[0].size, 20.0);
    }

    #[test]
    fn raster_keys_track_content_density_page_and_zoom() {
        let document = Document::new(100.0, 50.0);
        let assets = vec![Asset { id: "a".into(), mime: "image/png".into(), bytes: vec![1, 2, 3] }];
        let fingerprint = asset_fingerprint(&assets);
        let base = RasterKey::new(&document, fingerprint, 2.0, 1.0);
        assert_eq!(base, RasterKey::new(&document, fingerprint, 2.0, 1.0));
        // A document edit (any revision change) invalidates.
        let mut edited = document.clone();
        edited.touch();
        assert_ne!(base, RasterKey::new(&edited, fingerprint, 2.0, 1.0));
        // Asset payload changes are outside the document but invalidate.
        let changed = vec![Asset { id: "a".into(), mime: "image/png".into(), bytes: vec![1, 2, 3, 4] }];
        assert_ne!(base, RasterKey::new(&document, asset_fingerprint(&changed), 2.0, 1.0));
        // Display density and zoom are part of the identity.
        assert_ne!(base, RasterKey::new(&document, fingerprint, 1.0, 1.0));
        assert_ne!(base, RasterKey::new(&document, fingerprint, 2.0, 2.0));
        // A zoom-only change is still the same view, so it can reuse the bitmap.
        assert!(base.same_view(&RasterKey::new(&document, fingerprint, 2.0, 2.0)));
        assert!(!base.same_view(&RasterKey::new(&edited, fingerprint, 2.0, 1.0)));
    }

    #[test]
    fn a_page_switch_is_a_content_change_not_a_camera_change() {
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
        let fingerprint = asset_fingerprint(&[]);
        let one = RasterKey::new(&document, fingerprint, 2.0, 1.0);
        assert!(document.activate_page("page-2"));
        let two = RasterKey::new(&document, fingerprint, 2.0, 1.0);
        assert_ne!(one, two);
        assert!(!one.same_view(&two), "the previous page must not be painted");
    }

    #[test]
    fn tiles_compose_to_the_full_page_render_without_seams_or_double_blends() {
        let mut document = Document::new(1000.0, 700.0);
        document.background_color = "#ffffff".into();
        // Content deliberately crosses the 512 px tile boundaries.
        let frame = document.add(Node::frame(450.0, 100.0, 200.0, 200.0));
        let mut clipped = Node::rect(480.0, 130.0, 300.0, 300.0);
        clipped.fill = Some("#00ff00".into());
        clipped.extra.insert("clipTo".into(), Value::String(frame));
        document.add(clipped);
        let mut blended = Node::rect(400.0, 400.0, 300.0, 200.0);
        blended.fill = Some("#ff0000".into());
        blended.extra.insert("opacity".into(), serde_json::json!(0.5));
        blended.extra.insert("blendMode".into(), Value::String("multiply".into()));
        document.add(blended);
        let mut masked = Node::rect(100.0, 450.0, 200.0, 150.0);
        masked.fill = Some("#0000ff".into());
        masked.extra.insert("maskId".into(), Value::String("mask-asset".into()));
        masked.extra.insert("maskBox".into(), serde_json::json!({"dx": 20, "dy": 20, "width": 60, "height": 40}));
        document.add(masked);
        document.add(Node::text(520.0, 520.0, "Seam"));
        let assets = [Asset { id: "mask-asset".into(), mime: "image/png".into(), bytes: mask_png() }];
        let tree = parse_scene(&document, &assets);
        let full = rasterize(&tree, 1.0, 1000, 700);
        let mut mismatches = 0;
        let mut max_diff = 0u8;
        for (column, row) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
            let mut tile = resvg::tiny_skia::Pixmap::new(512, 512).unwrap();
            let transform = resvg::tiny_skia::Transform::from_scale(1.0, 1.0)
                .post_translate(-(column as f32 * 512.0), -(row as f32 * 512.0));
            resvg::render(&tree, transform, &mut tile.as_mut());
            let (ox, oy) = (column * 512, row * 512);
            let w = (1000 - ox).min(512);
            let h = (700 - oy).min(512);
            // Skip a 2 px border: the rasterizer antialiases tile edges.
            for y in 2..h - 2 {
                for x in 2..w - 2 {
                    let a = full.pixel(x + ox, y + oy).unwrap();
                    let b = tile.pixel(x, y).unwrap();
                    for diff in [a.red().abs_diff(b.red()), a.green().abs_diff(b.green()),
                        a.blue().abs_diff(b.blue()), a.alpha().abs_diff(b.alpha())] {
                        max_diff = max_diff.max(diff);
                        if diff > 0 { mismatches += 1; break; }
                    }
                }
            }
        }
        assert_eq!(mismatches, 0, "max channel difference {max_diff}");
    }

    fn parse_scene(document: &Document, assets: &[Asset]) -> resvg::usvg::Tree {
        let measurer = crate::text_measure::TextMeasurer::new();
        let svg = document_to_svg_with_text(document, assets, Some(&measurer), true);
        let mut options = resvg::usvg::Options::default();
        *options.fontdb_mut() = measurer.database().clone();
        resvg::usvg::Tree::from_str(&svg, &options).unwrap()
    }

    fn rasterize(tree: &resvg::usvg::Tree, scale: f32, width: u32, height: u32) -> resvg::tiny_skia::Pixmap {
        let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height).unwrap();
        resvg::render(tree, resvg::tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
        pixmap
    }

    fn mask_png() -> Vec<u8> {
        let mut mask = image::RgbaImage::new(2, 2);
        mask.put_pixel(0, 0, image::Rgba([0, 0, 0, 0]));
        mask.put_pixel(1, 0, image::Rgba([255, 0, 0, 128]));
        mask.put_pixel(0, 1, image::Rgba([0, 0, 0, 0]));
        mask.put_pixel(1, 1, image::Rgba([255, 255, 255, 255]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(mask)
            .write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        bytes.into_inner()
    }

    #[test]
    fn the_scene_cache_survives_camera_changes_and_invalidates_on_content() {
        let mut document = Document::new(120.0, 90.0);
        document.background_color = "#ffffff".into();
        let frame = document.add(Node::frame(10.0, 10.0, 80.0, 60.0));
        let mut clipped = Node::rect(0.0, 0.0, 60.0, 40.0);
        clipped.extra.insert("clipTo".into(), Value::String(frame));
        document.add(clipped);
        let mut blended = Node::rect(20.0, 20.0, 70.0, 50.0);
        blended.fill = Some("#ff0000".into());
        blended.extra.insert("opacity".into(), serde_json::json!(0.5));
        blended.extra.insert("blendMode".into(), Value::String("multiply".into()));
        document.add(blended);
        let mut masked = Node::rect(5.0, 5.0, 40.0, 30.0);
        masked.extra.insert("maskId".into(), Value::String("mask-asset".into()));
        masked.extra.insert("maskBox".into(), serde_json::json!({"dx": 2, "dy": 2, "width": 10, "height": 8}));
        document.add(masked);
        document.add(Node::text(15.0, 70.0, "Hi"));
        let assets = [Asset { id: "mask-asset".into(), mime: "image/png".into(), bytes: mask_png() }];
        let key = RasterKey::new(&document, asset_fingerprint(&assets), 2.0, 1.0);
        let scene = RasterScene { key: key.clone(), tree: std::sync::Arc::new(parse_scene(&document, &assets)) };
        // Zoom and display density are camera, not content: the parsed scene survives.
        for camera in [RasterKey { zoom: 3.0f32.to_bits(), ..key.clone() },
            RasterKey { dpr: 1.5f32.to_bits(), ..key.clone() }] {
            let reused = cached_scene_tree(Some(&scene), &camera).expect("camera-only change reuses the scene");
            assert!(std::sync::Arc::ptr_eq(&reused, &scene.tree));
        }
        // Reusing the scene paints exactly what an independent parse paints.
        let independent = parse_scene(&document, &assets);
        let reused = rasterize(&scene.tree, 2.0, 240, 180);
        let fresh = rasterize(&independent, 2.0, 240, 180);
        assert_eq!(reused.data(), fresh.data());
        // An edit, an asset swap or a page switch must rebuild.
        for stale in [RasterKey { revision: key.revision + 1, ..key.clone() },
            RasterKey { assets: key.assets ^ 1, ..key.clone() },
            RasterKey { page: Some("page-2".into()), ..key.clone() }] {
            assert!(cached_scene_tree(Some(&scene), &stale).is_none());
        }
    }

    #[test]
    fn font_edits_undo_and_document_replacement_invalidate_the_parsed_scene() {
        let mut document = Document::new(100.0, 80.0);
        let id = document.add(Node::text(10.0, 30.0, "Aa"));
        document.nodes.iter_mut().find(|node| node.id == id).unwrap()
            .extra.insert("fontSize".into(), serde_json::json!(16));
        let assets: [Asset; 0] = [];
        let mut history = History::new(document);
        let key_of = |history: &History| {
            RasterKey::new(history.document(), asset_fingerprint(&assets), 2.0, 1.0)
        };
        let base = key_of(&history);
        let scene = RasterScene {
            key: base.clone(),
            tree: std::sync::Arc::new(parse_scene(history.document(), &assets)),
        };
        // A font change is an ordinary document edit: the parsed scene is stale.
        history.commit(|document| {
            document.nodes.iter_mut().find(|node| node.id == id).unwrap()
                .extra.insert("fontSize".into(), serde_json::json!(40));
            Ok(())
        }).unwrap();
        let bigger = key_of(&history);
        assert_ne!(base, bigger, "a font edit changes the document identity");
        assert!(cached_scene_tree(Some(&scene), &bigger).is_none());
        // Undo restores the content but never an old revision.
        assert!(history.undo());
        let undone = key_of(&history);
        assert_ne!(bigger, undone, "undo must not reuse the undone revision");
        assert!(cached_scene_tree(Some(&scene), &undone).is_none());
        // Replacing the document through `document_mut` bumps the revision, but
        // the assignment overwrites it with the replacement's own revision, so
        // the identity only moves once the caller touches it again. Restore
        // paths rely on this: their snapshot is exactly the content that
        // revision denotes.
        let replacement = history.document().clone();
        assert_eq!(replacement.revision(), undone.revision);
        *history.document_mut() = replacement;
        assert_eq!(key_of(&history), undone, "the assignment restores the snapshot's identity");
        history.document_mut().touch();
        let replaced = key_of(&history);
        assert_ne!(undone, replaced, "a touched replacement invalidates");
        assert!(cached_scene_tree(Some(&scene), &replaced).is_none());
    }

    fn raster_key(revision: u64, assets: u64, zoom: f32, page: &str) -> RasterKey {
        RasterKey { revision, assets, dpr: 2.0f32.to_bits(), page: Some(page.into()), zoom: zoom.to_bits() }
    }

    #[test]
    fn raster_key_distinguishes_same_length_asset_payloads() {
        let document = Document::new(10.0, 10.0);
        let one = vec![Asset { id: "a".into(), mime: "image/png".into(), bytes: vec![1, 2, 3] }];
        let two = vec![Asset { id: "a".into(), mime: "image/png".into(), bytes: vec![1, 2, 4] }];
        let (one, two) = (asset_fingerprint(&one), asset_fingerprint(&two));
        assert_ne!(one, two);
        assert_ne!(RasterKey::new(&document, one, 2.0, 1.0), RasterKey::new(&document, two, 2.0, 1.0));
        assert!(!RasterKey::new(&document, one, 2.0, 1.0).same_view(&RasterKey::new(&document, two, 2.0, 1.0)));
    }

    #[test]
    fn failed_tile_key_is_not_retried_until_it_changes() {
        let a = raster_key(1, 1, 1.0, "p");
        let b = raster_key(1, 1, 2.0, "p");
        let mut pending = RasterPending::default();
        assert!(pending.begin(&a));
        assert!(!pending.begin(&a));
        pending.finish(&a, 1, 1, TileOutcome::Failed);
        assert!(!pending.begin(&a), "a failed key retries forever");
        assert!(pending.begin(&b), "a new key is a new attempt");
        assert!(pending.begin(&a), "A-B-A after another key retries A");
    }

    #[test]
    fn stale_task_cannot_clear_newer_pending_after_a_b_a() {
        let a = raster_key(1, 1, 1.0, "p");
        let b = raster_key(1, 1, 2.0, "p");
        let mut pending = RasterPending::default();
        assert!(pending.begin(&a));
        assert!(pending.begin(&b));
        assert!(pending.begin(&a));
        pending.finish(&a, 1, 3, TileOutcome::Failed);
        assert!(!pending.begin(&a), "the stale A task cleared the newer A reservation");
    }

    #[test]
    fn empty_tile_set_falls_back_to_the_direct_painter() {
        assert_eq!(tile_coverage(false, 0, 4), TileCoverage::None);
        assert_eq!(tile_coverage(true, 0, 4), TileCoverage::Partial);
        assert_eq!(tile_coverage(true, 4, 4), TileCoverage::Full);
        // Nothing is missing, so an unchanged camera must not reschedule.
        assert_eq!(tile_coverage(true, 0, 0), TileCoverage::Full);
    }

    #[test]
    fn partial_tiles_at_the_exact_camera_yield_to_the_direct_painter() {
        // A hole at the exact camera would show as a blank region.
        assert_eq!(tile_frame(TileCoverage::Partial, true), (false, false));
        // While zooming, partial stretched tiles are better than nothing.
        assert_eq!(tile_frame(TileCoverage::Partial, false), (true, false));
        assert_eq!(tile_frame(TileCoverage::Full, true), (true, true));
        assert_eq!(tile_frame(TileCoverage::None, false), (false, false));
    }

    #[test]
    fn visible_tiles_cover_the_viewport_and_clamp_to_the_page() {
        // 1000x800 page, 512px tiles at scale 1: the viewport spans 2x2 tiles.
        let tiles = visible_tiles(1000.0, 800.0, (100.0, 100.0, 900.0, 600.0), 1.0);
        assert!(tiles.contains(&(0, 0)));
        assert!(tiles.contains(&(1, 1)));
        assert!(!tiles.contains(&(2, 0)));
        // Deep zoom: more tiles, never outside the page.
        let deep = visible_tiles(1000.0, 800.0, (0.0, 0.0, 400.0, 400.0), 8.0);
        assert!(deep.len() > tiles.len());
        assert!(deep.iter().all(|(col, row)| *col <= 15 && *row <= 12));
        // A viewport outside the page paints nothing.
        assert!(visible_tiles(1000.0, 800.0, (2000.0, 2000.0, 100.0, 100.0), 1.0).is_empty());
    }

    #[test]
    fn viewport_culling_keeps_visible_subtrees() {
        let viewport = Bounds::new(point(px(0.0), px(0.0)), size(px(100.0), px(100.0)));
        let boxed = |x: f32, y: f32| Bounds::new(point(px(x), px(y)), size(px(10.0), px(10.0)));
        assert!(viewport_intersects(boxed(20.0, 20.0), viewport, 0.0, false));
        assert!(!viewport_intersects(boxed(200.0, 20.0), viewport, 0.0, false));
        // Touching the edge still counts.
        assert!(viewport_intersects(boxed(100.0, 20.0), viewport, 0.0, false));
        // A margin brings a near box back.
        assert!(viewport_intersects(boxed(105.0, 20.0), viewport, 8.0, false));
        // Rotation expands the box conservatively.
        assert!(viewport_intersects(boxed(101.5, 20.0), viewport, 0.0, true));

        let mut document = Document::new(2000.0, 2000.0);
        let clipping = document.add(Node::frame(500.0, 500.0, 100.0, 100.0));
        let inside = document.add_to(Node::rect(510.0, 510.0, 10.0, 10.0), &clipping).unwrap();
        let open = document.add(Node::frame(600.0, 600.0, 100.0, 100.0));
        open_frame_clip_off(&mut document, &open);
        let sticking_out = document.add_to(Node::rect(10.0, 10.0, 10.0, 10.0), &open).unwrap();
        let masked = document.add(Node::rect(700.0, 700.0, 10.0, 10.0));
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == masked) {
            node.extra.insert("maskId".into(), Value::String("mask".into()));
        }
        let culled = culled_nodes(&document, viewport, |_| 0.0);
        assert!(culled.contains(&clipping), "offscreen clipping frame");
        assert!(culled.contains(&inside), "children of a clipped offscreen frame");
        // The offscreen unclipped frame itself is skipped, but its child is not.
        assert!(culled.contains(&open));
        assert!(!culled.contains(&sticking_out), "child may stick out of its parent");
        assert!(!culled.contains(&masked), "masked nodes are never culled");
    }

    fn open_frame_clip_off(document: &mut Document, id: &str) {
        if let Some(node) = document.nodes.iter_mut().find(|node| node.id == id) {
            node.extra.insert("clipContent".into(), Value::Bool(false));
        }
    }

    #[test]
    fn culling_scales_to_a_large_document() {
        let mut document = Document::new(10000.0, 10000.0);
        for row in 0..50 {
            for column in 0..100 {
                document.add(Node::rect(column as f32 * 100.0, row as f32 * 100.0, 40.0, 40.0));
            }
        }
        assert_eq!(document.nodes.len(), 5000);
        let viewport = Bounds::new(point(px(0.0), px(0.0)), size(px(300.0), px(300.0)));
        let culled = culled_nodes(&document, viewport, |_| 0.0);
        // Nodes touching the 300px edge still count, so columns/rows 0..=3 stay.
        assert_eq!(5000 - culled.len(), 4 * 4);
    }

    #[test]
    fn culling_filters_without_reordering_or_changing_properties() {
        let mut document = Document::new(1000.0, 1000.0);
        for index in 0..12 {
            let mut node = Node::rect(index as f32 * 80.0, index as f32 * 40.0, 50.0, 30.0);
            node.opacity = 0.3 + index as f32 * 0.05;
            if index % 3 == 0 {
                node.extra.insert("blendMode".into(), Value::String("multiply".into()));
            }
            document.add(node);
        }
        let all: Vec<String> = document.nodes.iter().map(|node| node.id.clone()).collect();
        // A viewport covering everything culls only hidden/none.
        let full = Bounds::new(point(px(0.0), px(0.0)), size(px(2000.0), px(2000.0)));
        assert!(culled_nodes(&document, full, |_| 0.0).is_empty());
        // A small viewport keeps a subsequence in document order.
        let small = Bounds::new(point(px(100.0), px(50.0)), size(px(200.0), px(100.0)));
        let culled = culled_nodes(&document, small, |_| 0.0);
        let visible: Vec<String> = all.iter().filter(|id| !culled.contains(*id)).cloned().collect();
        assert!(!visible.is_empty() && visible.len() < all.len());
        let mut cursor = 0;
        for id in &visible {
            let position = all[cursor..].iter().position(|candidate| candidate == id).unwrap();
            cursor += position + 1;
        }
        // Visible nodes keep their opacity and blend mode untouched.
        for id in &visible {
            let node = document.nodes.iter().find(|node| &node.id == id).unwrap();
            assert!(node.opacity > 0.0);
        }
        // The set is deterministic.
        assert_eq!(culled, culled_nodes(&document, small, |_| 0.0));
    }

    #[test]
    fn texture_exports_as_seamless_tinted_grain() {
        let mut document = Document::new(80.0, 80.0);
        let mut node = Node::rect(0.0, 0.0, 80.0, 80.0);
        node.fill = Some("#808080".into());
        node.extra.insert("effects".into(), serde_json::json!({
            "texture": { "enabled": true, "color": "#ff0000", "opacity": 0.5,
                "density": 0.5, "size": 3, "seed": 7 }
        }));
        document.add(node);
        let svg = document_to_svg(&document, &[]);
        assert!(svg.contains("feTurbulence type=\"fractalNoise\""));
        assert!(svg.contains("baseFrequency=\"0.3\""), "{svg}");
        assert!(svg.contains("seed=\"7\""));
        assert!(svg.contains("stitchTiles=\"stitch\""));
        assert!(svg.contains("numOctaves=\"3\""));
        assert!(svg.contains("feFuncA type=\"linear\" slope=\"0.5\""));
        // Grain is tinted with the texture colour, then clipped to the shape.
        assert!(svg.contains("0 0 0 0 1  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0"));

        // Pixels differ from a flat fill and are not uniform.
        let plain_png = document_to_png(&{
            let mut plain = Document::new(80.0, 80.0);
            let mut node = Node::rect(0.0, 0.0, 80.0, 80.0);
            node.fill = Some("#808080".into());
            plain.add(node);
            plain
        }, &[], 1.0).unwrap();
        let textured_png = document_to_png(&document, &[], 1.0).unwrap();
        let plain = image::load_from_memory(&plain_png).unwrap().to_rgba8();
        let textured = image::load_from_memory(&textured_png).unwrap().to_rgba8();
        assert_ne!(plain.get_pixel(40, 40), textured.get_pixel(40, 40));
        let values: Vec<i32> = (0..80).map(|x| textured.get_pixel(x, 40).0[0] as i32).collect();
        let mean = values.iter().sum::<i32>() as f64 / values.len() as f64;
        let variance = values.iter().map(|value| (*value as f64 - mean).powi(2)).sum::<f64>() / values.len() as f64;
        assert!(variance > 1.0, "textured row is not flat: {variance}");
    }

    #[test]
    fn axis_controls_map_state_to_values() {
        assert!(boolean_value("On"));
        assert!(!boolean_value("Off"));
        let values = vec!["Off".to_string(), "On".to_string()];
        assert_eq!(toggled_boolean(&values, "Off"), Some("On".to_string()));
        assert_eq!(toggled_boolean(&values, "On"), Some("Off".to_string()));
        assert_eq!(toggled_boolean(&[], "On"), None);
        let sizes = vec!["Small".to_string(), "Large".to_string(), "Medium".to_string()];
        assert_eq!(filter_axis_values(&sizes, ""), sizes);
        assert_eq!(filter_axis_values(&sizes, "l"), vec!["Small".to_string(), "Large".to_string()]);
        assert_eq!(filter_axis_values(&sizes, "MED"), vec!["Medium".to_string()]);
        assert!(filter_axis_values(&sizes, "huge").is_empty());
    }

    #[test]
    fn marquee_bounds_normalizes_corner_order() {
        let bounds = marquee_bounds(point(px(90.0), px(70.0)), point(px(10.0), px(20.0)));
        assert_eq!(f32::from(bounds.origin.x), 10.0);
        assert_eq!(f32::from(bounds.origin.y), 20.0);
        assert_eq!(f32::from(bounds.size.width), 80.0);
        assert_eq!(f32::from(bounds.size.height), 50.0);
    }

    #[test]
    fn resize_handles_follow_alt_and_shift() {
        // South-east without modifiers only grows the box.
        assert_eq!(resize_box(Handle::SouthEast, 10.0, 20.0, 100.0, 50.0, 10.0, 5.0, false, false),
            (10.0, 20.0, 110.0, 55.0));
        // North-west moves the origin and shrinks.
        assert_eq!(resize_box(Handle::NorthWest, 10.0, 20.0, 100.0, 50.0, 10.0, 5.0, false, false),
            (20.0, 25.0, 90.0, 45.0));
        // Alt keeps the centre fixed.
        assert_eq!(resize_box(Handle::SouthEast, 0.0, 0.0, 100.0, 50.0, 10.0, 10.0, true, false),
            (-10.0, -10.0, 120.0, 70.0));
        // Shift keeps the 2:1 ratio on a corner drag.
        let (x, y, width, height) = resize_box(Handle::SouthEast, 0.0, 0.0, 100.0, 50.0, 50.0, 0.0, false, true);
        assert_eq!((x, y), (0.0, 0.0));
        assert!((width / height - 2.0).abs() < 0.001, "{width}x{height}");
        assert_eq!(width, 150.0);
        // A box never collapses below one pixel.
        let (_, _, width, height) = resize_box(Handle::SouthEast, 0.0, 0.0, 100.0, 50.0, -500.0, -500.0, false, false);
        assert_eq!((width, height), (1.0, 1.0));
    }

    #[test]
    fn rotation_zones_cover_the_top_handle_and_corners() {
        assert_eq!(rotation_zone(50.0, -20.0, 100.0, 40.0), Some((50.0, 20.0)));
        assert_eq!(rotation_zone(-8.0, -8.0, 100.0, 40.0), Some((50.0, 20.0)));
        assert_eq!(rotation_zone(108.0, 48.0, 100.0, 40.0), Some((50.0, 20.0)));
        // Inside the box the resize handles win.
        assert_eq!(rotation_zone(5.0, 5.0, 100.0, 40.0), None);
        assert_eq!(rotation_zone(50.0, -60.0, 100.0, 40.0), None);
    }

    #[test]
    fn outlined_text_rasters_like_text_elements() {
        let mut document = Document::new(420.0, 160.0);
        let mut node = Node::text(20.0, 40.0, "Hello VOO 123");
        node.extra.insert("fontSize".into(), serde_json::json!(28.0));
        document.add(node);
        let measurer = crate::text_measure::TextMeasurer::new();
        let plain = document_to_svg_with(&document, &[], Some(&measurer));
        let outlined = document_to_svg_with_text(&document, &[], Some(&measurer), true);
        assert!(outlined.contains("<path"), "{outlined}");
        assert!(!outlined.contains("<text"), "{outlined}");
        let render = |svg: &str| -> Vec<u8> {
            let mut options = resvg::usvg::Options::default();
            *options.fontdb_mut() = measurer.database().clone();
            let tree = resvg::usvg::Tree::from_str(svg, &options).unwrap();
            let mut pixmap = resvg::tiny_skia::Pixmap::new(420, 160).unwrap();
            resvg::render(&tree, resvg::tiny_skia::Transform::identity(), &mut pixmap.as_mut());
            pixmap.data().to_vec()
        };
        let (a, b) = (render(&plain), render(&outlined));
        let (mut total, mut differing) = (0usize, 0usize);
        for (pa, pb) in a.chunks(4).zip(b.chunks(4)) {
            if pa[3] != 0 || pb[3] != 0 { total += 1; }
            let delta = pa.iter().zip(pb).map(|(x, y)| (*x as i32 - *y as i32).abs()).max().unwrap_or(0);
            if delta > 8 { differing += 1; }
        }
        assert!(total > 100, "text painted nothing");
        assert!(differing * 100 < total * 2, "{differing}/{total} pixels differ");
    }

    #[test]
    fn outlined_png_matches_text_rendering_on_an_example() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../docs/examples/form-poster.voo");
        let project = crate::voo::Project::open(path).unwrap();
        let measurer = crate::text_measure::TextMeasurer::new();
        let plain_svg = document_to_svg_with(&project.document, &project.assets, Some(&measurer));
        let outlined_png = document_to_png(&project.document, &project.assets, 1.0).unwrap();
        let mut options = resvg::usvg::Options::default();
        *options.fontdb_mut() = measurer.database().clone();
        let tree = resvg::usvg::Tree::from_str(&plain_svg, &options).unwrap();
        let width = project.document.width.round().max(1.0) as u32;
        let height = project.document.height.round().max(1.0) as u32;
        let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height).unwrap();
        resvg::render(&tree, resvg::tiny_skia::Transform::identity(), &mut pixmap.as_mut());
        let outlined = image::load_from_memory(&outlined_png).unwrap().to_rgba8();
        let (mut total, mut differing) = (0usize, 0usize);
        let (mut a_bbox, mut b_bbox, mut d_bbox) = ([usize::MAX, usize::MAX, 0, 0], [usize::MAX, usize::MAX, 0, 0], [usize::MAX, usize::MAX, 0, 0]);
        fn grow(bbox: &mut [usize; 4], x: usize, y: usize) {
            bbox[0] = bbox[0].min(x); bbox[1] = bbox[1].min(y); bbox[2] = bbox[2].max(x); bbox[3] = bbox[3].max(y);
        }
        let width = width as usize;
        let data_a = pixmap.data();
        let data_b = outlined.as_raw();
        for i in 0..data_a.len() / 4 {
            let (x, y) = (i % width, i / width);
            let pa = &data_a[i * 4..i * 4 + 4];
            let pb = &data_b[i * 4..i * 4 + 4];
            if pa[3] != 0 || pb[3] != 0 { total += 1; }
            if pa[3] != 0 { grow(&mut a_bbox, x, y); }
            if pb[3] != 0 { grow(&mut b_bbox, x, y); }
            let delta = pa.iter().zip(pb).map(|(x, y)| (*x as i32 - *y as i32).abs()).max().unwrap_or(0);
            if delta > 8 { differing += 1; grow(&mut d_bbox, x, y); }
        }
        eprintln!("outlined text: {differing}/{total} pixels differ (diff bbox {d_bbox:?})");
        assert!(total > 1000, "the example painted nothing");
        assert!(differing * 100 < total * 2, "{differing}/{total} pixels differ");
    }

    #[test]
    fn click_selection_matches_toggle_rules() {
        let mut selected = vec!["a".to_string()];
        // A plain click on a selected layer keeps the whole selection.
        click_selection(&mut selected, Some("a"), false);
        assert_eq!(selected, vec!["a".to_string()]);
        click_selection(&mut selected, Some("b"), false);
        assert_eq!(selected, vec!["b".to_string()]);
        click_selection(&mut selected, Some("c"), true);
        assert_eq!(selected, vec!["b".to_string(), "c".to_string()]);
        click_selection(&mut selected, Some("b"), true);
        assert_eq!(selected, vec!["c".to_string()]);
        // Shift on empty space keeps the selection; a plain press clears it.
        click_selection(&mut selected, None, true);
        assert_eq!(selected, vec!["c".to_string()]);
        click_selection(&mut selected, None, false);
        assert!(selected.is_empty());
    }

    #[test]
    fn alt_deep_click_cycles_through_the_hit_stack() {
        let stack = vec!["top".to_string(), "middle".to_string(), "bottom".to_string()];
        assert_eq!(cycle_hit_stack(&stack, &[]), Some("top".to_string()));
        assert_eq!(cycle_hit_stack(&stack, &["top".to_string()]), Some("middle".to_string()));
        assert_eq!(cycle_hit_stack(&stack, &["middle".to_string()]), Some("bottom".to_string()));
        assert_eq!(cycle_hit_stack(&stack, &["bottom".to_string()]), Some("top".to_string()));
        // A selection outside the stack starts at the top again.
        assert_eq!(cycle_hit_stack(&stack, &["elsewhere".to_string()]), Some("top".to_string()));
        assert_eq!(cycle_hit_stack(&[], &[]), None);
    }

    #[test]
    fn alt_hover_measures_the_selection_against_the_hovered_layer() {
        let mut document = Document::new(400.0, 300.0);
        let selected = document.add(Node::rect(10.0, 10.0, 100.0, 100.0));
        let hovered = document.add(Node::rect(140.0, 10.0, 50.0, 100.0));
        let selection = vec![selected.clone()];

        let measures = hover_measure(&document, &selection, Some(&hovered));
        assert_eq!(measures.len(), 1, "{measures:?}");
        let gap = measures[0];
        assert!(gap.horizontal);
        assert_eq!((gap.from, gap.to, gap.gap), (110.0, 140.0, 30.0));

        // Hovering the selection itself measures nothing, and so does empty space.
        assert!(hover_measure(&document, &selection, Some(&selected)).is_empty());
        assert!(hover_measure(&document, &selection, None).is_empty());
    }

    #[test]
    fn alt_hover_measures_the_box_a_rotated_layer_paints() {
        let mut document = Document::new(400.0, 300.0);
        let selected = document.add(Node::rect(10.0, 10.0, 100.0, 20.0));
        document.set_rotation(&selected, 90.0).unwrap();
        let hovered = document.add(Node::rect(100.0, 10.0, 50.0, 100.0));
        let selection = vec![selected];

        // A quarter turn keeps the centre (60, 20) and paints 20 wide by 100
        // tall, so the gap starts at its right edge 70, not at the stored 110.
        let measures = hover_measure(&document, &selection, Some(&hovered));
        assert_eq!(measures.len(), 1, "{measures:?}");
        let gap = measures[0];
        assert!(gap.horizontal);
        assert_eq!((gap.from, gap.to, gap.gap), (70.0, 100.0, 30.0));
    }

    #[test]
    fn bench_phases_split_into_quarters() {
        assert_eq!(bench_phase(0, 120), "settle");
        assert_eq!(bench_phase(29, 120), "settle");
        assert_eq!(bench_phase(30, 120), "pan");
        assert_eq!(bench_phase(59, 120), "pan");
        assert_eq!(bench_phase(60, 120), "zoom");
        assert_eq!(bench_phase(89, 120), "zoom");
        assert_eq!(bench_phase(90, 120), "after");
        assert_eq!(bench_phase(119, 120), "after");
    }

    #[test]
    fn input_phase_splits_replay_into_five_equal_phases() {
        for (index, expected) in [(0, "settle"), (47, "settle"), (48, "pan"), (95, "pan"),
            (96, "zoom"), (143, "zoom"), (144, "drag"), (191, "drag"),
            (192, "after"), (239, "after")] {
            assert_eq!(input_phase(index, 240), expected, "240-frame index {index}");
        }
        for (index, expected) in [(0, "settle"), (39, "settle"), (40, "pan"), (79, "pan"),
            (80, "zoom"), (119, "zoom"), (120, "drag"), (159, "drag"),
            (160, "after"), (199, "after")] {
            assert_eq!(input_phase(index, 200), expected, "200-frame index {index}");
        }
        // Degenerate totals never panic and always name a real phase.
        let phases = ["settle", "pan", "zoom", "drag", "after"];
        for total in 0..=5 {
            for index in 0..=5 { assert!(phases.contains(&input_phase(index, total))); }
        }
    }

    #[test]
    fn bench_summary_reports_median_and_p95() {
        let intervals: Vec<(String, f64)> = (0..100).map(|i| ("pan".to_string(), i as f64)).collect();
        let summary = bench_summary(&intervals, "pan");
        assert_eq!(summary["frames"], 100);
        assert_eq!(summary["medianMs"], 50.0);
        assert_eq!(summary["p95Ms"], 94.0);
        assert_eq!(summary["minMs"], 0.0);
        assert_eq!(summary["maxMs"], 99.0);
        assert_eq!(bench_summary(&intervals, "zoom")["frames"], 0);
    }

    fn open_field(cx: &mut gpui::VisualTestContext, view: &gpui::Entity<EditorView>, field: Field, value: &str) {
        cx.update(|window, app| view.update(app, |view, cx| view.begin_field(field, value.to_owned(), window, cx)));
        cx.run_until_parked();
    }

    fn field_draft(cx: &mut gpui::VisualTestContext, view: &gpui::Entity<EditorView>) -> String {
        view.update(cx, |view, _| view.field_draft.clone())
    }

    fn width_of_selected(view: &EditorView) -> f32 {
        let id = &view.selected[0];
        view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().width
    }

    fn selected_node_width(cx: &mut gpui::VisualTestContext, view: &gpui::Entity<EditorView>) -> f32 {
        view.update(cx, |view, _| {
            assert_eq!(view.selected.len(), 1);
            width_of_selected(view)
        })
    }

    #[gpui::test]
    fn field_typing_replaces_the_selected_value_once(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        assert!((selected_node_width(cx, &view) - 180.0).abs() < 0.01);

        open_field(cx, &view, Field::W, "180");
        cx.simulate_keystrokes("ctrl-a");
        view.update(cx, |view, _| {
            assert_eq!(view.selected.len(), 1);
            assert_eq!((view.text_anchor, view.text_caret), (0, 3));
        });
        cx.simulate_keystrokes("2 3 7");
        assert_eq!(field_draft(cx, &view), "237");

        cx.simulate_keystrokes("enter");
        view.update(cx, |view, _| {
            assert!(view.editing_field.is_none());
            assert!((width_of_selected(view) - 237.0).abs() < 0.01);
            assert!(view.history.undo());
            assert!((width_of_selected(view) - 180.0).abs() < 0.01);
            assert!(view.history.redo());
            assert!((width_of_selected(view) - 237.0).abs() < 0.01);
        });
    }

    #[gpui::test]
    fn field_keeps_repeated_digits_and_edits_at_the_caret(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        open_field(cx, &view, Field::W, "180");
        cx.simulate_keystrokes("ctrl-a 2 2 2");
        assert_eq!(field_draft(cx, &view), "222");
        cx.simulate_keystrokes("left backspace");
        assert_eq!(field_draft(cx, &view), "22");
        cx.simulate_keystrokes("home delete");
        assert_eq!(field_draft(cx, &view), "2");
        cx.simulate_keystrokes("end 9");
        assert_eq!(field_draft(cx, &view), "29");
        cx.simulate_keystrokes("shift-left shift-left 7");
        assert_eq!(field_draft(cx, &view), "7");
        cx.simulate_keystrokes("escape");
        assert!((selected_node_width(cx, &view) - 180.0).abs() < 0.01);
    }

    #[gpui::test]
    fn field_paste_inserts_text_once(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        let nodes = view.update(cx, |view, _| view.history.document().nodes.len());
        view.update(cx, |_, cx| cx.write_to_clipboard(gpui::ClipboardItem::new_string("55.25".into())));
        open_field(cx, &view, Field::W, "180");
        cx.simulate_keystrokes("ctrl-a ctrl-v");
        assert_eq!(field_draft(cx, &view), "55.25");
        view.update(cx, |view, _| assert_eq!(view.history.document().nodes.len(), nodes));
        cx.simulate_keystrokes("enter");
        assert!((selected_node_width(cx, &view) - 55.25).abs() < 0.01);
    }

    #[gpui::test]
    fn field_commit_is_one_step_and_escape_cancels(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        let x0 = view.update(cx, |view, _| {
            let id = &view.selected[0];
            view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().x
        });
        open_field(cx, &view, Field::X, "0");
        cx.simulate_keystrokes("ctrl-a 9 escape");
        view.update(cx, |view, _| {
            assert!(view.editing_field.is_none());
            let id = &view.selected[0];
            let x = view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().x;
            assert!((x - x0).abs() < 0.01);
        });

        open_field(cx, &view, Field::X, "0");
        cx.simulate_keystrokes("ctrl-a - 2 2 . 5");
        assert_eq!(field_draft(cx, &view), "-22.5");
        cx.simulate_keystrokes("enter");
        view.update(cx, |view, _| {
            assert!(view.editing_field.is_none());
            let id = &view.selected[0];
            let x = view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().x;
            assert!((x - -22.5).abs() < 0.01);
            assert!(view.history.undo());
            let x = view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().x;
            assert!((x - x0).abs() < 0.01);
            assert!(view.history.redo());
            let x = view.history.document().nodes.iter().find(|node| &node.id == id).unwrap().x;
            assert!((x - -22.5).abs() < 0.01);
        });
    }

    #[gpui::test]
    fn field_blur_commits_once(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        open_field(cx, &view, Field::W, "180");
        cx.simulate_keystrokes("ctrl-a 2 3 7");
        cx.simulate_click(point(px(2.0), px(2.0)), gpui::Modifiers::default());
        view.update(cx, |view, _| {
            assert!(view.editing_field.is_none());
            assert!((width_of_selected(view) - 237.0).abs() < 0.01);
            assert!(view.history.undo());
            assert!((width_of_selected(view) - 180.0).abs() < 0.01);
            assert!(view.history.redo());
            assert!((width_of_selected(view) - 237.0).abs() < 0.01);
        });
    }

    #[gpui::test]
    fn field_shortcuts_do_not_reach_the_canvas(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        let nodes = view.update(cx, |view, _| view.history.document().nodes.len());
        open_field(cx, &view, Field::W, "180");
        view.update(cx, |view, _| eprintln!("DEBUG after open: editing={:?} anchor={} caret={} draft={:?}", view.editing_field.is_some(), view.text_anchor, view.text_caret, view.field_draft));
        cx.simulate_keystrokes("ctrl-a");
        view.update(cx, |view, _| {
            eprintln!("DEBUG after ctrl-a: editing={:?} anchor={} caret={} draft={:?} selected={:?}", view.editing_field.is_some(), view.text_anchor, view.text_caret, view.field_draft, view.selected);
            assert_eq!(view.selected.len(), 1);
            assert_eq!((view.text_anchor, view.text_caret), (0, 3));
        });
        cx.simulate_keystrokes("r");
        view.update(cx, |view, _| {
            assert_eq!(view.history.document().nodes.len(), nodes);
            assert_eq!(view.field_draft, "r");
        });
        view.update(cx, |_, cx| cx.write_to_clipboard(gpui::ClipboardItem::new_string("55.25".into())));
        cx.simulate_keystrokes("ctrl-a ctrl-v");
        view.update(cx, |view, _| {
            assert_eq!(view.field_draft, "55.25");
            assert_eq!(view.history.document().nodes.len(), nodes);
        });
        cx.simulate_keystrokes("?");
        view.update(cx, |view, _| {
            assert!(!view.palette_open);
            assert_eq!(view.field_draft, "55.25?");
        });
        cx.simulate_keystrokes("escape");
    }

    #[gpui::test]
    fn field_ime_composition_owns_keys(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        cx.simulate_keystrokes("r");
        open_field(cx, &view, Field::OverrideText, "旧");
        cx.update(|window, app| view.update(app, |view, cx| {
            use gpui::EntityInputHandler;
            view.replace_and_mark_text_in_range(None, "に", Some(1..1), window, cx);
            assert_eq!(view.field_draft, "旧に");
            assert_eq!(view.marked_range, Some(3..6));
            assert_eq!((view.text_anchor, view.text_caret), (6, 6));
        }));
        let selection = view.update(cx, |view, _| (view.text_anchor, view.text_caret));
        cx.simulate_keystrokes("ctrl-a");
        view.update(cx, |view, _| {
            assert_eq!((view.text_anchor, view.text_caret), selection);
            assert!(view.editing_field.is_some());
        });
        cx.simulate_keystrokes("enter");
        view.update(cx, |view, _| {
            assert!(view.editing_field.is_some());
            assert_eq!(view.field_draft, "旧に");
        });
        cx.update(|window, app| view.update(app, |view, cx| {
            use gpui::EntityInputHandler;
            view.replace_text_in_range(None, "本", window, cx);
            assert_eq!(view.field_draft, "旧本");
            assert!(view.marked_range.is_none());
        }));
        cx.simulate_keystrokes("escape");
        view.update(cx, |view, _| assert!(view.editing_field.is_none()));
    }

    #[gpui::test]
    fn escape_restores_the_document_for_every_live_preview(cx: &mut gpui::TestAppContext) {
        let modes = [
            DragMode::Resize(Handle::SouthEast),
            DragMode::Rotate(RotateState {
                center_x: 70.0, center_y: 45.0, start_angle: 0.0, start_rotation: 0.0,
                multi: false, applied: 0.0,
            }),
            DragMode::Anchor(0),
            DragMode::AnchorHandle(0, false),
        ];
        for mode in modes {
            let (view, cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
            let id = view.update(cx, |view, _| {
                view.history.document_mut().add(Node::rect(20.0, 20.0, 100.0, 50.0))
            });
            view.update(cx, |view, _| {
                view.selected = vec![id.clone()];
                let snapshot = view.history.document().clone();
                let ids: HashSet<String> = view.selected.iter().cloned().collect();
                view.history.document_mut().resize_selection(&ids, 20.0, 20.0, 140.0, 90.0).unwrap();
                view.drag = Some(Drag {
                    mode, start: point(px(120.0), px(70.0)), last: point(px(160.0), px(110.0)),
                    snapshot: Some(snapshot), guides: Vec::new(), spacings: Vec::new(),
                    additive: false, moved: true,
                });
            });
            cx.simulate_keystrokes("escape");
            view.update(cx, |view, _| {
                assert!(view.drag.is_none());
                let node = view.history.document().nodes.iter().find(|node| node.id == id).unwrap();
                assert_eq!((node.width, node.height), (100.0, 50.0));
                assert!(!view.history.undo(), "a cancelled preview must record nothing");
            });
        }
    }

    /// Disposable document and a real GPUI test window (the test window's
    /// scale factor is 2.0, so this is a simulated DPR=2 replay).
    fn gesture_view(cx: &mut gpui::TestAppContext) -> (gpui::Entity<EditorView>, &mut gpui::VisualTestContext) {
        let (view, cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        view.update(cx, |view, cx| {
            view.history = History::new(Document::new(400.0, 300.0));
            let id = view.history.document_mut().add(Node::rect(40.0, 40.0, 100.0, 60.0));
            view.selected = vec![id];
            view.zoom = 1.0;
            view.pan = point(px(0.0), px(0.0));
            cx.notify();
        });
        cx.run_until_parked();
        (view, cx)
    }

    fn stage_origin(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext) -> Point<Pixels> {
        view.update(cx, |view, _| view.stage_origin.expect("canvas laid out").origin)
    }

    fn selected_geometry(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext) -> (f32, f32, f32, f32) {
        view.update(cx, |view, _| view.selection_bounds().unwrap())
    }

    fn east_handle(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext, origin: Point<Pixels>) -> Point<Pixels> {
        let (x, y, width, height) = selected_geometry(view, cx);
        point(origin.x + px(x + width), origin.y + px(y + height / 2.0))
    }

    fn rotation_handle(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext, origin: Point<Pixels>) -> Point<Pixels> {
        let (x, y, width, _) = selected_geometry(view, cx);
        point(origin.x + px(x + width / 2.0), origin.y + px(y - 20.0))
    }

    fn node_width(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext) -> f32 {
        view.update(cx, |view, _| {
            let id = view.selected[0].clone();
            view.history.document().nodes.iter().find(|node| node.id == id).unwrap().width
        })
    }

    fn node_rotation(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext) -> f32 {
        view.update(cx, |view, _| {
            let id = view.selected[0].clone();
            view.history.document().nodes.iter().find(|node| node.id == id).unwrap().rotation()
        })
    }

    #[gpui::test]
    fn resize_replay_commits_once_and_an_out_and_back_drag_records_nothing(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = gesture_view(cx);
        cx.update(|window, _| assert_eq!(window.scale_factor(), 2.0, "GPUI test window is DPR=2"));
        let origin = stage_origin(&view, &mut cx);
        let modifiers = gpui::Modifiers::default();
        let handle = east_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        cx.simulate_mouse_move(handle + point(px(20.0), px(0.0)), Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_up(handle + point(px(20.0), px(0.0)), MouseButton::Left, modifiers);
        assert!((node_width(&view, &mut cx) - 120.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
        view.update(cx, |view, _| {
            assert!(view.history.undo());
        });
        assert!((node_width(&view, &mut cx) - 100.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
        view.update(cx, |view, _| assert!(view.history.redo()));
        assert!((node_width(&view, &mut cx) - 120.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
        view.update(cx, |view, _| assert!(view.history.undo()));
        assert!((node_width(&view, &mut cx) - 100.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));

        let handle = east_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        cx.simulate_mouse_move(handle + point(px(30.0), px(0.0)), Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_move(handle, Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_up(handle, MouseButton::Left, modifiers);
        assert!((node_width(&view, &mut cx) - 100.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
        view.update(cx, |view, _| {
            assert!(!view.history.undo(), "an out-and-back resize must not record history");
            assert!(view.history.redo(), "the earlier resize must stay redoable");
        });
    }

    #[gpui::test]
    fn rotate_replay_noop_records_nothing_and_a_tiny_rotation_commits(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = gesture_view(cx);
        let origin = stage_origin(&view, &mut cx);
        let modifiers = gpui::Modifiers::default();
        let handle = rotation_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        cx.simulate_mouse_move(handle + point(px(30.0), px(0.0)), Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_move(handle, Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_up(handle, MouseButton::Left, modifiers);
        assert_eq!(node_rotation(&view, &mut cx), 0.0);
        view.update(cx, |view, _| assert!(!view.history.undo(), "an out-and-back rotation must not record history"));

        // One pixel at the 30px handle radius is a real, if small, rotation.
        let handle = rotation_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        cx.simulate_mouse_move(handle + point(px(1.0), px(0.0)), Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_up(handle + point(px(1.0), px(0.0)), MouseButton::Left, modifiers);
        let rotation = node_rotation(&view, &mut cx);
        assert!(rotation.abs() > 0.0, "a one-pixel rotation must commit, got {rotation}");
        view.update(cx, |view, _| {
            assert!(view.history.undo());
        });
        assert_eq!(node_rotation(&view, &mut cx), 0.0);
    }

    /// Informational only: it times input dispatch plus the test window's
    /// frame work in a debug build, not GPU or real input latency.
    #[gpui::test]
    fn gesture_replay_latency_is_recorded(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = gesture_view(cx);
        let origin = stage_origin(&view, &mut cx);
        let modifiers = gpui::Modifiers::default();
        let handle = east_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        let steps = 50;
        let started = std::time::Instant::now();
        for step in 1..=steps {
            cx.simulate_mouse_move(handle + point(px(step as f32), px(0.0)), Some(MouseButton::Left), modifiers);
        }
        let elapsed = started.elapsed();
        cx.simulate_mouse_up(handle + point(px(steps as f32), px(0.0)), MouseButton::Left, modifiers);
        println!(
            "gesture replay latency: {} events in {:?} = {:.3} ms/event (debug build, includes frame work)",
            steps, elapsed, elapsed.as_secs_f64() * 1000.0 / steps as f64
        );
    }

    #[gpui::test]
    fn a_sub_pixel_resize_is_not_treated_as_a_noop(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = gesture_view(cx);
        let origin = stage_origin(&view, &mut cx);
        let modifiers = gpui::Modifiers::default();
        let handle = east_handle(&view, &mut cx, origin);
        cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
        cx.simulate_mouse_move(handle + point(px(0.25), px(0.0)), Some(MouseButton::Left), modifiers);
        cx.simulate_mouse_up(handle + point(px(0.25), px(0.0)), MouseButton::Left, modifiers);
        assert!((node_width(&view, &mut cx) - 100.25).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
        view.update(cx, |view, _| {
            assert!(view.history.undo(), "a 0.25px intentional resize must commit");
        });
        assert!((node_width(&view, &mut cx) - 100.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
    }

    #[gpui::test]
    fn escape_and_pointer_loss_keep_unrelated_edits_and_history(cx: &mut gpui::TestAppContext) {
        for pointer_loss in [false, true] {
            let (view, mut cx) = gesture_view(cx);
            let other = view.update(cx, |view, _| {
                let other = view.history.document_mut().add(Node::rect(200.0, 40.0, 30.0, 30.0));
                let ids = std::collections::HashSet::from([other.clone()]);
                view.history.commit(|document| document.move_nodes(&ids, 10.0, 0.0)).unwrap();
                other
            });
            let origin = stage_origin(&view, &mut cx);
            let modifiers = gpui::Modifiers::default();
            let handle = east_handle(&view, &mut cx, origin);
            cx.simulate_mouse_down(handle, MouseButton::Left, modifiers);
            cx.simulate_mouse_move(handle + point(px(20.0), px(0.0)), Some(MouseButton::Left), modifiers);
            if pointer_loss {
                cx.simulate_mouse_move(handle + point(px(20.0), px(0.0)), None, modifiers);
            } else {
                cx.simulate_keystrokes("escape");
            }
            assert!((node_width(&view, &mut cx) - 100.0).abs() < 1e-3, "width {}", node_width(&view, &mut cx));
            view.update(cx, |view, _| {
                let find = |document: &Document| document.nodes.iter().find(|node| node.id == other).map(|node| node.x);
                assert_eq!(find(view.history.document()), Some(210.0), "the unrelated edit must survive cancellation");
                assert!(view.history.undo(), "the unrelated edit's history entry must survive");
                assert_eq!(find(view.history.document()), Some(200.0));
                assert!(!view.history.undo(), "the cancelled gesture must not add history");
            });
        }
    }


    /// A project file on disk plus a view editing it, for autosave tests.
    fn autosave_view<'a>(cx: &'a mut gpui::TestAppContext, name: &str)
        -> (gpui::Entity<EditorView>, &'a mut gpui::VisualTestContext, std::path::PathBuf, String, std::path::PathBuf) {
        let directory = std::env::temp_dir().join(format!("voo-autosave-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("doc.voo");
        let mut document = Document::new(200.0, 150.0);
        let id = document.add(Node::rect(20.0, 20.0, 100.0, 60.0));
        Project { path: path.clone(), document, assets: Vec::new() }.save().unwrap();
        let (view, cx) = cx.add_window_view(|_, cx| EditorView::new(cx, Some(path.clone())));
        (view, cx, path, id, directory)
    }

    fn saved_width(path: &std::path::Path, id: &str) -> f32 {
        Project::open(path).unwrap().document.nodes.iter().find(|node| node.id == id).unwrap().width
    }


    #[gpui::test]
    fn a_newer_draft_is_offered_on_startup_and_recovery_keeps_the_file_untouched(cx: &mut gpui::TestAppContext) {
        let directory = std::env::temp_dir().join(format!("voo-autosave-recovery-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("doc.voo");
        let mut document = Document::new(200.0, 150.0);
        document.add(Node::rect(20.0, 20.0, 100.0, 60.0));
        Project { path: path.clone(), document: document.clone(), assets: Vec::new() }.save().unwrap();
        let saved = std::fs::read(&path).unwrap();
        let mut draft = document;
        draft.nodes[0].width = 222.0;
        crate::voo::write_draft(&path, &draft, &[]).unwrap();
        // Make sure the draft is strictly newer than the file on every clock.
        let newer = std::fs::metadata(crate::voo::draft_path(&path)).unwrap().modified().unwrap()
            + std::time::Duration::from_secs(1);
        std::fs::File::options().write(true).open(crate::voo::draft_path(&path)).unwrap().set_modified(newer).unwrap();

        let (view, _cx) = cx.add_window_view(|_, cx| EditorView::new(cx, Some(path.clone())));
        view.update(_cx, |view, _| {
            assert_eq!(view.recovery.as_deref(), Some(path.as_path()));
            assert!(view.status.contains("Autosaved draft is newer"));
        });
        view.update(_cx, |view, cx| view.recover_draft(cx));
        view.update(_cx, |view, _| {
            assert_eq!(view.history.document().nodes[0].width, 222.0);
            assert!(view.recovery.is_none());
        });
        assert_eq!(std::fs::read(&path).unwrap(), saved, "recovery is in memory until saved");
        let _ = std::fs::remove_dir_all(directory);
    }

    #[gpui::test]
    fn autosave_never_persists_a_live_or_cancelled_gesture(cx: &mut gpui::TestAppContext) {
        use std::time::Duration;
        let (view, mut cx, path, id, directory) = autosave_view(cx, "gesture");
        let original = std::fs::read(&path).unwrap();
        view.update(cx, |view, _| {
            let snapshot = view.history.document().clone();
            view.selected = vec![id.clone()];
            let ids: HashSet<String> = view.selected.iter().cloned().collect();
            view.history.document_mut().resize_selection(&ids, 0.0, 0.0, 180.0, 100.0).unwrap();
            view.drag = Some(Drag {
                mode: DragMode::Resize(Handle::SouthEast), start: point(px(100.0), px(60.0)),
                last: point(px(180.0), px(100.0)), snapshot: Some(snapshot), guides: Vec::new(),
                spacings: Vec::new(), additive: false, moved: true,
            });
            view.autosave.backdate(Duration::from_secs(60));
            view.autosave_project_file(false);
        });
        assert_eq!(std::fs::read(&path).unwrap(), original, "a live preview must never reach the file");
        cx.simulate_keystrokes("escape");
        view.update(cx, |view, _| {
            assert!(view.drag.is_none());
            view.autosave.backdate(Duration::from_secs(60));
            view.autosave_project_file(true);
        });
        assert_eq!(std::fs::read(&path).unwrap(), original, "a cancelled gesture must leave the file alone");
        assert_eq!(saved_width(&path, &id), 100.0);
        let _ = std::fs::remove_dir_all(directory);
    }

    #[gpui::test]
    fn the_window_close_callback_saves_committed_edits_and_drops_a_preview(cx: &mut gpui::TestAppContext) {
        let (view, mut cx, path, id, directory) = autosave_view(cx, "close-callback");
        view.update(cx, |view, _| {
            view.history.commit(|document| {
                document.nodes.iter_mut().find(|node| node.id == id).unwrap().width = 141.0;
                Ok(())
            }).unwrap();
            // A live resize on top of the committed edit: only a preview.
            let snapshot = view.history.document().clone();
            view.selected = vec![id.clone()];
            let ids: HashSet<String> = view.selected.iter().cloned().collect();
            view.history.document_mut().resize_selection(&ids, 0.0, 0.0, 400.0, 300.0).unwrap();
            view.drag = Some(Drag {
                mode: DragMode::Resize(Handle::SouthEast), start: point(px(100.0), px(60.0)),
                last: point(px(400.0), px(300.0)), snapshot: Some(snapshot), guides: Vec::new(),
                spacings: Vec::new(), additive: false, moved: true,
            });
        });
        // The real handler registered by render, driven by the platform-facing
        // test window (never a user window).
        assert!(cx.simulate_close(), "the close hook is registered and accepts the close");
        view.update(cx, |view, _| assert!(view.drag.is_none(), "the preview is cancelled first"));
        assert_eq!(saved_width(&path, &id), 141.0, "the committed edit is saved, the preview is not");
        let _ = std::fs::remove_dir_all(directory);
    }

    #[gpui::test]
    fn autosave_writes_an_intentional_edit_on_close_before_the_debounce(cx: &mut gpui::TestAppContext) {
        let (view, _cx, path, id, directory) = autosave_view(cx, "close");
        view.update(_cx, |view, _| {
            view.history.commit(|document| {
                document.nodes.iter_mut().find(|node| node.id == id).unwrap().width = 137.0;
                Ok(())
            }).unwrap();
            // No debounce elapsed: only the close flush may write this.
            view.autosave_project_file(true);
        });
        assert_eq!(saved_width(&path, &id), 137.0);
        let entries: Vec<_> = std::fs::read_dir(&directory).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        assert_eq!(entries, vec![std::ffi::OsString::from("doc.voo")], "one file, no temporary or duplicate");
        let _ = std::fs::remove_dir_all(directory);
    }

    #[gpui::test]
    fn autosave_never_overwrites_an_external_change(cx: &mut gpui::TestAppContext) {
        use std::time::Duration;
        let (view, _cx, path, id, directory) = autosave_view(cx, "conflict");
        let mut external = Project::open(&path).unwrap();
        external.document.nodes.iter_mut().find(|node| node.id == id).unwrap().width = 55.0;
        external.save().unwrap();
        let external_bytes = std::fs::read(&path).unwrap();
        view.update(_cx, |view, _| {
            view.history.commit(|document| {
                document.nodes.iter_mut().find(|node| node.id == id).unwrap().width = 90.0;
                Ok(())
            }).unwrap();
            view.autosave.backdate(Duration::from_secs(60));
            view.autosave_project_file(false);
            assert!(view.autosave.failures() > 0, "a conflict is not a save");
            // A second attempt right away waits for the retry delay.
            view.autosave_project_file(false);
        });
        assert_eq!(std::fs::read(&path).unwrap(), external_bytes, "the external file is untouched");
        view.update(_cx, |view, _| {
            view.autosave.backdate(Duration::from_secs(60));
            view.autosave_project_file(false);
        });
        assert_eq!(std::fs::read(&path).unwrap(), external_bytes, "a retry still refuses to overwrite");
        assert_eq!(saved_width(&path, &id), 55.0);
        let _ = std::fs::remove_dir_all(directory);
    }

    #[gpui::test]
    fn a_failed_autosave_keeps_the_recovery_draft(cx: &mut gpui::TestAppContext) {
        use std::time::Duration;
        let (view, _cx, path, id, directory) = autosave_view(cx, "failure");
        let blocker = directory.join("doc.voo.tmp");
        std::fs::create_dir(&blocker).unwrap();
        std::fs::write(crate::voo::draft_path(&path), b"recovery").unwrap();
        view.update(_cx, |view, _| {
            view.history.commit(|document| {
                document.nodes.iter_mut().find(|node| node.id == id).unwrap().width = 77.0;
                Ok(())
            }).unwrap();
            view.autosave.backdate(Duration::from_secs(60));
            view.autosave_project_file(false);
            assert!(view.autosave.failures() > 0);
        });
        assert!(crate::voo::draft_path(&path).exists(), "a failed write must keep the draft");
        assert_eq!(saved_width(&path, &id), 100.0, "the file was not partially written");
        std::fs::remove_dir(&blocker).unwrap();
        let _ = std::fs::remove_dir_all(directory);
    }

    /// Sets process environment for a test and restores it afterwards.
    struct EnvGuard(Vec<(&'static str, Option<std::ffi::OsString>)>, bool);

    impl EnvGuard {
        fn set(pairs: &[(&'static str, std::path::PathBuf)]) -> Self {
            // A test that points the profile somewhere owns that profile: mark
            // this thread so startup may scan it for drafts even though the
            // environment is shared with parallel tests.
            let previous_profile = TEST_PROFILE.with(|profile| {
                let previous = profile.get();
                if pairs.iter().any(|(name, _)| *name == "VOO_USER_DATA_DIR") { profile.set(true); }
                previous
            });
            // SAFETY: the gpui tests touching these variables run in one test
            // function, so no other thread reads them while they are set.
            unsafe {
                let saved = pairs.iter().map(|(name, value)| {
                    let previous = std::env::var_os(name);
                    std::env::set_var(name, value);
                    (*name, previous)
                }).collect();
                Self(saved, previous_profile)
            }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            TEST_PROFILE.with(|profile| profile.set(self.1));
            // SAFETY: as in `set`, this test is the only writer.
            unsafe {
                for (name, previous) in self.0.drain(..) {
                    match previous {
                        Some(value) => std::env::set_var(name, value),
                        None => std::env::remove_var(name),
                    }
                }
            }
        }
    }

    fn profile_dir(label: &str) -> std::path::PathBuf {
        let directory = std::env::temp_dir().join(format!("voo-autosave-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[gpui::test]
    fn a_pathless_document_gets_one_collision_safe_file_after_its_first_committed_edit(cx: &mut gpui::TestAppContext) {
        let directory = profile_dir("new");
        let projects = directory.join("projects");
        let profile = directory.join("profile");
        std::fs::create_dir_all(&projects).unwrap();
        std::fs::create_dir_all(&profile).unwrap();
        let _env = EnvGuard::set(&[
            ("VOO_PROJECTS_DIR", projects.clone()),
            ("VOO_USER_DATA_DIR", profile.clone()),
        ]);

        let (view, cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        // A preview records no history: closing must not create a file.
        view.update(cx, |view, _| {
            view.history.document_mut().add(Node::rect(10.0, 10.0, 40.0, 40.0));
            view.autosave_project_file(true);
        });
        assert_eq!(std::fs::read_dir(&projects).unwrap().count(), 0, "a preview must not create a file");

        // The first committed edit creates exactly one file.
        view.update(cx, |view, _| {
            view.history.commit(|document| { document.add(Node::rect(20.0, 20.0, 50.0, 50.0)); Ok(()) }).unwrap();
            view.autosave_project_file(true);
        });
        let first = view.update(cx, |view, _| view.path.clone()).expect("a path after the first edit");
        assert_eq!(first.file_name().unwrap(), "Untitled.voo");
        // Another edit keeps the same identity and does not duplicate recents.
        view.update(cx, |view, _| {
            view.history.commit(|document| {
                document.nodes.last_mut().unwrap().width = 70.0;
                Ok(())
            }).unwrap();
            view.autosave_project_file(true);
        });
        assert_eq!(std::fs::read_dir(&projects).unwrap().count(), 1, "one stable file");
        assert_eq!(Project::open(&first).unwrap().document.nodes.last().unwrap().width, 70.0);
        view.update(cx, |view, _| assert_eq!(view.recents.paths(), [first.clone()]));

        // A second new document never replaces the first one.
        let (second_view, _cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        second_view.update(_cx, |view, _| {
            view.history.commit(|document| { document.add(Node::rect(0.0, 0.0, 10.0, 10.0)); Ok(()) }).unwrap();
            view.autosave_project_file(true);
        });
        let second = second_view.update(_cx, |view, _| view.path.clone()).expect("a path for the second document");
        assert_eq!(second.file_name().unwrap(), "Untitled 2.voo");
        assert_eq!(Project::open(&first).unwrap().document.nodes.last().unwrap().width, 70.0, "the first file is untouched");
        second_view.update(_cx, |view, _| assert_eq!(view.recents.paths(), [second.clone(), first.clone()]));

        // A failed write keeps a recoverable draft; the next start offers it.
        let blocker = directory.join("blocked");
        std::fs::write(&blocker, b"not a directory").unwrap();
        let _broken = EnvGuard::set(&[("VOO_PROJECTS_DIR", blocker.join("projects"))]);
        let (failed, _cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        failed.update(_cx, |view, _| {
            view.history.commit(|document| { document.add(Node::rect(0.0, 0.0, 12.0, 12.0)); Ok(()) }).unwrap();
            view.autosave_project_file(true);
            assert!(view.path.is_none());
            assert!(view.status.contains("draft kept"), "{}", view.status);
        });
        let source = failed.update(_cx, |view, _| {
            view.untitled.as_ref().expect("a draft slot").source().to_path_buf()
        });
        assert_ne!(source, crate::autosave::untitled_source(), "never the shared legacy slot");
        assert!(crate::voo::draft_path(&source).exists(), "a failed write must keep the draft");
        // A running session owns its draft: another start must not offer it.
        assert!(!crate::autosave::recoverable().contains(&source));
        drop(_broken);

        // A crashed process releases its slot (the OS drops the lock), so the
        // next start offers the draft. Emulate the crash with an unlocked copy.
        let stale = profile.join("autosave").join("Untitled-crashed.voo");
        std::fs::copy(crate::voo::draft_path(&source), crate::voo::draft_path(&stale)).unwrap();
        let (recovered, _cx) = cx.add_window_view(|_, cx| EditorView::new(cx, None));
        recovered.update(_cx, |view, cx| {
            assert_eq!(view.recovery.as_deref(), Some(stale.as_path()));
            assert!(view.status.contains("Autosaved draft is newer"));
            view.recover_draft(cx);
            assert!(view.path.is_none(), "recovery does not invent a file");
            assert!(view.history.document().nodes.len() > 1);
            assert!(view.recovery.is_none());
        });
        assert!(crate::voo::draft_path(&source).exists(), "the active session's draft is untouched");
        let _ = std::fs::remove_dir_all(directory);
    }

    struct WheelReplay {
        cursor_drift: f32,
        chrome_drift: f32,
        text_drift: f32,
        hit_misses: usize,
        outside_hits: usize,
        zoom: (f32, f32),
        pan: ((f32, f32), (f32, f32)),
    }

    /// Replay real ctrl+wheel events at one fractional anchor and measure every
    /// screen-space consumer against the document point under the cursor:
    /// frame edge, selection chrome, text label size and the hit test on the
    /// painted corner and just outside it.
    fn wheel_replay(view: &gpui::Entity<EditorView>, cx: &mut gpui::VisualTestContext,
        anchor: Point<Pixels>, node_id: &str, text_id: &str, steps: usize) -> WheelReplay
    {
        let stage_start = view.update(cx, |view, _| view.stage_origin.expect("canvas laid out"));
        let cursor_start = view.update(cx, |view, _| view.screen_to_document(anchor, view.stage_origin.unwrap()));
        let (zoom_start, pan_start) = view.update(cx, |view, _| (view.zoom, (f32::from(view.pan.x), f32::from(view.pan.y))));
        let text_start = view.update(cx, |view, _| {
            let node = view.history.document().nodes.iter().find(|node| node.id == text_id).unwrap();
            (node.width, node.height)
        });
        let mut replay = WheelReplay {
            cursor_drift: 0.0, chrome_drift: 0.0, text_drift: 0.0,
            hit_misses: 0, outside_hits: 0,
            zoom: (zoom_start, zoom_start), pan: (pan_start, pan_start),
        };
        for step in 0..2 * steps {
            let delta = if step < steps { -4.0 } else { 4.0 };
            cx.simulate_event(gpui::ScrollWheelEvent {
                position: anchor,
                delta: gpui::ScrollDelta::Pixels(point(px(0.0), px(delta))),
                modifiers: gpui::Modifiers { control: true, ..Default::default() },
                ..Default::default()
            });
            cx.run_until_parked();
            let (stage, cursor, frame, chrome, text, inside, outside) = view.update(cx, |view, _| {
                let stage = view.stage_origin.expect("canvas laid out");
                let document = view.history.document();
                let node = document.nodes.iter().find(|node| node.id == node_id).unwrap();
                let frame = view.node_bounds(node, stage);
                let selection = view.selection_bounds().unwrap();
                let chrome = Bounds::new(
                    point(stage.origin.x + view.pan.x + px(selection.0 * view.zoom),
                          stage.origin.y + view.pan.y + px(selection.1 * view.zoom)),
                    size(px(selection.2 * view.zoom), px(selection.3 * view.zoom)));
                let text = document.nodes.iter().find(|node| node.id == text_id)
                    .map(|node| (node.width, node.height)).unwrap();
                let corner = point(frame.origin.x + frame.size.width - px(0.75),
                                  frame.origin.y + frame.size.height - px(0.75));
                let (x, y) = view.screen_to_document(corner, stage);
                let inside = document.hit_test(x, y).map(|node| node.id.clone());
                let (x, y) = view.screen_to_document(corner + point(px(1.5), px(1.5)), stage);
                let outside = document.hit_test(x, y).map(|node| node.id.clone());
                (stage, view.screen_to_document(anchor, stage), frame, chrome, text, inside, outside)
            });
            assert_eq!(stage.size, stage_start.size, "stage size changed at step {step}");
            assert!((f32::from(stage.origin.y) - f32::from(stage_start.origin.y)).abs() < 0.01,
                "stage origin moved vertically at step {step}: {} vs {}",
                f32::from(stage.origin.y), f32::from(stage_start.origin.y));
            replay.cursor_drift = replay.cursor_drift
                .max((cursor.0 - cursor_start.0).abs())
                .max((cursor.1 - cursor_start.1).abs());
            replay.chrome_drift = replay.chrome_drift
                .max((f32::from(chrome.origin.x) - f32::from(frame.origin.x)).abs())
                .max((f32::from(chrome.origin.y) - f32::from(frame.origin.y)).abs())
                .max((f32::from(chrome.size.width) - f32::from(frame.size.width)).abs())
                .max((f32::from(chrome.size.height) - f32::from(frame.size.height)).abs());
            replay.text_drift = replay.text_drift
                .max((text.0 - text_start.0).abs())
                .max((text.1 - text_start.1).abs());
            if inside.as_deref() != Some(node_id) { replay.hit_misses += 1; }
            if outside.as_deref() == Some(node_id) { replay.outside_hits += 1; }
        }
        let (zoom_end, pan_end) = view.update(cx, |view, _| (view.zoom, (f32::from(view.pan.x), f32::from(view.pan.y))));
        replay.zoom.1 = zoom_end;
        replay.pan.1 = pan_end;
        replay
    }

    /// Synthetic internal replay (GPUI test window, DPR 2): three fractional,
    /// off-center anchors, thirty ctrl+wheel zoom-in and thirty zoom-out steps
    /// each, then the raster settle handoff. No real pointer or touch input.
    #[gpui::test]
    fn wheel_zoom_replay_keeps_anchor_frame_selection_and_hit_aligned(cx: &mut gpui::TestAppContext) {
        let (view, mut cx) = gesture_view(cx);
        let origin = stage_origin(&view, &mut cx);
        let node_id = view.update(cx, |view, _| view.selected[0].clone());
        let text_id = view.update(cx, |view, cx| {
            let id = view.history.document_mut().add(Node::text(200.0, 120.0, "Label 标签"));
            view.needs_text_measure = true;
            cx.notify();
            id
        });
        cx.run_until_parked();
        let document_start = view.update(cx, |view, _| serde_json::to_value(view.history.document()).unwrap());
        let stage = view.update(cx, |view, _| view.stage_origin.unwrap());
        let anchors = [
            point(origin.x + px(137.25), origin.y + px(83.75)),
            point(origin.x + px(24.5), origin.y + px(211.75)),
            point(origin.x + stage.size.width - px(31.25), origin.y + stage.size.height - px(19.5)),
        ];
        for anchor in anchors {
            let replay = wheel_replay(&view, &mut cx, anchor, &node_id, &text_id, 30);
            eprintln!(
                "wheel replay at ({:.2},{:.2}): cursor {:.5} px, chrome {:.5} px, text {:.4} doc px, misses {}, outside {}, zoom {:.6} -> {:.6}, pan ({:.4},{:.4}) -> ({:.4},{:.4})",
                f32::from(anchor.x), f32::from(anchor.y), replay.cursor_drift, replay.chrome_drift,
                replay.text_drift, replay.hit_misses, replay.outside_hits,
                replay.zoom.0, replay.zoom.1, replay.pan.0.0, replay.pan.0.1, replay.pan.1.0, replay.pan.1.1);
            assert!(replay.cursor_drift < 0.05, "cursor point drifted {} px", replay.cursor_drift);
            assert!(replay.chrome_drift < 0.05, "selection chrome drifted {} px from the frame edge", replay.chrome_drift);
            assert!(replay.text_drift < 0.05, "text label size changed {} doc px across zoom", replay.text_drift);
            assert_eq!(replay.hit_misses, 0, "the hit test missed the node at its painted corner");
            assert_eq!(replay.outside_hits, 0, "the hit test found the node outside its painted edge");
            assert!((replay.zoom.1 - replay.zoom.0).abs() < 1e-4,
                "roundtrip zoom {} != {}", replay.zoom.1, replay.zoom.0);
            assert!((replay.pan.1.0 - replay.pan.0.0).abs() < 1e-2 && (replay.pan.1.1 - replay.pan.0.1).abs() < 1e-2,
                "roundtrip pan {:?} != {:?}", replay.pan.1, replay.pan.0);
        }

        // Raster handoff: a blend mode routes painting through the raster
        // preview, so cached tiles are stretched during the gesture and
        // replaced by sharp tiles at dpr*zoom after the debounce.
        // A blend mode routes painting through the raster preview without an
        // environment override, so the settle handoff is exercised in-process.
        view.update(cx, |view, cx| {
            let mut blended = Node::rect(260.0, 180.0, 60.0, 40.0);
            blended.extra.insert("blendMode".into(), Value::String("multiply".into()));
            view.history.document_mut().add(blended);
            cx.notify();
        });
        cx.run_until_parked();
        let document_before_raster = view.update(cx, |view, _| serde_json::to_value(view.history.document()).unwrap());
        view.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        let executor = cx.update(|_, cx| cx.background_executor().clone());
        executor.advance_clock(std::time::Duration::from_millis(300));
        cx.run_until_parked();
        let dpr = cx.update(|window, _| window.scale_factor());
        let (key_zoom, key_matches, scale, zoom, tiles) = view.update(cx, |view, _| {
            let key = view.raster_key.borrow().clone().expect("raster key after paint");
            let set = view.raster_tiles.borrow();
            let set = set.as_ref().expect("tiles installed");
            (f32::from_bits(key.zoom), key == set.key, set.scale, view.zoom, set.tiles.len())
        });
        eprintln!("raster settle: dpr {dpr}, zoom {zoom:.6}, key zoom {key_zoom:.6}, scale {scale:.6}, tiles {tiles}, key matches {key_matches}");
        assert!(key_matches, "installed tiles belong to the current camera");
        assert!((key_zoom - zoom).abs() < 1e-5, "raster key zoom {key_zoom} != camera {zoom}");
        assert!((scale - dpr * zoom).abs() < 1e-3, "settled tile scale {scale} != dpr*zoom {}", dpr * zoom);

        let anchor = point(origin.x + px(77.5), origin.y + px(45.25));
        let pan_before = view.update(cx, |view, _| (f32::from(view.pan.x), f32::from(view.pan.y)));
        cx.simulate_event(gpui::ScrollWheelEvent {
            position: anchor,
            delta: gpui::ScrollDelta::Pixels(point(px(0.0), px(-4.0))),
            modifiers: gpui::Modifiers { control: true, ..Default::default() },
            ..Default::default()
        });
        cx.run_until_parked();
        let (stretch, pan_mid) = view.update(cx, |view, _| {
            let set = view.raster_tiles.borrow();
            let set = set.as_ref().unwrap();
            (dpr * view.zoom / set.scale, (f32::from(view.pan.x), f32::from(view.pan.y)))
        });
        let executor = cx.update(|_, cx| cx.background_executor().clone());
        executor.advance_clock(std::time::Duration::from_millis(300));
        cx.run_until_parked();
        let (sharp, settled_scale, settled_zoom, pending, pan_after) = view.update(cx, |view, _| {
            let key = view.raster_key.borrow().clone().unwrap();
            let set = view.raster_tiles.borrow();
            let set = set.as_ref().unwrap();
            (key == set.key, set.scale, view.zoom,
             view.raster_pending.borrow().pending.is_none(),
             (f32::from(view.pan.x), f32::from(view.pan.y)))
        });
        eprintln!("raster handoff: stretch {stretch:.4}, sharp {sharp}, scale {settled_scale:.6}, dpr*zoom {:.6}, pending released {pending}, pan {:?} -> {:?}", dpr * settled_zoom, pan_before, pan_after);
        assert!((stretch - 1.0).abs() > 1e-4, "the gesture frame should show stretched tiles");
        assert!(sharp, "the settled tiles must match the camera key");
        assert!((settled_scale - dpr * settled_zoom).abs() < 1e-3, "settled scale {settled_scale} != dpr*zoom {}", dpr * settled_zoom);
        assert!(pending, "the render reservation is released");
        assert_ne!(pan_before, pan_mid, "the anchored zoom step must move the page origin");
        assert_eq!(pan_mid, pan_after, "the raster handoff must not move the page origin");

        let document_end = view.update(cx, |view, _| serde_json::to_value(view.history.document()).unwrap());
        assert_eq!(document_before_raster, document_end, "zooming must not mutate the document");
    }

    #[test]
    fn zoom_anchor_drift_stays_sub_pixel_across_a_long_sequence() {
        let origin = (13.0, 27.0);
        let position = (640.5, 360.25);
        let (mut zoom, mut pan) = (1.0, (0.0, 0.0));
        for step in 0..200 {
            let factor = if step % 3 == 0 { 0.9 } else { 1.1 };
            let before = ((position.0 - origin.0 - pan.0) / zoom,
                (position.1 - origin.1 - pan.1) / zoom);
            let (next_zoom, next_pan) = zoom_around(zoom, pan, position, origin, factor);
            let after = ((position.0 - origin.0 - next_pan.0) / next_zoom,
                (position.1 - origin.1 - next_pan.1) / next_zoom);
            assert!((before.0 - after.0).abs() < 0.01, "step {step}: {before:?} vs {after:?}");
            assert!((before.1 - after.1).abs() < 0.01, "step {step}: {before:?} vs {after:?}");
            zoom = next_zoom;
            pan = next_pan;
        }
    }
}
