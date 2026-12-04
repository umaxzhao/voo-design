#!/usr/bin/env node
/**
 * Reproducible macOS Apple Silicon (darwin-arm64) single-installer builder
 * for VOO Local Engine (Plan A).
 *
 * Assembles:
 *  - Unified loopback daemon (`app/` + `bin/voo-local-engine`)
 *  - Verified lightweight model assets (`assets/`, target installer ~250-350 MB)
 *  - macOS LaunchAgent plist (`LaunchAgents/run.voo.local-engine.plist`)
 *  - `install.sh` / `uninstall.sh` scripts
 *  - `manifest.json` declaring bundled lightweight assets vs managed heavy models
 *  - Optional `.dmg` image via macOS `hdiutil` (`--dmg`)
 *
 * Usage:
 *   node scripts/build-local-engine-macos.mjs [--out <dir>] [--dmg] [--strict-assets]
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  VOO_LIGHTWEIGHT_ASSETS,
  VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR,
  VOO_LOCAL_ENGINE_DEFAULT_PORT,
  VOO_LOCAL_ENGINE_SERVICE,
  VOO_LOCAL_ENGINE_VERSION,
  VOO_MANAGED_HEAVY_MODELS,
} from "../src/shared/local_engine_contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const TARGET_INSTALLER_BUDGET_MB = { min: 250, max: 350 };

const RUNTIME_FILES_TO_COPY = [
  "electron/ipc_auth.js",
  "electron/local_engine_server.js",
  "electron/local_engine_manager.js",
  "electron/hy3d_swift_manager.js",
  "src/shared/local_engine_contract.js",
  "src/shared/hy3d_swift_contract.js",
  "src/shared/local_transport.js",
  "scripts/voo-local-engine.mjs",
];

function parseArgs(argv) {
  const opts = {
    outDir: path.join(REPO_ROOT, "release", "voo-local-engine-darwin-arm64"),
    dmg: false,
    strictAssets: false,
    modelsDir: VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR,
    port: VOO_LOCAL_ENGINE_DEFAULT_PORT,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (arg === "--dmg") opts.dmg = true;
    else if (arg === "--strict-assets") opts.strictAssets = true;
    else if (arg === "--models-dir" && argv[i + 1]) opts.modelsDir = argv[++i];
    else if (arg === "--port" && argv[i + 1]) opts.port = Number(argv[++i]);
  }
  return opts;
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function locateLightweightAsset(filename) {
  const candidates = [
    path.join(REPO_ROOT, "vendor", "client-models", filename),
    path.join(REPO_ROOT, "vendor", "desktop-models", filename),
    path.join(REPO_ROOT, "public", "models", filename),
    path.join(REPO_ROOT, ".cache", "desktop-models", filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const stat = fs.statSync(candidate);
      if (stat.size > 1024) return { path: candidate, sizeBytes: stat.size };
    }
  }
  return null;
}

export function buildLocalEngineMacosPackage(options = {}) {
  const opts = {
    outDir: path.join(REPO_ROOT, "release", "voo-local-engine-darwin-arm64"),
    dmg: false,
    strictAssets: false,
    modelsDir: VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR,
    port: VOO_LOCAL_ENGINE_DEFAULT_PORT,
    ...options,
  };

  const stageDir = path.resolve(opts.outDir);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(stageDir, "bin"), { recursive: true });
  fs.mkdirSync(path.join(stageDir, "app"), { recursive: true });
  fs.mkdirSync(path.join(stageDir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(stageDir, "LaunchAgents"), { recursive: true });

  // 1. Copy minimal Node ESM package.json and daemon source modules
  fs.writeFileSync(
    path.join(stageDir, "app", "package.json"),
    JSON.stringify(
      {
        name: "voo-local-engine",
        version: VOO_LOCAL_ENGINE_VERSION,
        private: true,
        type: "module",
      },
      null,
      2,
    ),
    "utf8",
  );

  for (const rel of RUNTIME_FILES_TO_COPY) {
    const src = path.join(REPO_ROOT, rel);
    const dest = path.join(stageDir, "app", rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  // 2. Launcher binary script
  const launcherPath = path.join(stageDir, "bin", "voo-local-engine");
  fs.writeFileSync(
    launcherPath,
    `#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE_BIN="\${VOO_NODE_BIN:-\$(command -v node || echo /opt/homebrew/bin/node)}"
export VOO_LOCAL_ENGINE_BUNDLED_ASSETS="$ROOT/assets"
exec "$NODE_BIN" "$ROOT/app/scripts/voo-local-engine.mjs" "$@"
`,
    { mode: 0o755 },
  );

  // 3. Stage available verified lightweight assets & record missing ones
  const bundledAssets = [];
  const pendingAssets = [];
  let bundledBytes = 0;

  for (const asset of VOO_LIGHTWEIGHT_ASSETS) {
    const found = locateLightweightAsset(asset.filename);
    if (!found) {
      pendingAssets.push({
        id: asset.id,
        filename: asset.filename,
        capability: asset.capability,
        expectedBytes: asset.expectedBytes,
        sha256: asset.sha256,
        sourceUrl: asset.sourceUrl,
      });
      continue;
    }
    const actualSha = sha256File(found.path);
    if (asset.sha256 && actualSha !== asset.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${asset.filename}: expected ${asset.sha256}, got ${actualSha}`,
      );
    }
    const dest = path.join(stageDir, "assets", asset.filename);
    fs.copyFileSync(found.path, dest);
    bundledBytes += found.sizeBytes;
    bundledAssets.push({
      id: asset.id,
      filename: asset.filename,
      capability: asset.capability,
      bytes: found.sizeBytes,
      sha256: actualSha,
      bundled: true,
    });
  }

  if (opts.strictAssets && pendingAssets.length > 0) {
    throw new Error(
      `Missing required lightweight assets for strict build: ${pendingAssets.map((a) => a.filename).join(", ")}`,
    );
  }

  // 4. Stage LaunchAgent template (for install.sh custom directory substitution)
  //    plus a default rendered plist for direct inspection.
  const templatePath = path.join(
    REPO_ROOT,
    "build",
    "local-engine",
    "run.voo.local-engine.plist.template",
  );
  const template = fs.readFileSync(templatePath, "utf8");
  const plistTemplateWithPort = template.replaceAll("{{PORT}}", String(opts.port));
  fs.writeFileSync(
    path.join(stageDir, "LaunchAgents", "run.voo.local-engine.plist.template"),
    plistTemplateWithPort,
    "utf8",
  );
  const defaultInstallRoot = "$HOME/Library/Application Support/VOO Local Engine";
  const plistRendered = plistTemplateWithPort
    .replaceAll("{{INSTALL_ROOT}}", defaultInstallRoot)
    .replaceAll("{{MODELS_DIR}}", opts.modelsDir)
    .replaceAll("{{STATE_DIR}}", "$HOME/.voo-local-engine")
    .replaceAll("{{LOG_DIR}}", "$HOME/Library/Logs/VOO Local Engine");
  fs.writeFileSync(
    path.join(stageDir, "LaunchAgents", "run.voo.local-engine.plist"),
    plistRendered,
    "utf8",
  );

  // 5. Generate install.sh & uninstall.sh for single-package setup
  fs.writeFileSync(
    path.join(stageDir, "install.sh"),
    `#!/usr/bin/env bash
set -euo pipefail
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_ROOT="$HOME/Library/Application Support/VOO Local Engine"
LOG_DIR="$HOME/Library/Logs/VOO Local Engine"
STATE_DIR="$HOME/.voo-local-engine"
MODELS_DIR="\${VOO_LOCAL_ENGINE_MODELS_DIR:-${opts.modelsDir}}"
PLIST_DST="$HOME/Library/LaunchAgents/run.voo.local-engine.plist"

mkdir -p "$INSTALL_ROOT" "$LOG_DIR" "$STATE_DIR" "$HOME/Library/LaunchAgents"
rm -rf "$INSTALL_ROOT/app" "$INSTALL_ROOT/bin" "$INSTALL_ROOT/assets"
cp -R "$SRC_DIR/app" "$SRC_DIR/bin" "$SRC_DIR/assets" "$SRC_DIR/manifest.json" "$INSTALL_ROOT/"
chmod +x "$INSTALL_ROOT/bin/voo-local-engine"

sed -e "s|{{INSTALL_ROOT}}|$INSTALL_ROOT|g" \\
    -e "s|{{MODELS_DIR}}|$MODELS_DIR|g" \\
    -e "s|{{STATE_DIR}}|$STATE_DIR|g" \\
    -e "s|{{LOG_DIR}}|$LOG_DIR|g" \\
    "$SRC_DIR/LaunchAgents/run.voo.local-engine.plist.template" > "$PLIST_DST"

launchctl unload "$PLIST_DST" >/dev/null 2>&1 || true
launchctl load -w "$PLIST_DST"
echo "VOO Local Engine installed and loaded on http://127.0.0.1:${opts.port} (models: $MODELS_DIR)"
`,
    { mode: 0o755 },
  );

  fs.writeFileSync(
    path.join(stageDir, "uninstall.sh"),
    `#!/usr/bin/env bash
set -euo pipefail
PLIST_DST="$HOME/Library/LaunchAgents/run.voo.local-engine.plist"
INSTALL_ROOT="$HOME/Library/Application Support/VOO Local Engine"
launchctl unload "$PLIST_DST" >/dev/null 2>&1 || true
rm -f "$PLIST_DST"
rm -rf "$INSTALL_ROOT"
echo "VOO Local Engine uninstalled (your models directory was preserved)."
`,
    { mode: 0o755 },
  );

  // 6. Generate manifest.json
  const manifest = {
    service: VOO_LOCAL_ENGINE_SERVICE,
    version: VOO_LOCAL_ENGINE_VERSION,
    target: "darwin-arm64",
    generatedAt: new Date().toISOString(),
    defaultEndpoint: `http://127.0.0.1:${opts.port}`,
    defaultModelsRoot: opts.modelsDir,
    installerBudgetMb: TARGET_INSTALLER_BUDGET_MB,
    bundledAssets,
    pendingAssets,
    bundledBytes,
    managedHeavyModels: VOO_MANAGED_HEAVY_MODELS.map((m) => ({
      id: m.id,
      name: m.name,
      capability: m.capability,
      runtime: m.runtime,
      subdir: m.subdir,
      expectedBytes: m.expectedBytes,
      sha256: m.sha256,
      repo: m.repo ?? null,
      sourceUrl: m.sourceUrl ?? null,
      highMemory: Boolean(m.highMemory),
      recommended: Boolean(m.recommended),
    })),
  };

  const manifestPath = path.join(stageDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  // 7. Optional DMG creation on macOS
  let dmgPath = null;
  if (opts.dmg) {
    if (process.platform !== "darwin") {
      throw new Error("--dmg requires macOS (hdiutil)");
    }
    dmgPath = path.join(
      path.dirname(stageDir),
      `VOO-Local-Engine-${VOO_LOCAL_ENGINE_VERSION}-darwin-arm64.dmg`,
    );
    fs.rmSync(dmgPath, { force: true });
    execFileSync(
      "hdiutil",
      [
        "create",
        "-volname",
        "VOO Local Engine",
        "-srcfolder",
        stageDir,
        "-ov",
        "-format",
        "UDZO",
        dmgPath,
      ],
      { stdio: "inherit" },
    );
  }

  return {
    stageDir,
    manifestPath,
    dmgPath,
    manifest,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  const result = buildLocalEngineMacosPackage(opts);
  console.info(
    JSON.stringify(
      {
        ok: true,
        stageDir: result.stageDir,
        manifestPath: result.manifestPath,
        dmgPath: result.dmgPath,
        bundledAssetsCount: result.manifest.bundledAssets.length,
        pendingAssetsCount: result.manifest.pendingAssets.length,
        bundledMb: Number((result.manifest.bundledBytes / (1024 * 1024)).toFixed(2)),
      },
      null,
      2,
    ),
  );
}
