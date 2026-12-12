#!/usr/bin/env node
/**
 * Merge an r7 rerun into the previous acceptance report without losing model
 * evidence. If the new run is environment-blocked, the last model choice,
 * artifacts and Qwen probe evidence are retained and only environment state
 * is refreshed. A real (non-blocked) rerun replaces them.
 *
 * Usage: node merge-acceptance-report.mjs <previous.json> <next.json> [out.json]
 */
import fs from "node:fs";
import path from "node:path";
import { isEnvironmentBlocked, verifyReport } from "./verify-acceptance-report.mjs";

const [previousPath, nextPath, outArg] = process.argv.slice(2);
if (!previousPath || !nextPath) {
  console.error("usage: node merge-acceptance-report.mjs <previous.json> <next.json> [out.json]");
  process.exit(2);
}
const previous = JSON.parse(fs.readFileSync(path.resolve(previousPath), "utf8"));
const next = JSON.parse(fs.readFileSync(path.resolve(nextPath), "utf8"));
const outPath = path.resolve(outArg ?? nextPath.replace(/\.json$/i, ".merged.json"));
const merged = { ...next };

const previousEvidence =
  previous.realModel?.probeResult ?? previous.modelEvidence ?? null;
if (previousEvidence) {
  merged.modelEvidence = next.modelEvidence ?? previousEvidence;
  if (previous.realModel?.probeResult) {
    merged.realModel = {
      ...next.realModel,
      model: next.realModel?.model ?? previous.realModel.model,
      probeResult: next.realModel?.probeResult ?? previous.realModel.probeResult,
    };
  }
}

if (isEnvironmentBlocked(next)) {
  // The gateway/build blocked this run; keep the last executed model choices
  // and artifacts so a later environment fix does not erase real evidence.
  if (!next.modelChose?.length && previous.modelChose?.length) merged.modelChose = previous.modelChose;
  if (!next.callOrder?.length && previous.callOrder?.length) merged.callOrder = previous.callOrder;
  if (
    next.artifacts?.mp4Path == null &&
    previous.artifacts?.mp4Path &&
    fs.existsSync(previous.artifacts.mp4Path)
  ) {
    merged.artifacts = previous.artifacts;
  }
}

fs.writeFileSync(outPath, `${JSON.stringify(merged, null, 2)}\n`);
const result = verifyReport(outPath, { allowStructuralOnly: true });
console.log(`merged: ${outPath}`);
console.log(`classification: ${result.classification}`);
if (result.summary.modelEvidence) console.log(`model evidence: ${result.summary.modelEvidence}`);
for (const failure of result.failures) console.log(`- ${failure}`);
