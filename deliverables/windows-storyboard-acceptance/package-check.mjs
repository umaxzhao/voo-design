/** Verify this package's manifest, and its real report when one is present. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { verifyReport } from "./verify-acceptance-report.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const reportArg = args[args.indexOf("--report") + 1];
const explicitReport = args.includes("--report") ? reportArg : null;
const allowStructuralOnly =
  args.includes("--allow-structural-only") ||
  process.env.VOO_ACCEPT_ALLOW_STRUCTURAL === "1";

const required = [
  "accept-storyboard.ps1",
  "agent-storyboard-acceptance.mjs",
  "README.md",
  "HANDOFF.md",
  "report.example.json",
  "status.json",
  "record-status.mjs",
  "verify-acceptance-report.mjs",
  "merge-acceptance-report.mjs",
  "protocol-test/protocol-check.mjs",
];
let failed = false;
for (const file of required) {
  if (!fs.existsSync(path.join(root, file))) {
    console.error(`missing ${file}`);
    failed = true;
  }
}
for (const line of fs.readFileSync(path.join(root, "MANIFEST.sha256"), "utf8").trim().split("\n")) {
  if (!line.trim()) continue;
  const [expected, file] = line.split(/\s+/, 2);
  const target = path.join(root, file.replace(/^\.\//, ""));
  if (!fs.existsSync(target)) {
    console.error(`missing ${file}`);
    failed = true;
    continue;
  }
  const actual = createHash("sha256").update(fs.readFileSync(target)).digest("hex");
  if (actual !== expected) {
    console.error(`hash mismatch ${file}: ${actual} != ${expected}`);
    failed = true;
  }
}
if (failed) process.exit(1);

const reportsDir = path.join(root, "reports");
const discovered = explicitReport
  ? [path.resolve(explicitReport)]
  : fs.existsSync(reportsDir)
    ? fs
        .readdirSync(reportsDir)
        .filter((file) => file.endsWith(".json"))
        .map((file) => path.join(reportsDir, file))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    : [];
const reportPath = discovered[0] ?? null;

function writeSummary(result) {
  const relative = (value) => (value ? path.relative(root, value) || value : "missing");
  const lines = result
    ? [
        "# Storyboard real-model acceptance",
        "",
        `Status: **${result.summary.classification.toUpperCase()}**`,
        `Checked: ${new Date().toISOString()}`,
        `Report: \`${relative(result.summary.report)}\``,
        `Model: ${result.summary.model ?? "unknown"}`,
        result.summary.modelEvidence
          ? `Real model evidence: ${result.summary.modelEvidence}`
          : "Real model evidence: none",
        `Model chose: ${result.summary.chosen.join(" -> ") || "nothing"}`,
        `Call order: ${result.summary.callOrder.join(" -> ") || "empty"}`,
        result.summary.mp4
          ? `MP4: \`${relative(result.summary.mp4.path)}\` (${result.summary.mp4.bytes} bytes, ${result.summary.mp4.frames ?? "?"} frames, ${result.summary.mp4.duration ?? "?"}s${result.summary.mp4.sha256 ? `, sha256 ${result.summary.mp4.sha256.slice(0, 12)}…` : ""})`
          : "MP4: missing",
        result.summary.srt
          ? `SRT: \`${relative(result.summary.srt.path)}\` (${result.summary.srt.cues} cues)`
          : "SRT: missing",
        ...(result.failures.length ? ["", "Failures:", ...result.failures.map((failure) => `- ${failure}`)] : []),
        ...(result.warnings.length ? ["", "Warnings:", ...result.warnings.map((warning) => `- ${warning}`)] : []),
      ]
    : [
        "# Storyboard real-model acceptance",
        "",
        "Status: **PENDING**",
        "No real-model report is present in this package.",
        "Do not mark this package passed until a Windows report is verified.",
      ];
  fs.writeFileSync(path.join(root, "ACCEPTANCE.md"), `${lines.join("\n")}\n`);
}

function writeStatus(result) {
  const statusPath = path.join(root, "status.json");
  const previous = fs.existsSync(statusPath) ? JSON.parse(fs.readFileSync(statusPath, "utf8")) : {};
  fs.writeFileSync(
    statusPath,
    `${JSON.stringify(
      {
        ...previous,
        status: result.summary.classification,
        updatedAt: new Date().toISOString(),
        report: path.relative(root, result.summary.report) || result.summary.report,
        model: result.summary.model,
        modelEvidence: result.summary.modelEvidence,
        chosenTools: result.summary.chosen.map((entry) => {
          const [name, op] = entry.split(":");
          return { name, op };
        }),
        callOrder: result.summary.callOrder.map((entry) => {
          const [name, op] = entry.split(":");
          return { name, op };
        }),
        artifacts: { mp4: Boolean(result.summary.mp4), srt: Boolean(result.summary.srt?.cues) },
        reason: result.ok
          ? "Report verified."
          : result.summary.classification === "blocked_environment" && result.summary.modelEvidence
            ? `Blocked by the environment; the real model had already selected: ${result.summary.modelEvidence}`
            : result.failures.join("; "),
      },
      null,
      2,
    )}\n`,
  );
}

if (!reportPath) {
  writeSummary(null);
  console.log("package ok (manifest only)");
  console.log("no real-model report found; ACCEPTANCE.md says PENDING");
} else {
  const result = verifyReport(reportPath, { allowStructuralOnly });
  writeSummary(result);
  writeStatus(result);
  if (!result.ok) {
    console.error(`report failed: ${result.failures.join("; ")}`);
    process.exit(1);
  }
  for (const warning of result.warnings) console.warn(`WARN ${warning}`);
  console.log(`package ok; report passed: ${result.summary.report}`);
}
console.log('shortest command: .\\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出"');
