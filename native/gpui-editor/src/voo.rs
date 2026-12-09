use crate::document::Document;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

const MAGIC: &[u8; 8] = b"VOOBIN01";
const PREFIX: usize = 12;

#[derive(Clone)]
pub struct Asset {
    pub id: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub struct Project {
    pub path: PathBuf,
    pub document: Document,
    pub assets: Vec<Asset>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IndexEntry {
    offset: u64,
    length: u64,
    mime: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    format: String,
    version: u32,
    document: Value,
    #[serde(default)]
    asset_index: HashMap<String, IndexEntry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IndexEntryRef<'a> {
    offset: u64,
    length: usize,
    mime: &'a str,
}

/// Sidecar autosave next to the document.
pub fn draft_path(source: &Path) -> PathBuf {
    let mut name = source.file_name().map(|name| name.to_os_string()).unwrap_or_default();
    name.push(".autosave");
    source.with_file_name(name)
}

pub fn write_draft(source: &Path, document: &Document, assets: &[Asset]) -> Result<(), String> {
    Project { path: draft_path(source), document: document.clone(), assets: assets.to_vec() }.save()
}

pub fn read_draft(source: &Path) -> Result<Option<Project>, String> {
    let path = draft_path(source);
    if !path.exists() {
        return Ok(None);
    }
    Project::open(&path).map(Some).map_err(|error| format!("draft: {error}"))
}

/// Whether a draft exists and is newer than the document it belongs to.
pub fn draft_is_newer(source: &Path) -> bool {
    let draft = fs::metadata(draft_path(source)).and_then(|meta| meta.modified());
    let original = fs::metadata(source).and_then(|meta| meta.modified());
    match (draft, original) {
        (Ok(draft), Ok(original)) => draft > original,
        (Ok(_), Err(_)) => true,
        _ => false,
    }
}

pub fn clear_draft(source: &Path) {
    let _ = fs::remove_file(draft_path(source));
}

/// Content fingerprint of a file on disk, used to detect external edits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileFingerprint {
    length: u64,
    hash: u64,
}

impl FileFingerprint {
    pub fn read(path: impl AsRef<Path>) -> Option<Self> {
        let path = path.as_ref();
        let bytes = fs::read(path).ok()?;
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        std::hash::Hash::hash(&bytes, &mut hasher);
        Some(Self {
            length: bytes.len() as u64,
            hash: std::hash::Hasher::finish(&hasher),
        })
    }

    /// Compare content only: a touched mtime with identical bytes is not a change.
    pub fn same_content(&self, other: &Self) -> bool {
        self.length == other.length && self.hash == other.hash
    }
}

impl Project {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, String> {
        let path = path.as_ref().to_path_buf();
        let bytes = fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        if bytes.len() < PREFIX || &bytes[..8] != MAGIC {
            return Err("only the binary VOOBIN01 container is supported".into());
        }
        let header_length = u32::from_le_bytes(bytes[8..12].try_into().expect("four bytes")) as usize;
        let payload_start = PREFIX.checked_add(header_length)
            .filter(|end| *end <= bytes.len())
            .ok_or_else(|| "voo header exceeds file length".to_string())?;
        let mut header: Header = serde_json::from_slice(&bytes[PREFIX..payload_start])
            .map_err(|error| format!("invalid voo header: {error}"))?;
        if header.format != "voo-editor" && header.format != "voo" {
            return Err("invalid voo file format".into());
        }
        if header.version != 1 && header.version != 2 {
            return Err(format!("unsupported voo version {}", header.version));
        }
        activate_primary_page(&mut header.document);
        let document: Document = serde_json::from_value(header.document)
            .map_err(|error| format!("invalid voo document: {error}"))?;
        document.validate()?;
        let mut assets = Vec::with_capacity(header.asset_index.len());
        for (id, entry) in header.asset_index {
            let start = payload_start.checked_add(entry.offset as usize)
                .ok_or_else(|| format!("asset offset overflow: {id}"))?;
            let end = start.checked_add(entry.length as usize)
                .filter(|end| *end <= bytes.len())
                .ok_or_else(|| format!("voo asset out of range: {id}"))?;
            assets.push(Asset { id, mime: entry.mime, bytes: bytes[start..end].to_vec() });
        }
        Ok(Self { path, document, assets })
    }

    /// Save only when the file still matches the fingerprint captured when it
    /// was opened (or last saved). A changed file is reported, never overwritten.
    pub fn save_guarded(&self, expected: Option<&FileFingerprint>) -> Result<(), String> {
        if let Some(expected) = expected {
            match FileFingerprint::read(&self.path) {
                Some(current) if current.same_content(expected) => {}
                Some(_) => return Err("the file changed on disk; choose reload or keep local".into()),
                None => return Err("the file disappeared; save it again to recreate it".into()),
            }
        }
        self.save()
    }

    pub fn save(&self) -> Result<(), String> {
        let mut document = serde_json::to_value(&self.document)
            .map_err(|error| error.to_string())?;
        synchronize_primary_page(&mut document);
        let mut index = serde_json::Map::new();
        let mut payload = Vec::new();
        for asset in &self.assets {
            index.insert(asset.id.clone(), serde_json::to_value(IndexEntryRef {
                offset: payload.len() as u64,
                length: asset.bytes.len(),
                mime: &asset.mime,
            }).map_err(|error| error.to_string())?);
            payload.extend_from_slice(&asset.bytes);
        }
        let header = serde_json::json!({
            "format": "voo-editor",
            "version": 2,
            "kind": "design",
            "document": document,
            "assetIndex": index,
        });
        let header = serde_json::to_vec(&header).map_err(|error| error.to_string())?;
        let header_length = u32::try_from(header.len()).map_err(|_| "voo header too large")?;
        let mut bytes = Vec::with_capacity(PREFIX + header.len() + payload.len());
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&header_length.to_le_bytes());
        bytes.extend_from_slice(&header);
        bytes.extend_from_slice(&payload);
        // Write beside the target and rename, so a failure can never leave a
        // truncated document at the real path.
        let temporary = self.path.with_extension("voo.tmp");
        if let Err(error) = fs::write(&temporary, &bytes) {
            let _ = fs::remove_file(&temporary);
            return Err(format!("{}: {error}", temporary.display()));
        }
        if let Err(error) = fs::rename(&temporary, &self.path) {
            let _ = fs::remove_file(&temporary);
            return Err(format!("{}: {error}", self.path.display()));
        }
        Ok(())
    }
}

/// A v2 project carries both top-level scene fields and the page list. The page
/// named by `editingNodeId` is authoritative when both exist.
fn activate_primary_page(document: &mut Value) {
    let editing = document.get("editingNodeId").and_then(Value::as_str).map(str::to_owned);
    let scene = {
        let Some(pages) = document.get("pages").and_then(Value::as_array) else { return };
        let page = editing.as_ref().and_then(|id| pages.iter().find(|page| page.get("id").and_then(Value::as_str) == Some(id)))
            .or_else(|| pages.first());
        page.and_then(|page| page.get("sceneDoc")).cloned()
    };
    let Some(scene) = scene.as_ref().and_then(Value::as_object) else { return };
    let Some(target) = document.as_object_mut() else { return };
    for key in ["width", "height", "backgroundColor", "isCanvasRoot", "nodes"] {
        if let Some(value) = scene.get(key) {
            target.insert(key.into(), value.clone());
        }
    }
}

fn synchronize_primary_page(document: &mut Value) {
    let Some(current) = document.as_object().cloned() else { return };
    let editing = current.get("editingNodeId").and_then(Value::as_str).map(str::to_owned);
    let Some(pages) = document.get_mut("pages").and_then(Value::as_array_mut) else { return };
    let index = editing.as_ref().and_then(|id| pages.iter().position(|page| page.get("id").and_then(Value::as_str) == Some(id)))
        .unwrap_or(0);
    let Some(scene) = pages.get_mut(index).and_then(|page| page.get_mut("sceneDoc")).and_then(Value::as_object_mut) else { return };
    for key in ["width", "height", "backgroundColor", "isCanvasRoot", "nodes"] {
        if let Some(value) = current.get(key) {
            scene.insert(key.into(), value.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn example(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/examples").join(name)
    }

    #[test]
    fn opens_the_v2_project_and_preserves_its_page_nodes() {
        let project = Project::open(example("pulse-dashboard.voo")).unwrap();
        assert_eq!(project.document.width, 1200.0);
        assert_eq!(project.document.height, 900.0);
        assert_eq!(project.document.nodes.len(), 75);
        assert_eq!(project.assets.len(), 1);
    }

    #[test]
    fn every_example_opens_validates_and_reflows_idempotently() {
        let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/examples");
        let mut checked = 0;
        for entry in fs::read_dir(&directory).expect("examples directory") {
            let path = entry.expect("example entry").path();
            if path.extension().and_then(|extension| extension.to_str()) != Some("voo") { continue; }
            let Ok(mut project) = Project::open(&path) else { continue };
            project.document.validate().unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            project.document.reflow();
            let once = serde_json::to_string(&project.document).expect("serialize once");
            project.document.reflow();
            let twice = serde_json::to_string(&project.document).expect("serialize twice");
            assert_eq!(once, twice, "reflow is not idempotent for {}", path.display());
            let svg = crate::view::document_to_svg(&project.document, &project.assets);
            assert!(svg.starts_with("<svg"), "{} did not export SVG", path.display());
            let png = crate::view::document_to_png(&project.document, &project.assets, 1.0)
                .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n", "{} did not export PNG", path.display());
            checked += 1;
        }
        assert!(checked > 0, "no example projects were checked");
    }

    #[test]
    fn corrupted_containers_report_errors_instead_of_panicking() {
        let valid = fs::read(example("form-poster.voo")).unwrap();
        let header_length = u32::from_le_bytes(valid[8..12].try_into().unwrap()) as usize;
        let mut header: serde_json::Value = serde_json::from_slice(&valid[12..12 + header_length]).unwrap();
        let payload = &valid[12 + header_length..];
        if let Some(index) = header.get_mut("assetIndex").and_then(|value| value.as_object_mut()) {
            for entry in index.values_mut() {
                entry["length"] = serde_json::json!(u64::MAX / 2);
            }
        }
        let header_bytes = serde_json::to_vec(&header).unwrap();
        let mut out_of_range = b"VOOBIN01".to_vec();
        out_of_range.extend_from_slice(&(header_bytes.len() as u32).to_le_bytes());
        out_of_range.extend_from_slice(&header_bytes);
        out_of_range.extend_from_slice(payload);

        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("empty", Vec::new()),
            ("magic only", b"VOOBIN01".to_vec()),
            ("bad magic", {
                let mut bytes = valid.clone();
                bytes[0] = b'X';
                bytes
            }),
            ("header length", {
                let mut bytes = valid.clone();
                bytes[8..12].copy_from_slice(&u32::MAX.to_le_bytes());
                bytes
            }),
            ("bad json", {
                let mut bytes = b"VOOBIN01".to_vec();
                bytes.extend_from_slice(&4u32.to_le_bytes());
                bytes.extend_from_slice(b"{bad");
                bytes
            }),
            ("truncated payload", valid[..valid.len() - 8].to_vec()),
            ("asset out of range", out_of_range),
        ];
        for (name, bytes) in cases {
            let path = std::env::temp_dir().join(format!("voo-corrupt-{name}-{}.voo", std::process::id()));
            fs::write(&path, &bytes).unwrap();
            // Must be a clean error, never a panic.
            let result = Project::open(&path);
            assert!(result.is_err(), "{name} should not open");
            let _ = fs::remove_file(&path);
        }
    }

    #[test]
    fn a_failed_save_leaves_the_existing_file_untouched() {
        let directory = std::env::temp_dir().join(format!("voo-save-guard-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("doc.voo");
        let mut project = Project::open(example("form-poster.voo")).unwrap();
        project.path = path.clone();
        project.save().unwrap();
        let original = fs::read(&path).unwrap();

        // A read-only directory stops the temporary file from being created.
        let mut permissions = fs::metadata(&directory).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&directory, permissions).unwrap();
        let mut failing = Project::open(&path).unwrap();
        failing.document.nodes.clear();
        let result = failing.save();
        let mut permissions = fs::metadata(&directory).unwrap().permissions();
        permissions.set_readonly(false);
        fs::set_permissions(&directory, permissions).unwrap();

        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), original, "the document must be intact");
        assert!(!directory.join("doc.voo.tmp").exists(), "no temporary file is left");
        let _ = fs::remove_dir_all(&directory);
    }

    #[test]
    fn guarded_saves_detect_external_edits_and_preserve_them() {
        let source = Project::open(example("form-poster.voo")).unwrap();
        let path = std::env::temp_dir().join(format!("voo-guard-{}.voo", std::process::id()));
        let _ = fs::remove_file(&path);
        let mut project = Project { path: path.clone(), document: source.document.clone(), assets: source.assets.clone() };
        project.save().unwrap();
        let fingerprint = FileFingerprint::read(&path).unwrap();

        // Unchanged file: the guarded save goes through.
        project.save_guarded(Some(&fingerprint)).unwrap();
        assert!(FileFingerprint::read(&path).unwrap().same_content(&fingerprint));

        // Another process rewrites the file.
        fs::write(&path, b"external").unwrap();
        let mut local = Project::open(example("form-poster.voo")).unwrap();
        local.path = path.clone();
        let error = local.save_guarded(Some(&fingerprint)).unwrap_err();
        assert!(error.contains("changed on disk"), "{error}");
        // The external content survives the refused save.
        assert_eq!(fs::read(&path).unwrap(), b"external");

        // Explicit overwrite wins.
        local.save().unwrap();
        assert_ne!(fs::read(&path).unwrap(), b"external");
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn drafts_round_trip_and_track_newer_content() {
        let source_project = Project::open(example("form-poster.voo")).unwrap();
        let directory = std::env::temp_dir().join(format!("voo-draft-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).unwrap();
        let source = directory.join("doc.voo");
        fs::write(&source, b"original").unwrap();
        // Age the source so the draft is unambiguously newer.
        let file = fs::File::options().write(true).open(&source).unwrap();
        file.set_times(fs::FileTimes::new().set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))).unwrap();
        drop(file);

        assert!(!draft_is_newer(&source));
        assert!(read_draft(&source).unwrap().is_none());
        write_draft(&source, &source_project.document, &source_project.assets).unwrap();
        assert!(draft_is_newer(&source));
        let recovered = read_draft(&source).unwrap().unwrap();
        assert_eq!(recovered.document.nodes.len(), source_project.document.nodes.len());
        clear_draft(&source);
        assert!(!draft_path(&source).exists());
        assert!(!draft_is_newer(&source));
        let _ = fs::remove_dir_all(&directory);
    }

    #[test]
    fn round_trips_the_binary_container() {
        let project = Project::open(example("form-poster.voo")).unwrap();
        let destination = std::env::temp_dir().join(format!("voo-editor-roundtrip-{}.voo", std::process::id()));
        let _ = fs::remove_file(&destination);
        let source = Project { path: destination.clone(), document: project.document, assets: project.assets };
        source.save().unwrap();
        let reopened = Project::open(&destination).unwrap();
        assert_eq!(reopened.document.nodes.len(), 14);
        assert_eq!(reopened.assets.len(), 1);
        fs::remove_file(destination).unwrap();
    }
}
