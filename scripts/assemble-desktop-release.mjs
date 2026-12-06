import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DESKTOP_RELEASE_TARGETS, DESKTOP_SMOKE_CHECKS, releaseChannel } from "./desktop-release-plan.mjs";

const require = createRequire(import.meta.url);
const yaml = require("js-yaml"); // Already locked by electron-builder; no new dependency.
const digest = (bytes, algorithm = "sha256", encoding = "hex") => createHash(algorithm).update(bytes).digest(encoding);

async function walk(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Release input must not contain symlinks: ${entry.name}`);
    if (entry.isDirectory()) result.push(...await walk(file));
    else result.push(file);
  }
  return result.sort();
}

/** Require passing native smoke evidence before assembling release payloads. */
export async function assembleDesktopRelease({ inputDir, outputDir, version, revision, requireMacSigning = false }) {
  assert.match(revision, /^[0-9a-f]{40}$/);
  const channel = releaseChannel(version);
  const files = await walk(inputDir);
  const assets = new Map();
  const manifests = new Map();
  const evidence = [];
  const signedImages = [];
  for (const target of DESKTOP_RELEASE_TARGETS) {
    const name = `${target.platform}-${target.arch}.json`;
    const matches = files.filter(file => path.basename(file) === name);
    assert.equal(matches.length, 1, `Expected one smoke report for ${name}`);
    const report = JSON.parse(await readFile(matches[0], "utf8"));
    assert.equal(report.platform, target.platform); assert.equal(report.arch, target.arch);
    assert.equal(report.version, version); assert.equal(report.revision, revision);
    assert.equal(report.packaged, true);
    assert.deepEqual(report.checks, Object.values(DESKTOP_SMOKE_CHECKS), `Incomplete desktop smoke checks for ${name}`);
    assert.deepEqual(report.errors, []);
    evidence.push(report);
    // Keep smoke/signing receipts in Actions evidence per AGENTS.md desktop policy;
    // user-facing download lists contain installers, updater metadata and checksums only.
    if (target.platform === 'mac' && (requireMacSigning || report.signing)) {
      const signingName = `signing-mac-${target.arch}.json`;
      const signedFiles = files.filter(file => path.basename(file) === signingName);
      assert.equal(signedFiles.length, 1, `Expected one macOS signing receipt for ${target.arch}`);
      const signed = JSON.parse(await readFile(signedFiles[0], 'utf8'));
      for (const [key, expected] of Object.entries({ version, revision, platform: 'mac', arch: target.arch })) assert.equal(signed[key], expected);
      for (const key of ['developerId', 'expectedTeam', 'hardenedRuntime', 'stapled', 'gatekeeper']) {
        assert.equal(signed[key], true, `macOS signing receipt failed: ${key}`);
        assert.equal(report.signing?.[key], true, `Native receipt lacks macOS trust evidence: ${key}`);
      }
      assert.equal(signed.dmg?.file, `VOO-Design-${version}-mac-${target.arch}.dmg`, 'Missing signed DMG receipt');
      assert.deepEqual(report.signing?.dmg, signed.dmg, 'Native receipt lacks matching disk image evidence');
      for (const key of ['developerId', 'expectedTeam', 'stapled', 'gatekeeper', 'imageVerified']) {
        assert.equal(signed.dmg[key], true, `Disk image trust check failed: ${key}`);
      }
      signedImages.push(signed.dmg);
    }
  }
  for (const file of files) {
    const name = path.basename(file);
    const bytes = await readFile(file);
    if (/^(?:latest|beta|alpha)(?:-mac|-linux)?\.yml$/.test(name)) {
      const manifest = yaml.load(bytes.toString());
      assert.equal(manifest.version, version, `Metadata version mismatch: ${name}`);
      assert.ok(Array.isArray(manifest.files) && manifest.files.length > 0);
      const previous = manifests.get(name);
      if (!previous) manifests.set(name, manifest);
      else {
        for (const entry of manifest.files) {
          const duplicate = previous.files.find(item => item.url === entry.url);
          if (duplicate) assert.deepEqual(duplicate, entry, `Conflicting update entry: ${entry.url}`);
          else previous.files.push(entry);
        }
      }
    } else if (/\.(?:AppImage|dmg|zip|exe|blockmap)$/.test(name)) {
      assert.ok(name.startsWith(`VOO-Design-${version}-`), `Unexpected installer: ${name}`);
      if (assets.has(name)) assert.ok(assets.get(name).equals(bytes), `Conflicting release asset: ${name}`);
      assets.set(name, bytes);
    }
  }
  for (const image of signedImages) {
    const bytes = assets.get(image.file);
    const blockmap = assets.get(image.file + '.blockmap');
    assert.ok(bytes && blockmap, `Missing signed image or blockmap: ${image.file}`);
    assert.equal(image.size, bytes.length, 'Signed disk image size mismatch');
    assert.equal(image.sha256, digest(bytes), 'Signed disk image checksum mismatch');
    assert.equal(image.blockmapSha256, digest(blockmap), 'Signed disk image blockmap checksum mismatch');
    const sidecar = Buffer.from(`${image.sha256}  ${image.file}\n`);
    const sidecarName = image.file + '.sha256';
    for (const file of files.filter(file => path.basename(file) === sidecarName)) {
      assert.ok(sidecar.equals(await readFile(file)), `Invalid disk image checksum file: ${sidecarName}`);
    }
    assets.set(sidecarName, sidecar);
  }
  for (const target of DESKTOP_RELEASE_TARGETS) {
    // AppImage uses the GNU architecture name; Node and smoke receipts use x64.
    const artifactArch = target.platform === "linux" && target.arch === "x64" ? "x86_64" : target.arch;
    const prefix = `VOO-Design-${version}-${target.platform}-${artifactArch}`;
    const suffixes = target.platform === "linux" ? [".AppImage"] : target.platform === "mac"
      ? [".dmg", ".zip"] : ["-setup.exe", "-portable.exe"];
    for (const suffix of suffixes) assert.ok(assets.has(prefix + suffix), `Missing installer: ${prefix + suffix}`);
  }
  for (const name of [`${channel}.yml`, `${channel}-linux.yml`, `${channel}-mac.yml`]) {
    const manifest = manifests.get(name);
    assert.ok(manifest, `Missing update metadata: ${name}`);
    manifest.files.sort((left, right) => left.url.localeCompare(right.url));
    for (const entry of manifest.files) {
      assert.equal(path.basename(entry.url), entry.url, "Update entries must be local asset names");
      const binary = assets.get(entry.url);
      assert.ok(binary, `Missing update payload: ${entry.url}`);
      assert.equal(entry.sha512, digest(binary, "sha512", "base64"), `Corrupt update payload: ${entry.url}`);
      assert.equal(entry.size, binary.length, `Update size mismatch: ${entry.url}`);
    }
    const preferred = manifest.files.find(file => file.url.includes("-mac-x64") && file.url.endsWith(".zip")) ?? manifest.files[0];
    manifest.path = preferred.url; manifest.sha512 = preferred.sha512;
    assets.set(name, Buffer.from(yaml.dump(manifest, { lineWidth: -1 })));
  }
  assert.ok(!manifests.has(`${channel === "latest" ? "beta" : "latest"}.yml`), "Unexpected cross-channel update metadata");
  await mkdir(outputDir, { recursive: false });
  for (const [name, bytes] of assets) await writeFile(path.join(outputDir, name), bytes);
  const checksums = [...assets].sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bytes]) => `${digest(bytes)}  ${name}`).join("\n") + "\n";
  await writeFile(path.join(outputDir, "SHA256SUMS.txt"), checksums);
  const notes = `# VOO Design ${version}\n\nDraft desktop prerelease built from ${revision}.\n\n` +
    "Downloads: Windows x64 setup/portable, macOS Intel and Apple Silicon DMG/ZIP, Linux x64 AppImage.\n\n" +
    "All four native runner checks passed: packaged startup, real pointer drawing/undo, native filesystem roundtrip and reopening the physical project in a fresh process/profile.\n\n" +
    (requireMacSigning
      ? "Both macOS architectures passed Developer ID and Gatekeeper checks for the app and disk image, app Hardened Runtime checks, ticket validation and disk image integrity checks. Windows Authenticode signing is not certified.\n\n"
      : "Signing/notarization is not certified by these smoke checks. Without configured CI signing credentials, preview builds are unsigned/not notarized and OS trust prompts may block installation.\n\n") +
    "Still unverified: interactive installer UX, live paid/CLI/model services, and upgrading from an older installed version. This is not a stable release or a complete product certification.\n\n" +
    "Verify downloads with SHA256SUMS.txt. Update manifests and every generated blockmap are included.\n";
  await writeFile(path.join(outputDir, "RELEASE-NOTES.md"), notes);
  return { version, revision, platforms: evidence.map(({ platform, arch }) => `${platform}/${arch}`), assets: assets.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  console.log(await assembleDesktopRelease({ inputDir: process.argv[2], outputDir: process.argv[3],
    version: pkg.version, revision: process.env.GITHUB_SHA, requireMacSigning: process.argv.includes('--require-mac-signing') }));
}
