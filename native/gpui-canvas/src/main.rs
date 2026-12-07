mod canvas_view;
mod detail_process;
mod detail_view;
#[cfg(target_os = "macos")]
mod pinch;
mod replay;
mod scene;
mod tiles;

use canvas_view::CanvasView;
use gpui::{
    App, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, prelude::*, px, size,
};
use replay::Replay;
use scene::Scene;
use std::{env, path::Path, process::ExitCode};

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let [path] = args.as_slice() else {
        eprintln!("Usage: voo-gpui-canvas <manifest.json>");
        return ExitCode::from(2);
    };
    let scene = match Scene::load(Path::new(path)) {
        Ok(scene) => scene,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::FAILURE;
        }
    };
    let coarse = &scene.levels[0];
    if coarse
        .tiles
        .iter()
        .map(|t| tiles::max_bytes(t, coarse.scale))
        .fold(0u64, u64::saturating_add)
        > tiles::CACHE_BYTES as u64
    {
        eprintln!("the coarsest level exceeds the 128 MiB decoded canvas cache");
        return ExitCode::FAILURE;
    }
    let detail = detail_process::Config::new(Path::new(path), scene.source_sha256.as_deref());
    let replay = Replay::from_env();
    eprintln!(
        "GPUI canvas: {} nodes, {} resolution levels",
        scene.node_count,
        scene.levels.len()
    );
    Application::new().run(move |cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1440.0), px(960.0)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            titlebar: replay.is_none().then(|| TitlebarOptions {
                title: Some("VOO GPUI Canvas".into()),
                ..Default::default()
            }),
            focus: replay.is_none(),
            ..Default::default()
        };
        cx.open_window(options, move |window, cx| {
            cx.new(|cx| CanvasView::new(scene, replay, detail, window, cx))
        })
        .expect("create GPUI canvas window");
        cx.on_window_closed(|cx| {
            if cx.windows().is_empty() {
                cx.quit()
            }
        })
        .detach();
    });
    ExitCode::SUCCESS
}
