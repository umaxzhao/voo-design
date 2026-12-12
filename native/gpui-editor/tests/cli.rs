//! End-to-end checks for the headless CLI verbs against the real example
//! documents. Every run goes through the actual binary.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicUsize, Ordering};

fn binary() -> Command {
    Command::new(env!("CARGO_BIN_EXE_voo-gpui-editor"))
}

fn example(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/examples").join(name)
}

fn run(args: &[&str]) -> Output {
    binary().args(args).output().expect("run voo-gpui-editor")
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn stderr(output: &Output) -> String {
    text(&output.stderr)
}

/// Parse `--inspect` output for a document.
fn inspect(path: &Path) -> serde_json::Value {
    let output = run(&["--inspect", path.to_str().unwrap()]);
    assert!(output.status.success(), "--inspect {}: {}", path.display(), stderr(&output));
    serde_json::from_slice(&output.stdout).expect("inspect prints JSON")
}

struct TempDir(PathBuf);

impl TempDir {
    fn new(label: &str) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let path = std::env::temp_dir().join(format!(
            "voo-cli-{label}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn inspect_prints_a_summary_and_never_writes() {
    let input = example("pulse-dashboard.voo");
    let before = std::fs::read(&input).unwrap();
    let summary = inspect(&input);
    assert_eq!(summary["nodes"], 75);
    assert_eq!(summary["assets"], 1);
    assert_eq!(summary["valid"], true);
    assert_eq!(summary["layers"].as_array().unwrap().len(), 75);
    assert_eq!(summary["pages"].as_array().unwrap().len(), 1);
    assert_eq!(std::fs::read(&input).unwrap(), before);
}

#[test]
fn validate_accepts_every_example() {
    for name in ["pulse-dashboard.voo", "form-poster.voo", "music-discovery.voo", "f1-grand-prix.voo"] {
        let path = example(name);
        let output = run(&["--validate", path.to_str().unwrap()]);
        assert!(output.status.success(), "--validate {name}: {}", stderr(&output));
        assert!(text(&output.stdout).starts_with("ok: "), "{}", text(&output.stdout));
    }
}

#[test]
fn validate_and_inspect_reject_a_corrupt_file() {
    let temp = TempDir::new("corrupt");
    let input = temp.path("broken.voo");
    std::fs::write(&input, b"not a voo document").unwrap();
    for verb in ["--validate", "--inspect"] {
        let output = run(&[verb, input.to_str().unwrap()]);
        assert!(!output.status.success(), "{verb} accepted a corrupt file");
        assert!(!stderr(&output).is_empty());
    }
}

#[test]
fn history_undo_and_redo_reopen_consistently() {
    let input = example("form-poster.voo");
    let original = inspect(&input);
    let id = original["layers"][0]["id"].as_str().unwrap().to_owned();
    let temp = TempDir::new("history");
    let edited = temp.path("edited.voo");
    let undone = temp.path("undone.voo");
    let redone = temp.path("redone.voo");

    let set = format!("set:{id}:name=Renamed");
    for (path, steps) in [
        (&edited, vec![set.as_str()]),
        (&undone, vec![set.as_str(), "undo"]),
        (&redone, vec![set.as_str(), "undo", "redo"]),
    ] {
        let mut args = vec!["--history", input.to_str().unwrap(), path.to_str().unwrap()];
        args.extend(steps);
        let output = run(&args);
        assert!(output.status.success(), "--history: {}", stderr(&output));
    }

    // Reopening the undone file matches the original layers; redo matches the edit.
    assert_eq!(inspect(&undone)["layers"], original["layers"]);
    assert_eq!(inspect(&redone)["layers"], inspect(&edited)["layers"]);
    assert_eq!(inspect(&edited)["layers"][0]["name"], "Renamed");
}

#[test]
fn history_failures_do_not_write_output() {
    let input = example("form-poster.voo");
    let id = inspect(&input)["layers"][0]["id"].as_str().unwrap().to_owned();
    let temp = TempDir::new("history-fail");
    let output_path = temp.path("out.voo");
    let out = output_path.to_str().unwrap();
    let bad_width = format!("set:{id}:width=-5");

    for step in ["undo", "redo", "bogus", bad_width.as_str()] {
        let output = run(&["--history", input.to_str().unwrap(), out, step]);
        assert!(!output.status.success(), "step {step:?} was accepted");
        assert!(!output_path.exists(), "step {step:?} wrote {out}");
    }
}

#[test]
fn boolean_union_merges_two_layers() {
    let input = example("pulse-dashboard.voo");
    let summary = inspect(&input);
    let rects: Vec<&str> = summary["layers"].as_array().unwrap().iter()
        .filter(|layer| layer["kind"] == "rect")
        .filter_map(|layer| layer["id"].as_str())
        .take(2)
        .collect();
    assert_eq!(rects.len(), 2, "the example needs two rect layers");
    let temp = TempDir::new("boolean");
    let output_path = temp.path("union.voo");
    let output = run(&["--boolean", input.to_str().unwrap(), output_path.to_str().unwrap(),
        "union", &format!("{},{}", rects[0], rects[1])]);
    assert!(output.status.success(), "--boolean: {}", stderr(&output));
    let merged = inspect(&output_path);
    assert_eq!(merged["nodes"], summary["nodes"].as_u64().unwrap() - 1);
    assert_eq!(merged["valid"], true);
}

#[test]
fn boolean_failures_do_not_write_output() {
    let input = example("pulse-dashboard.voo");
    let id = inspect(&input)["layers"][0]["id"].as_str().unwrap().to_owned();
    let temp = TempDir::new("boolean-fail");
    let output_path = temp.path("out.voo");
    let out = output_path.to_str().unwrap();

    for (operation, targets) in [("glitter", id.as_str()), ("union", id.as_str())] {
        let output = run(&["--boolean", input.to_str().unwrap(), out, operation, targets]);
        assert!(!output.status.success(), "{operation} {targets} was accepted");
        assert!(!output_path.exists(), "{operation} {targets} wrote {out}");
    }
}

#[test]
fn frame_creates_a_layer_and_rejects_bad_values() {
    let input = example("form-poster.voo");
    let before = inspect(&input);
    let temp = TempDir::new("frame");
    let output_path = temp.path("frame.voo");
    let output = run(&["--frame", input.to_str().unwrap(), output_path.to_str().unwrap(),
        "new", "width=320", "height=240", "cornerRadius=8"]);
    assert!(output.status.success(), "--frame: {}", stderr(&output));
    let after = inspect(&output_path);
    assert_eq!(after["nodes"], before["nodes"].as_u64().unwrap() + 1);
    assert_eq!(after["frames"], before["frames"].as_u64().unwrap() + 1);

    let bad_path = temp.path("bad.voo");
    let output = run(&["--frame", input.to_str().unwrap(), bad_path.to_str().unwrap(),
        "new", "width=0"]);
    assert!(!output.status.success());
    assert!(!bad_path.exists());
}

#[test]
fn benchmark_fixtures_open_as_normal_documents_and_never_overwrite() {
    let temp = TempDir::new("bench");
    let dir = temp.path("fixtures");
    let args = ["--bench-fixtures", dir.to_str().unwrap()];
    let output = run(&args);
    assert!(output.status.success(), "{}", stderr(&output));
    for (name, count) in [("wrapped-400", 400), ("wrapped-1000", 1000),
                          ("wrapped-5000", 5000), ("unique-5000", 5000)] {
        let report = inspect(&dir.join(format!("{name}.voo")));
        assert_eq!(report["nodes"], count);
        assert_eq!(report["valid"], true);
    }
    assert!(!run(&args).status.success());
}

#[test]
fn bench_reports_phases_for_a_real_document() {
    let input = example("form-poster.voo");
    let output = run(&["--bench", input.to_str().unwrap(), "1", "1"]);
    assert!(output.status.success(), "--bench: {}", stderr(&output));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert!(report["nodes"].as_u64().unwrap() > 0);
    assert!(report["rasterMedianMs"].as_f64().unwrap() > 0.0);
    assert!(report["pngBytes"].as_u64().unwrap() > 0);
}

fn run_env(args: &[&str], envs: &[(&str, &Path)]) -> Output {
    let mut command = binary();
    for (name, value) in envs {
        command.env(name, value);
    }
    command.args(args).output().expect("run voo-gpui-editor")
}

/// An isolated documents, recents and profile directory for one session.
struct Session {
    temp: TempDir,
    projects: PathBuf,
    profile: PathBuf,
}

impl Session {
    fn new(label: &str) -> Self {
        let temp = TempDir::new(label);
        let projects = temp.path("projects");
        let profile = temp.path("profile");
        std::fs::create_dir_all(&projects).unwrap();
        std::fs::create_dir_all(&profile).unwrap();
        Self { temp, projects, profile }
    }

    fn envs(&self) -> [(&str, &Path); 3] {
        [
            ("VOO_PROJECTS_DIR", self.projects.as_path()),
            ("VOO_USER_DATA_DIR", self.profile.as_path()),
            ("VOO_DOCUMENTS_ROOT", self.temp.0.as_path()),
        ]
    }

    fn run(&self, steps: &[&str]) -> Output {
        let mut args = vec!["--autosave-session"];
        args.extend_from_slice(steps);
        run_env(&args, &self.envs())
    }

    /// Starts a session that stays alive, holding its draft slot, until the
    /// child is killed.
    fn spawn_held(&self, steps: &[&str]) -> std::process::Child {
        let mut command = binary();
        command.arg("--autosave-session").args(steps);
        for (name, value) in self.envs() { command.env(name, value); }
        command.stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn().expect("spawn a held autosave session")
    }

    /// Waits until at least `count` drafts exist on disk.
    fn wait_for_drafts(&self, count: usize) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
        while self.drafts().len() < count {
            assert!(std::time::Instant::now() < deadline, "timed out with {:?}", self.drafts());
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }

    fn project_files(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(&self.projects).unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    fn recents(&self) -> Vec<PathBuf> {
        let text = std::fs::read_to_string(self.profile.join("recents.json")).unwrap_or_else(|_| "[]".into());
        serde_json::from_str(&text).unwrap()
    }

    fn drafts(&self) -> Vec<PathBuf> {
        let mut drafts = Vec::new();
        let mut pending = vec![self.temp.0.clone()];
        while let Some(directory) = pending.pop() {
            for entry in std::fs::read_dir(directory).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    pending.push(path);
                } else if path.extension().is_some_and(|extension| extension == "autosave") {
                    drafts.push(path);
                }
            }
        }
        drafts
    }
}

fn layer_width(path: &Path) -> f64 {
    inspect(path)["layers"][0]["width"].as_f64().unwrap()
}

fn assert_width(path: &Path, expected: f64) {
    let width = layer_width(path);
    assert!((width - expected).abs() < 1e-3, "{}: width {width}", path.display());
}

#[test]
fn autosave_session_creates_one_file_per_document_without_replacing() {
    let session = Session::new("autosave-new");
    // A preview alone creates nothing.
    let output = session.run(&["preview:rect:width=300", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(text(&output.stdout).trim(), "none");
    assert!(session.project_files().is_empty());

    // The first committed edit creates a file on immediate close.
    let output = session.run(&["set:rect:width=120", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(text(&output.stdout).contains("Untitled.voo"), "{}", text(&output.stdout));
    let first = session.projects.join("Untitled.voo");
    assert_width(&first, 120.0);

    // A second document never replaces the first one.
    let output = session.run(&["set:rect:width=130", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(text(&output.stdout).contains("Untitled 2.voo"), "{}", text(&output.stdout));
    assert_width(&first, 120.0);
    assert_eq!(session.project_files(), vec!["Untitled 2.voo", "Untitled.voo"]);

    // Recents has one entry per created file, with no duplicates.
    let recents = session.recents();
    assert_eq!(recents, vec![session.projects.join("Untitled 2.voo"), first]);
    assert!(session.drafts().is_empty(), "a successful save retires the draft");
}

#[test]
fn autosave_session_close_during_a_preview_keeps_only_committed_changes() {
    let session = Session::new("autosave-preview");
    // Cancel restores the document: nothing is created.
    let output = session.run(&["preview:rect:width=900", "cancel", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(text(&output.stdout).trim(), "none");
    assert!(session.project_files().is_empty());

    // Closing during a preview writes the committed width, never the preview.
    let output = session.run(&["set:rect:width=140", "preview:rect:width=999", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    let saved = session.projects.join("Untitled.voo");
    assert_width(&saved, 140.0);
}

#[test]
fn autosave_session_crash_keeps_a_draft_that_the_next_process_recovers() {
    let session = Session::new("autosave-crash");
    let output = session.run(&["set:rect:width=150", "crash"]);
    assert!(!output.status.success(), "a crash is not a clean exit");
    assert!(session.project_files().is_empty(), "a crash creates no project file");
    let drafts = session.drafts();
    assert_eq!(drafts.len(), 1, "one recoverable draft: {drafts:?}");

    // A fresh process offers and recovers the draft. Closing right away keeps
    // it (nothing was committed in this process), so the data is never lost.
    let output = session.run(&["recover", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(session.project_files().is_empty());
    assert_eq!(session.drafts().len(), 1, "the recovered draft is still the only copy");

    // Continuing the recovered document saves it, then retires the draft.
    let output = session.run(&["recover", "set:rect:height=80", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    let saved = session.projects.join("Untitled.voo");
    assert_width(&saved, 150.0);
    assert_eq!(inspect(&saved)["layers"][0]["height"], 80.0);
    assert!(session.drafts().is_empty(), "the recovered draft is retired after the save");
}

#[test]
fn concurrent_sessions_keep_distinct_drafts_and_recover_both() {
    let session = Session::new("autosave-concurrent");
    let mut first = session.spawn_held(&["set:rect:width=150", "draft", "hold"]);
    session.wait_for_drafts(1);
    let mut second = session.spawn_held(&["set:rect:width=250", "draft", "hold"]);
    session.wait_for_drafts(2);

    // A running session's draft is never offered to another process.
    let output = session.run(&["list"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(text(&output.stdout).starts_with("recoverable 0"), "{}", text(&output.stdout));

    // Both processes die without a clean exit: the OS releases their slots.
    first.kill().unwrap();
    second.kill().unwrap();
    first.wait().unwrap();
    second.wait().unwrap();
    assert_eq!(session.drafts().len(), 2, "both drafts survive the crash");

    // Each draft comes back with its own content, in its own file.
    for remaining in [1, 0] {
        let output = session.run(&["recover", "set:rect:height=80", "close"]);
        assert!(output.status.success(), "{}", stderr(&output));
        assert_eq!(session.drafts().len(), remaining, "only the saved draft is retired");
    }
    assert_eq!(session.project_files(), ["Untitled 2.voo", "Untitled.voo"]);
    let mut widths: Vec<i64> = session.project_files().iter()
        .map(|name| layer_width(&session.projects.join(name)).round() as i64).collect();
    widths.sort();
    assert_eq!(widths, [150, 250], "no recovered content is lost or merged");
}

#[test]
fn a_save_never_retires_another_documents_draft() {
    let session = Session::new("autosave-unrelated");
    let output = session.run(&["set:rect:width=90", "crash"]);
    assert!(!output.status.success(), "a crash is not a clean exit");
    let crashed = session.drafts().pop().unwrap();
    // The slot every pathless document shared in older builds.
    let legacy = session.profile.join("autosave").join("Untitled.voo.autosave");
    std::fs::create_dir_all(legacy.parent().unwrap()).unwrap();
    std::fs::copy(&crashed, &legacy).unwrap();
    std::fs::remove_file(&crashed).unwrap();
    let legacy_bytes = std::fs::read(&legacy).unwrap();

    let output = session.run(&["set:rect:width=180", "draft", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert_width(&session.projects.join("Untitled.voo"), 180.0);
    assert_eq!(std::fs::read(&legacy).unwrap(), legacy_bytes, "an unrelated draft is untouched");
    assert_eq!(session.drafts(), [legacy], "only this document's draft was retired");

    // The old draft is still offered, recovered and only then retired.
    let output = session.run(&["list"]);
    assert!(text(&output.stdout).starts_with("recoverable 1"), "{}", text(&output.stdout));
    let output = session.run(&["recover", "set:rect:height=70", "close"]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert_width(&session.projects.join("Untitled 2.voo"), 90.0);
    assert!(session.drafts().is_empty(), "the recovered legacy draft is retired after its save");
}

#[test]
fn autosave_session_respects_the_configured_workspace_and_the_override() {
    let session = Session::new("autosave-config");
    let configured = session.temp.path("configured");
    std::fs::create_dir_all(&configured).unwrap();
    let config = serde_json::json!({ "path": configured.to_str().unwrap() }).to_string();
    std::fs::write(session.profile.join("projects_config.json"), config).unwrap();

    // Without an override the workspace configured by the desktop app wins.
    let envs = [
        ("VOO_USER_DATA_DIR", session.profile.as_path()),
        ("VOO_DOCUMENTS_ROOT", session.temp.0.as_path()),
    ];
    let output = run_env(&["--autosave-session", "set:rect:width=111", "close"], &envs);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(configured.join("Untitled.voo").exists(), "{}", text(&output.stdout));

    // An explicit override wins over the configured workspace.
    let override_dir = session.temp.path("override");
    std::fs::create_dir_all(&override_dir).unwrap();
    let envs = [
        ("VOO_PROJECTS_DIR", override_dir.as_path()),
        ("VOO_USER_DATA_DIR", session.profile.as_path()),
        ("VOO_DOCUMENTS_ROOT", session.temp.0.as_path()),
    ];
    let output = run_env(&["--autosave-session", "set:rect:width=112", "close"], &envs);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(override_dir.join("Untitled.voo").exists());
    assert_eq!(inspect(&override_dir.join("Untitled.voo"))["layers"][0]["width"].as_f64().unwrap().round(), 112.0);
}
