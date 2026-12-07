//! A sharp frame is valid only at its exact physical sampling grid.
use crate::canvas_view::CanvasView;
use crate::detail_process::{Config, DetailFrame, Session};
use crate::scene::Camera;
use gpui::{Bounds, Context, Pixels, Task, Window, point, px, size};
use serde::Serialize;
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(super) struct Viewport {
    x: f64,
    y: f64,
    scale: f64,
    pub width: u32,
    pub height: u32,
}

impl Viewport {
    pub fn high_detail(
        camera: Camera,
        bounds: Bounds<Pixels>,
        device: f32,
        tile_density: f32,
    ) -> Option<Self> {
        let scale = f64::from(camera.zoom) * f64::from(device);
        if !scale.is_finite() || scale <= f64::from(tile_density) {
            return None;
        }
        let device = f64::from(device);
        let left = f64::from(f32::from(bounds.origin.x));
        let top = f64::from(f32::from(bounds.origin.y));
        let (sx, sy) = ((left * device).round(), (top * device).round());
        let width =
            (((left + f64::from(f32::from(bounds.size.width))) * device).round() - sx) as u32;
        let height =
            (((top + f64::from(f32::from(bounds.size.height))) * device).round() - sy) as u32;
        if width == 0
            || height == 0
            || width > 8192
            || height > 8192
            || u64::from(width) * u64::from(height) > 16_777_216
        {
            return None;
        }
        let x = (sx / device - left - f64::from(camera.x)) / f64::from(camera.zoom);
        let y = (sy / device - top - f64::from(camera.y)) / f64::from(camera.zoom);
        (x.is_finite() && y.is_finite()).then_some(Self {
            x,
            y,
            scale,
            width,
            height,
        })
    }
}

pub(super) struct DetailView {
    config: Option<Config>,
    session: Option<Session>,
    desired: Option<Viewport>,
    timer: Option<Task<()>>,
    warm_timer: Option<Task<()>>,
    warm_camera: Option<Camera>,
    warm_started: bool,
    settled: bool,
    busy: bool,
    attempted: bool,
    frame: Option<DetailFrame>,
}

impl DetailView {
    pub fn new(config: Option<Config>) -> Self {
        Self {
            config,
            session: None,
            desired: None,
            timer: None,
            warm_timer: None,
            warm_camera: None,
            warm_started: false,
            settled: false,
            busy: false,
            attempted: false,
            frame: None,
        }
    }

    pub fn update(
        &mut self,
        desired: Option<Viewport>,
        trace: bool,
        window: &mut Window,
        cx: &mut Context<CanvasView>,
    ) {
        if self.config.is_none() {
            return;
        }
        if self.desired != desired {
            self.timer = None;
            self.desired = desired;
            self.settled = false;
            self.attempted = false;
            self.discard(window);
            if desired.is_some() {
                if !self.warm_started {
                    self.warm_timer = None;
                    self.warm_camera = None;
                }
                let delay = cx.background_executor().timer(Duration::from_millis(120));
                self.timer = Some(cx.spawn(async move |weak, cx| {
                    delay.await;
                    let _ = weak.update(cx, |view, cx| {
                        if view.detail.desired == desired {
                            view.detail.settled = true;
                            cx.notify();
                        }
                    });
                }));
            }
        }
        let Some(key) = desired else { return };
        if !self.settled || self.busy || self.attempted {
            return;
        }
        self.busy = true;
        self.attempted = true;
        self.warm_started = true;
        self.warm_timer = None;
        let session = self.session.take();
        let config = self.config.clone().expect("configured detail renderer");
        let work = cx.background_executor().spawn(async move {
            let mut session = match session {
                Some(session) => session,
                None => Session::open(&config)?,
            };
            let frame = session.render(key, trace)?;
            Ok::<_, String>((session, frame))
        });
        cx.spawn(async move |weak, cx| {
            let result = work.await;
            let _ = weak.update(cx, |view, cx| {
                let detail = &mut view.detail;
                detail.busy = false;
                match result {
                    Ok((session, frame)) => {
                        detail.session = Some(session);
                        detail.accept(key, frame);
                    }
                    Err(error) => eprintln!("GPUI source detail: {error}"),
                }
                // Start the latest settled view, or submit the exact completed frame.
                if detail.desired.is_some() && detail.settled {
                    cx.notify();
                }
            });
        })
        .detach();
    }

    pub fn prewarm(&mut self, camera: Camera, cx: &mut Context<CanvasView>) {
        if self.warm_started || self.config.is_none() || self.warm_camera == Some(camera) {
            return;
        }
        self.warm_camera = Some(camera);
        let delay = cx.background_executor().timer(Duration::from_millis(650));
        self.warm_timer = Some(cx.spawn(async move |weak, cx| {
            delay.await;
            let task = weak
                .update(cx, |view, cx| {
                    let detail = &mut view.detail;
                    if detail.warm_started || detail.desired.is_some() {
                        return None;
                    }
                    detail.warm_started = true;
                    detail.busy = true;
                    let config = detail.config.clone()?;
                    Some(
                        cx.background_executor()
                            .spawn(async move { Session::open(&config) }),
                    )
                })
                .ok()
                .flatten();
            if let Some(work) = task {
                let result = work.await;
                let _ = weak.update(cx, |view, cx| {
                    let detail = &mut view.detail;
                    detail.busy = false;
                    match result {
                        Ok(session) => detail.session = Some(session),
                        Err(error) => eprintln!("GPUI detail warm-up: {error}"),
                    }
                    if detail.desired.is_some() && detail.settled {
                        cx.notify();
                    }
                });
            }
        }));
    }

    fn accept(&mut self, key: Viewport, frame: DetailFrame) {
        if self.desired == Some(key) {
            self.frame = Some(frame);
            self.attempted = true;
        }
    }

    pub fn discard(&mut self, window: &mut Window) {
        if let Some(frame) = self.frame.take() {
            for patch in frame.patches {
                let _ = window.drop_image(patch.image);
            }
        }
    }

    pub fn paint(&self, bounds: Bounds<Pixels>, window: &mut Window) -> Option<bool> {
        if !self.settled {
            return None;
        }
        let frame = self.frame.as_ref()?;
        let device = window.scale_factor();
        let start_x = (f32::from(bounds.origin.x) * device).round();
        let start_y = (f32::from(bounds.origin.y) * device).round();
        for patch in &frame.patches {
            let area = Bounds::new(
                point(
                    px((start_x + patch.x as f32) / device),
                    px((start_y + patch.y as f32) / device),
                ),
                size(
                    px(patch.width as f32 / device),
                    px(patch.height as f32 / device),
                ),
            );
            if let Err(e) =
                window.paint_image(area, Default::default(), patch.image.clone(), 0, false)
            {
                eprintln!("failed to submit source detail: {e}");
                return Some(false);
            }
        }
        Some(true)
    }

    pub fn evidence(&self) -> Option<(Viewport, &str)> {
        Some((self.desired?, self.frame.as_ref()?.rgba_sha256.as_deref()?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn changing_zoom_or_pan_while_rendering_rejects_the_superseded_frame() {
        let original = Viewport {
            x: 3.0,
            y: 1.0,
            scale: 8.0,
            width: 200,
            height: 200,
        };
        let changed = Viewport {
            x: 3.015625,
            ..original
        };
        let frame = || DetailFrame {
            patches: Vec::new(),
            rgba_sha256: None,
        };
        let mut detail = DetailView::new(None);
        detail.desired = Some(changed);
        detail.accept(original, frame());
        assert!(detail.frame.is_none());
        detail.accept(changed, frame());
        assert!(detail.frame.is_some() && detail.attempted);
    }

    #[test]
    fn high_detail_follows_selected_tile_density_and_viewport_budget() {
        // On this 5K Retina viewport the source file needs 18 visible 2.08x
        // tiles. The cache selects its 1.04x level to fit in 128 MiB.
        let bounds = Bounds::new(point(px(0.), px(0.)), size(px(2560.), px(1440.)));
        let mut camera = Camera {
            zoom: 1.04,
            x: 0.,
            y: 0.,
        };
        let view = Viewport::high_detail(camera, bounds, 2., 1.04).unwrap();
        assert_eq!((view.width, view.height), (5120, 2880));
        camera.pan(90., -80.);
        assert!(Viewport::high_detail(camera, bounds, 2., 2.08).is_none());
        // 6K exceeds the service's 16 MP bound. Preserve the tile fallback.
        let large = Bounds::new(bounds.origin, size(px(3008.), px(1692.)));
        assert!(Viewport::high_detail(camera, large, 2., 1.04).is_none());
    }

    #[test]
    fn sharp_view_tracks_subpixel_pan_device_density_and_window_size() {
        let bounds = Bounds::new(point(px(2.), px(2.25)), size(px(100.5), px(90.25)));
        let mut camera = Camera {
            zoom: 1.04,
            x: -10.,
            y: 4.5,
        };
        assert!(Viewport::high_detail(camera, bounds, 2., 2.08).is_none());
        camera.zoom = 8.;
        let key = Viewport::high_detail(camera, bounds, 2., 2.08).unwrap();
        assert_eq!(
            (key.scale, key.x, key.y, key.width, key.height),
            (16., 1.25, -0.53125, 201, 180)
        );
        camera.pan(0.125, 0.);
        assert_ne!(Viewport::high_detail(camera, bounds, 2., 2.08), Some(key));
        assert_ne!(Viewport::high_detail(camera, bounds, 1., 2.08), Some(key));
        assert!(
            Viewport::high_detail(
                camera,
                Bounds::new(bounds.origin, size(px(9000.), px(2.))),
                1.,
                2.08
            )
            .is_none()
        );
    }
}
