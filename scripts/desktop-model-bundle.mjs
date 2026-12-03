import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

/** Both manifests are build inputs. Individual workstations may already have their weights. */
export function desktopModelCatalog(root) {
  const models = [], notices = [];
  for (const group of ["client-models", "desktop-models"]) {
    const directory = join(root, "vendor", group);
    const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
    if (!manifest.models?.length) throw new Error(`Empty desktop model manifest: ${group}`);
    for (const model of manifest.models) {
      if (!/^[a-zA-Z0-9_-]+\.(?:onnx|wasm)$/.test(model.file) || !Number.isSafeInteger(model.bytes) ||
          model.bytes < 1 || !/^[a-f0-9]{64}$/.test(model.sha256) || !model.url?.startsWith("https://")) {
        throw new Error(`Invalid desktop model manifest entry: ${model.file}`);
      }
      models.push({ ...model, directory });
    }
    for (const file of manifest.licenseFiles) {
      if (!/^[a-zA-Z0-9_.-]+\.txt$/.test(file)) throw new Error(`Invalid model notice: ${file}`);
      notices.push({ file, directory });
    }
  }
  const files = [...models, ...notices].map(asset => asset.file);
  if (new Set(files).size !== files.length) throw new Error("Duplicate desktop model asset");
  return { models, notices };
}

export function assertModelDigest(model, bytes, digest) {
  if (bytes !== model.bytes || digest !== model.sha256) {
    throw new Error(`Desktop model checksum mismatch: ${model.file} (expected ${model.bytes} bytes, SHA-256 ${model.sha256})`);
  }
}

async function verifyFile(file, model) {
  const info = await stat(file);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  assertModelDigest(model, info.size, hash.digest("hex"));
}

async function hasLocalWeight(file, model) {
  let info;
  try { info = await stat(file); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  if (!info.isFile()) return false;
  // A checkout without hydrated Git LFS objects can still use the pinned HTTPS source.
  if (info.size < 1024) {
    const pointer = await readFile(file, "utf8");
    if (pointer.startsWith("version https://git-lfs.github.com/spec/v1")) {
      if (!pointer.split(/\r?\n/).includes(`oid sha256:${model.sha256}`) ||
          !pointer.split(/\r?\n/).includes(`size ${model.bytes}`)) {
        throw new Error(`Git LFS pointer differs from model manifest: ${model.file}`);
      }
      return false;
    }
  }
  return true;
}

async function locateModel(root, model, fetchImpl) {
  const cache = join(root, ".cache", "desktop-models");
  const cachedFile = join(cache, model.sha256);
  for (const candidate of [join(model.directory, model.file), join(root, "public/models", model.file), cachedFile]) {
    if (await hasLocalWeight(candidate, model)) return candidate;
  }
  // Only packaging contacts the source. Publish a download to the reusable cache
  // after verifying it, so concurrent or interrupted builds cannot cache a partial file.
  await mkdir(cache, { recursive: true });
  const temp = await mkdtemp(join(cache, "download-"));
  try {
    const response = await fetchImpl(model.url, { signal: AbortSignal.timeout(300_000) });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const staged = join(temp, model.file);
    await pipeline(response.body, createWriteStream(staged));
    await verifyFile(staged, model);
    await rename(staged, cachedFile);
    return cachedFile;
  } catch (error) {
    throw new Error(`Could not prepare desktop model ${model.file}: ${error.message}. Place its verified file in ${model.directory} for an offline build.`, { cause: error });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function copyDesktopModels(root, outDir, fetchImpl = fetch, filenames) {
  const { models, notices } = desktopModelCatalog(root);
  const selected = filenames ? filenames.map(file => {
    const model = models.find(entry => entry.file === file);
    if (!model) throw new Error(`Unknown desktop model asset: ${file}`);
    return model;
  }) : models;
  const target = join(outDir, "models");
  await mkdir(target, { recursive: true });
  for (const model of selected) {
    const source = await locateModel(root, model, fetchImpl);
    const dest = join(target, model.file);
    await copyFile(source, dest);
    await verifyFile(dest, model);
  }
  for (const { file, directory } of notices) {
    await copyFile(join(directory, file), join(target, file));
  }
}
