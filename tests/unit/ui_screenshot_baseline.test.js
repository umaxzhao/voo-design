import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  compareScreenshot,
  encodePng,
} from "../../tests/e2e/ui-screenshot-baseline.mjs";

const solid = (red, green, blue, size = 4) => {
  const pixels = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    pixels.set([red, green, blue, 255], index * 4);
  }
  return encodePng({ width: size, height: size, pixels });
};

let directory;
let previousUpdate;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "voo-ui-baseline-"));
  previousUpdate = process.env.UPDATE_UI_BASELINES;
  delete process.env.UPDATE_UI_BASELINES;
});

afterEach(async () => {
  if (previousUpdate === undefined) delete process.env.UPDATE_UI_BASELINES;
  else process.env.UPDATE_UI_BASELINES = previousUpdate;
  await rm(directory, { recursive: true, force: true });
});

describe("UI screenshot baselines", () => {
  it("refuses to create a missing baseline silently", async () => {
    const baselineDir = join(directory, "linux");
    const result = await compareScreenshot(solid(0, 0, 0), {
      name: "editor-empty.en.dark.390",
      baselineDir,
      outputDir: join(directory, "out"),
      platform: "linux",
    });
    expect(result.status).toBe("missing");
    expect(result.reason).toContain("linux");
    expect(result.reason).toContain("UPDATE_UI_BASELINES=1");
    expect(existsSync(join(baselineDir, "editor-empty.en.dark.390.png"))).toBe(false);
  });

  it("captures only in update mode, then compares the same image", async () => {
    process.env.UPDATE_UI_BASELINES = "1";
    const baselineDir = join(directory, "darwin");
    const shot = solid(10, 20, 30);
    const created = await compareScreenshot(shot, {
      name: "state",
      baselineDir,
      outputDir: join(directory, "out"),
      platform: "darwin",
    });
    expect(created.status).toBe("created");
    expect(existsSync(join(baselineDir, "state.png"))).toBe(true);

    delete process.env.UPDATE_UI_BASELINES;
    const passed = await compareScreenshot(await readFile(join(baselineDir, "state.png")), {
      name: "state",
      baselineDir,
      outputDir: join(directory, "out"),
      platform: "darwin",
    });
    expect(passed.status).toBe("passed");
  });

  it("reports changed pixels against the matching platform set", async () => {
    process.env.UPDATE_UI_BASELINES = "1";
    const baselineDir = join(directory, "darwin");
    await compareScreenshot(solid(0, 0, 0), {
      name: "state",
      baselineDir,
      outputDir: join(directory, "out"),
      platform: "darwin",
    });
    delete process.env.UPDATE_UI_BASELINES;
    const changed = await compareScreenshot(solid(255, 255, 255), {
      name: "state",
      baselineDir,
      outputDir: join(directory, "out"),
      platform: "darwin",
    });
    expect(changed.status).toBe("changed");
    expect(changed.reason).toMatch(/pixels changed/);
    expect(existsSync(changed.diffPath)).toBe(true);
  });
});
