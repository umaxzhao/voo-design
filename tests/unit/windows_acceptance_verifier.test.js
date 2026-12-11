import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { verifyReport } from "../../deliverables/windows-storyboard-acceptance/verify-acceptance-report.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const verifier = path.resolve("deliverables/windows-storyboard-acceptance/verify-acceptance-report.mjs");

// A real MP4 (video + audio): the verifier probes it with ffprobe whenever the
// host has ffprobe, so a hand-built header blob would only pass on hosts without it.
function realMp4() {
  return fs.readFileSync("tests/fixtures/media/multi-audio.mp4");
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-verify-"));
  const mp4 = realMp4();
  const mp4Path = path.join(dir, "movie.mp4");
  fs.writeFileSync(mp4Path, mp4);
  const srt = "1\n00:00:00,000 --> 00:00:01,000\n中文字幕\n";
  const srtPath = path.join(dir, "movie.srt");
  fs.writeFileSync(srtPath, srt);
  const report = {
    model: "fake",
    instruction: "把第二镜头缩短、加叠化和中文字幕并导出",
    modelChose: [
      { name: "storyboard_edit", args: { op: "trim", index: 1 } },
      { name: "storyboard_edit", args: { op: "export" } },
    ],
    callOrder: [
      { name: "storyboard_edit", args: { op: "trim", index: 1 } },
      { name: "storyboard_edit", args: { op: "export" } },
    ],
    artifacts: {
      mp4: true,
      mp4Path,
      mp4Sha256: createHash("sha256").update(mp4).digest("hex"),
      srt,
      srtPath,
      partial: false,
    },
    passed: true,
    transcript: [],
  };
  const reportPath = path.join(dir, "report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report));
  return { dir, reportPath, report };
}

function verify(reportPath) {
  return spawnSync(process.execPath, [verifier, reportPath, "--allow-structural-only"], { encoding: "utf8" });
}

const hasFfprobe = spawnSync("ffprobe", ["-version"], { encoding: "utf8" }).status === 0;

describe("Windows acceptance verifier", () => {
  // The fixture must be a decodable MP4: with ffprobe installed (Linux hosts)
  // the verifier probes it, so a structurally-only fake passes on macOS and
  // fails on Linux for a reason that has nothing to do with the product.
  it.runIf(hasFfprobe)("uses a fixture MP4 that ffprobe can decode", () => {
    const { dir, report } = fixture();
    try {
      const probe = spawnSync(
        "ffprobe",
        ["-v", "error", "-show_entries", "stream=codec_type", "-of", "json", report.artifacts.mp4Path],
        { encoding: "utf8" },
      );
      expect(probe.status, probe.stderr).toBe(0);
      const kinds = new Set(JSON.parse(probe.stdout).streams.map((stream) => stream.codec_type));
      expect(kinds.has("video")).toBe(true);
      expect(kinds.has("audio")).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts a complete Storyboard report with MP4/SRT artifacts", () => {
    const { dir, reportPath } = fixture();
    try {
      const run = verify(reportPath);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("PASS");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects an unredacted secret or a missing export", () => {
    const { dir, reportPath, report } = fixture();
    try {
      fs.writeFileSync(reportPath, JSON.stringify({ ...report, instruction: "Bearer abc123" }));
      expect(verify(reportPath).status).toBe(1);
      fs.writeFileSync(
        reportPath,
        JSON.stringify({
          ...report,
          instruction: "ok",
          modelChose: [{ name: "storyboard_edit", args: { op: "trim" } }],
          callOrder: [{ name: "storyboard_edit", args: { op: "trim" } }],
        }),
      );
      const run = verify(reportPath);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("export");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("distinguishes an environment block from a model that did not select tools", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-classify-"));
    try {
      const blocked = path.join(dir, "blocked.json");
      fs.writeFileSync(
        blocked,
        JSON.stringify({
          status: "blocked_mcp_gateway_missing",
          blockingReason: "The r6 build exposes no MCP gateway.",
          realModel: {
            model: "qwen4-35b-a3b-iq4xs",
            probeResult: 'The model autonomously returned tool_calls: storyboard_edit {"op":"read"}.',
          },
          modelChose: [],
          callOrder: [],
          artifacts: {},
        }),
      );
      const blockedResult = verifyReport(blocked, { allowStructuralOnly: true });
      expect(blockedResult.classification).toBe("blocked_environment");
      expect(blockedResult.summary.modelEvidence).toContain("storyboard_edit");

      const noChoice = path.join(dir, "no-choice.json");
      fs.writeFileSync(noChoice, JSON.stringify({ modelChose: [], callOrder: [], artifacts: {} }));
      expect(verifyReport(noChoice, { allowStructuralOnly: true }).classification).toBe("model_did_not_select");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("merges an r7 blocked rerun without losing model evidence or a prior pass", () => {
    const { dir, report } = fixture();
    try {
      const previousBlocked = path.join(dir, "previous-blocked.json");
      fs.writeFileSync(previousBlocked, JSON.stringify({
        status: "blocked_mcp_gateway_missing",
        realModel: { model: "qwen4-35b-a3b-iq4xs", probeResult: 'The model autonomously returned tool_calls: storyboard_edit {"op":"read"}.' },
        modelChose: [], callOrder: [], artifacts: {},
      }));
      const nextBlocked = path.join(dir, "next-blocked.json");
      fs.writeFileSync(nextBlocked, JSON.stringify({ status: "blocked_mcp_gateway_missing", blockingReason: "r7 gateway still missing", modelChose: [], callOrder: [], artifacts: {} }));
      const mergedBlocked = path.join(dir, "merged-blocked.json");
      const merge = (a, b, out) => spawnSync(process.execPath, ["deliverables/windows-storyboard-acceptance/merge-acceptance-report.mjs", a, b, out], { encoding: "utf8" });
      expect(merge(previousBlocked, nextBlocked, mergedBlocked).status).toBe(0);
      const blocked = verifyReport(mergedBlocked, { allowStructuralOnly: true });
      expect(blocked.classification).toBe("blocked_environment");
      expect(blocked.summary.modelEvidence).toContain("storyboard_edit");

      const previousPassed = path.join(dir, "previous-passed.json");
      fs.writeFileSync(previousPassed, JSON.stringify(report));
      const mergedPassed = path.join(dir, "merged-passed.json");
      expect(merge(previousPassed, nextBlocked, mergedPassed).status).toBe(0);
      const passed = verifyReport(mergedPassed, { allowStructuralOnly: true });
      expect(passed.classification).toBe("passed");
      expect(passed.summary.mp4?.path).toBe(report.artifacts.mp4Path);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hard-gates a real report through package-check and writes the summary", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-package-"));
    try {
      const packageRoot = path.resolve("deliverables/windows-storyboard-acceptance");
      const copy = path.join(dir, "package");
      fs.cpSync(packageRoot, copy, { recursive: true });
      const mp4 = realMp4();
      const reports = path.join(copy, "reports");
      fs.mkdirSync(reports, { recursive: true });
      const mp4Path = path.join(reports, "movie.mp4");
      fs.writeFileSync(mp4Path, mp4);
      const srt = "1\n00:00:00,000 --> 00:00:01,000\n中文字幕\n";
      const srtPath = path.join(reports, "movie.srt");
      fs.writeFileSync(srtPath, srt);
      const report = {
        model: "fake",
        instruction: "把第二镜头缩短、加叠化和中文字幕并导出",
        modelChose: [{ name: "storyboard_edit", args: { op: "export" } }],
        callOrder: [{ name: "storyboard_edit", args: { op: "export" } }],
        artifacts: {
          mp4: true,
          mp4Path,
          mp4Sha256: createHash("sha256").update(mp4).digest("hex"),
          srt,
          srtPath,
          partial: false,
        },
        passed: true,
      };
      const reportPath = path.join(reports, "storyboard-agent.json");
      fs.writeFileSync(reportPath, JSON.stringify(report));
      const check = () =>
        spawnSync(process.execPath, [path.join(copy, "package-check.mjs"), "--allow-structural-only", "--report", path.join(reports, "storyboard-agent.json")], { encoding: "utf8" });
      const passed = check();
      expect(passed.status, passed.stderr || passed.stdout).toBe(0);
      expect(fs.readFileSync(path.join(copy, "ACCEPTANCE.md"), "utf8")).toContain("PASSED");
      expect(JSON.parse(fs.readFileSync(path.join(copy, "status.json"), "utf8")).status).toBe("passed");

      fs.writeFileSync(reportPath, JSON.stringify({ ...report, callOrder: [{ name: "storyboard_edit", args: { op: "trim" } }] }));
      expect(JSON.parse(fs.readFileSync(reportPath, "utf8")).callOrder[0].args.op).toBe("trim");
      const failed = check();
      expect(failed.status, failed.stderr || failed.stdout).toBe(1);
      expect(fs.readFileSync(path.join(copy, "ACCEPTANCE.md"), "utf8")).toContain("FAILED");
      expect(JSON.parse(fs.readFileSync(path.join(copy, "status.json"), "utf8")).status).toBe("tool_execution_failed");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
