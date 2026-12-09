import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

function mcpGatewayMethods(file) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const marker = source.indexOf("mcpGateway: {");
  if (marker < 0) throw new Error(`mcpGateway missing in ${file}`);
  const start = source.indexOf("{", marker);
  let depth = 0;
  let end = start;
  for (; end < source.length; end += 1) {
    if (source[end] === "{") depth += 1;
    else if (source[end] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const block = source.slice(start + 1, end);
  return [...block.matchAll(/^\s{4,}([a-zA-Z_]\w*):/gm)].map((match) => match[1]).sort();
}

describe("desktop MCP bridge parity", () => {
  it("exposes the same mcpGateway methods in Electron preload and the Tauri shim", () => {
    const electron = mcpGatewayMethods("electron/preload.cjs");
    const tauri = mcpGatewayMethods("src/shared/tauri_desktop_bridge.js");
    expect(tauri).toEqual(electron);
    expect(electron).toEqual([
      "checkCanvas", "clearAudit", "exportAudit", "rotateToken",
      "setEnabled", "setPort", "setScope", "status",
    ]);
  });
});
