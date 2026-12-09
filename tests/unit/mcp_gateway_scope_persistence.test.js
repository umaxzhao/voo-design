import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMcpGatewayManager } from "../../electron/mcp_gateway_manager.js";

const dirs = [];
const stateFile = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-mcp-scope-"));
  dirs.push(dir);
  return path.join(dir, "mcp-gateway.json");
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("MCP gateway scope persistence", () => {
  it("keeps read/write across a manager restart and feeds the live server", async () => {
    const file = stateFile();
    const started = [];
    const startServer = vi.fn(async (options) => {
      started.push(options);
      return {
        server: { address: () => ({ port: options.port }) },
        request: vi.fn(),
        close: vi.fn(async () => {}),
      };
    });

    const first = createMcpGatewayManager({ stateFile: file, startServer });
    await first.setEnabled(true);
    await first.setScope("write");
    expect(first.status().scope).toBe("write");
    await first.dispose();

    const second = createMcpGatewayManager({ stateFile: file, startServer });
    await second.init();
    expect(second.status().scope).toBe("write");
    expect(started.at(-1).getScope()).toBe("write");

    await second.setScope("read");
    expect(started.at(-1).getScope()).toBe("read");
    expect(JSON.parse(fs.readFileSync(file, "utf8")).scope).toBe("read");
    await second.dispose();
  });
});
