#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, State};

mod cli_pipe;
mod editor_exit;
mod workspace;

#[derive(Default)]
struct PendingVooFiles(Mutex<Vec<PathBuf>>);

#[tauri::command]
fn take_pending_voo_files(state: State<'_, PendingVooFiles>) -> Result<Vec<PathBuf>, String> {
    state.0.lock().map(|mut paths| std::mem::take(&mut *paths))
        .map_err(|error| error.to_string())
}

struct ManagedEngine {
    child: Mutex<Option<Child>>,
}

impl ManagedEngine {
    fn stop_inner(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

struct GatewayProcess {
    child: Child,
    stdin: std::process::ChildStdin,
    replies: std::sync::mpsc::Receiver<Value>,
    next_id: u64,
}

const GATEWAY_REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

fn gateway_debug_path() -> PathBuf {
    std::env::var_os("VOO_MCP_GATEWAY_DEBUG_LOG")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("voo-mcp-gateway-startup.log"))
}

fn gateway_debug(message: &str) {
    let path = gateway_debug_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let marker = std::env::current_exe().map(|exe| exe.display().to_string()).unwrap_or_default();
        let _ = writeln!(file, "[{}] [diag2 {marker}] {message}", std::process::id());
    }
}

fn relay_gateway_request(process: &mut GatewayProcess, op: String, arg: Option<Value>) -> Result<Value, String> {
    if let Ok(Some(_)) = process.child.try_wait() {
        return Err("MCP gateway exited".to_string());
    }
    process.next_id += 1;
    let id = process.next_id;
    writeln!(process.stdin, "{}", json!({ "id": id, "op": op, "arg": arg })).map_err(|error| error.to_string())?;
    process.stdin.flush().map_err(|error| error.to_string())?;
    let deadline = std::time::Instant::now() + GATEWAY_REQUEST_TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            let _ = process.child.kill();
            let _ = process.child.wait();
            return Err("MCP gateway timed out".to_string());
        }
        match process.replies.recv_timeout(remaining) {
            Ok(value) => {
                if value.get("id").and_then(Value::as_u64) != Some(id) {
                    continue;
                }
                if value.get("ok").and_then(Value::as_bool) == Some(true) {
                    return Ok(value.get("value").cloned().unwrap_or(Value::Null));
                }
                return Err(value.get("error").and_then(Value::as_str).unwrap_or("MCP gateway error").to_string());
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                let _ = process.child.kill();
                let _ = process.child.wait();
                return Err("MCP gateway timed out".to_string());
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                return Err("MCP gateway exited".to_string());
            }
        }
    }
}

struct ManagedGateway {
    process: Mutex<Option<GatewayProcess>>,
}

impl ManagedGateway {
    fn stop_inner(&self) {
        if let Ok(mut guard) = self.process.lock() {
            if let Some(mut process) = guard.take() {
                let _ = process.child.kill();
                let _ = process.child.wait();
            }
        }
    }
}

struct WriteSession {
    target: PathBuf,
    temp: PathBuf,
    file: fs::File,
    written: u64,
}

#[derive(Default)]
struct WriteSessions {
    inner: Mutex<(u64, HashMap<u64, WriteSession>)>,
}

#[tauri::command]
fn write_start(state: State<'_, WriteSessions>, file_path: String) -> Result<u64, String> {
    let target = PathBuf::from(&file_path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let mut guard = state.inner.lock().map_err(|error| error.to_string())?;
    guard.0 += 1;
    let id = guard.0;
    let file_name = target.file_name().and_then(|name| name.to_str()).unwrap_or("file");
    let temp = target.with_file_name(format!(".{file_name}.voo-part-{id}"));
    let file = fs::File::create(&temp).map_err(|error| error.to_string())?;
    guard.1.insert(id, WriteSession { target, temp, file, written: 0 });
    Ok(id)
}

#[tauri::command]
fn write_chunk(state: State<'_, WriteSessions>, request: tauri::ipc::Request<'_>) -> Result<u64, String> {
    let id = request
        .headers()
        .get("x-write-id")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .ok_or("MCP write: missing x-write-id header")?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("write_chunk expects a raw byte body".to_string()),
    };
    let mut guard = state.inner.lock().map_err(|error| error.to_string())?;
    let session = guard.1.get_mut(&id).ok_or("unknown write session")?;
    session.file.write_all(&bytes).map_err(|error| error.to_string())?;
    session.written += bytes.len() as u64;
    Ok(session.written)
}

#[tauri::command]
fn write_finish(state: State<'_, WriteSessions>, id: u64) -> Result<Value, String> {
    let (target, temp, written) = {
        let mut guard = state.inner.lock().map_err(|error| error.to_string())?;
        let mut session = guard.1.remove(&id).ok_or("unknown write session")?;
        session.file.flush().map_err(|error| error.to_string())?;
        drop(session.file);
        (session.target, session.temp, session.written)
    };
    fs::rename(&temp, &target).map_err(|error| {
        let _ = fs::remove_file(&temp);
        error.to_string()
    })?;
    Ok(json!({ "ok": true, "bytes": written, "path": target }))
}

#[tauri::command]
fn write_abort(state: State<'_, WriteSessions>, id: u64) -> Result<bool, String> {
    let temp = {
        let mut guard = state.inner.lock().map_err(|error| error.to_string())?;
        guard.1.remove(&id).map(|session| session.temp)
    };
    if let Some(temp) = temp {
        let _ = fs::remove_file(temp);
        Ok(true)
    } else {
        Ok(false)
    }
}

fn start_mcp_gateway(app: &tauri::AppHandle, state: &ManagedGateway) -> Result<(), String> {
    use tauri::path::BaseDirectory;
    gateway_debug("start_mcp_gateway");
    let packaged = app.path().resolve("mcp/tauri-mcp-gateway.mjs", BaseDirectory::Resource).ok();
    let script = packaged.clone().filter(|path| path.is_file());
    #[cfg(debug_assertions)]
    let script = script.or_else(|| {
        let resource = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/mcp/tauri-mcp-gateway.mjs");
        if resource.is_file() {
            return Some(resource);
        }
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/tauri-mcp-gateway.mjs");
        source.is_file().then_some(source)
    });
    let Some(script) = script else {
        gateway_debug(&format!("sidecar script missing packaged={packaged:?}"));
        return Err("MCP gateway sidecar script not found".to_string());
    };
    let Some(node) = find_binary("node") else {
        gateway_debug("node runtime not found");
        return Err("Node runtime not found".to_string());
    };
    let Ok(state_dir) = app.path().app_data_dir() else {
        gateway_debug("app_data_dir unavailable");
        return Err("MCP gateway app data directory unavailable".to_string());
    };
    let _ = fs::create_dir_all(&state_dir);
    gateway_debug(&format!("start node={node:?} script={script:?} app_data_dir={state_dir:?}"));
    let state_file = state_dir.join("mcp-gateway.json");
    let mut command = Command::new(node);
    if let Ok(search_path) = env::join_paths(extended_search_dirs()) {
        command.env("PATH", search_path);
    }
    let log_path = gateway_debug_path().with_file_name("sidecar.log");
    gateway_debug(&format!("sidecar stderr={log_path:?}"));
    let stderr = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map(Stdio::from)
        .unwrap_or_else(|_| Stdio::null());
    let mut child = match command
        .arg(script)
        .arg(state_file)
        .env("VOO_MCP_HTTP_PORT", "8791")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(stderr)
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            gateway_debug(&format!("sidecar spawn failed: {error}"));
            return Err(format!("MCP gateway sidecar failed to start: {error}"));
        }
    };
    gateway_debug(&format!("sidecar spawned pid={}", child.id()));
    let Some(stdin) = child.stdin.take() else {
        return Err("MCP gateway sidecar has no stdin".to_string());
    };
    let Some(stdout) = child.stdout.take() else {
        return Err("MCP gateway sidecar has no stdout".to_string());
    };
    let (sender, replies) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stdout);
        loop {
            let mut line = String::new();
            match std::io::BufRead::read_line(&mut reader, &mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => match serde_json::from_str::<Value>(line.trim()) {
                    Ok(value) => {
                        if sender.send(value).is_err() { break; }
                    }
                    Err(_) => continue,
                },
            }
        }
    });
    let mut guard = state.process.lock().map_err(|error| error.to_string())?;
    *guard = Some(GatewayProcess { child, stdin, replies, next_id: 0 });
    Ok(())
}

#[tauri::command]
fn mcp_gateway_ping() -> String {
    "pong".to_string()
}

#[tauri::command]
async fn mcp_gateway_request(app: tauri::AppHandle, op: String, arg: Option<Value>) -> Result<Value, String> {
    // The relay can block for seconds (gateway start or the canvas reconnect
    // grace), so keep it off the webview IPC/main thread.
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(mut log) = fs::OpenOptions::new().create(true).append(true)
            .open(std::env::temp_dir().join("voo-mcp-gateway-debug.log"))
        {
            let _ = writeln!(log, "request op={op} pid={}", std::process::id());
        }
        let state = app.state::<ManagedGateway>();
        // Drop a dead sidecar, then start a fresh one if needed.
        {
            let mut guard = state.process.lock().map_err(|error| error.to_string())?;
            if guard.as_mut().is_some_and(|process| matches!(process.child.try_wait(), Ok(Some(_)))) {
                let _ = guard.take();
            }
        }
        if state.process.lock().map(|guard| guard.is_none()).unwrap_or(false) {
            start_mcp_gateway(&app, &state)?;
        }
        let mut guard = state.process.lock().map_err(|error| error.to_string())?;
        let mut retried = false;
        loop {
            if guard.is_none() {
                drop(guard);
                start_mcp_gateway(&app, &state);
                guard = state.process.lock().map_err(|error| error.to_string())?;
            }
            let outcome = match guard.as_mut() {
                Some(process) => relay_gateway_request(process, op.clone(), arg.clone()),
                None => Err("MCP gateway is not running".to_string()),
            };
            match outcome {
                Ok(value) => return Ok(value),
                Err(error) => {
                    if let Some(mut process) = guard.take() {
                        let _ = process.child.kill();
                        let _ = process.child.wait();
                    }
                    let retryable = error.contains("pipe") || error.contains("os error 232") || error.contains("MCP gateway exited");
                    if (!retried && retryable) {
                        retried = true;
                        continue;
                    }
                    return Err(error);
                }
            }
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

fn extended_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(path_env) = env::var("PATH") {
        for entry in env::split_paths(&path_env) {
            if !entry.as_os_str().is_empty() {
                dirs.push(entry);
            }
        }
    }
    let home = env::var("HOME")
        .or_else(|_| env::var("USERPROFILE"))
        .unwrap_or_default();
    let extras = [
        "/Volumes/TD/env/npm-global/bin".to_string(),
        "/Volumes/TD/env/bin".to_string(),
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        "C:\\Program Files\\nodejs".to_string(),
        format!("{home}\\AppData\\Roaming\\npm"),
        format!("{home}/.npm-global/bin"),
        format!("{home}/.local/bin"),
        format!("{home}/.gemini/antigravity/bin"),
        format!("{home}/.volta/bin"),
        format!("{home}/.bun/bin"),
    ];
    for extra in extras {
        if !extra.is_empty() {
            let pb = PathBuf::from(extra);
            if !dirs.contains(&pb) {
                dirs.push(pb);
            }
        }
    }
    dirs
}

fn find_binary(name: &str) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let names = [
        format!("{name}.exe"),
        format!("{name}.cmd"),
        format!("{name}.bat"),
        name.to_string(),
    ];
    #[cfg(not(target_os = "windows"))]
    let names = [name.to_string()];

    for dir in extended_search_dirs() {
        for candidate_name in &names {
            let candidate = dir.join(candidate_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    // Login-shell fallback on macOS GUI launches where PATH is minimal.
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("/bin/zsh")
            .args(["-lc", &format!("command -v {name} 2>/dev/null")])
            .output()
        {
            if out.status.success() {
                let resolved = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !resolved.is_empty() {
                    let pb = PathBuf::from(resolved);
                    if pb.is_file() {
                        return Some(pb);
                    }
                }
            }
        }
    }
    None
}

fn http_get_json(port: u16, path: &str) -> Option<Value> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    let req = format!(
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://localhost:5173\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw).ok()?;
    let idx = raw.find("\r\n\r\n")?;
    let headers = &raw[..idx];
    if !headers.starts_with("HTTP/1.1 200") && !headers.starts_with("HTTP/1.0 200") {
        return None;
    }
    let body = raw[idx + 4..].trim();
    serde_json::from_str::<Value>(body).ok()
}

fn locate_local_engine_script() -> Option<PathBuf> {
    let exe_parent = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let candidates = [
        env::var("VOO_LOCAL_ENGINE_SCRIPT").ok().map(PathBuf::from),
        Some(PathBuf::from("/Volumes/TD/Projects/voo_design/scripts/voo-local-engine.mjs")),
        Some(PathBuf::from("C:\\Data\\voo_design\\scripts\\voo-local-engine.mjs")),
        env::current_dir()
            .ok()
            .map(|d| d.join("scripts/voo-local-engine.mjs")),
        exe_parent.as_ref().map(|d| d.join("scripts/voo-local-engine.mjs")),
        exe_parent
            .as_ref()
            .and_then(|d| d.parent())
            .map(|d| d.join("scripts/voo-local-engine.mjs")),
    ];
    for candidate in candidates.into_iter().flatten() {
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

#[tauri::command]
fn desktop_platform() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "darwin"
    }
    #[cfg(target_os = "windows")]
    {
        "win32"
    }
    #[cfg(target_os = "linux")]
    {
        "linux"
    }
}

#[tauri::command]
fn local_engine_status() -> Value {
    let endpoint = "http://127.0.0.1:1234";
    if let Some(health) = http_get_json(1234, "/health") {
        let caps = http_get_json(1234, "/capabilities");
        let models_res = http_get_json(1234, "/models");
        return json!({
            "serving": true,
            "mode": "reused",
            "endpoint": endpoint,
            "health": health,
            "capabilities": caps.as_ref().and_then(|c| c.get("capabilities")).cloned().unwrap_or(Value::Null),
            "runtimes": caps.as_ref().and_then(|c| c.get("runtimes")).cloned().unwrap_or(Value::Null),
            "modelsRoot": models_res.as_ref().and_then(|m| m.get("modelsRoot")).cloned().unwrap_or(Value::Null),
            "models": models_res.as_ref().and_then(|m| m.get("models")).cloned().unwrap_or_else(|| json!([])),
        });
    }
    json!({
        "serving": false,
        "mode": "stopped",
        "endpoint": endpoint,
        "health": Value::Null,
        "capabilities": Value::Null,
        "runtimes": Value::Null,
        "modelsRoot": Value::Null,
        "models": [],
    })
}

#[tauri::command]
fn local_engine_ensure_running(state: State<'_, ManagedEngine>) -> Value {
    let current = local_engine_status();
    if current.get("serving").and_then(Value::as_bool) == Some(true) {
        return current;
    }

    let Some(node_bin) = find_binary("node") else {
        return json!({
            "serving": false,
            "error": "node binary not found",
            "endpoint": "http://127.0.0.1:1234",
            "models": [],
        });
    };
    let Some(script) = locate_local_engine_script() else {
        return json!({
            "serving": false,
            "error": "local engine script not found",
            "endpoint": "http://127.0.0.1:1234",
            "models": [],
        });
    };

    if let Ok(mut guard) = state.child.lock() {
        let need_spawn = match guard.as_mut() {
            Some(child) => child.try_wait().ok().flatten().is_some(),
            None => true,
        };
        if need_spawn {
            if let Ok(child) = Command::new(&node_bin)
                .arg(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            {
                *guard = Some(child);
            }
        }
    }

    for _ in 0..25 {
        std::thread::sleep(Duration::from_millis(200));
        let probe = local_engine_status();
        if probe.get("serving").and_then(Value::as_bool) == Some(true) {
            return probe;
        }
    }
    local_engine_status()
}

#[tauri::command]
fn local_engine_stop(state: State<'_, ManagedEngine>) -> Value {
    state.stop_inner();
    local_engine_status()
}

#[derive(Serialize)]
struct CliStatusEntry {
    id: String,
    installed: bool,
    path: Option<String>,
    version: Option<String>,
}

fn probe_cli(cli_id: &str) -> CliStatusEntry {
    let bin_name = match cli_id {
        "codex" => "codex",
        "claude" => "claude",
        "gemini" => "gemini",
        "kimi" => "kimi",
        "antigravity" => "agy",
        "deepseek-harness" => "dsh",
        other => other,
    };
    let path_opt = find_binary(bin_name).or_else(|| {
        if cli_id == "antigravity" {
            find_binary("antigravity")
        } else if cli_id == "deepseek-harness" {
            find_binary("deepseek-harness")
        } else {
            None
        }
    });
    let Some(path) = path_opt else {
        return CliStatusEntry {
            id: cli_id.to_string(),
            installed: false,
            path: None,
            version: None,
        };
    };
    let version = Command::new(&path)
        .arg("--version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty());

    CliStatusEntry {
        id: cli_id.to_string(),
        installed: true,
        path: Some(path.to_string_lossy().to_string()),
        version,
    }
}

#[tauri::command]
fn cli_check_status(cli_id: String) -> Value {
    let entry = probe_cli(&cli_id);
    let status = if entry.installed { "ready" } else { "not_installed" };
    json!({
        "ok": true,
        "id": entry.id,
        "status": status,
        "installed": entry.installed,
        "authenticated": entry.installed,
        "ready": entry.installed,
        "available": entry.installed,
        "binPath": entry.path,
        "path": entry.path,
        "version": entry.version,
    })
}

#[tauri::command]
fn cli_check_all() -> Value {
    let mut map: HashMap<String, Value> = HashMap::new();
    for id in ["codex", "claude", "antigravity", "deepseek-harness", "gemini", "kimi"] {
        let entry = probe_cli(id);
        let status = if entry.installed { "ready" } else { "not_installed" };
        map.insert(
            id.to_string(),
            json!({
                "id": entry.id,
                "status": status,
                "installed": entry.installed,
                "authenticated": entry.installed,
                "ready": entry.installed,
                "available": entry.installed,
                "binPath": entry.path,
                "path": entry.path,
                "version": entry.version,
            }),
        );
    }
    json!({ "ok": true, "results": map })
}

#[derive(Deserialize)]
struct DialogOptions {
    #[serde(default)]
    default_name: Option<String>,
    #[serde(default)]
    prompt: Option<String>,
}

#[tauri::command]
fn pick_directory(options: Option<DialogOptions>) -> Option<String> {
    let prompt = options
        .and_then(|o| o.prompt)
        .unwrap_or_else(|| "Choose folder".to_string());
    workspace::pick_directory_native(&prompt)
}

#[tauri::command]
fn pick_open_file(options: Option<DialogOptions>) -> Option<String> {
    let prompt = options
        .and_then(|o| o.prompt)
        .unwrap_or_else(|| "Open file".to_string());
    workspace::pick_open_file_native(&prompt)
}

#[tauri::command]
fn pick_save_file(options: Option<DialogOptions>) -> Option<String> {
    let default_name = options
        .and_then(|o| o.default_name)
        .unwrap_or_else(|| "design.voo".to_string());
    workspace::pick_save_file_native(&default_name)
}

#[tauri::command]
fn get_hardware_info() -> serde_json::Value {
    let platform = if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        std::env::consts::ARCH
    };

    #[cfg(target_os = "macos")]
    {
        let mem_bytes: u64 = Command::new("/usr/sbin/sysctl")
            .args(["-n", "hw.memsize"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(0);
        let total_memory_gb = ((mem_bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
        let cpu_brand = Command::new("/usr/sbin/sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let is_apple_silicon = arch == "arm64";
        let gpu_vram_gb = if is_apple_silicon { total_memory_gb } else { 0 };
        return serde_json::json!({
            "platform": platform,
            "arch": arch,
            "totalMemoryGb": total_memory_gb,
            "gpuVramGb": gpu_vram_gb,
            "gpuName": cpu_brand,
        });
    }

    #[cfg(target_os = "linux")]
    {
        let total_memory_gb = fs::read_to_string("/proc/meminfo")
            .ok()
            .and_then(|content| {
                content.lines().find(|l| l.starts_with("MemTotal:")).and_then(|line| {
                    line.split_whitespace()
                        .nth(1)
                        .and_then(|kb| kb.parse::<u64>().ok())
                        .map(|kb| ((kb as f64) / (1024.0 * 1024.0)).round() as u64)
                })
            })
            .unwrap_or(0);
        return serde_json::json!({
            "platform": platform,
            "arch": arch,
            "totalMemoryGb": total_memory_gb,
            "gpuVramGb": 0,
            "gpuName": serde_json::Value::Null,
        });
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        serde_json::json!({
            "platform": platform,
            "arch": arch,
            "totalMemoryGb": 0,
            "gpuVramGb": 0,
            "gpuName": serde_json::Value::Null,
        })
    }
}

#[tauri::command]
async fn read_file_text(file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(Path::new(&file_path)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn write_file_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp_name = format!(
        ".{}.voo-tmp-{}",
        target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file"),
        std::process::id()
    );
    let tmp_path = target.with_file_name(tmp_name);
    fs::write(&tmp_path, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, target).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        e.to_string()
    })
}

#[tauri::command]
async fn write_file_text(file_path: String, content: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_file_atomic(Path::new(&file_path), content.as_bytes())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_file_bytes(file_path: String) -> Result<tauri::ipc::Response, String> {
    // Raw IPC response: the webview receives an ArrayBuffer instead of a JSON
    // array with one number per byte.
    tauri::async_runtime::spawn_blocking(move || {
        fs::read(Path::new(&file_path))
            .map(tauri::ipc::Response::new)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn write_file_bytes(file_path: String, bytes: Vec<u8>) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_file_atomic(Path::new(&file_path), &bytes)?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

const MAX_BRIDGE_RESTARTS: u32 = 8;

/// Delay before the next bridge restart (1, 2, 4, 8, 16, 30, 30, 30 s), or
/// None once the bounded restart budget is spent.
fn bridge_restart_delay(attempt: u32) -> Option<Duration> {
    if attempt == 0 || attempt > MAX_BRIDGE_RESTARTS {
        return None;
    }
    let secs = 1u64 << (attempt - 1).min(5);
    Some(Duration::from_secs(secs.min(30)))
}

fn start_desktop_mcp_bridge(app: &tauri::AppHandle) {
    use tauri::path::BaseDirectory;
    let packaged = app.path().resolve("mcp/cli-bridge.mjs", BaseDirectory::Resource).ok();
    let script = packaged.filter(|path| path.is_file());
    #[cfg(debug_assertions)]
    let script = script.or_else(|| {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/cli-bridge.mjs");
        path.is_file().then_some(path)
    });
    let Some(script) = script else { return };
    let handle = app.clone();
    std::thread::spawn(move || {
        let Some(node) = find_binary("node") else { return };
        let mut attempt: u32 = 0;
        loop {
            let mut command = Command::new(&node);
            if let Ok(search_path) = env::join_paths(extended_search_dirs()) {
                command.env("PATH", search_path);
            }
            match command
                .arg(&script)
                .env("VOO_CLI_BRIDGE_PARENT_PID", std::process::id().to_string())
                .arg("--tauri-pipe")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
            {
                Ok(mut child) => {
                    let started = std::time::Instant::now();
                    eprintln!("[voo-bridge] started pid={} attempt={attempt}", child.id());
                    let served = match (child.stdin.take(), child.stdout.take()) {
                        (Some(input), Some(output)) => {
                            handle.state::<cli_pipe::CliPipe>().serve(input, output)
                        }
                        _ => false,
                    };
                    if !served {
                        // An incompatible child would otherwise keep running its
                        // own listener while this supervisor waits forever.
                        let _ = child.kill();
                    }
                    let _ = child.wait();
                    let alive = started.elapsed();
                    eprintln!("[voo-bridge] exited after {:?}", alive);
                    // A bridge that stayed up long enough is considered healthy.
                    if alive >= Duration::from_secs(60) {
                        attempt = 0;
                    }
                }
                Err(error) => {
                    eprintln!("[voo-bridge] could not start: {error}");
                }
            }
            attempt += 1;
            match bridge_restart_delay(attempt) {
                Some(delay) => {
                    eprintln!("[voo-bridge] restart {attempt}/{MAX_BRIDGE_RESTARTS} in {:?}", delay);
                    std::thread::sleep(delay);
                }
                None => {
                    eprintln!("[voo-bridge] giving up after {MAX_BRIDGE_RESTARTS} restarts");
                    return;
                }
            }
        }
    });
}

#[cfg(test)]
mod bridge_supervisor_tests {
    use super::*;

    #[test]
    fn voo_paths_from_args_keeps_only_voo_files_in_order() {
        let args = [
            "voo-design-tauri",
            "first.voo",
            "notes.txt",
            "UPPER.VOO",
            "/tmp/third.voo",
        ];
        assert_eq!(
            voo_paths_from_args(args.into_iter().map(std::ffi::OsString::from)),
            vec![
                PathBuf::from("first.voo"),
                PathBuf::from("UPPER.VOO"),
                PathBuf::from("/tmp/third.voo"),
            ]
        );
    }

    #[test]
    fn menu_ids_map_to_frontend_events() {
        assert_eq!(menu_event_for("file:open"), Some("voo:file-open"));
        assert_eq!(menu_event_for("file:save"), Some("voo:file-save"));
        assert_eq!(menu_event_for("file:saveAs"), Some("voo:file-save-as"));
        assert_eq!(menu_event_for("help:about"), None);
    }

    #[test]
    fn bridge_restart_delay_is_bounded_exponential() {
        assert_eq!(bridge_restart_delay(0), None);
        assert_eq!(bridge_restart_delay(1).unwrap().as_secs(), 1);
        assert_eq!(bridge_restart_delay(2).unwrap().as_secs(), 2);
        assert_eq!(bridge_restart_delay(3).unwrap().as_secs(), 4);
        assert_eq!(bridge_restart_delay(4).unwrap().as_secs(), 8);
        assert_eq!(bridge_restart_delay(5).unwrap().as_secs(), 16);
        assert_eq!(bridge_restart_delay(6).unwrap().as_secs(), 30);
        assert_eq!(bridge_restart_delay(8).unwrap().as_secs(), 30);
        assert_eq!(bridge_restart_delay(9), None);
    }
}

fn native_editor_binary(app: &tauri::AppHandle) -> Option<PathBuf> {
    let filename = if cfg!(target_os = "windows") { "voo-gpui-editor.exe" } else { "voo-gpui-editor" };
    let current = env::current_exe().ok();
    let parent = current.as_ref().and_then(|path| path.parent()).map(Path::to_path_buf);
    let repo = env::current_dir().ok();
    let candidates = [
        env::var_os("VOO_NATIVE_EDITOR").map(PathBuf::from),
        app.path().resource_dir().ok().map(|dir| dir.join("native-editor").join(filename)),
        parent.as_ref().map(|dir| dir.join("native-editor").join(filename)),
        parent.as_ref().map(|dir| dir.join(filename)),
        repo.as_ref().map(|dir| dir.join("release/native-editor").join(filename)),
    ];
    candidates.into_iter().flatten().find(|path| path.is_file())
}

/// `.voo` paths passed to the process (file association or command line).
fn voo_paths_from_args<I>(args: I) -> Vec<PathBuf>
where
    I: IntoIterator<Item = std::ffi::OsString>,
{
    args.into_iter()
        .skip(1)
        .map(PathBuf::from)
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("voo"))
        })
        .collect()
}

/// Native File menu with Save/Save As accelerators. The menu bar stays hidden
/// on Linux/Windows, but its accelerators keep working like the Electron menu.
fn install_file_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
    let open = MenuItemBuilder::with_id("file:open", "Open…").build(app)?;
    let save = MenuItemBuilder::with_id("file:save", "Save")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let save_as = MenuItemBuilder::with_id("file:saveAs", "Save As…")
        .accelerator("CmdOrCtrl+Shift+S")
        .build(app)?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&open)
        .item(&save)
        .item(&save_as)
        .build()?;
    let menu = MenuBuilder::new(app).item(&file).build()?;
    app.set_menu(menu)?;
    Ok(())
}

/// Frontend event dispatched for a menu item id.
fn menu_event_for(id: &str) -> Option<&'static str> {
    match id {
        "file:open" => Some("voo:file-open"),
        "file:save" => Some("voo:file-save"),
        "file:saveAs" => Some("voo:file-save-as"),
        _ => None,
    }
}

fn launch_native_editor(app: &tauri::AppHandle) -> Result<Child, String> {
    let binary = native_editor_binary(app).ok_or_else(|| "native editor binary not found".to_string())?;
    let mut command = Command::new(&binary);
    for argument in voo_paths_from_args(env::args_os()) {
        command.arg(argument);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("{}: {error}", binary.display()))
}

fn main() {
    tauri::Builder::default()
        .manage(cli_pipe::CliPipe::default())
        .manage(PendingVooFiles::default())
        .manage(ManagedEngine {
            child: Mutex::new(None),
        })
        .manage(ManagedGateway {
            process: Mutex::new(None),
        })
        .manage(WriteSessions::default())
        .setup(|app| {
            // Queue .voo arguments for the WebView frontend on every platform.
            // macOS also receives them through the Finder `Opened` event, but the
            // Linux/Windows file association and command line need this path.
            let pending_paths = voo_paths_from_args(env::args_os());
            if !pending_paths.is_empty() {
                if let Ok(mut queue) = app.state::<PendingVooFiles>().0.lock() {
                    queue.extend(pending_paths);
                }
            }
            let legacy = env::var("VOO_LEGACY_EDITOR").ok().as_deref() == Some("1");
            if let Err(error) = install_file_menu(app.handle()) {
                eprintln!("Native file menu unavailable: {error}");
            }
            app.handle().on_menu_event(|app, event| {
                let _ = std::fs::write("/tmp/menu-event-seen", event.id().0.as_str());
                let Some(name) = menu_event_for(event.id().0.as_str()) else { return };
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.eval(&format!(
                        "window.dispatchEvent(new CustomEvent('{name}'))"
                    ));
                }
            });
            #[cfg(any(windows, target_os = "linux"))]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.hide_menu();
            }
            if !legacy {
                match launch_native_editor(app.handle()) {
                    Ok(mut child) => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.hide();
                        }
                        let handle = app.handle().clone();
                        std::thread::spawn(move || {
                            let code = editor_exit::exit_code(child.wait(), editor_exit::report_failure);
                            handle.exit(code);
                        });
                        return Ok(());
                    }
                    Err(error) => {
                        eprintln!("Native editor unavailable; using legacy WebView editor: {error}");
                    }
                }
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
            start_desktop_mcp_bridge(app.handle());
            if let Some(gateway) = app.try_state::<ManagedGateway>() {
                if let Err(error) = start_mcp_gateway(app.handle(), &gateway) {
                    gateway_debug(&format!("gateway start failed: {error}"));
                }
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                // Auto-start Local Engine + Extension Bridge + Local App HTTP host on launch
                // so Chrome extension links immediately and opens http://127.0.0.1:17633/.
                if http_get_json(1234, "/health").is_some() {
                    return;
                }
                let Some(node_bin) = find_binary("node") else {
                    return;
                };
                let Some(script) = locate_local_engine_script() else {
                    return;
                };
                if let Some(state) = handle.try_state::<ManagedEngine>() {
                    if let Ok(mut guard) = state.child.lock() {
                        let need_spawn = match guard.as_mut() {
                            Some(child) => child.try_wait().ok().flatten().is_some(),
                            None => true,
                        };
                        if need_spawn {
                            if let Ok(child) = Command::new(&node_bin)
                                .arg(&script)
                                .stdin(Stdio::null())
                                .stdout(Stdio::null())
                                .stderr(Stdio::null())
                                .spawn()
                            {
                                *guard = Some(child);
                            }
                        }
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cli_pipe::cli_pipe_open,
            cli_pipe::cli_pipe_send,
            desktop_platform,
            get_hardware_info,
            local_engine_status,
            local_engine_ensure_running,
            local_engine_stop,
            mcp_gateway_ping,
            mcp_gateway_request,
            write_start,
            write_chunk,
            write_finish,
            write_abort,
            cli_check_status,
            cli_check_all,
            pick_directory,
            pick_open_file,
            pick_save_file,
            read_file_text,
            write_file_text,
            read_file_bytes,
            take_pending_voo_files,
            write_file_bytes,
            workspace::workspace_get_default_directory,
            workspace::workspace_get_config,
            workspace::workspace_set_directory,
            workspace::workspace_scan_files,
            workspace::workspace_list_folders,
            workspace::workspace_create_folder,
            workspace::workspace_delete_folder,
            workspace::workspace_move_to_folder,
            workspace::workspace_read_file_bytes,
            workspace::workspace_write_file_bytes,
            workspace::workspace_rename_file,
            workspace::workspace_move_to_trash,
            workspace::workspace_restore_from_trash,
            workspace::workspace_delete_permanently,
            workspace::workspace_empty_trash,
            workspace::workspace_reveal_in_finder,
        ])
        .build(tauri::generate_context!())
        .expect("error while building VOO Create Tauri app")
        .run(|app_handle, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let paths = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter(|path| path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("voo")))
                    .collect::<Vec<_>>();
                if paths.is_empty() {
                    return;
                }
                // Finder can send the event before the renderer has mounted.
                // Queue the paths in Rust and send a wake-up without interpolating them into JS.
                let pending = app_handle.state::<PendingVooFiles>();
                if let Ok(mut queue) = pending.0.lock() {
                    queue.extend(paths);
                }
                if let Some(window) = app_handle.get_webview_window("main") {
                    let _ = window.eval("window.dispatchEvent(new Event('voo:tauri-open-files'))");
                }
            }
            tauri::RunEvent::Exit => {
                if let Some(engine) = app_handle.try_state::<ManagedEngine>() {
                    engine.stop_inner();
                }
                if let Some(gateway) = app_handle.try_state::<ManagedGateway>() {
                    gateway.stop_inner();
                }
            }
            _ => {}
        });
}
