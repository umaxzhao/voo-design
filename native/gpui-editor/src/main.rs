mod boolean;
mod document;
mod psd;
mod recents;
mod svg_import;
mod text_measure;
mod view;
mod voo;
#[cfg(target_os = "macos")]
mod canvas_layers;

use gpui::{
    App, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, prelude::*, px, size,
};
use std::path::PathBuf;
use std::process::ExitCode;
use view::EditorView;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--export-svg") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --export-svg <input.voo> <output.svg>");
            return ExitCode::FAILURE;
        };
        return match voo::Project::open(input).and_then(|project| {
            std::fs::write(output, view::document_to_svg(&project.document, &project.assets))
                .map_err(|error| error.to_string())
        }) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--render-psd") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --render-psd <input.psd> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(1.0);
        return match std::fs::read(input).map_err(|error| error.to_string())
            .and_then(|bytes| psd::import_psd(&bytes))
            .and_then(|(document, assets)| view::document_to_png(&document, &assets, scale))
            .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--render-svg") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --render-svg <input.svg> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(2.0);
        return match std::fs::read_to_string(input)
            .map_err(|error| error.to_string())
            .and_then(|text| svg_import::import_svg(&text))
            .and_then(|(document, assets)| view::document_to_png(&document, &assets, scale))
            .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    if args.get(1).map(String::as_str) == Some("--export-png") {
        let (Some(input), Some(output)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: voo-gpui-editor --export-png <input.voo> <output.png> [scale]");
            return ExitCode::FAILURE;
        };
        let scale = args.get(4).and_then(|value| value.parse::<f32>().ok()).unwrap_or(2.0);
        return match voo::Project::open(input).and_then(|project| {
            view::document_to_png(&project.document, &project.assets, scale)
                .and_then(|bytes| std::fs::write(output, bytes).map_err(|error| error.to_string()))
        }) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
        };
    }
    let path = std::env::args_os().nth(1).map(PathBuf::from);
    Application::new().run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1100.0), px(700.0)), cx);
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions {
                    title: Some("VOO Create Native".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
            move |window, cx| {
                let view = cx.new(|cx| EditorView::new(cx, path.clone()));
                window.focus(&view.read(cx).focus_handle());
                view
            },
        )
        .expect("create native editor window");
        cx.on_window_closed(|cx| {
            if cx.windows().is_empty() { cx.quit() }
        })
        .detach();
    });
    ExitCode::SUCCESS
}
