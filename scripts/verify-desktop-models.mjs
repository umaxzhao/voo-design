import { extractFile, listPackage } from "@electron/asar";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertModelDigest, desktopModelCatalog } from "./desktop-model-bundle.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

export function expectedDesktopModels() {
  return process.env.VOO_BUNDLE_MODELS === "1"
    ? desktopModelCatalog(projectRoot)
    : { models: [], notices: [] };
}

export function verifyDesktopModels(archive, catalog = expectedDesktopModels()) {
  const entries = new Set(listPackage(archive).map(file => file.replaceAll("\\", "/").replace(/^\/+/, "")));
  const expected = new Set([...catalog.models, ...catalog.notices].map(({ file }) => `dist/models/${file}`));
  for (const entry of entries) {
    if (entry.startsWith("dist/models/") && !expected.has(entry)) {
      throw new Error(`Unexpected packaged desktop model asset: ${entry}`);
    }
  }
  function bytesOf(file) {
    if (!entries.has(`dist/models/${file}`)) throw new Error(`Missing packaged desktop model asset: ${file}`);
    return extractFile(archive, join("dist", "models", file));
  }
  for (const model of catalog.models) {
    const payload = bytesOf(model.file);
    assertModelDigest(model, payload.length, createHash("sha256").update(payload).digest("hex"));
  }
  for (const { file, directory } of catalog.notices) {
    if (!bytesOf(file).equals(readFileSync(join(directory, file)))) {
      throw new Error(`Packaged model license mismatch: ${file}`);
    }
  }
}

// electron-builder calls this for each native target, even for local --dir builds.
export default async function afterPack(context) {
  verifyDesktopModels(join(context.packager.getResourcesDir(context.appOutDir), "app.asar"));
}
