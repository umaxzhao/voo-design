//! Opt-in, in-process camera replay. Timestamps are GPUI paint callbacks and
//! CPU submissions. GPU presentation and physical input have separate clocks.
use crate::scene::Camera;
use serde::Serialize;
use std::{
    env,
    fs::File,
    io::{BufWriter, Write},
    time::{Duration, Instant},
};

#[derive(Serialize)]
struct Frame {
    phase: &'static str,
    start_ms: f64,
    submit_ms: f64,
    zoom: f32,
    offset: [f32; 2],
    visible_tiles: usize,
    ready_tiles: usize,
}

pub struct Replay {
    output: BufWriter<File>,
    scenario: String,
    opened: Instant,
    drawn: Instant,
    started: Option<Instant>,
    low_ready: Option<Instant>,
    high_ready: Option<Instant>,
    reversed: bool,
    gesture_frame: usize,
    phase: &'static str,
    viewport: [f32; 2],
    frames: Vec<Frame>,
}

impl Replay {
    pub fn from_env() -> Option<Self> {
        let path = env::var_os("VOO_GPUI_REPLAY")?;
        let scenario = env::var("VOO_GPUI_SCENARIO").unwrap_or_else(|_| "cold".into());
        assert!(
            matches!(scenario.as_str(), "cold" | "reverse" | "gestures"),
            "expected cold, reverse, or gestures"
        );
        let output = File::create_new(path).expect("create a new GPUI replay report");
        let now = Instant::now();
        Some(Self {
            output: BufWriter::new(output),
            scenario,
            opened: now,
            drawn: now,
            started: None,
            low_ready: None,
            high_ready: None,
            reversed: false,
            gesture_frame: 0,
            phase: "fit",
            viewport: [0.; 2],
            frames: Vec::new(),
        })
    }

    pub fn before_paint(&mut self, camera: &mut Camera, w: f32, h: f32) {
        self.drawn = Instant::now();
        self.viewport = [w, h];
        let (x, y) = (w * 0.5, h * 0.5);
        if self.frames.is_empty() {
            camera.zoom_at(0.07, x, y);
            // The same authored document coordinates as the WebKit replay.
            camera.pan(
                x - 1450. * camera.zoom - camera.x,
                y - 1250. * camera.zoom - camera.y,
            );
        }
        if self.started.is_none() {
            if self
                .low_ready
                .is_some_and(|t| t.elapsed() >= Duration::from_millis(250))
            {
                self.started = Some(self.drawn);
                self.phase = "zoom-jump";
                camera.zoom_at(1.04, x, y);
                if self.scenario == "reverse" {
                    camera.pan(-128., 0.);
                }
            }
            return;
        }
        self.phase = "settle";
        if self.scenario == "reverse"
            && !self.reversed
            && self.started.unwrap().elapsed() >= Duration::from_millis(100)
        {
            self.phase = "reverse-pan";
            self.reversed = true;
            camera.pan(128., 0.);
        }
        if self.scenario == "gestures"
            && self
                .high_ready
                .is_some_and(|t| t.elapsed() >= Duration::from_millis(250))
        {
            let i = self.gesture_frame;
            if i < 64 {
                self.phase = "zoom";
                let step: f32 = if i < 32 { -0.054 } else { 0.054 };
                camera.zoom_at(camera.zoom * step.exp(), 0.55 * w, y);
            } else if i < 128 {
                self.phase = "pan";
                let step = if i < 96 { -128. } else { 128. };
                camera.pan(step, step * 0.2);
            }
            self.gesture_frame += 1;
        }
    }

    pub fn after_paint(&mut self, camera: &Camera, visible: usize, ready: usize) -> bool {
        let end = Instant::now();
        let complete = visible > 0 && ready == visible;
        if complete {
            if self.started.is_none() {
                self.low_ready.get_or_insert(end);
            } else if self.scenario != "reverse" || self.reversed {
                self.high_ready.get_or_insert(end);
            }
        }
        self.frames.push(Frame {
            phase: self.phase,
            start_ms: (self.drawn - self.opened).as_secs_f64() * 1000.,
            submit_ms: (end - self.opened).as_secs_f64() * 1000.,
            zoom: camera.zoom,
            offset: [camera.x, camera.y],
            visible_tiles: visible,
            ready_tiles: ready,
        });
        // Keep the three-second cold window aligned with the WebKit probe.
        let done = complete
            && self.high_ready.is_some()
            && match self.scenario.as_str() {
                "gestures" => self.gesture_frame >= 132,
                _ => self
                    .started
                    .is_some_and(|t| t.elapsed() >= Duration::from_secs(3)),
            };
        if !done && self.opened.elapsed() < Duration::from_secs(20) {
            return false;
        }
        let report = serde_json::json!({
            "scenario": self.scenario, "complete": done, "viewport_points": self.viewport,
            "clock": "GPUI paint callback using monotonic time; synthetic camera actions in paint",
            "frames": self.frames,
        });
        serde_json::to_writer(&mut self.output, &report).expect("write GPUI replay");
        writeln!(self.output)
            .and_then(|_| self.output.flush())
            .expect("flush GPUI replay");
        true
    }
}
