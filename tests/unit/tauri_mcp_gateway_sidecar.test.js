import { afterEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const ROOT = path.resolve(import.meta.dirname, "../..");
const open = [];

function startSidecar() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-tauri-gateway-"));
  const stateFile = path.join(dir, "mcp-gateway.json");
  const child = spawn(process.execPath, ["scripts/tauri-mcp-gateway.mjs", stateFile], {
    cwd: ROOT,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map();
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    const value = JSON.parse(line);
    pending.get(value.id)?.(value);
    pending.delete(value.id);
  });
  let id = 0;
  const request = (op, arg) => new Promise((resolve) => {
    const callId = ++id;
    pending.set(callId, resolve);
    child.stdin.write(`${JSON.stringify({ id: callId, op, arg })}\n`);
  });
  const close = async () => {
    child.stdin.end();
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  open.push(close);
  return { request, stateFile };
}

afterEach(async () => {
  while (open.length) await open.pop()();
});

describe("Tauri MCP gateway sidecar", () => {
  it("exposes the same read-only default, token rotation and persistence as the manager", async () => {
    const side = startSidecar();
    const status = await side.request("status");
    expect(status).toMatchObject({ ok: true, value: { enabled: false, running: false, scope: "read", host: "127.0.0.1" } });
    expect(status.value.tokenMasked).toContain("…");

    const scoped = await side.request("setScope", "write");
    expect(scoped.value.scope).toBe("write");
    const ported = await side.request("setPort", 9944);
    expect(ported.value.port).toBe(9944);
    const rotated = await side.request("rotateToken");
    expect(rotated.value.token).not.toBe(status.value.token);

    const persisted = JSON.parse(fs.readFileSync(side.stateFile, "utf8"));
    expect(persisted).toMatchObject({ scope: "write", port: 9944, token: rotated.value.token });
    expect(fs.statSync(side.stateFile).mode & 0o777).toBe(0o600);
  });

  it("reports an unknown operation without killing the sidecar", async () => {
    const side = startSidecar();
    const bad = await side.request("doesNotExist");
    expect(bad).toMatchObject({ ok: false });
    expect(bad.error).toContain("unknown MCP gateway operation");
    expect((await side.request("status")).ok).toBe(true);
  });
});
