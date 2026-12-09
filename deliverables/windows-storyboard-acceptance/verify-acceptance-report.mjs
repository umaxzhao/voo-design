#!/usr/bin/env node
/**
 * Decide a real-model acceptance report without reading the long transcript.
 *
 * Usage:
 *   node verify-acceptance-report.mjs <report.json> [--allow-structural-only]
 *
 * Checks: model chose Storyboard tools, callOrder is complete, MP4/SRT exist,
 * the MP4 has the expected track structure (and ffprobe when available), and no
 * token/key leaked into the report.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const reportPath = process.argv[2];
const allowStructuralOnly = process.argv.includes("--allow-structural-only");
if (!reportPath) {
  console.error("usage: node verify-acceptance-report.mjs <report.json> [--allow-structural-only]");
  process.exit(2);
}
const failures = [];
const warnings = [];
let report;
try {
  report = JSON.parse(fs.readFileSync(path.resolve(reportPath), "utf8"));
} catch (error) {
  console.error(`FAIL cannot read report: ${error.message}`);
  process.exit(1);
}

const storyboardTools = new Set(["storyboard_edit", "clip_edit"]);
const chosen = Array.isArray(report.modelChose) ? report.modelChose : [];
if (!chosen.length) failures.push("modelChose is empty (the model did not choose a Storyboard tool)");
for (const call of chosen) {
  if (!storyboardTools.has(call?.name)) failures.push(`modelChose has a non-Storyboard tool: ${call?.name}`);
}
if (!chosen.some((call) => call?.args?.op === "export")) failures.push("the model never chose an export operation");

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
if (order.at(-1)?.args?.op !== "export") failures.push("callOrder does not end with export");

const artifacts = report.artifacts ?? {};
if (!artifacts.mp4Path || !fs.existsSync(artifacts.mp4Path)) {
  failures.push("artifacts.mp4Path is missing on disk");
} else {
  const bytes = fs.readFileSync(artifacts.mp4Path);
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (artifacts.mp4Sha256 && hash !== artifacts.mp4Sha256) failures.push(`MP4 hash ${hash} != ${artifacts.mp4Sha256}`);
  if (bytes.length < 100) failures.push("MP4 is too small");
  if (bytes.subarray(4, 8).toString() !== "ftyp") failures.push("MP4 has no ftyp box");
  const latin = bytes.toString("latin1");
  for (const box of ["moov", "mdat"]) if (!latin.includes(box)) failures.push(`MP4 has no ${box} box`);
  if (!latin.includes("avc1")) failures.push("MP4 has no avc1 video sample entry");
  if (!latin.includes("mp4a")) failures.push("MP4 has no mp4a audio sample entry");
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "json", artifacts.mp4Path], { encoding: "utf8" });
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
if (typeof artifacts.srt !== "string" || !artifacts.srt.trim()) {
  failures.push("artifacts.srt is empty");
} else {
  if (!artifacts.srtPath || !fs.existsSync(artifacts.srtPath)) failures.push("artifacts.srtPath is missing on disk");
  else if (fs.readFileSync(artifacts.srtPath, "utf8") !== artifacts.srt) failures.push("SRT file differs from the report");
  const cues = artifacts.srt.trim().split(/\n\s*\n/);
  if (cues.some((cue) => !/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/.test(cue.trim()))) failures.push("SRT has a malformed cue");
}
if (artifacts.partial) failures.push("the export was partial");

const raw = fs.readFileSync(path.resolve(reportPath), "utf8");
for (const secret of [process.env.VOO_MCP_HTTP_TOKEN, process.env.VOO_TEST_MODEL_API_KEY].filter(Boolean)) {
  if (raw.includes(secret)) failures.push("report contains a configured token/key");
}
if (/Bearer\s+(?!\[redacted\])/i.test(raw)) failures.push("report contains an unredacted Bearer value");
if (/\b(sk-|gho_|ghp_)[A-Za-z0-9_-]{8,}/.test(raw)) failures.push("report contains a key-shaped secret");
if (raw.includes('"mp4Base64"')) failures.push("report embeds the MP4 base64 payload");

if (failures.length) {
  console.error("FAIL");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
for (const warning of warnings) console.warn(`WARN ${warning}`);
console.log(
  `PASS ${path.resolve(reportPath)}: ${chosen.length} Storyboard choices, complete call order, MP4+SRT artifacts, no token/key`,
);
