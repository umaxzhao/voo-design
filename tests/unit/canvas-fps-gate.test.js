import { expect, it } from "vitest";
import { assertFpsThreshold, fpsThreshold, fpsGpuInfo } from "../e2e/canvas-fps-gate.mjs";

it("rejects regressions and missing results instead of warning and passing", () => {
  const sample = { avgFps: 29, frames: 30, scenario: "drag", nodeCount: 5000 };
  expect(() => assertFpsThreshold([sample])).toThrow("drag/5000=29");
  expect(() => assertFpsThreshold([])).toThrow("No canvas FPS samples");
  expect(() => assertFpsThreshold([{ ...sample, avgFps: NaN }])).toThrow("Invalid canvas FPS sample");
  expect(() => assertFpsThreshold([{ ...sample, avgFps: 60, frames: 0 }])).toThrow("Invalid canvas FPS sample");
  expect(() => assertFpsThreshold([{ ...sample, avgFps: 60 }])).not.toThrow();
  expect(() => assertFpsThreshold([sample], 0)).not.toThrow();
});

it("defaults to a 30 FPS gate and validates explicit thresholds", () => {
  expect(fpsThreshold()).toBe(30);
  expect(fpsThreshold("0")).toBe(0);
  expect(() => fpsThreshold("bad")).toThrow();
  expect(() => fpsThreshold("-1")).toThrow();
});

it("records the active Chromium renderer and rejects a silent hardware fallback", () => {
  const gpu = (glRenderer, compositing) => ({
    auxAttributes: { glRenderer }, featureStatus: { gpu_compositing: compositing }, devices: [],
  });
  const metal = gpu("ANGLE Metal Renderer: Apple M4 Pro", "enabled");
  expect(fpsGpuInfo(metal, "hardware")).toMatchObject({ gpuMode: "hardware", glRenderer: metal.auxAttributes.glRenderer });
  const swift = gpu("ANGLE (Vulkan, SwiftShader Device)", "enabled");
  expect(() => fpsGpuInfo(swift, "hardware")).toThrow("detected software");
  expect(fpsGpuInfo(swift, "software").gpuMode).toBe("software");
  expect(() => fpsGpuInfo(gpu("", "enabled"), "hardware")).toThrow("unverified");
  expect(() => fpsGpuInfo(gpu("ANGLE Metal Renderer", "disabled_software"), "hardware")).toThrow("unverified");
});
