mod document;
mod view;
mod voo;

use gpui::{
    App, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, prelude::*, px, size,
};
use std::path::PathBuf;
use std::process::ExitCode;
use view::EditorView;

fn main() -> ExitCode {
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
