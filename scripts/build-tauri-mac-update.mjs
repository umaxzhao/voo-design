import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const [directory, ...rest] = process.argv.slice(2);
if (!directory || rest.length) throw new Error("Usage: node scripts/build-tauri-mac-update.mjs new-output-directory");
if (process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch)) throw new Error("Run on the native Mac architecture");
if (!process.env.TAURI_SIGNING_PRIVATE_KEY) throw new Error("Provide the Tauri update signing key securely in TAURI_SIGNING_PRIVATE_KEY");

const config = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
const { version } = JSON.parse(await readFile("package.json", "utf8"));
if (config.version !== version) throw new Error("The app and package versions differ");
const out = resolve(directory);
await mkdir(out);
const target = join(out, ".cargo");
const cli = process.env.VOO_TAURI_CLI;
const args = ["build", "--bundles", "app", "--config", '{"bundle":{"createUpdaterArtifacts":true}}', "--", "--locked"];
function run(program, args, env = process.env) {
  const result = spawnSync(program, args, { env, stdio: "inherit", timeout: 30 * 60 * 1000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} exited with status ${result.status}`);
}

const env = {
  ...process.env,
  CARGO_TARGET_DIR: process.env.VOO_TAURI_TARGET_DIR || target,
  // Seal all bundle resources before Tauri archives and signs the update.
  APPLE_SIGNING_IDENTITY: process.env.APPLE_SIGNING_IDENTITY || "-",
  CI: "true",
};
if (cli) run(process.execPath, [cli, ...args], env);
else run("npx", ["--yes", "@tauri-apps/cli@2.13.0", ...args], env);

const bundle = join(env.CARGO_TARGET_DIR, "release/bundle/macos");
const app = join(bundle, `${config.productName}.app`);
const generated = `${app}.tar.gz`;
const signature = (await readFile(`${generated}.sig`, "utf8")).trim();
const signedComment = Buffer.from(signature, "base64").toString("utf8")
  .split("\n").find(line => line.startsWith("trusted comment:"));
if (!signedComment?.split("\t").includes(`version:${version}`)) {
  throw new Error("The updater signature must bind the archive to the app version");
}
const stem = `VOO-Create-${version}-tauri-mac-${process.arch}`;
const archive = `${stem}.app.tar.gz`;
await copyFile(generated, join(out, archive));
const url = `https://github.com/umaxzhao/voo-design/releases/download/v${version}/${archive}`;
await writeFile(join(out, "tauri-update.json"), JSON.stringify({
  version,
  platforms: { [`darwin-${process.arch === "arm64" ? "aarch64" : "x86_64"}`]: { url, signature } },
}, null, 2) + "\n");
const installer = join(out, `${stem}.dmg`);
run("codesign", ["--verify", "--strict", "--deep", app]);
const stage = join(out, ".dmg");
await mkdir(stage);
run("ditto", [app, join(stage, basename(app))]);
run("ln", ["-s", "/Applications", join(stage, "Applications")]);
run("hdiutil", ["create", "-volname", "VOO Create", "-srcfolder", stage, "-fs", "HFS+", "-format", "UDZO", installer]);
run("hdiutil", ["verify", installer]);
