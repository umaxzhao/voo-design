import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveVideoBackend } from "../../electron/local_engine_server.js";

const made = [];
function modelsRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-video-"));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("resolveVideoBackend", () => {
  it("reports the missing H3 runtime when nothing is installed", () => {
    const backend = resolveVideoBackend({}, { modelsRoot: modelsRoot() });
    expect(backend.supported).toBe(false);
    expect(backend.code).toBe("localEngine.runtimeNotInstalled");
  });

  it("names installed Wan weights instead of pretending H3 is missing", () => {
    const root = modelsRoot();
    const dir = path.join(root, "video", "wan22-ti2v-5b-q2");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "Wan2.2-TI2V-5B-Q2_K.gguf"), "x");
    fs.writeFileSync(path.join(dir, "wan2.2_vae.safetensors"), "x");
    const backend = resolveVideoBackend({}, { modelsRoot: root });
    expect(backend.supported).toBe(false);
    expect(backend.code).toBe("localEngine.videoRuntimeUnsupported");
    expect(backend.message).toContain("wan22-ti2v-5b-q2");
  });

  it("reports a missing model when the H3 runtime exists but weights do not", () => {
    const root = modelsRoot();
    const binary = path.join(root, "h3-ncnn-vulkan");
    fs.writeFileSync(binary, "");
    const backend = resolveVideoBackend({}, { modelsRoot: root, h3NcnnBinaryPath: binary });
    expect(backend.supported).toBe(false);
    expect(backend.code).toBe("localEngine.modelNotInstalled");
  });

  it("supports H3 when both the runtime and weights are present", () => {
    const root = modelsRoot();
    const binary = path.join(root, "h3-ncnn-vulkan");
    fs.writeFileSync(binary, "");
    const dir = path.join(root, "video", "minimax-h3", "h3");
    for (const rel of [
      "transformer/fl2va/transformer-core.ncnn.param",
      "transformer/fl2va/transformer-core.ncnn.bin",
      "text_encoder/text_encoder.ncnn.param",
      "vae/decoder.ncnn.param",
      "audio_vae/decoder.ncnn.param",
    ]) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), "x");
    }
    const backend = resolveVideoBackend({}, { modelsRoot: root, h3NcnnBinaryPath: binary });
    expect(backend.supported).toBe(true);
    expect(backend.runtime).toBe("h3-ncnn-vulkan");
    expect(backend.modelDir).toBe(dir);
  });
});
