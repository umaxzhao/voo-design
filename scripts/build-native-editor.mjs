import { copyFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = join(root, "native/gpui-editor/Cargo.toml");
const cargo = [
  process.env.CARGO,
  process.platform === "win32" ? join(process.env.USERPROFILE ?? "", ".cargo/bin/cargo.exe") : join(process.env.HOME ?? "", ".cargo/bin/cargo"),
  "cargo",
].find(candidate => candidate && (candidate === "cargo" || existsSync(candidate)));
if (!cargo) throw new Error("cargo not found; install Rust before building the native editor");

const result = spawnSync(cargo, ["build", "--locked", "--release", "--manifest-path", manifest], {
  cwd: root,
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`cargo build failed with exit ${result.status}`);

const target = process.env.CARGO_TARGET_DIR
  ? resolve(process.env.CARGO_TARGET_DIR, "release")
  : join(root, "native/gpui-editor/target/release");
const filename = process.platform === "win32" ? "voo-gpui-editor.exe" : "voo-gpui-editor";
const binary = join(target, filename);
if (!existsSync(binary)) throw new Error(`native editor binary missing: ${binary}`);

const destination = join(root, "src-tauri/resources/native-editor", filename);
mkdirSync(join(root, "src-tauri/resources/native-editor"), { recursive: true });
copyFileSync(binary, destination);
if (process.platform !== "win32") chmodSync(destination, 0o755);
console.log(`Native editor staged: ${destination}`);
