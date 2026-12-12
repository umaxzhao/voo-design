import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const target = process.env.VOO_DEPLOY_TARGET || "la2";
const revision = process.env.VOO_DEPLOY_REVISION || execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const files = [
  ["website/index.html", "homepage.html"],
  ["website/discover/index.html", "discover.html"],
  ["website/discover/catalog.json", "catalog.json"],
  ["scripts/nginx-homepage.conf", "nginx-homepage.conf"],
];
const remoteRoot = "/srv/voo-run/current/web/public/homepage";
const remoteSnippet = "/etc/nginx/snippets/voo-homepage.conf";
const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
const backupRoot = `/srv/voo-run/homepage-backups/${revision}-${timestamp}`;
const sshOptions = ["-o", "ControlMaster=no", "-o", "BatchMode=yes", "-o", "ConnectTimeout=12"];

if (target !== "la2") throw new Error("Only the configured 'la2' SSH target is permitted.");
if (!/^[a-zA-Z0-9._-]+$/.test(revision)) throw new Error("Invalid deployment revision.");

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: "inherit", timeout: 90_000, ...options });
}
function remote(command) {
  run("ssh", [...sshOptions, target, command]);
}

const staging = await mkdtemp(join(tmpdir(), "voo-homepage-"));
try {
  for (const [file, stagedName] of files) {
    const content = execFileSync("git", ["show", `${revision}:${file}`], { maxBuffer: 16 * 1024 * 1024 });
    await writeFile(join(staging, stagedName), content);
  }

  remote(`set -e; mkdir -p '${remoteRoot}/discover' '${backupRoot}'; cp -p '${remoteRoot}/index.html' '${backupRoot}/index.html'; cp -p '${remoteSnippet}' '${backupRoot}/voo-homepage.conf'; if [ -f '${remoteRoot}/discover/index.html' ]; then cp -p '${remoteRoot}/discover/index.html' '${backupRoot}/discover-index.html'; fi`);
  run("scp", [...sshOptions, join(staging, "homepage.html"), `${target}:${remoteRoot}/.index-${revision}.new`]);
  run("scp", [...sshOptions, join(staging, "discover.html"), `${target}:${remoteRoot}/discover/.index-${revision}.new`]);
  run("scp", [...sshOptions, join(staging, "catalog.json"), `${target}:${remoteRoot}/discover/.catalog-${revision}.new`]);
  run("scp", [...sshOptions, join(staging, "nginx-homepage.conf"), `${target}:/tmp/voo-homepage-${revision}.conf`]);

  remote(`set -e; install -m 0644 '/tmp/voo-homepage-${revision}.conf' '${remoteSnippet}.new'; mv '${remoteSnippet}.new' '${remoteSnippet}'; if ! nginx -t; then cp -p '${backupRoot}/voo-homepage.conf' '${remoteSnippet}'; nginx -t; exit 1; fi; if ! systemctl reload nginx; then cp -p '${backupRoot}/voo-homepage.conf' '${remoteSnippet}'; nginx -t && systemctl reload nginx; exit 1; fi; mv '${remoteRoot}/.index-${revision}.new' '${remoteRoot}/index.html'; mv '${remoteRoot}/discover/.catalog-${revision}.new' '${remoteRoot}/discover/catalog.json'; mv '${remoteRoot}/discover/.index-${revision}.new' '${remoteRoot}/discover/index.html'`);

  const [homeResponse, discoverResponse] = await Promise.all([fetch("https://voo.run/"), fetch("https://voo.run/discover/")]);
  if (!homeResponse.ok || !discoverResponse.ok) throw new Error(`Preview returned HTTP ${homeResponse.status}/${discoverResponse.status}.`);
  const [home, discover] = await Promise.all([homeResponse.text(), discoverResponse.text()]);
  if (!home.includes("AI-powered design. Ready to edit.") || !discover.includes("VOO COMMUNITY · DISCOVER")) {
    throw new Error("The deployed homepage or discovery page marker is missing.");
  }
  console.log(`Deployed ${revision} to https://voo.run/ and https://voo.run/discover/`);
  console.log(`Homepage rollback files: ${target}:${backupRoot}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
