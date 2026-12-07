use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct DesktopUpdates(Mutex<Phase>);

#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    Downloading,
    Ready(Update, Vec<u8>),
    Installing,
}

impl Phase {
    fn label(&self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Downloading => "available",
            Self::Ready(..) => "downloaded",
            Self::Installing => "installing",
        }
    }
}

fn set_phase(app: &AppHandle, next: Phase) {
    if let Ok(mut state) = app.state::<DesktopUpdates>().0.lock() {
        *state = next;
    }
}

async fn stage_update(app: &AppHandle) -> Result<(), String> {
    // A ready update stays available while the user finishes working.
    if desktop_update_status(app.state())? != "idle" {
        return Ok(());
    }
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|error| error.to_string())?;
    let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
        return Ok(());
    };
    if update.download_url.scheme() != "https" {
        return Err("Desktop update downloads require HTTPS".into());
    }
    set_phase(app, Phase::Downloading);
    match update.download(|_, _| {}, || {}).await {
        Ok(bytes) => set_phase(app, Phase::Ready(update, bytes)),
        Err(error) => {
            set_phase(app, Phase::Idle);
            return Err(error.to_string());
        }
    }
    Ok(())
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        loop {
            if let Err(error) = stage_update(&app).await {
                eprintln!("VOO desktop update: {error}");
            }
            tokio::time::sleep(Duration::from_secs(60 * 60 * 4)).await;
        }
    });
}

#[tauri::command]
pub fn desktop_update_status(state: State<'_, DesktopUpdates>) -> Result<&'static str, String> {
    state
        .0
        .lock()
        .map(|phase| phase.label())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn install_desktop_update(app: AppHandle) -> Result<(), String> {
    let (update, bytes) = {
        let state = app.state::<DesktopUpdates>();
        let mut phase = state.0.lock().map_err(|error| error.to_string())?;
        match std::mem::replace(&mut *phase, Phase::Installing) {
            Phase::Ready(update, bytes) => (update, bytes),
            other => {
                *phase = other;
                return Err("The desktop update has not finished downloading".into());
            }
        }
    };
    let (update, bytes, result) = tauri::async_runtime::spawn_blocking(move || {
        let result = update.install(&bytes);
        (update, bytes, result)
    })
    .await
    .map_err(|error| {
        set_phase(&app, Phase::Idle);
        error.to_string()
    })?;
    if let Err(error) = result {
        set_phase(&app, Phase::Ready(update, bytes));
        return Err(error.to_string());
    }
    app.request_restart();
    Ok(())
}
