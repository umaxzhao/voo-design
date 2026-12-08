#[cfg(target_os = "macos")]
use crate::pinch;
use crate::replay::Replay;
use crate::scene::{Camera, Rect, Scene};
use crate::tiles::{self, Image, Key};
use crate::{
    detail_process::Config,
    detail_view::{DetailView, Viewport},
};
use gpui::{
    Bounds, ContentMask, Context, IntoElement, MouseButton, Pixels, Point, Render,
    ScrollWheelEvent, Window, canvas, div, point, prelude::*, px, rgb, size,
};
use std::collections::{HashMap, HashSet};

pub(super) struct CanvasView {
    scene: Scene,
    camera: Option<Camera>,
    origin: Point<Pixels>,
    drag: Option<Point<Pixels>>,
    images: HashMap<Key, Image>,
    errors: HashSet<Key>,
    bytes: usize,
    frame: u64,
    loading: bool,
    replay: Option<Replay>,
    pub(super) detail: DetailView,
    #[cfg(target_os = "macos")]
    _pinch: Option<pinch::Monitor>,
}

impl CanvasView {
    #[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
    pub(super) fn new(
        scene: Scene,
        replay: Option<Replay>,
        detail: Option<Config>,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Self {
        #[cfg(target_os = "macos")]
        let monitor = pinch::install(window).map(|(monitor, recv)| {
            cx.spawn(async move |view, cx| {
                while let Ok(pinch) = recv.recv().await {
                    if view
                        .update(cx, |view, cx| {
                            view.zoom(pinch.factor, point(px(pinch.x), px(pinch.y)), cx)
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            })
            .detach();
            monitor
        });
        Self {
            scene,
            camera: None,
            origin: Point::default(),
            drag: None,
            images: HashMap::new(),
            errors: HashSet::new(),
            bytes: 0,
            frame: 0,
            loading: false,
            replay,
            detail: DetailView::new(detail),
            #[cfg(target_os = "macos")]
            _pinch: monitor,
        }
    }

    fn zoom(&mut self, factor: f32, at: Point<Pixels>, cx: &mut Context<Self>) {
        if let Some(camera) = self.camera.as_mut() {
            let local = at - self.origin;
            camera.zoom_at(camera.zoom * factor, local.x.into(), local.y.into());
            cx.notify();
        }
    }

    fn on_wheel(&mut self, event: &ScrollWheelEvent, _: &mut Window, cx: &mut Context<Self>) {
        let delta = event.delta.pixel_delta(px(32.0));
        if event.modifiers.control || event.modifiers.platform {
            self.zoom((f32::from(delta.y) / 100.0).exp(), event.position, cx);
        } else if let Some(camera) = self.camera.as_mut() {
            camera.pan(delta.x.into(), delta.y.into());
            cx.notify();
        }
    }

    fn visible_keys(&self, level: usize, view: Rect) -> Vec<Key> {
        self.scene.levels[level]
            .visible(view)
            .map(|(i, _)| (level, i))
            .collect()
    }

    // The coarse view is requested first. Only one small batch is in flight, so reversing
    // direction replaces the previous viewport's pending demand on the following paint.
    fn request(&mut self, keys: &[Key], cx: &mut Context<Self>) {
        if self.loading {
            return;
        }
        let jobs: Vec<_> = keys
            .iter()
            .filter(|k| !self.images.contains_key(k) && !self.errors.contains(k))
            .take(4)
            .map(|&(l, i)| {
                let level = &self.scene.levels[l];
                let tile = &level.tiles[i];
                (
                    (l, i),
                    tile.file.clone(),
                    tiles::expected_size(tile, level.scale),
                )
            })
            .collect();
        if jobs.is_empty() {
            return;
        }
        self.loading = true;
        let task = cx.background_executor().spawn(async move {
            jobs.into_iter()
                .map(|(key, path, size)| (key, tiles::load(&path, size)))
                .collect::<Vec<_>>()
        });
        cx.spawn(async move |view, cx| {
            let loaded = task.await;
            let _ = view.update(cx, |view, cx| {
                view.loading = false;
                for (key, image) in loaded {
                    match image {
                        Ok(image) => {
                            view.bytes += image.bytes;
                            view.images.insert(key, image);
                        }
                        Err(error) => {
                            eprintln!("{error}");
                            view.errors.insert(key);
                        }
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn evict(&mut self, window: &mut Window) {
        if self.bytes <= tiles::CACHE_BYTES {
            return;
        }
        let mut stale: Vec<_> = self
            .images
            .iter()
            .filter(|(_, image)| image.used != self.frame)
            .map(|(key, image)| (*key, image.used))
            .collect();
        stale.sort_unstable_by_key(|(_, last)| *last);
        for (key, _) in stale {
            if self.bytes <= tiles::CACHE_BYTES {
                break;
            }
            if let Some(image) = self.images.remove(&key) {
                self.bytes -= image.bytes;
                for data in [image.data, image.guard] {
                    if let Err(error) = window.drop_image(data) {
                        eprintln!("could not release tile {key:?}: {error}");
                    }
                }
            }
        }
    }

    fn paint(&mut self, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let (width, height) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        self.origin = bounds.origin;
        let camera = self
            .camera
            .get_or_insert_with(|| Camera::fit(self.scene.fit_bounds(), width, height));
        if let Some(replay) = &mut self.replay {
            replay.before_paint(camera, width, height);
        }
        let camera = *camera;
        let world = camera.view(width, height);
        let scale = window.scale_factor();
        let coarse = self.visible_keys(0, world);
        let coarse_bytes = self.scene.levels[0]
            .tiles
            .iter()
            .map(|t| tiles::max_bytes(t, self.scene.levels[0].scale))
            .fold(0u64, u64::saturating_add);
        let mut target = self.scene.level_for(camera.zoom, scale);
        let desired = loop {
            let keys = self.visible_keys(target, world);
            let bytes = keys
                .iter()
                .map(|&(l, i)| {
                    let level = &self.scene.levels[l];
                    tiles::max_bytes(&level.tiles[i], level.scale)
                })
                .fold(coarse_bytes, u64::saturating_add);
            if target == 0 || bytes <= tiles::CACHE_BYTES as u64 {
                break keys;
            }
            target -= 1;
        };
        let detail_view = if desired.is_empty() {
            None
        } else {
            Viewport::high_detail(camera, bounds, scale, self.scene.levels[target].scale)
        };
        self.detail
            .update(detail_view, self.replay.is_some(), window, cx);
        self.frame += 1;
        let coarse_ready = coarse
            .iter()
            .all(|k| self.images.contains_key(k) || self.errors.contains(k));
        self.request(if coarse_ready { &desired } else { &coarse }, cx);

        // Draw one resolution at a time. Overpainting a detailed transparent tile on an
        // existing overview would composite the same semi-transparent content twice.
        let target_ready = desired.iter().all(|k| self.images.contains_key(k));
        let (level, draw) = if target_ready {
            (target, &desired)
        } else {
            (0, &coarse)
        };
        for key in desired.iter().chain(coarse.iter()) {
            if let Some(image) = self.images.get_mut(key) {
                image.used = self.frame;
            }
        }
        let mut painted = 0;
        let mut sharp = false;
        let snap = |value: f32| px((value * scale).round() / scale);
        window.with_content_mask(Some(ContentMask { bounds }), |window| {
            if let Some(submitted) = self.detail.paint(bounds, window) {
                sharp = submitted;
                if !submitted {
                    self.detail.discard(window);
                    cx.notify();
                }
                return;
            }
            for &key in draw {
                let Some(image) = self.images.get_mut(&key) else {
                    continue;
                };
                let world = self.scene.levels[key.0].tiles[key.1].rect;
                let rect = camera.project(world);
                let x = f32::from(bounds.origin.x) + rect.x;
                let y = f32::from(bounds.origin.y) + rect.y;
                // Adjacent tiles share rounded device-pixel edges through fractional camera moves.
                let origin = point(snap(x), snap(y));
                let extent = size(
                    snap(
                        f32::from(bounds.origin.x)
                            + (world.x + world.width) * camera.zoom
                            + camera.x,
                    ) - origin.x,
                    snap(
                        f32::from(bounds.origin.y)
                            + (world.y + world.height) * camera.zoom
                            + camera.y,
                    ) - origin.y,
                );
                if extent.width <= px(0.0) || extent.height <= px(0.0) {
                    continue;
                }
                image.used = self.frame;
                let tile_bounds = Bounds::new(origin, extent);
                let (source_w, source_h) = image.source_size;
                let pad = size(
                    snap(f32::from(extent.width) / source_w as f32),
                    snap(f32::from(extent.height) / source_h as f32),
                );
                // Keep exact texel centers when sampling at 1:1 or smaller. When
                // magnifying, the guard texels keep atlas neighbours out of the filter.
                let magnified = f32::from(extent.width) * scale > source_w as f32
                    || f32::from(extent.height) * scale > source_h as f32;
                let result = if magnified {
                    let padded_bounds = Bounds::new(
                        point(origin.x - pad.width, origin.y - pad.height),
                        size(
                            extent.width + pad.width * 2.,
                            extent.height + pad.height * 2.,
                        ),
                    );
                    window.with_content_mask(
                        Some(ContentMask {
                            bounds: tile_bounds,
                        }),
                        |window| {
                            window.paint_image(
                                padded_bounds,
                                Default::default(),
                                image.guard.clone(),
                                0,
                                false,
                            )
                        },
                    )
                } else {
                    window.paint_image(
                        tile_bounds,
                        Default::default(),
                        image.data.clone(),
                        0,
                        false,
                    )
                };
                match result {
                    Ok(()) => painted += 1,
                    Err(error) => eprintln!("failed to submit tile {key:?}: {error}"),
                }
            }
        });
        if painted > 0 && detail_view.is_none() {
            self.detail.prewarm(camera, cx);
        }
        self.evict(window);
        if let Some(replay) = &mut self.replay {
            if replay.after_paint(
                &camera,
                desired.len(),
                if sharp {
                    desired.len()
                } else if level == target {
                    painted
                } else {
                    0
                },
                if sharp { self.detail.evidence() } else { None },
            ) {
                cx.quit();
            } else {
                window.request_animation_frame();
            }
        }
    }
}

impl Render for CanvasView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let view = cx.weak_entity();
        div()
            .size_full()
            .bg(rgb(0x525252))
            .border_2()
            .border_color(rgb(0xb2ffd6))
            .on_scroll_wheel(cx.listener(Self::on_wheel))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|view, event: &gpui::MouseDownEvent, _, _| {
                    view.drag = Some(event.position);
                }),
            )
            .on_mouse_move(cx.listener(|view, event: &gpui::MouseMoveEvent, _, cx| {
                if event.dragging() {
                    if let (Some(last), Some(camera)) =
                        (view.drag.replace(event.position), view.camera.as_mut())
                    {
                        let delta = event.position - last;
                        camera.pan(delta.x.into(), delta.y.into());
                        cx.notify();
                    }
                } else {
                    view.drag = None;
                }
            }))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|view, _, _, _| view.drag = None),
            )
            .on_mouse_up_out(
                MouseButton::Left,
                cx.listener(|view, _, _, _| view.drag = None),
            )
            .child(
                canvas(
                    |_, _, _| {},
                    move |bounds, _, window, cx| {
                        let _ = view.update(cx, |canvas, cx| canvas.paint(bounds, window, cx));
                    },
                )
                .size_full(),
            )
    }
}
