/**
 * CI guard for the Windows real-model acceptance state.
 *
 * It never invents a pass: a blocked environment stays blocked, and a report is
 * only "passed" when the verifier finds the model's Storyboard choices, a
 * complete call order and real MP4/SRT artifacts.
 */
import fs from "node:fs";
import path from "node:path";
import { verifyReport } from "../deliverables/windows-storyboard-acceptance/verify-acceptance-report.mjs";

const root = path.resolve("deliverables/windows-storyboard-acceptance");
const statusPath = path.join(root, "status.json");
const savedStatus = fs.existsSync(statusPath)
  ? JSON.parse(fs.readFileSync(statusPath, "utf8"))
  : null;
const preferred = savedStatus?.report
  ? path.isAbsolute(savedStatus.report)
    ? savedStatus.report
    : path.join(root, savedStatus.report)
  : null;
const reportsDir = path.join(root, "reports");
const reports =
  preferred && fs.existsSync(preferred)
    ? [preferred]
    : fs.existsSync(reportsDir)
      ? fs
          .readdirSync(reportsDir)
          .filter((file) => file.endsWith(".json"))
          .map((file) => path.join(reportsDir, file))
          .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      : [];
if (!reports.length) {
  console.error("No Windows acceptance report is committed.");
  process.exit(1);
}
const reportPath = reports[0];
const result = verifyReport(reportPath, { allowStructuralOnly: true });
const status = savedStatus;
const allowed = new Set(["passed", "blocked_environment", "model_did_not_select", "tool_execution_failed"]);
if (!allowed.has(result.classification)) {
  console.error(`Unknown classification: ${result.classification}`);
  process.exit(1);
}
if (status?.status && status.status !== result.classification) {
  console.error(`status.json (${status.status}) disagrees with the report (${result.classification})`);
  process.exit(1);
}
if (result.classification === "blocked_environment") {
  if (!result.summary.modelEvidence || !/storyboard_edit/i.test(result.summary.modelEvidence)) {
    console.error("A blocked environment must retain the model's recorded Storyboard choice.");
    process.exit(1);
  }
}
if (result.classification === "passed" && !result.ok) {
  console.error("A passed classification must satisfy the full verifier.");
  process.exit(1);
}
console.log(
  `${result.classification}: ${path.relative(process.cwd(), reportPath)}` +
    (result.summary.modelEvidence ? ` | ${result.summary.modelEvidence}` : ""),
);
