// Unit checks that read dist/ run from `npm test`, which is invoked before
// `npm run build` on a clean install. Build the production bundle once when
// it is not already present. Vite must see NODE_ENV=production; a test-mode
// bundle inlines React dev warnings that look like unresolved imports.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexHtml = path.join(root, "dist/index.html");
const assetsDir = path.join(root, "dist/assets");

// Windows resolves `npm` through `npm.cmd`, which spawnSync can only start
// inside the command shell; POSIX runs the executable directly.
export function buildInvocation(platform = process.platform) {
  return platform === "win32"
    ? { command: "npm", options: { shell: true } }
    : { command: "npm", options: {} };
}

function build() {
  if (existsSync(indexHtml) && existsSync(assetsDir)) return 0;

  const env = { ...process.env, NODE_ENV: "production" };
  delete env.VITEST;
  delete env.VITEST_POOL_ID;

  const { command, options } = buildInvocation();
  const result = spawnSync(command, ["run", "build"], {
    cwd: root,
    env,
    stdio: "inherit",
    ...options,
  });

  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(build());
}
