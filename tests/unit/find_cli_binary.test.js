import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clearCliBinaryCache, findCliBinary } from "../../electron/local_backend_bridge.js";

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
