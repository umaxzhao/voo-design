#!/usr/bin/env node
/**
 * Summarises cross-platform release evidence without ever counting a skipped
 * platform as a pass.
 *
 * Usage:
 *   node scripts/release-acceptance-status.mjs \
 *     --report linux=/tmp/release-linux.json \
 *     --report mac=/tmp/release-mac.json \
 *     --report win=/tmp/release-win.json \
 *     --require linux,mac,win \
 *     --ref refs/heads/integration/editor-ui-fixes \
 *     --deploy-check
 *
 * Exit codes: 0 all required platforms verified; 1 a report failed or is
 * invalid; 2 evidence is missing/incomplete; 3 deploy requested off main.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function classifyReport(report) {
  if (!report || typeof report !== "object") return { status: "INVALID", reason: "not an object" };
  if (!Array.isArray(report.results)) return { status: "INVALID", reason: "results missing" };
  const failed = report.results.filter((result) => result.exitCode !== 0);
  if (failed.length) {
    return { status: "FAILED", reason: `${failed.length} step(s) failed`, failed: failed.map((result) => result.command?.join(" ") ?? result.step) };
  }
  if (report.complete !== true) return { status: "INCOMPLETE", reason: "report.complete is not true" };
  return { status: "VERIFIED", reason: `${report.results.length} steps passed`, revision: report.revision ?? null };
}

export function summarise({ reports, required, ref = null, deployCheck = false }) {
  const rows = required.map((platform) => {
    const report = reports[platform];
    if (report === undefined) return { platform, status: "MISSING", reason: "no report" };
    try {
      return { platform, ...classifyReport(typeof report === "string" ? JSON.parse(readFileSync(report, "utf8")) : report) };
    } catch (error) {
      return { platform, status: "INVALID", reason: error.message };
    }
  });
  const failed = rows.filter((row) => row.status === "FAILED" || row.status === "INVALID");
  const incomplete = rows.filter((row) => row.status === "MISSING" || row.status === "INCOMPLETE");
  const deployBlocked = deployCheck && ref !== "refs/heads/main";
  const code = failed.length ? 1 : incomplete.length ? 2 : deployBlocked ? 3 : 0;
  return { rows, code, deployBlocked,
    verdict: failed.length ? "FAILED" : incomplete.length ? "INCOMPLETE" : deployBlocked ? "VERIFIED_BUT_NOT_DEPLOYABLE" : "VERIFIED" };
}

function parseArgs(argv) {
  const reports = {};
  let required = [];
  let ref = null;
  let deployCheck = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--report") {
      const [platform, path] = String(argv[++index]).split("=");
      if (!platform || !path) throw new Error("--report expects platform=path");
      reports[platform] = path;
    } else if (arg === "--require") required = String(argv[++index]).split(",").filter(Boolean);
    else if (arg === "--ref") ref = argv[++index];
    else if (arg === "--deploy-check") deployCheck = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!required.length) required = Object.keys(reports);
  return { reports, required, ref, deployCheck };
}

function main() {
  const summary = summarise(parseArgs(process.argv.slice(2)));
  for (const row of summary.rows) console.log(`${row.status}\t${row.platform}\t${row.reason}`);
  if (summary.deployBlocked) console.log("DEPLOY BLOCKED: only refs/heads/main may deploy");
  console.log(summary.verdict);
  process.exitCode = summary.code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
