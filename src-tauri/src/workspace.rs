use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::ipc::{InvokeResponseBody, IpcResponse};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const ALLOWED_EXTENSIONS: &[&str] = &["voo", "fig", "psd", "svg"];
const MAX_SCAN_ENTRIES: usize = 500;
const TRASH_DIR_NAME: &str = ".trash";
const TRASH_INDEX_NAME: &str = ".index.json";

#[derive(Deserialize, Default)]
pub struct WriteOptions {
    #[serde(default)]
    pub overwrite: bool,
    #[serde(default)]
    pub folder: Option<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct PersistedWorkspaceConfig {
    path: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct TrashMeta {
    #[serde(default)]
    name: String,
    #[serde(default, rename = "originalPath")]
    original_path: String,
    #[serde(default)]
    folder: Option<String>,
    #[serde(default, rename = "trashedAt")]
    trashed_at: u64,
    #[serde(default, rename = "isFolder")]
    is_folder: bool,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn system_time_ms(t: Result<SystemTime, std::io::Error>) -> u64 {
    t.ok()
        .and_then(|st| st.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or_else(now_ms)
}

fn strip_windows_verbatim(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let s = path.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn normalize_display_path(path: &Path) -> String {
    strip_windows_verbatim(path).to_string_lossy().into_owned()
}

fn home_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(p) = env::var("USERPROFILE") {
            if !p.trim().is_empty() {
                return PathBuf::from(p);
            }
        }
    }
    if let Ok(p) = env::var("HOME") {
        if !p.trim().is_empty() {
            return PathBuf::from(p);
        }
    }
    env::temp_dir()
}

fn documents_root() -> PathBuf {
    if let Ok(custom) = env::var("VOO_DOCUMENTS_ROOT") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    home_dir().join("Documents")
}

/// Canonical unified VOO root directory (`~/Documents/VOO`).
/// Houses both `Projects/` (local `.voo` design files) and `Models/` (local AI models).
pub fn default_voo_root() -> PathBuf {
    documents_root().join("VOO")
}

pub fn default_projects_dir() -> PathBuf {
    let dir = default_voo_root().join("Projects");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_models_dir() -> PathBuf {
    default_voo_root().join("Models")
}

fn config_file_path() -> PathBuf {
    if let Ok(custom) = env::var("VOO_USER_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("projects_config.json");
        }
    }
    home_dir().join(".voo-design").join("projects_config.json")
}

fn is_valid_writable_dir(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let probe = dir.join(format!(".voo_write_probe_{}_{}", std::process::id(), now_ms()));
    match fs::write(&probe, b"") {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn resolve_workspace_root() -> (PathBuf, bool, bool) {
    let default_dir = default_projects_dir();
    let cfg_path = config_file_path();
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(parsed) = serde_json::from_str::<PersistedWorkspaceConfig>(&raw) {
            if let Some(saved) = parsed.path {
                let trimmed = saved.trim();
                if !trimmed.is_empty() {
                    let candidate = PathBuf::from(trimmed);
                    if candidate.is_dir() {
                        let is_default = normalize_for_cmp(&candidate) == normalize_for_cmp(&default_dir);
                        return (strip_windows_verbatim(&candidate), is_default, true);
                    }
                }
            }
        }
    }
    (strip_windows_verbatim(&default_dir), true, true)
}

fn normalize_for_cmp(p: &Path) -> String {
    let resolved = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let clean = normalize_display_path(&resolved)
        .trim_end_matches(['/', '\\'])
        .to_string();
    #[cfg(target_os = "windows")]
    {
        clean.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        clean
    }
}

fn is_within_dir(root: &Path, target: &Path) -> bool {
    let root_canon = match fs::canonicalize(root) {
        Ok(p) => strip_windows_verbatim(&p),
        Err(_) => return false,
    };
    let target_canon = match fs::canonicalize(target) {
        Ok(p) => strip_windows_verbatim(&p),
        Err(_) => {
            // Allow non-existent final segment if its parent canonicalizes inside root.
            let Some(parent) = target.parent() else { return false };
            let Some(file_name) = target.file_name() else { return false };
            if target.components().any(|c| matches!(c, Component::ParentDir)) {
                return false;
            }
            match fs::canonicalize(parent) {
                Ok(p) => strip_windows_verbatim(&p).join(file_name),
                Err(_) => return false,
            }
        }
    };
    if normalize_for_cmp(&root_canon) == normalize_for_cmp(&target_canon) {
        return false;
    }
    #[cfg(target_os = "windows")]
    {
        let r = format!("{}\\", normalize_for_cmp(&root_canon));
        normalize_for_cmp(&target_canon).starts_with(&r)
    }
    #[cfg(not(target_os = "windows"))]
    {
        target_canon.starts_with(&root_canon)
    }
}

fn sanitize_single_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return None;
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") || trimmed.contains('\0') {
        return None;
    }
    let cleaned: String = trimmed
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        None
    } else {
        Some(cleaned)
    }
}

fn is_project_folder_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.starts_with("__voo_")
        && name != "node_modules"
}

fn file_extension_lower(name: &str) -> Option<String> {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
}

fn is_allowed_design_file(name: &str) -> bool {
    if name.starts_with('.') || name.starts_with("__voo_") || name.contains(".tmp_") || name.contains(".bak_") {
        return false;
    }
    file_extension_lower(name)
        .map(|ext| ALLOWED_EXTENSIONS.contains(&ext.as_str()))
        .unwrap_or(false)
}

fn build_file_entry(path: &Path, folder: Option<&str>) -> Option<Value> {
    let meta = fs::metadata(path).ok()?;
    let name = path.file_name()?.to_string_lossy().into_owned();
    let ext = file_extension_lower(&name).unwrap_or_else(|| "voo".to_string());
    let full = normalize_display_path(path);
    let updated = system_time_ms(meta.modified());
    let created = system_time_ms(meta.created().or_else(|_| meta.modified()));
    Some(json!({
        "id": full,
        "name": name,
        "path": full,
        "folder": folder,
        "extension": ext,
        "size": meta.len(),
        "updatedAt": updated,
        "createdAt": created,
        "starred": false,
        "trashed": false,
        "trashedAt": Value::Null,
        "isFolder": false,
    }))
}

fn collect_design_files(dir: &Path, folder: Option<&str>, out: &mut Vec<Value>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if out.len() >= MAX_SCAN_ENTRIES {
            break;
        }
        let Ok(ft) = entry.file_type() else { continue };
        if !ft.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_allowed_design_file(&name) {
            continue;
        }
        if let Some(item) = build_file_entry(&entry.path(), folder) {
            out.push(item);
        }
    }
}

fn resolve_collision_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(file_name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(file_name);
    let ext = p.extension().and_then(|s| s.to_str());
    for i in 2..10_000 {
        let next_name = match ext {
            Some(e) if !e.is_empty() => format!("{stem}-{i}.{e}"),
            _ => format!("{stem}-{i}"),
        };
        let next = dir.join(next_name);
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}-{}", now_ms()))
}

fn trash_dir(root: &Path, create: bool) -> Result<PathBuf, String> {
    let dir = root.join(TRASH_DIR_NAME);
    if dir.exists() {
        let meta = fs::symlink_metadata(&dir).map_err(|e| e.to_string())?;
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return Err("invalid_trash_directory".to_string());
        }
    } else if create {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(dir)
}

fn read_trash_index(trash: &Path) -> HashMap<String, TrashMeta> {
    let index_path = trash.join(TRASH_INDEX_NAME);
    fs::read_to_string(index_path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, TrashMeta>>(&s).ok())
        .unwrap_or_default()
}

fn write_trash_index(trash: &Path, index: &HashMap<String, TrashMeta>) -> Result<(), String> {
    let index_path = trash.join(TRASH_INDEX_NAME);
    let tmp = trash.join(format!("{TRASH_INDEX_NAME}.tmp"));
    let data = serde_json::to_vec(index).map_err(|e| e.to_string())?;
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &index_path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn list_trash_entries(root: &Path) -> Vec<Value> {
    let trash = root.join(TRASH_DIR_NAME);
    if !trash.is_dir() {
        return Vec::new();
    }
    let index = read_trash_index(&trash);
    let Ok(entries) = fs::read_dir(&trash) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let stored_name = entry.file_name().to_string_lossy().into_owned();
        if stored_name == TRASH_INDEX_NAME || stored_name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::metadata(&path) else { continue };
        let is_folder = meta.is_dir();
        if !is_folder && !is_allowed_design_file(&stored_name) {
            continue;
        }
        let rec = index.get(&stored_name);
        let display_name = rec
            .map(|r| r.name.clone())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| stored_name.clone());
        let full = normalize_display_path(&path);
        let ext = if is_folder {
            "".to_string()
        } else {
            file_extension_lower(&display_name).unwrap_or_else(|| "voo".to_string())
        };
        let trashed_at = rec.map(|r| r.trashed_at).filter(|&t| t > 0).unwrap_or_else(|| system_time_ms(meta.modified()));
        out.push(json!({
            "id": full,
            "name": display_name,
            "path": full,
            "folder": rec.and_then(|r| r.folder.clone()),
            "extension": ext,
            "size": if is_folder { 0 } else { meta.len() },
            "updatedAt": system_time_ms(meta.modified()),
            "createdAt": system_time_ms(meta.created().or_else(|_| meta.modified())),
            "starred": false,
            "trashed": true,
            "trashedAt": trashed_at,
            "isFolder": is_folder,
        }));
    }
    out
}

fn write_atomic_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let file_name = target.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = target.with_file_name(format!(".{file_name}.tmp_{}_{}", std::process::id(), now_ms()));
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn derive_sibling_models(projects_dir: &Path) -> PathBuf {
    if projects_dir
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("Projects"))
    {
        if let Some(parent) = projects_dir.parent() {
            return parent.join("Models");
        }
    }
    default_models_dir()
}

#[cfg(target_os = "windows")]
fn run_powershell_hidden(script: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

pub fn pick_directory_native(prompt: &str) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let escaped = prompt.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("POSIX path of (choose folder with prompt \"{escaped}\")");
        let out = Command::new("osascript").args(["-e", &script]).output().ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().trim_end_matches('/').to_string();
        return if path.is_empty() { None } else { Some(path) };
    }
    #[cfg(target_os = "windows")]
    {
        let escaped = prompt.replace('\'', "''");
        let script = format!(
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '{escaped}'; $d.UseDescriptionForTitle = $true; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.SelectedPath) }}"
        );
        return run_powershell_hidden(&script);
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let out = Command::new("zenity")
            .args(["--file-selection", "--directory", "--title", prompt])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if path.is_empty() { None } else { Some(path) }
    }
}

pub fn pick_open_file_native(prompt: &str) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let escaped = prompt.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("POSIX path of (choose file with prompt \"{escaped}\")");
        let out = Command::new("osascript").args(["-e", &script]).output().ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return if path.is_empty() { None } else { Some(path) };
    }
    #[cfg(target_os = "windows")]
    {
        let escaped = prompt.replace('\'', "''");
        let script = format!(
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = '{escaped}'; $d.Filter = 'Design Files (*.voo;*.fig;*.psd;*.svg)|*.voo;*.fig;*.psd;*.svg|All Files (*.*)|*.*'; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.FileName) }}"
        );
        return run_powershell_hidden(&script);
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let out = Command::new("zenity")
            .args(["--file-selection", "--title", prompt])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if path.is_empty() { None } else { Some(path) }
    }
}

pub fn pick_save_file_native(default_name: &str) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let escaped = default_name.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("POSIX path of (choose file name default name \"{escaped}\")");
        let out = Command::new("osascript").args(["-e", &script]).output().ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return if path.is_empty() { None } else { Some(path) };
    }
    #[cfg(target_os = "windows")]
    {
        let escaped = default_name.replace('\'', "''");
        let script = format!(
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.FileName = '{escaped}'; $d.Filter = 'VOO Design (*.voo)|*.voo|All Files (*.*)|*.*'; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.FileName) }}"
        );
        return run_powershell_hidden(&script);
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let out = Command::new("zenity")
            .args(["--file-selection", "--save", "--filename", default_name])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if path.is_empty() { None } else { Some(path) }
    }
}

#[tauri::command]
pub fn workspace_get_default_directory() -> String {
    normalize_display_path(&default_projects_dir())
}

#[tauri::command]
pub fn workspace_get_config() -> Value {
    let (active, is_default, is_configured) = resolve_workspace_root();
    let default_dir = default_projects_dir();
    let models_dir = derive_sibling_models(&active);
    let voo_root = active
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("Projects"))
        .then(|| active.parent().map(Path::to_path_buf))
        .flatten()
        .unwrap_or_else(default_voo_root);
    json!({
        "ok": true,
        "type": "electron",
        "path": normalize_display_path(&active),
        "defaultPath": normalize_display_path(&default_dir),
        "vooRoot": normalize_display_path(&voo_root),
        "modelsDir": normalize_display_path(&models_dir),
        "modelsDirExists": models_dir.is_dir(),
        "isDefault": is_default,
        "isConfigured": is_configured,
    })
}

#[tauri::command]
pub fn workspace_set_directory(dir_path: String) -> Value {
    let trimmed = dir_path.trim();
    if trimmed.is_empty() {
        return json!({ "ok": false, "error": "invalid_path" });
    }
    let candidate = PathBuf::from(trimmed);
    if !candidate.exists() {
        if let Err(err) = fs::create_dir_all(&candidate) {
            return json!({ "ok": false, "error": err.to_string() });
        }
    }
    if !is_valid_writable_dir(&candidate) {
        return json!({ "ok": false, "error": "directory_not_writable" });
    }
    let resolved = strip_windows_verbatim(&fs::canonicalize(&candidate).unwrap_or(candidate));
    let display = normalize_display_path(&resolved);
    let cfg = PersistedWorkspaceConfig {
        path: Some(display.clone()),
    };
    let Ok(bytes) = serde_json::to_vec_pretty(&cfg) else {
        return json!({ "ok": false, "error": "serialize_failed" });
    };
    if let Err(err) = write_atomic_bytes(&config_file_path(), &bytes) {
        return json!({ "ok": false, "error": err });
    }
    let sibling_models = derive_sibling_models(&resolved);
    json!({
        "ok": true,
        "path": display,
        "modelsDir": normalize_display_path(&sibling_models),
        "modelsDirExists": sibling_models.is_dir(),
    })
}

#[tauri::command]
pub fn workspace_scan_files() -> Value {
    let (root, _, _) = resolve_workspace_root();
    if !root.is_dir() {
        return json!({ "ok": false, "error": "directory_not_found", "files": [] });
    }
    let mut files = Vec::new();
    collect_design_files(&root, None, &mut files);
    if let Ok(children) = fs::read_dir(&root) {
        for entry in children.flatten() {
            if files.len() >= MAX_SCAN_ENTRIES {
                break;
            }
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_project_folder_name(&name) {
                continue;
            }
            collect_design_files(&entry.path(), Some(&name), &mut files);
        }
    }
    let remaining = MAX_SCAN_ENTRIES.saturating_sub(files.len());
    files.extend(list_trash_entries(&root).into_iter().take(remaining));
    files.sort_by(|a, b| {
        let ta = a.get("updatedAt").and_then(Value::as_u64).unwrap_or(0);
        let tb = b.get("updatedAt").and_then(Value::as_u64).unwrap_or(0);
        tb.cmp(&ta)
    });
    json!({ "ok": true, "files": files })
}

#[tauri::command]
pub fn workspace_list_folders() -> Value {
    let (root, _, _) = resolve_workspace_root();
    if !root.is_dir() {
        return json!({ "ok": false, "error": "directory_not_found", "folders": [] });
    }
    let mut folders = Vec::new();
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_project_folder_name(&name) {
                continue;
            }
            let path = entry.path();
            let count = fs::read_dir(&path)
                .ok()
                .map(|rd| {
                    rd.flatten()
                        .filter(|e| {
                            e.file_type().is_ok_and(|t| t.is_file())
                                && is_allowed_design_file(&e.file_name().to_string_lossy())
                        })
                        .count()
                })
                .unwrap_or(0);
            let updated_at = entry.metadata().map(|m| system_time_ms(m.modified())).unwrap_or_else(|_| now_ms());
            folders.push(json!({
                "name": name,
                "path": normalize_display_path(&path),
                "fileCount": count,
                "updatedAt": updated_at,
            }));
        }
    }
    folders.sort_by(|a, b| {
        let na = a.get("name").and_then(Value::as_str).unwrap_or("").to_lowercase();
        let nb = b.get("name").and_then(Value::as_str).unwrap_or("").to_lowercase();
        na.cmp(&nb)
    });
    json!({ "ok": true, "folders": folders })
}

#[tauri::command]
pub fn workspace_create_folder(name: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let Some(clean) = sanitize_single_name(&name) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    if !is_project_folder_name(&clean) {
        return json!({ "ok": false, "error": "invalid_name" });
    }
    let target = root.join(&clean);
    if !is_within_dir(&root, &target) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    if target.exists() {
        return json!({ "ok": false, "error": "folder_exists" });
    }
    if let Err(err) = fs::create_dir_all(&target) {
        return json!({ "ok": false, "error": err.to_string() });
    }
    json!({
        "ok": true,
        "folder": {
            "name": clean,
            "path": normalize_display_path(&target),
            "fileCount": 0,
            "updatedAt": now_ms(),
        }
    })
}

#[tauri::command]
pub fn workspace_delete_folder(name: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let Some(clean) = sanitize_single_name(&name) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    let target = root.join(&clean);
    if !target.is_dir() {
        return json!({ "ok": false, "error": "folder_not_found" });
    }
    if !is_within_dir(&root, &target) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    workspace_move_to_trash(normalize_display_path(&target))
}

#[tauri::command]
pub fn workspace_move_to_folder(file_path: String, folder_name: Option<String>) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let src = PathBuf::from(file_path.trim());
    if !src.is_file() {
        return json!({ "ok": false, "error": "file_not_found" });
    }
    if !is_within_dir(&root, &src) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    let clean_folder = match folder_name.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(raw) => {
            let Some(clean) = sanitize_single_name(raw) else {
                return json!({ "ok": false, "error": "invalid_name" });
            };
            if !is_project_folder_name(&clean) {
                return json!({ "ok": false, "error": "invalid_name" });
            }
            Some(clean)
        }
    };
    let dest_dir = match &clean_folder {
        Some(f) => {
            let d = root.join(f);
            if !d.exists() {
                if let Err(err) = fs::create_dir_all(&d) {
                    return json!({ "ok": false, "error": err.to_string() });
                }
            }
            d
        }
        None => root.clone(),
    };
    let Some(base_name) = src.file_name().and_then(|n| n.to_str()) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    let prev = normalize_display_path(&src);
    if src.parent().is_some_and(|p| normalize_for_cmp(p) == normalize_for_cmp(&dest_dir)) {
        return json!({
            "ok": true,
            "previousPath": prev,
            "file": build_file_entry(&src, clean_folder.as_deref()),
        });
    }
    let dest = resolve_collision_path(&dest_dir, base_name);
    if !is_within_dir(&root, &dest) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    if let Err(err) = fs::rename(&src, &dest) {
        return json!({ "ok": false, "error": err.to_string() });
    }
    json!({
        "ok": true,
        "previousPath": prev,
        "file": build_file_entry(&dest, clean_folder.as_deref()),
    })
}

/// JSON errors keep the old shape; successful reads use raw IPC bytes.
pub enum WorkspaceRead {
    Error(Value),
    Bytes(Vec<u8>),
}

impl IpcResponse for WorkspaceRead {
    fn body(self) -> tauri::Result<InvokeResponseBody> {
        match self {
            WorkspaceRead::Error(value) => Ok(serde_json::to_string(&value)?.into()),
            WorkspaceRead::Bytes(bytes) => Ok(bytes.into()),
        }
    }
}

#[tauri::command]
pub fn workspace_read_file_bytes(file_path: String) -> WorkspaceRead {
    let (root, _, _) = resolve_workspace_root();
    let candidate = PathBuf::from(file_path.trim());
    let target = if candidate.is_absolute() {
        candidate
    } else {
        root.join(candidate)
    };
    if !target.is_file() {
        return WorkspaceRead::Error(json!({ "ok": false, "error": "file_not_found" }));
    }
    if !is_within_dir(&root, &target) {
        return WorkspaceRead::Error(json!({ "ok": false, "error": "outside_workspace" }));
    }
    match fs::read(&target) {
        Ok(bytes) => WorkspaceRead::Bytes(bytes),
        Err(err) => WorkspaceRead::Error(json!({ "ok": false, "error": err.to_string() })),
    }
}

#[tauri::command]
pub fn workspace_write_file_bytes(name: String, bytes: Vec<u8>, options: Option<WriteOptions>) -> Value {
    let (root, _, _) = resolve_workspace_root();
    if !root.is_dir() && fs::create_dir_all(&root).is_err() {
        return json!({ "ok": false, "error": "invalid_workspace_dir" });
    }
    if name.contains("..") || name.contains('/') || name.contains('\\') {
        return json!({ "ok": false, "error": "path_traversal_invalid_name" });
    }
    let Some(clean_name) = sanitize_single_name(&name) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    let opts = options.unwrap_or_default();
    let folder = match opts.folder.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(raw) => {
            let Some(clean_f) = sanitize_single_name(raw) else {
                return json!({ "ok": false, "error": "invalid_name" });
            };
            if !is_project_folder_name(&clean_f) {
                return json!({ "ok": false, "error": "invalid_name" });
            }
            Some(clean_f)
        }
    };
    let dest_dir = match &folder {
        Some(f) => root.join(f),
        None => root.clone(),
    };
    if !dest_dir.exists() {
        if let Err(err) = fs::create_dir_all(&dest_dir) {
            return json!({ "ok": false, "error": err.to_string() });
        }
    }
    let target = if opts.overwrite {
        dest_dir.join(&clean_name)
    } else {
        resolve_collision_path(&dest_dir, &clean_name)
    };
    if !is_within_dir(&root, &target) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    if let Err(err) = write_atomic_bytes(&target, &bytes) {
        return json!({ "ok": false, "error": err });
    }
    json!({
        "ok": true,
        "file": build_file_entry(&target, folder.as_deref()),
    })
}

#[tauri::command]
pub fn workspace_rename_file(file_path: String, new_name: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let src = PathBuf::from(file_path.trim());
    if !src.exists() {
        return json!({ "ok": false, "error": "file_not_found" });
    }
    if !is_within_dir(&root, &src) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    let Some(clean) = sanitize_single_name(&new_name) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    let Some(parent) = src.parent() else {
        return json!({ "ok": false, "error": "invalid_path" });
    };
    let dest = parent.join(&clean);
    if !is_within_dir(&root, &dest) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    let src_name = src.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let case_only = src_name.eq_ignore_ascii_case(&clean) && src_name != clean;
    if dest.exists() && !case_only {
        return json!({ "ok": false, "error": "file_exists" });
    }
    let rename_res = if case_only {
        let mid = parent.join(format!(".{clean}.tmp_rename_{}", now_ms()));
        fs::rename(&src, &mid).and_then(|_| fs::rename(&mid, &dest))
    } else {
        fs::rename(&src, &dest)
    };
    if let Err(err) = rename_res {
        return json!({ "ok": false, "error": err.to_string() });
    }
    let folder = if normalize_for_cmp(parent) == normalize_for_cmp(&root) {
        None
    } else {
        parent.file_name().and_then(|n| n.to_str()).map(str::to_string)
    };
    let new_path = normalize_display_path(&dest);
    json!({
        "ok": true,
        "newPath": new_path,
        "file": build_file_entry(&dest, folder.as_deref()),
    })
}

#[tauri::command]
pub fn workspace_move_to_trash(file_path: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let src = PathBuf::from(file_path.trim());
    if !src.exists() {
        return json!({ "ok": false, "error": "file_not_found" });
    }
    if !is_within_dir(&root, &src) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    let trash = match trash_dir(&root, true) {
        Ok(d) => d,
        Err(err) => return json!({ "ok": false, "error": err }),
    };
    let is_folder = src.is_dir();
    let Some(base_name) = src.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
        return json!({ "ok": false, "error": "invalid_name" });
    };
    let folder = src.parent().and_then(|p| {
        if normalize_for_cmp(p) == normalize_for_cmp(&root) {
            None
        } else {
            p.file_name().and_then(|n| n.to_str()).map(str::to_string)
        }
    });
    let dest = resolve_collision_path(&trash, &base_name);
    let stored_name = dest.file_name().and_then(|n| n.to_str()).unwrap_or(&base_name).to_string();
    if let Err(err) = fs::rename(&src, &dest) {
        return json!({ "ok": false, "error": err.to_string() });
    }
    let mut index = read_trash_index(&trash);
    index.insert(
        stored_name,
        TrashMeta {
            name: base_name,
            original_path: normalize_display_path(&src),
            folder,
            trashed_at: now_ms(),
            is_folder,
        },
    );
    let _ = write_trash_index(&trash, &index);
    json!({ "ok": true, "trashedPath": normalize_display_path(&dest) })
}

#[tauri::command]
pub fn workspace_restore_from_trash(file_path: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let trash = match trash_dir(&root, false) {
        Ok(d) if d.is_dir() => d,
        _ => return json!({ "ok": false, "error": "trash_not_found" }),
    };
    let raw = PathBuf::from(file_path.trim());
    let src = if raw.is_absolute() { raw } else { trash.join(raw) };
    if !src.exists() || !is_within_dir(&trash, &src) {
        return json!({ "ok": false, "error": "file_not_found" });
    }
    let stored_name = src.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
    let mut index = read_trash_index(&trash);
    let rec = index.remove(&stored_name);
    let restore_dir = match rec.as_ref().and_then(|r| r.folder.as_deref()).and_then(sanitize_single_name) {
        Some(f) if is_project_folder_name(&f) => {
            let d = root.join(f);
            let _ = fs::create_dir_all(&d);
            d
        }
        _ => root.clone(),
    };
    let restore_name = rec
        .as_ref()
        .map(|r| r.name.as_str())
        .and_then(sanitize_single_name)
        .unwrap_or_else(|| stored_name.clone());
    let dest = resolve_collision_path(&restore_dir, &restore_name);
    if !is_within_dir(&root, &dest) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    if let Err(err) = fs::rename(&src, &dest) {
        return json!({ "ok": false, "error": err.to_string() });
    }
    let _ = write_trash_index(&trash, &index);
    json!({ "ok": true, "restoredPath": normalize_display_path(&dest) })
}

#[tauri::command]
pub fn workspace_delete_permanently(file_path: String) -> Value {
    let (root, _, _) = resolve_workspace_root();
    let target = PathBuf::from(file_path.trim());
    if !target.exists() {
        return json!({ "ok": false, "error": "file_not_found" });
    }
    if !is_within_dir(&root, &target) {
        return json!({ "ok": false, "error": "outside_workspace" });
    }
    let res = if target.is_dir() {
        fs::remove_dir_all(&target)
    } else {
        fs::remove_file(&target)
    };
    if let Err(err) = res {
        return json!({ "ok": false, "error": err.to_string() });
    }
    let trash = root.join(TRASH_DIR_NAME);
    if target.parent().is_some_and(|p| normalize_for_cmp(p) == normalize_for_cmp(&trash)) {
        if let Some(name) = target.file_name().and_then(|n| n.to_str()) {
            let mut index = read_trash_index(&trash);
            if index.remove(name).is_some() {
                let _ = write_trash_index(&trash, &index);
            }
        }
    }
    json!({ "ok": true })
}

#[tauri::command]
pub fn workspace_empty_trash() -> Value {
    let (root, _, _) = resolve_workspace_root();
    let trash = root.join(TRASH_DIR_NAME);
    if !trash.is_dir() {
        return json!({ "ok": true, "deletedCount": 0 });
    }
    let mut deleted = 0u64;
    if let Ok(entries) = fs::read_dir(&trash) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == TRASH_INDEX_NAME {
                continue;
            }
            let p = entry.path();
            let ok = if p.is_dir() {
                fs::remove_dir_all(&p).is_ok()
            } else {
                fs::remove_file(&p).is_ok()
            };
            if ok {
                deleted += 1;
            }
        }
    }
    let _ = write_trash_index(&trash, &HashMap::new());
    json!({ "ok": true, "deletedCount": deleted })
}

#[tauri::command]
pub fn workspace_reveal_in_finder(file_path: String) -> bool {
    let (root, _, _) = resolve_workspace_root();
    let target = if file_path.trim().is_empty() {
        root.clone()
    } else {
        PathBuf::from(file_path.trim())
    };
    if !target.exists() {
        return false;
    }
    if normalize_for_cmp(&target) != normalize_for_cmp(&root) && !is_within_dir(&root, &target) {
        return false;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").args(["-R", &normalize_display_path(&target)]).spawn().is_ok()
    }
    #[cfg(target_os = "windows")]
    {
        let display = normalize_display_path(&target);
        if target.is_dir() {
            Command::new("explorer").arg(&display).spawn().is_ok()
        } else {
            Command::new("explorer").arg(format!("/select,{display}")).spawn().is_ok()
        }
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let dir = if target.is_dir() { &target } else { target.parent().unwrap_or(&root) };
        Command::new("xdg-open").arg(dir).spawn().is_ok()
    }
}
