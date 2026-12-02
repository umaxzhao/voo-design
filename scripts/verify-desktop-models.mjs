import { extractFile, listPackage } from "@electron/asar";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertModelDigest, desktopModelCatalog } from "./desktop-model-bundle.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

export function verifyDesktopModels(archive, catalog = desktopModelCatalog(projectRoot)) {
  const entries = new Set(listPackage(archive).map(file => file.replaceAll("\\", "/").replace(/^\/+/, "")));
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
