/**
 * Decide a real-model acceptance report without reading the long transcript.
 *
 * CLI: node verify-acceptance-report.mjs <report.json> [--allow-structural-only]
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const storyboardTools = new Set(["storyboard_edit", "clip_edit"]);

/** Resolve a Windows artifact path next to the report when synced elsewhere. */
function resolveArtifact(reportPath, value) {
  if (!value) return null;
  if (fs.existsSync(value)) return value;
  const name = String(value).split(/[\\/]/).pop();
  const local = path.join(path.dirname(path.resolve(reportPath)), name);
  return fs.existsSync(local) ? local : value;
}

/** A missing gateway/build is an environment block, not a model choice. */
export function isEnvironmentBlocked(report) {
  return Boolean(
    report?.blockingReason ||
      /blocked|gateway_missing|environment/i.test(String(report?.status ?? "")) ||
      report?.mcpGateway?.port8787Listening === false,
  );
}

/** @returns {{ok: boolean, failures: string[], warnings: string[], summary: object}} */
export function verifyReport(reportPath, { allowStructuralOnly = false, env = process.env } = {}) {
  const failures = [];
  const warnings = [];
  let report;
  try {
    report = JSON.parse(fs.readFileSync(path.resolve(reportPath), "utf8"));
  } catch (error) {
    return { ok: false, failures: [`cannot read report: ${error.message}`], warnings, summary: {} };
  }

  const chosen = Array.isArray(report.modelChose) ? report.modelChose : [];
  const modelEvidence =
    typeof report.realModel?.probeResult === "string"
      ? report.realModel.probeResult
      : typeof report.modelEvidence === "string"
        ? report.modelEvidence
        : null;
  const blockedEvidence = isEnvironmentBlocked(report);
  if (!chosen.length) {
    failures.push(
      blockedEvidence
        ? "blocked: the environment did not provide the MCP gateway, so no tool could execute"
        : "modelChose is empty (the model did not choose a Storyboard tool)",
    );
  }
  for (const call of chosen) {
    if (!storyboardTools.has(call?.name)) failures.push(`modelChose has a non-Storyboard tool: ${call?.name}`);
  }
  if (!chosen.some((call) => call?.args?.op === "export")) {
    failures.push(blockedEvidence ? "blocked: no export could run without the gateway" : "the model never chose an export operation");
  }

  const order = Array.isArray(report.callOrder) ? report.callOrder : [];
  if (!order.length) failures.push("callOrder is empty");
  let cursor = 0;
  for (const call of chosen) {
    let found = -1;
    for (let index = cursor; index < order.length; index += 1) {
      if (order[index]?.name === call.name && order[index]?.args?.op === call.args?.op) {
        found = index;
        break;
      }
    }
    if (found < 0) failures.push(`callOrder is missing ${call.name}:${call.args?.op}`);
    else cursor = found + 1;
  }
  const lastStoryboardCall = [...order].reverse().find((call) => storyboardTools.has(call?.name));
  if (lastStoryboardCall?.args?.op !== "export") failures.push("the last Storyboard call in callOrder is not export");

  const artifacts = report.artifacts ?? {};
  const mp4Path = resolveArtifact(reportPath, artifacts.mp4Path);
  const srtPath = resolveArtifact(reportPath, artifacts.srtPath);
  let mp4Bytes = null;
  if (!mp4Path || !fs.existsSync(mp4Path)) {
    failures.push("artifacts.mp4Path is missing on disk");
  } else {
    mp4Bytes = fs.readFileSync(mp4Path);
    const hash = createHash("sha256").update(mp4Bytes).digest("hex");
    if (artifacts.mp4Sha256 && hash !== artifacts.mp4Sha256) failures.push(`MP4 hash ${hash} != ${artifacts.mp4Sha256}`);
    if (mp4Bytes.length < 100) failures.push("MP4 is too small");
    if (mp4Bytes.subarray(4, 8).toString() !== "ftyp") failures.push("MP4 has no ftyp box");
    const latin = mp4Bytes.toString("latin1");
    for (const box of ["moov", "mdat"]) if (!latin.includes(box)) failures.push(`MP4 has no ${box} box`);
    if (!latin.includes("avc1")) failures.push("MP4 has no avc1 video sample entry");
    if (!latin.includes("mp4a")) failures.push("MP4 has no mp4a audio sample entry");
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "json", mp4Path], { encoding: "utf8" });
    if (probe.error?.code === "ENOENT") {
      const message = "ffprobe not installed; MP4 was checked structurally only";
      allowStructuralOnly ? warnings.push(message) : failures.push(`${message} (pass --allow-structural-only to accept)`);
    } else if (probe.status !== 0) {
      failures.push(`ffprobe failed: ${probe.stderr.trim().slice(0, 200)}`);
    } else {
      const kinds = new Set(JSON.parse(probe.stdout).streams?.map((stream) => stream.codec_type));
      if (!kinds.has("video")) failures.push("ffprobe found no video stream");
      if (!kinds.has("audio")) failures.push("ffprobe found no audio stream");
    }
  }

  let srtCues = 0;
  if (typeof artifacts.srt !== "string" || !artifacts.srt.trim()) {
    failures.push("artifacts.srt is empty");
  } else {
    if (!srtPath || !fs.existsSync(srtPath)) failures.push("artifacts.srtPath is missing on disk");
    else if (fs.readFileSync(srtPath, "utf8") !== artifacts.srt) failures.push("SRT file differs from the report");
    const cues = artifacts.srt.trim().split(/\n\s*\n/);
    srtCues = cues.length;
    if (cues.some((cue) => !/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/.test(cue.trim()))) failures.push("SRT has a malformed cue");
  }
  if (artifacts.partial) failures.push("the export was partial");

  const raw = fs.readFileSync(path.resolve(reportPath), "utf8");
  for (const secret of [env.VOO_MCP_HTTP_TOKEN, env.VOO_TEST_MODEL_API_KEY].filter(Boolean)) {
    if (raw.includes(secret)) failures.push("report contains a configured token/key");
  }
  if (/Bearer\s+(?!\[redacted\])/i.test(raw)) failures.push("report contains an unredacted Bearer value");
  if (/\b(sk-|gho_|ghp_)[A-Za-z0-9_-]{8,}/.test(raw)) failures.push("report contains a key-shaped secret");
  if (raw.includes('"mp4Base64"')) failures.push("report embeds the MP4 base64 payload");

  return {
    ok: failures.length === 0,
    classification:
      failures.length === 0
        ? "passed"
        : blockedEvidence
          ? "blocked_environment"
          : !chosen.length
            ? "model_did_not_select"
            : "tool_execution_failed",
    failures,
    warnings,
    summary: {
      report: path.resolve(reportPath),
      model: report.model ?? report.realModel?.model ?? null,
      classification:
        failures.length === 0
          ? "passed"
          : blockedEvidence
            ? "blocked_environment"
            : !chosen.length
              ? "model_did_not_select"
              : "tool_execution_failed",
      modelEvidence,
      chosen: chosen.map((call) => `${call.name}:${call.args?.op ?? "?"}`),
      callOrder: order.map((call) => `${call.name}:${call.args?.op ?? "?"}`),
      mp4: mp4Path
        ? {
            path: path.resolve(mp4Path),
            bytes: mp4Bytes?.length ?? 0,
            sha256: artifacts.mp4Sha256 ?? null,
            duration: artifacts.duration ?? null,
            frames: artifacts.frames ?? null,
          }
        : null,
      srt: { path: srtPath ?? null, cues: srtCues },
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const reportPath = process.argv[2];
  if (!reportPath) {
    console.error("usage: node verify-acceptance-report.mjs <report.json> [--allow-structural-only]");
    process.exit(2);
  }
  const result = verifyReport(reportPath, { allowStructuralOnly: process.argv.includes("--allow-structural-only") });
  if (!result.ok) {
    console.error("FAIL");
    for (const failure of result.failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  for (const warning of result.warnings) console.warn(`WARN ${warning}`);
  console.log(
    `PASS ${result.summary.report}: ${result.summary.chosen.length} Storyboard choices, complete call order, MP4+SRT artifacts, no token/key`,
  );
}
