import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearCliBinaryCache,
  findCliBinary,
  findWindowsCodexExecutable,
} from "../../electron/local_backend_bridge.js";

describe("findCliBinary custom npm global prefix discovery", () => {
  const dirs = [];

  afterEach(() => {
    clearCliBinaryCache();
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-cli-test-"));
    dirs.push(dir);
    return dir;
  }

  it("finds codex under NPM_CONFIG_PREFIX/bin even when PATH is minimal", () => {
    const root = makeTempDir();
    const prefix = path.join(root, "npm-global");
    const binDir = path.join(prefix, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    const fakeCodex = path.join(binDir, "codex");
    fs.writeFileSync(fakeCodex, "#!/bin/sh\n", { mode: 0o755 });

    const found = findCliBinary(["codex"], {
      env: { HOME: root, PATH: "/usr/bin:/bin", NPM_CONFIG_PREFIX: prefix },
    });
    expect(found).toBe(fakeCodex);
  });

  it("finds codex via ~/.npmrc prefix= when PATH and env prefix are absent", () => {
    const root = makeTempDir();
    const prefix = path.join(root, "custom-npm");
    const binDir = path.join(prefix, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    const fakeCodex = path.join(binDir, "codex");
    fs.writeFileSync(fakeCodex, "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(root, ".npmrc"), `prefix=${prefix}\n`, "utf8");

    const found = findCliBinary(["codex"], {
      env: { HOME: root, PATH: "/usr/bin:/bin" },
    });
    expect(found).toBe(fakeCodex);
  });
});

describe("Windows official Codex package discovery", () => {
  const dirs = [];

  afterEach(() => {
    clearCliBinaryCache();
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeInstall(relative = ["app", "resources", "codex.exe"]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voo codex package-"));
    dirs.push(root);
    const exe = path.join(root, ...relative);
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, "MZ", { mode: 0o755 });
    return { root, exe };
  }

  it("leaves non-Windows platforms to the normal search", () => {
    const execFile = vi.fn();
    expect(findWindowsCodexExecutable({ platform: "darwin", execFile })).toBeNull();
    expect(execFile).not.toHaveBeenCalled();
  });

  it("resolves the install location from package metadata, spaces included", () => {
    const { root, exe } = makeInstall();
    const execFile = vi.fn(() => `${root}\r\n`);
    expect(
      findWindowsCodexExecutable({ platform: "win32", execFile }),
    ).toBe(exe);
    expect(execFile).toHaveBeenCalledWith(
      "powershell.exe",
      expect.arrayContaining(["-NoProfile", "-NonInteractive", "-Command"]),
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
  });

  it("accepts a changed inner layout after a package update", () => {
    const { root, exe } = makeInstall(["codex.exe"]);
    expect(
      findWindowsCodexExecutable({
        platform: "win32",
        execFile: () => root,
      }),
    ).toBe(exe);
  });

  it("falls back quietly when WindowsApps metadata is unavailable", () => {
    expect(
      findWindowsCodexExecutable({
        platform: "win32",
        execFile: () => {
          throw new Error("Access is denied");
        },
      }),
    ).toBeNull();
  });

  it("re-queries after the cache expires so updates are picked up", () => {
    const first = makeInstall();
    const second = makeInstall();
    let now = 1000;
    let current = first.root;
    const execFile = vi.fn(() => current);
    const options = { platform: "win32", execFile, now: () => now };
    expect(findWindowsCodexExecutable(options)).toBe(first.exe);
    current = second.root;
    expect(findWindowsCodexExecutable(options)).toBe(first.exe);
    now += 60_001;
    expect(findWindowsCodexExecutable(options)).toBe(second.exe);
    expect(execFile).toHaveBeenCalledTimes(2);
  });

  it("prefers the bundled CLI over an npm shim on PATH", () => {
    const { root, exe } = makeInstall();
    const npmDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo npm codex-"));
    dirs.push(npmDir);
    const shim = path.join(npmDir, "codex.cmd");
    fs.writeFileSync(shim, "@echo off\n", "utf8");
    const found = findCliBinary(["codex"], {
      platform: "win32",
      env: { HOME: npmDir, PATH: npmDir },
      searchDirs: [npmDir],
      execFileSyncImpl: () => root,
    });
    expect(found).toBe(exe);
  });

  it("keeps an explicit binary override above package discovery", () => {
    const npmDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo explicit codex-"));
    dirs.push(npmDir);
    const explicit = path.join(npmDir, "codex.exe");
    fs.writeFileSync(explicit, "MZ", "utf8");
    const execFile = vi.fn(() => {
      throw new Error("should not be queried");
    });
    expect(
      findCliBinary(["codex"], {
        platform: "win32",
        binPath: explicit,
        env: { HOME: npmDir, PATH: npmDir },
        execFileSyncImpl: execFile,
      }),
    ).toBe(explicit);
    expect(execFile).not.toHaveBeenCalled();
  });
});
