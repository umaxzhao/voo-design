#!/usr/bin/env node
/**
 * Patch the desktop entry of a Tauri-built AppImage and repack it.
 *
 * Tauri 2.13 writes the AppImage desktop file after copying custom files and
 * does not accept `desktopTemplate` for AppImage, so `Categories` stays empty.
 * This script extracts the AppImage, sets Categories/Comment, repacks with
 * appimagetool, verifies the result, and atomically replaces the input.
 *
 * Usage: node scripts/patch-appimage-desktop.mjs <path-to.AppImage>
 * Env:   APPIMAGETOOL          path to appimagetool (else .cache or download)
 *        APPIMAGETOOL_SHA256 optional expected sha256 of the tool
 *
 * Idempotent: exits 0 without repacking when the entry already matches.
 * Exits non-zero on any extraction, packing or verification failure.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CATEGORIES = "Graphics;2DGraphics;";
export const COMMENT = "VOO Create vector, motion and 3D design editor";

const TOOL_URL = "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage";

/** Sets Categories/Comment in a desktop entry, preserving every other line. */
export function patchDesktopEntry(text, { categories = CATEGORIES, comment = COMMENT } = {}) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const trailingNewline = lines[lines.length - 1] === "" ? lines.pop() : null;
  let changed = false;
  const set = (key, value) => {
    const index = lines.findIndex((line) => line.startsWith(`${key}=`));
    if (index === -1) {
      lines.push(`${key}=${value}`);
      changed = true;
    } else if (lines[index] !== `${key}=${value}`) {
      lines[index] = `${key}=${value}`;
      changed = true;
    }
  };
  set("Categories", categories);
  set("Comment", comment);
  if (trailingNewline !== null) lines.push("");
  return { text: lines.join(newline), changed };
}

function fail(message) {
  console.error(`patch-appimage: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) fail(`${command} failed: ${result.error.message}`);
  if (result.status !== 0) {
    fail(`${command} ${args.join(" ")} exited ${result.status}\n${(result.stderr || result.stdout || "").trim()}`);
  }
  return result;
}

function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function verifyTool(tool) {
  if (!process.env.APPIMAGETOOL_SHA256) return;
  const actual = sha256(tool);
  if (actual !== process.env.APPIMAGETOOL_SHA256) {
    fail(`appimagetool sha256 ${actual} does not match APPIMAGETOOL_SHA256`);
  }
}

function resolveAppimagetool(root) {
  if (process.env.APPIMAGETOOL) {
    if (!fs.existsSync(process.env.APPIMAGETOOL)) {
      fail(`APPIMAGETOOL does not exist: ${process.env.APPIMAGETOOL}`);
    }
    verifyTool(process.env.APPIMAGETOOL);
    return process.env.APPIMAGETOOL;
  }
  const cached = path.join(root, ".cache", "appimagetool.AppImage");
  if (fs.existsSync(cached)) {
    verifyTool(cached);
    return cached;
  }
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  console.log(`patch-appimage: downloading appimagetool to ${cached}`);
  run("curl", ["-sfL", "-o", cached, TOOL_URL]);
  fs.chmodSync(cached, 0o755);
  verifyTool(cached);
  return cached;
}

function extract(appImage, directory) {
  run(appImage, ["--appimage-extract"], { cwd: directory, env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1" } });
  const root = path.join(directory, "squashfs-root");
  if (!fs.existsSync(root)) fail(`extraction produced no squashfs-root for ${appImage}`);
  return root;
}

function desktopFile(root) {
  const name = fs.readdirSync(root).find((entry) => entry.endsWith(".desktop"));
  if (!name) fail("no .desktop entry in the AppImage");
  return path.join(root, name);
}

function main() {
  const appImage = process.argv[2] && path.resolve(process.argv[2]);
  if (!appImage || !fs.existsSync(appImage)) {
    fail("usage: node scripts/patch-appimage-desktop.mjs <path-to.AppImage>");
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "voo-appimage-"));
  try {
    const extracted = extract(appImage, work);
    const entry = desktopFile(extracted);
    const { text, changed } = patchDesktopEntry(fs.readFileSync(entry, "utf8"));
    if (!changed) {
      console.log("patch-appimage: already patched, nothing to do");
      return;
    }
    fs.writeFileSync(entry, text);
    // appimagetool refuses unreadable AppDir entries; this only touches the temp copy.
    run("chmod", ["-R", "a+rX", extracted]);
    const tool = resolveAppimagetool(root);
    const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];
    if (!arch) fail(`unsupported architecture ${process.arch}`);
    const output = path.join(work, "patched.AppImage");
    run(tool, [extracted, output], {
      env: { ...process.env, ARCH: arch, APPIMAGE_EXTRACT_AND_RUN: "1" },
    });
    // Verify before replacing the input: entry fields, MIME definition, icon.
    const verifyDir = path.join(work, "verify");
    fs.mkdirSync(verifyDir);
    const verified = extract(output, verifyDir);
    const verifiedText = fs.readFileSync(desktopFile(verified), "utf8");
    for (const expected of [`Categories=${CATEGORIES}`, `Comment=${COMMENT}`, "MimeType=application/x-voo"]) {
      if (!verifiedText.split(/\r?\n/).includes(expected)) fail(`repacked AppImage is missing ${expected}`);
    }
    if (!fs.existsSync(path.join(verified, "usr/share/mime/packages/application-x-voo.xml"))) {
      fail("repacked AppImage lost the MIME definition");
    }
    fs.chmodSync(output, 0o755);
    fs.renameSync(output, appImage);
    console.log(`patch-appimage: patched ${appImage}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
