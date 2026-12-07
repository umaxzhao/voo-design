import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const [directory] = process.argv.slice(2);
const platform = {
  darwin: { os: "mac", bundles: "app,dmg", folder: "dmg", extension: ".dmg" },
  win32: { os: "win", bundles: "nsis", folder: "nsis", extension: "-setup.exe" },
  linux: { os: "linux", bundles: "appimage", folder: "appimage", extension: ".AppImage" },
}[process.platform];
if (!directory || !platform || !["arm64", "x64"].includes(process.arch) ||
  (process.platform !== "darwin" && process.arch !== "x64")) {
  throw new Error("Use a native Mac (arm64/x64), Windows (x64), or Linux (x64) runner and provide a new output directory");
}
const config = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
const { version } = JSON.parse(await readFile("package.json", "utf8"));
if (version !== config.version) throw new Error("Tauri and npm versions differ");
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", timeout: 10000 }).trim();
const output = resolve(directory);
await mkdir(output);
const target = resolve(process.env.VOO_TAURI_TARGET_DIR || join("src-tauri", "target"));
const bundles = join(target, "release", "bundle");
const stem = `VOO-Create-${version}-tauri-${platform.os}-${process.arch}`;
const env = { ...process.env, CARGO_TARGET_DIR: target, CI: "true" };

function run(command, args, timeout = 60000) {
  execFileSync(command, args, { env, stdio: "inherit", timeout });
}

const cli = process.env.VOO_TAURI_CLI || resolve("node_modules", "@tauri-apps", "cli", "tauri.js");
run(process.execPath, [cli, "build", "--bundles", platform.bundles, "--", "--locked"], 24 * 60 * 1000);
const candidates = (await readdir(join(bundles, platform.folder)))
  .filter(name => name.endsWith(platform.extension) && name.includes(version));
if (candidates.length !== 1) throw new Error(`Expected one ${platform.extension} installer for ${version}`);
const installerName = stem + platform.extension;
const installer = join(output, installerName);
await copyFile(join(bundles, platform.folder, candidates[0]), installer);
let updateName = installerName;

if (process.platform === "darwin") {
  const bundle = join(bundles, "macos", config.productName + ".app");
  run("codesign", ["--verify", "--deep", "--strict", bundle]);
  run("xcrun", ["stapler", "validate", bundle]);
  run("hdiutil", ["verify", installer]);
  run("xcrun", ["notarytool", "submit", installer, "--key", env.APPLE_API_KEY_PATH, "--key-id", env.APPLE_API_KEY,
    "--issuer", env.APPLE_API_ISSUER, "--wait"], 18 * 60 * 1000);
  run("xcrun", ["stapler", "staple", installer]);
  run("xcrun", ["stapler", "validate", installer]);
  updateName = stem + ".app.tar.gz";
  run("tar", ["--disable-copyfile", "-czf", join(output, updateName), "-C", join(bundles, "macos"), basename(bundle)]);
}
await writeFile(join(output, "build-receipt.json"), JSON.stringify({
  revision, version, platform: process.platform, arch: process.arch, installerName, updateName,
}, null, 2) + "\n");
