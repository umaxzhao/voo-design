/**
 * Minimal test runner for the visual-feedback prototype (no new dependency).
 * Usage: node scripts/design-bench/visual-feedback/test/run.mjs
 */

import critiqueAdapter from "./critique_adapter.test.mjs";
import issuesPixels from "./issues_pixels.test.mjs";
import livePolicy from "./live_policy.test.mjs";

const suites = [critiqueAdapter, issuesPixels, livePolicy];
let failed = 0;

for (const suite of suites) {
  try {
    await suite.run();
    console.log(`ok - ${suite.name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok - ${suite.name}`);
    console.error(error?.stack ?? error);
  }
}

if (failed) {
  console.error(`\n${failed} of ${suites.length} suites failed`);
  process.exitCode = 1;
} else {
  console.log(`\nall ${suites.length} suites passed`);
}
