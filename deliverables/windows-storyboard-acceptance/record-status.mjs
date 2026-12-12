/** Fold a real-model report into status.json for the Windows session handoff. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const reportPath = process.argv[2];
const statusPath = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, "status.json");
if (!reportPath) {
  console.error("usage: node record-status.mjs <report.json> [status.json]");
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(path.resolve(reportPath), "utf8"));
const previous = fs.existsSync(statusPath) ? JSON.parse(fs.readFileSync(statusPath, "utf8")) : {};
const next = {
  ...previous,
  status: report.passed ? "passed_windows" : "failed_windows",
  updatedAt: new Date().toISOString(),
  report: path.resolve(reportPath),
  model: report.model ?? null,
  chosenTools: (report.modelChose ?? []).map((call) => ({ name: call.name, op: call.args?.op ?? null })),
  callOrder: (report.callOrder ?? []).map((call) => ({ name: call.name, op: call.args?.op ?? null })),
  artifacts: {
    mp4: Boolean(report.artifacts?.mp4),
    srt: typeof report.artifacts?.srt === "string",
  },
  reason: report.reason ?? null,
};
fs.writeFileSync(statusPath, `${JSON.stringify(next, null, 2)}\n`);
console.log(`status: ${next.status}`);
