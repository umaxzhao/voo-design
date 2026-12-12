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
