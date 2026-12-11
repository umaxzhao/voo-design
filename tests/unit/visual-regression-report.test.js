import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareScreenshots,
  renderVisualReport,
  writeVisualReport,
} from "../../scripts/visual-regression-report.mjs";
import { encodePng } from "../e2e/ui-screenshot-baseline.mjs";

/** A solid-colour RGBA PNG; enough to force a deterministic visual failure. */
function solidPng(width, height, [red, green, blue]) {
  const pixels = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = red;
    pixels[offset + 1] = green;
    pixels[offset + 2] = blue;
    pixels[offset + 3] = 255;
  }
  return encodePng({ width, height, pixels });
}

describe("visual regression HTML report", () => {
  it("forced failure renders baseline, actual, diff and the pixel/SSIM numbers", () => {
    const baseline = solidPng(32, 24, [30, 60, 200]);
    const actual = solidPng(32, 24, [220, 40, 40]);
    const failure = compareScreenshots({ name: "editor-main.dark", baseline, actual });
    expect(failure.status).toBe("changed");
    expect(failure.ratio).toBeGreaterThan(0.005);
    expect(failure.ssim).toBeLessThan(0.98);

    const passed = { name: "settings-drawer.dark", status: "passed", ratio: 0, ssim: 1 };
    const html = renderVisualReport([passed, failure]);
    expect(html).toContain("editor-main.dark");
    expect(html).not.toContain("settings-drawer.dark");
    expect(html).toContain("Baseline");
    expect(html).toContain("Actual");
    expect(html).toContain("Diff");
    expect(html).toContain(`Pixel difference</dt><dd>${(failure.ratio * 100).toFixed(3)}%`);
    expect(html).toContain(`SSIM</dt><dd>${failure.ssim.toFixed(4)}`);
    expect(html.match(/data:image\/png;base64,/g)).toHaveLength(3);
  });

  it("reports a size change with baseline and actual, but no diff", () => {
    const failure = compareScreenshots({
      name: "editor-mobile-390.dark",
      baseline: solidPng(20, 20, [0, 0, 0]),
      actual: solidPng(10, 10, [0, 0, 0]),
    });
    expect(failure.reason).toContain("size 20x20 -> 10x10");
    const html = renderVisualReport([failure]);
    expect(html).toContain("Diff unavailable");
    expect(html.match(/data:image\/png;base64,/g)).toHaveLength(2);
  });

  it("writes visual-report/index.html only when a screenshot failed", async () => {
    const reportDir = await mkdtemp(join(tmpdir(), "voo-visual-report-"));
    try {
      const failure = compareScreenshots({
        name: "export-dialog.light",
        baseline: solidPng(20, 20, [10, 20, 30]),
        actual: solidPng(20, 20, [200, 210, 220]),
      });
      const path = await writeVisualReport([failure], { reportDir });
      expect(path).toBe(join(reportDir, "index.html"));
      const html = await readFile(path, "utf8");
      expect(html).toContain("export-dialog.light");
      expect(html).toContain("1 of 1 screenshot(s) failed");
      await expect(writeVisualReport([{ name: "ok.dark", status: "passed" }], { reportDir }))
        .resolves.toBeNull();
    } finally {
      await rm(reportDir, { recursive: true, force: true });
    }
  });
});
