import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMcpGatewayManager } from "../../electron/mcp_gateway_manager.js";

const dirs = [];
function stateFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-mcp-gateway-"));
  dirs.push(dir);
  return path.join(dir, "mcp-gateway.json");
}

function fakeRuntime(port, request = vi.fn()) {
  return {
    server: { address: () => ({ port }) },
    request,
    close: vi.fn(async () => {}),
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("MCP gateway manager", () => {
  it("records a startup failure and keeps the enabled preference", async () => {
    const file = stateFile();
    const manager = createMcpGatewayManager({
      stateFile: file,
      startServer: async () => { throw Object.assign(new Error("listen EADDRINUSE: address already in use"), { code: "EADDRINUSE" }); },
    });
    const status = await manager.setEnabled(true);
    expect(status).toMatchObject({ enabled: true, running: false });
    expect(status.recentErrors[0]).toMatchObject({ code: "EADDRINUSE" });
    expect(JSON.parse(fs.readFileSync(file, "utf8")).enabled).toBe(true);
  });

  it("recovers when the occupied port is changed and the gateway restarts", async () => {
    const file = stateFile();
    let fail = true;
    const startServer = vi.fn(async ({ port }) => {
      if (fail) throw Object.assign(new Error("port busy"), { code: "EADDRINUSE" });
      return fakeRuntime(port);
    });
    const manager = createMcpGatewayManager({ stateFile: file, startServer });
    await manager.setEnabled(true);
    expect(manager.status().running).toBe(false);
    await manager.setPort(9911);
    fail = false;
    const status = await manager.start();
    expect(status).toMatchObject({ enabled: true, running: true, port: 9911 });
    expect(status.url).toBe("http://127.0.0.1:9911/mcp");
  });

  it("moves to the next free port when the configured one is occupied", async () => {
    const file = stateFile();
    const tried = [];
    const startServer = vi.fn(async ({ port }) => {
      tried.push(port);
      if (port === 8787) throw Object.assign(new Error("busy"), { code: "EADDRINUSE" });
      return fakeRuntime(port);
    });
    const manager = createMcpGatewayManager({ stateFile: file, startServer });
    const status = await manager.setEnabled(true);
    expect(tried).toEqual([8787, 8788]);
    expect(status).toMatchObject({ running: true, port: 8788 });
    expect(JSON.parse(fs.readFileSync(file, "utf8")).port).toBe(8788);
  });

  it("restores an enabled gateway after a restart", async () => {
    const file = stateFile();
    const first = createMcpGatewayManager({ stateFile: file, startServer: async ({ port }) => fakeRuntime(port) });
    await first.setEnabled(true);
    await first.setScope("write");
    await first.dispose();

    let getScope = null;
    const startServer = vi.fn(async ({ port, getScope: scope }) => { getScope = scope; return fakeRuntime(port); });
    const second = createMcpGatewayManager({ stateFile: file, startServer });
    expect(second.status().running).toBe(false);
    const status = await second.init();
    expect(startServer).toHaveBeenCalledTimes(1);
    expect(status).toMatchObject({ enabled: true, running: true, port: 8787, scope: "write" });
    expect(getScope()).toBe("write");
  });

  it("persists port, token and enabled state across managers", async () => {
    const file = stateFile();
    const first = createMcpGatewayManager({ stateFile: file, startServer: async ({ port }) => fakeRuntime(port) });
    await first.setPort(9922);
    const rotated = await first.rotateToken();
    const token = rotated.token;
    const second = createMcpGatewayManager({ stateFile: file });
    expect(second.status()).toMatchObject({ enabled: false, port: 9922, token });
    expect(second.status().tokenMasked).toBe(`${token.slice(0, 4)}…${token.slice(-4)}`);
  });

  it("defaults to read scope and persists an explicit write scope", async () => {
    const file = stateFile();
    const first = createMcpGatewayManager({ stateFile: file });
    expect(first.status().scope).toBe("read");
    await first.setScope("write");
    const second = createMcpGatewayManager({ stateFile: file });
    expect(second.status().scope).toBe("write");
    await second.setScope("read");
    expect(createMcpGatewayManager({ stateFile: file }).status().scope).toBe("read");
  });

  it("rejects an unknown scope and records it without changing access", async () => {
    const file = stateFile();
    const manager = createMcpGatewayManager({ stateFile: file });
    const status = await manager.setScope("admin");
    expect(status.scope).toBe("read");
    expect(status.recentErrors[0].code).toBe("mcpGateway.invalidScope");
  });

  it("rotates the token in place without restarting and keeps scope", async () => {
    const file = stateFile();
    const runtime = fakeRuntime(8787);
    const startServer = vi.fn(async () => runtime);
    const manager = createMcpGatewayManager({ stateFile: file, startServer });
    await manager.setEnabled(true);
    await manager.setScope("write");
    const before = manager.status().token;
    const after = await manager.rotateToken();
    expect(after.token).not.toBe(before);
    expect(after.scope).toBe("write");
    expect(after.running).toBe(true);
    expect(startServer).toHaveBeenCalledTimes(1);
    expect(runtime.close).not.toHaveBeenCalled();
    expect(JSON.parse(fs.readFileSync(file, "utf8")).token).toBe(after.token);
    expect(createMcpGatewayManager({ stateFile: file }).status().token).toBe(after.token);
  });

  it("keeps a bounded, sanitized audit across restarts and can clear it", async () => {
    const file = stateFile();
    let captured;
    const manager = createMcpGatewayManager({
      stateFile: file,
      startServer: async (options) => { captured = options; return fakeRuntime(options.port); },
    });
    await manager.setEnabled(true);
    for (let n = 0; n < 55; n += 1) {
      captured.onToolCall({
        tool: `tool_${n}`, scope: n % 2 ? "write" : "read", ok: n % 3 !== 0, durationMs: n,
        errorCode: n % 3 === 0 ? "toolError" : null, token: "SECRET-TOKEN", args: { secret: "DOC" },
      });
    }
    const status = manager.status();
    expect(status.audit).toHaveLength(50);
    expect(status.auditLimit).toBe(50);
    expect(status.audit[0].tool).toBe("tool_54");
    expect(JSON.stringify(status.audit)).not.toContain("SECRET-TOKEN");
    expect(JSON.stringify(status.audit)).not.toContain("DOC");

    const reloaded = createMcpGatewayManager({ stateFile: file });
    expect(reloaded.status().audit).toHaveLength(50);
    expect(reloaded.status().audit[0].tool).toBe("tool_54");
    await reloaded.clearAudit();
    expect(reloaded.status().audit).toEqual([]);
    expect(createMcpGatewayManager({ stateFile: file }).status().audit).toEqual([]);
  });

  it("exports only sanitized audit metadata", async () => {
    const file = stateFile();
    let captured;
    const manager = createMcpGatewayManager({
      stateFile: file,
      startServer: async (options) => { captured = options; return fakeRuntime(options.port); },
    });
    await manager.setEnabled(true);
    captured.onToolCall({ tool: "create_shape", scope: "write", ok: false, durationMs: 12, errorCode: "toolError", token: "SECRET", args: { secret: "DOC" } });
    const exported = manager.exportAudit();
    expect(Object.keys(exported).sort()).toEqual(["auditLimit", "entries", "exportedAt", "retentionDays", "version"]);
    expect(exported.entries[0]).toEqual({
      at: expect.any(String), tool: "create_shape", scope: "write", ok: false, durationMs: 12, errorCode: "toolError",
    });
    const text = JSON.stringify(exported);
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("DOC");
    expect(text).not.toContain("arguments");
  });

  it("drops audit entries older than the retention window", () => {
    const file = stateFile();
    fs.writeFileSync(file, JSON.stringify({
      token: "t",
      audit: [
        { at: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(), tool: "old", scope: "read", ok: true, durationMs: 1 },
        { at: new Date().toISOString(), tool: "new", scope: "read", ok: true, durationMs: 2 },
      ],
    }));
    expect(createMcpGatewayManager({ stateFile: file }).status().audit.map((entry) => entry.tool)).toEqual(["new"]);
  });

  it("never stores the bearer token in recorded errors", async () => {
    const file = stateFile();
    let token = "";
    const manager = createMcpGatewayManager({
      stateFile: file,
      startServer: async ({ token: used }) => {
        token = used;
        throw new Error(`failed to bind with token ${used}`);
      },
    });
    const status = await manager.setEnabled(true);
    expect(token).toHaveLength(48);
    expect(status.recentErrors[0].message).not.toContain(token);
    expect(status.recentErrors[0].message).toContain("[redacted]");
    const persisted = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(persisted.recentErrors[0].message).not.toContain(token);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it("closes the runtime when disabled", async () => {
    const file = stateFile();
    const runtime = fakeRuntime(8787);
    const manager = createMcpGatewayManager({ stateFile: file, startServer: async () => runtime });
    await manager.setEnabled(true);
    const status = await manager.setEnabled(false);
    expect(status.running).toBe(false);
    expect(runtime.close).toHaveBeenCalledTimes(1);
  });

  it("reports canvas connection state from voo_status", async () => {
    const file = stateFile();
    const request = vi.fn(async () => ({ result: { content: [{ type: "text", text: JSON.stringify({ canvasConnected: true }) }] } }));
    const manager = createMcpGatewayManager({ stateFile: file, startServer: async ({ port }) => fakeRuntime(port, request) });
    await manager.setEnabled(true);
    const status = await manager.checkCanvas();
    expect(request.mock.calls[0][0]).toMatchObject({ method: "tools/call", params: { name: "voo_status" } });
    expect(status.canvasConnected).toBe(true);
    expect(status.lastCanvasCheckAt).toBeTruthy();
  });
});
