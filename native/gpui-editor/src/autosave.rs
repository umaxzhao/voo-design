//! Durable autosave of the open project file.
//!
//! The crash draft (`.autosave` sidecar) is the last line of defence: it keeps a
//! copy when the project file cannot be written. This module decides when the
//! real file may be updated and remembers what was already written, so a failed
//! or conflicted write is retried without ever overwriting someone else's bytes.

use crate::document::Document;
use crate::voo::{Asset, FileFingerprint};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// Minimum quiet time between project file writes while editing.
pub const AUTOSAVE_DELAY: Duration = Duration::from_secs(5);
/// A failed or conflicted write waits longer before it touches the disk again.
pub const RETRY_DELAY: Duration = Duration::from_secs(15);

/// A live gesture keeps a preview mutation in the document. It must never be
/// written to the project file: cancelling restores the pre-gesture snapshot.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Gesture {
    Idle,
    Active,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Saved,
    Conflict,
    Failed,
}

/// Whether native autosave is on. `VOO_AUTOSAVE=0|false|off` opts out; the
/// crash draft keeps working either way.
pub fn enabled_from_env() -> bool {
    match std::env::var("VOO_AUTOSAVE") {
        Ok(value) => !matches!(value.trim().to_ascii_lowercase().as_str(), "0" | "false" | "off" | "no"),
        Err(_) => true,
    }
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name).ok().map(|value| value.trim().to_string()).filter(|value| !value.is_empty())
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    if let Some(home) = non_empty_env("USERPROFILE") {
        return Some(PathBuf::from(home));
    }
    non_empty_env("HOME").map(PathBuf::from)
}

/// Profile directory: an explicit override for tests or portable installs,
/// else the same `~/.voo-design` the desktop app keeps its config in.
pub fn user_data_dir() -> PathBuf {
    match non_empty_env("VOO_USER_DATA_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => home_dir().unwrap_or_else(|| PathBuf::from(".")).join(".voo-design"),
    }
}

pub fn documents_root() -> PathBuf {
    match non_empty_env("VOO_DOCUMENTS_ROOT") {
        Some(dir) => PathBuf::from(dir),
        None => home_dir().map(|home| home.join("Documents")).unwrap_or_else(|| PathBuf::from("Documents")),
    }
}

/// The workspace configured by the desktop app, if it still exists. The
/// config file is shared with `src-tauri/src/workspace.rs`.
fn configured_projects_dir() -> Option<PathBuf> {
    let raw = std::fs::read_to_string(user_data_dir().join("projects_config.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let saved = value.get("path")?.as_str()?.trim().to_string();
    if saved.is_empty() {
        return None;
    }
    let candidate = PathBuf::from(saved);
    candidate.is_dir().then_some(candidate)
}

/// Where a pathless document is written: an explicit override, then the
/// workspace already configured by the desktop app, then the VOO default.
pub fn projects_dir() -> Result<PathBuf, String> {
    let directory = match non_empty_env("VOO_PROJECTS_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => configured_projects_dir().unwrap_or_else(|| documents_root().join("VOO").join("Projects")),
    };
    std::fs::create_dir_all(&directory).map_err(|error| format!("{}: {error}", directory.display()))?;
    Ok(directory)
}

/// Stable recovery source for a document that has no file yet. The draft sits
/// beside it as `Untitled.voo.autosave` and is offered on the next start.
///
/// This is the slot shared by every pathless document before drafts had an
/// identity. It is still recovered, but a new session never writes to it and
/// never retires it: another old session or an unrecovered draft may own it.
pub fn untitled_source() -> PathBuf {
    autosave_dir().join("Untitled.voo")
}

fn autosave_dir() -> PathBuf {
    user_data_dir().join("autosave")
}

fn marker_path(source: &Path) -> PathBuf {
    source.with_extension("lock")
}

/// One pathless document's own draft slot. Every open document owns a
/// distinct file, so concurrent sessions never overwrite or delete each
/// other's recovery data.
pub struct UntitledDraft {
    source: PathBuf,
    /// Held (an OS file lock) for the lifetime of the session, so other
    /// processes see the slot as active. A crash releases the lock; the draft
    /// itself stays and is offered on the next start.
    marker: Option<File>,
}

impl UntitledDraft {
    /// A fresh identity for this session.
    pub fn start() -> Self {
        Self::start_in(&autosave_dir())
    }

    fn start_in(directory: &Path) -> Self {
        let source = directory.join(format!("Untitled-{}.voo", uuid::Uuid::new_v4().simple()));
        // Not `unwrap_or`: its eagerly built fallback would be dropped and
        // could remove the marker the successful claim just created.
        match Self::claim(source.clone()) {
            Some(draft) => draft,
            None => Self { source, marker: None },
        }
    }

    /// Takes over a draft left by an earlier session, so it is neither offered
    /// twice nor retired by anyone else. Fails while another running session
    /// still owns it.
    pub fn adopt(source: impl Into<PathBuf>) -> Option<Self> {
        Self::claim(source.into())
    }

    fn claim(source: PathBuf) -> Option<Self> {
        let marker = marker_path(&source);
        if let Some(directory) = marker.parent() {
            std::fs::create_dir_all(directory).ok()?;
        }
        let file = std::fs::OpenOptions::new().create(true).read(true).write(true).open(marker).ok()?;
        file.try_lock().ok()?;
        Some(Self { source, marker: Some(file) })
    }

    pub fn source(&self) -> &Path {
        &self.source
    }

    /// Removes this document's draft, and only this one.
    pub fn retire(&self) {
        crate::voo::clear_draft(&self.source);
    }
}

impl Drop for UntitledDraft {
    fn drop(&mut self) {
        // Only the owner removes the marker: release the lock first. A slot
        // that could not be claimed belongs to another session.
        if self.marker.take().is_some() {
            let _ = std::fs::remove_file(marker_path(&self.source));
        }
    }
}

/// Drafts left by sessions that are no longer running, newest first. An
/// active session's draft is excluded, and so is a draft another process has
/// already adopted; the legacy shared draft is included while it exists.
pub fn recoverable() -> Vec<PathBuf> {
    recoverable_in(&autosave_dir())
}

fn recoverable_in(directory: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(directory) else { return Vec::new() };
    let mut found: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else { continue };
        let Some(stem) = name.strip_suffix(".autosave") else { continue };
        let source = path.with_file_name(stem);
        if is_owned(&source) {
            continue;
        }
        let modified = entry.metadata().and_then(|meta| meta.modified()).unwrap_or(std::time::UNIX_EPOCH);
        found.push((modified, source));
    }
    found.sort_by(|left, right| right.0.cmp(&left.0));
    found.into_iter().map(|(_, source)| source).collect()
}

/// Whether a running session holds the slot. A stale marker from a crashed
/// session is unlocked, so the draft is recoverable again.
fn is_owned(source: &Path) -> bool {
    let Ok(file) = std::fs::OpenOptions::new().read(true).write(true).open(marker_path(source)) else {
        return false;
    };
    match file.try_lock() {
        Ok(()) => {
            let _ = file.unlock();
            false
        }
        Err(_) => true,
    }
}

/// Writes the first file for a pathless document. A live gesture is a preview
/// and is never serialized, and nothing is written before the first committed
/// edit: cancelling a gesture must not leave a file behind.
pub fn save_new_document(
    document: &Document,
    assets: &[Asset],
    committed: bool,
    gesture: Gesture,
    stem: &str,
) -> Result<Option<PathBuf>, String> {
    if !committed || gesture == Gesture::Active {
        return Ok(None);
    }
    let directory = projects_dir()?;
    // The path is unused: `save_new_in` claims a free name exclusively.
    let project = crate::voo::Project { path: PathBuf::new(), document: document.clone(), assets: assets.to_vec() };
    project.save_new_in(&directory, stem).map(Some)
}

/// Remembers the last revision that reached the disk and backs off after a
/// failure. It holds no document: the caller passes the current revision.
pub struct Autosave {
    enabled: bool,
    last_written: Option<u64>,
    last_attempt: Instant,
    failures: u32,
}

impl Autosave {
    pub fn new(enabled: bool) -> Self {
        Self { enabled, last_written: None, last_attempt: Instant::now(), failures: 0 }
    }

    pub fn failures(&self) -> u32 {
        self.failures
    }

    /// Test hook: pretend the last attempt happened a while ago.
    #[cfg(test)]
    pub fn backdate(&mut self, by: Duration) {
        self.last_attempt -= by;
    }

    /// The document was just opened from disk: nothing to write yet.
    pub fn mark_opened(&mut self, revision: u64, now: Instant) {
        self.last_written = Some(revision);
        self.failures = 0;
        self.last_attempt = now;
    }

    /// A manual save (or an autosave) wrote this revision.
    pub fn mark_saved(&mut self, revision: u64, now: Instant) {
        self.last_written = Some(revision);
        self.failures = 0;
        self.last_attempt = now;
    }

    fn delay(&self) -> Duration {
        if self.failures > 0 { RETRY_DELAY } else { AUTOSAVE_DELAY }
    }

    /// Whether the debounced autosave may run now.
    pub fn due(&self, revision: u64, gesture: Gesture, now: Instant) -> bool {
        if !self.enabled || gesture == Gesture::Active {
            return false;
        }
        if self.last_written == Some(revision) {
            return false;
        }
        now.saturating_duration_since(self.last_attempt) >= self.delay()
    }

    /// On close the debounce is skipped, but a gesture still blocks the write:
    /// closing mid-gesture must not persist its preview.
    pub fn needs_flush(&self, revision: u64, gesture: Gesture) -> bool {
        self.enabled && gesture == Gesture::Idle && self.last_written != Some(revision)
    }

    /// Records the result of one write attempt for `revision`.
    pub fn record(&mut self, revision: u64, outcome: Outcome, now: Instant) {
        self.last_attempt = now;
        match outcome {
            Outcome::Saved => {
                self.last_written = Some(revision);
                self.failures = 0;
            }
            Outcome::Conflict => self.failures = self.failures.saturating_add(1),
            Outcome::Failed => self.failures = self.failures.saturating_add(1),
        }
    }
}

/// Why a guarded project write did not land.
#[derive(Debug, PartialEq, Eq)]
pub enum WriteError {
    /// Someone else changed the file: never overwrite it.
    Conflict,
    Failed(String),
}

/// Writes `document` to `path` only while the file still matches `expected`.
/// Returns the fingerprint of the bytes now on disk.
pub fn write_guarded(
    path: &Path,
    document: &crate::document::Document,
    assets: &[crate::voo::Asset],
    expected: Option<&FileFingerprint>,
) -> Result<FileFingerprint, WriteError> {
    let project = crate::voo::Project {
        path: path.to_path_buf(),
        document: document.clone(),
        assets: assets.to_vec(),
    };
    match project.save_guarded(expected) {
        Ok(()) => FileFingerprint::read(path)
            .ok_or_else(|| WriteError::Failed("the file disappeared after writing it".into())),
        Err(error) if error.contains("changed on disk") => Err(WriteError::Conflict),
        Err(error) => Err(WriteError::Failed(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_preview_or_an_unedited_document_creates_no_file() {
        let document = Document::new(10.0, 10.0);
        assert_eq!(save_new_document(&document, &[], false, Gesture::Idle, "Untitled"), Ok(None));
        assert_eq!(save_new_document(&document, &[], true, Gesture::Active, "Untitled"), Ok(None));
    }

    #[test]
    fn concurrent_documents_keep_separate_recoverable_drafts() {
        let directory = std::env::temp_dir().join(format!("voo-draft-slots-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();

        let first = UntitledDraft::start_in(&directory);
        let second = UntitledDraft::start_in(&directory);
        let first_source = first.source().to_path_buf();
        let second_source = second.source().to_path_buf();
        assert_ne!(first_source, second_source, "one slot per open document");
        std::fs::write(crate::voo::draft_path(&second_source), b"second").unwrap();
        assert!(recoverable_in(&directory).is_empty(), "an active session is not offered: {:?}", recoverable_in(&directory));

        drop(first);
        assert!(recoverable_in(&directory).is_empty(), "a session without a draft offers nothing");
        std::fs::write(crate::voo::draft_path(&first_source), b"unrelated").unwrap();
        assert_eq!(recoverable_in(&directory), vec![first_source.clone()]);
        assert!(UntitledDraft::adopt(second_source.clone()).is_none(), "never adopt a live slot");

        drop(second);
        let adopted = UntitledDraft::adopt(second_source.clone()).expect("a stale slot can be adopted");
        assert_eq!(recoverable_in(&directory), vec![first_source.clone()],
            "an adopted draft is not offered twice");

        adopted.retire();
        assert!(!crate::voo::draft_path(&second_source).exists(), "only the saved draft is retired");
        assert!(crate::voo::draft_path(&first_source).exists(), "other drafts are untouched");

        let legacy = directory.join("Untitled.voo");
        std::fs::write(crate::voo::draft_path(&legacy), b"legacy").unwrap();
        let offered = recoverable_in(&directory);
        assert!(offered.contains(&legacy), "the shared legacy draft is still recovered");
        assert!(offered.contains(&first_source), "an unrelated draft stays recoverable");
        assert!(!offered.contains(&second_source));

        drop(adopted);
        let _ = std::fs::remove_dir_all(&directory);
    }

    fn at(seconds: u64) -> Instant {
        // A fixed origin keeps the state machine testable without sleeping.
        static ORIGIN: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
        let origin = *ORIGIN.get_or_init(Instant::now);
        origin + Duration::from_secs(seconds)
    }

    #[test]
    fn waits_for_the_debounce_and_only_for_a_changed_revision() {
        let mut autosave = Autosave::new(true);
        autosave.mark_opened(1, at(0));
        assert!(!autosave.due(1, Gesture::Idle, at(10)), "unchanged document");
        assert!(!autosave.due(2, Gesture::Idle, at(1)), "debounce not elapsed");
        assert!(autosave.due(2, Gesture::Idle, at(10)));
        autosave.record(2, Outcome::Saved, at(10));
        assert!(!autosave.due(2, Gesture::Idle, at(30)));
        assert!(autosave.due(3, Gesture::Idle, at(30)));
    }

    #[test]
    fn a_live_gesture_blocks_both_the_debounce_and_the_close_flush() {
        let autosave = Autosave::new(true);
        assert!(!autosave.due(1, Gesture::Active, at(10)));
        assert!(!autosave.needs_flush(1, Gesture::Active));
        assert!(autosave.needs_flush(1, Gesture::Idle));
    }

    #[test]
    fn a_disabled_autosave_never_writes() {
        let autosave = Autosave::new(false);
        assert!(!autosave.due(1, Gesture::Idle, at(10)));
        assert!(!autosave.needs_flush(1, Gesture::Idle));
    }

    #[test]
    fn a_failure_backs_off_and_a_manual_save_clears_it() {
        let mut autosave = Autosave::new(true);
        autosave.mark_opened(1, at(0));
        autosave.record(2, Outcome::Failed, at(5));
        assert!(!autosave.due(2, Gesture::Idle, at(6)), "retry waits longer");
        assert!(autosave.due(2, Gesture::Idle, at(30)));
        autosave.mark_saved(2, at(30));
        assert_eq!(autosave.failures(), 0);
        assert!(!autosave.due(2, Gesture::Idle, at(60)));
    }

    #[test]
    fn a_conflict_is_not_treated_as_a_save() {
        let mut autosave = Autosave::new(true);
        autosave.mark_opened(1, at(0));
        autosave.record(2, Outcome::Conflict, at(5));
        assert!(autosave.failures() > 0);
        assert!(autosave.needs_flush(2, Gesture::Idle), "still unsaved");
    }
}
