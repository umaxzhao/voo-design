/** Verify this package's manifest and required files before handing it off. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const required = [
  "accept-storyboard.ps1",
  "agent-storyboard-acceptance.mjs",
  "README.md",
  "HANDOFF.md",
  "report.example.json",
  "status.json",
  "record-status.mjs",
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
console.log("package ok");
console.log('shortest command: .\\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出"');
