import { createHash } from "node:crypto";
import { copyDesktopModels } from "../../scripts/desktop-model-bundle.mjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createServer } from "vite";
import { copyEditorPublicAssets, editorPublicAssetsPlugin } from "../../scripts/editor-public-assets.mjs";
import { clientModelAssetsPlugin } from "../../scripts/client-model-assets.mjs";

let root;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "voo-public-assets-")));
  for (const folder of ["public/models", "public/ort", "public/fonts", "public/brand-icons"]) {
    await mkdir(join(root, folder), { recursive: true });
  }
  await writeFile(join(root, "index.html"), '<script type="module" src="/main.js"></script>');
  await writeFile(join(root, "main.js"), "document.title = 'asset policy';");
  // This tiny fixture is not an inference model and never touches ignored weights.
  await writeFile(join(root, "public/models/fixture.onnx"), "fixture model bytes");
  for (const name of ["ort/runtime.wasm", "fonts/example.woff2", "brand-icons/models.svg", "LICENSE"]) {
    await writeFile(join(root, "public", name), `public asset: ${name}`);
  }
});
afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });
const exists = async path => Boolean(await stat(path).catch(error => { if (error.code === "ENOENT") return null; throw error; }));
const copy = extra => copyEditorPublicAssets({ publicDir: join(root, "public"), outDir: join(root, "out"), ...extra });
const production = extra => build({
  configFile: false, root, logLevel: "silent",
  plugins: [editorPublicAssetsPlugin()],
  build: { outDir: "out", copyPublicDir: false, ...extra },
});

describe("editor public-asset model policy", () => {
  it("excludes root model weights while retaining fonts, WASM, brands and notices", async () => {
    const result = await copy();
    expect(result.bundledModels).toBe(false);
    expect(await exists(join(root, "out/models"))).toBe(false);
    for (const name of ["ort/runtime.wasm", "fonts/example.woff2", "brand-icons/models.svg", "LICENSE"]) {
      expect(await readFile(join(root, "out", name), "utf8")).toBe(`public asset: ${name}`);
    }
    expect(await readFile(join(root, "public/models/fixture.onnx"), "utf8")).toBe("fixture model bytes");
  });

  it("copies supplied local weights only when explicitly opted in", async () => {
    expect((await copy({ bundleModels: true })).bundledModels).toBe(true);
    expect(await readFile(join(root, "out/models/fixture.onnx"), "utf8")).toBe("fixture model bytes");
  });

  it("fails an offline request with no source weights instead of promising an empty bundle", async () => {
    await rm(join(root, "public/models"), { recursive: true });
    await expect(copy({ bundleModels: true })).rejects.toThrow("requires a public/models directory");
    await mkdir(join(root, "public/models"));
    await expect(copy({ bundleModels: true })).rejects.toThrow("non-empty ONNX weight");
  });

  it("preserves normal dev access to on-demand public models", async () => {
    const server = await createServer({ configFile: false, root, logLevel: "silent", plugins: [editorPublicAssetsPlugin()], server: { port: 0, host: "127.0.0.1" } });
    try {
      await server.listen();
      const port = server.httpServer.address().port;
      const response = await fetch(`http://127.0.0.1:${port}/models/fixture.onnx`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("fixture model bytes");
    } finally { await server.close(); }
  });

  it("writes a production web build without models and keeps its static runtime assets", async () => {
    vi.stubEnv("VOO_BUNDLE_MODELS", "0");
    await production();
    expect(await exists(join(root, "out/index.html"))).toBe(true);
    expect(await exists(join(root, "out/ort/runtime.wasm"))).toBe(true);
    expect(await exists(join(root, "out/models"))).toBe(false);
  });

  it("supports the explicit offline build flag", async () => {
    vi.stubEnv("VOO_BUNDLE_MODELS", "1");
    await production();
    expect(await readFile(join(root, "out/models/fixture.onnx"), "utf8")).toBe("fixture model bytes");
  });

  it("fails a desktop/offline build with absent weights instead of silently shipping none", async () => {
    await rm(join(root, "public/models"), { recursive: true });
    await expect(build({
      configFile: false, root, mode: "electron", logLevel: "silent",
      plugins: [editorPublicAssetsPlugin({ bundleModels: true })],
      build: { outDir: "out", copyPublicDir: false },
    })).rejects.toThrow("manifest.json");
  });

  it("does not copy public assets during an in-memory bundle analysis", async () => {
    await production({ write: false });
    expect(await exists(join(root, "out"))).toBe(false);
  });
  it("bundles tracked client weights without depending on ignored public models", async () => {
    await rm(join(root, "public/models"), { recursive: true });
    const models = join(root, "vendor/client-models");
    await mkdir(models, { recursive: true });
    await writeFile(join(models, "client.onnx"), "tracked model bytes");
    await writeFile(join(models, "realesrgan-license.txt"), "model notice");
    await copy({ bundleModels: true });
    expect(await readFile(join(root, "out/models/client.onnx"), "utf8")).toBe("tracked model bytes");
    expect(await readFile(join(root, "out/models/realesrgan-license.txt"), "utf8")).toBe("model notice");
    expect(await exists(join(root, "out/fonts/example.woff2"))).toBe(true);
  });
  it("bundles tracked weights when the optional local models link has a missing target", async () => {
    const local = join(root, "public/models");
    await rm(local, { recursive: true });
    await symlink(join(root, "missing-models"), local, "junction");
    const tracked = join(root, "vendor/client-models");
    await mkdir(tracked, { recursive: true });
    await writeFile(join(tracked, "client.onnx"), "tracked model bytes");

    await copy({ bundleModels: true });

    expect(await readFile(join(root, "out/models/client.onnx"), "utf8")).toBe("tracked model bytes");
  });
  it("serves tracked client weights on the same model URL during development", async () => {
    await rm(join(root, "public/models"), { recursive: true });
    const models = join(root, "vendor/client-models");
    await mkdir(models, { recursive: true });
    await writeFile(join(models, "client.onnx"), "tracked model bytes");
    await writeFile(join(models, "manifest.json"), JSON.stringify({ models: [{ file: "client.onnx" }] }));
    const server = await createServer({ configFile: false, root, logLevel: "silent",
      plugins: [clientModelAssetsPlugin()], server: { port: 0, host: "127.0.0.1" } });
    try {
      await server.listen();
      const response = await fetch(`http://127.0.0.1:${server.httpServer.address().port}/models/client.onnx`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/octet-stream");
      expect(await response.text()).toBe("tracked model bytes");
    } finally { await server.close(); }
  });
});

describe("desktop offline model bundle", () => {
  async function createCatalog() {
    for (const [group, name, extension] of [["desktop-models", "repair", "onnx"], ["client-models", "upscale", "wasm"]]) {
      const directory = join(root, "vendor", group);
      await mkdir(directory, { recursive: true });
      const model = { file: `${name}.${extension}`, bytes: name.length, sha256: createHash("sha256").update(name).digest("hex"), url: "https://models.example/" + name };
      await writeFile(join(directory, "manifest.json"), JSON.stringify({ models: [model], licenseFiles: [name + ".txt"] }));
      await writeFile(join(directory, name + ".txt"), name + " notice");
      await writeFile(join(directory, model.file), name);
    }
  }

  const desktop = bundleModels => build({ configFile: false, root, mode: "electron", logLevel: "silent",
    plugins: [editorPublicAssetsPlugin({ bundleModels })], build: { outDir: "out", copyPublicDir: false } });

  it("omits all model files in a standard desktop build even when local weights exist", async () => {
    await createCatalog();
    await desktop(false);
    expect(await exists(join(root, "out/models"))).toBe(false);
    expect(await exists(join(root, "out/ort/runtime.wasm"))).toBe(true);
  });

  it("copies only the verified catalog and licenses in a full-model desktop build", async () => {
    await createCatalog();
    await desktop(true);
    expect(await readFile(join(root, "out/models/repair.onnx"), "utf8")).toBe("repair");
    expect(await readFile(join(root, "out/models/upscale.wasm"), "utf8")).toBe("upscale");
    expect(await readFile(join(root, "out/models/upscale.txt"), "utf8")).toBe("upscale notice");
    expect(await exists(join(root, "out/models/fixture.onnx"))).toBe(false);
  });

  it("fetches a missing weight at build time, rejects corruption, and reuses verified downloads offline", async () => {
    await createCatalog();
    const target = join(root, "out");
    await rm(join(root, "vendor/desktop-models/repair.onnx"));
    await expect(copyDesktopModels(root, target, async () => new Response("wrong!"))).rejects.toThrow("checksum mismatch");
    const file = join(root, "vendor/desktop-models/repair.onnx");
    const hash = createHash("sha256").update("repair").digest("hex");
    await writeFile(file, `version https://git-lfs.github.com/spec/v1\noid sha256:${hash}\nsize 6\n`);
    const fetchModel = vi.fn(async () => new Response("repair"));
    await copyDesktopModels(root, target, fetchModel);
    await copyDesktopModels(root, target, fetchModel);
    expect(fetchModel).toHaveBeenCalledTimes(1);
    await writeFile(join(root, "vendor/client-models/upscale.wasm"), "damaged");
    await expect(copyDesktopModels(root, target, fetchModel)).rejects.toThrow("checksum mismatch: upscale.wasm");
  });
});
