import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PassThrough } from "node:stream";
import zlib from "node:zlib";
import {
  StandaloneDocumentSession,
  createStandaloneDocumentSession,
  resolveEngineBinary,
  resolveStandaloneMode,
} from "../../src/shared/standalone_document_session.js";
import { createMcpStdioServer } from "../../electron/mcp_server/stdio_server.js";

const engine = resolveEngineBinary();
const engineAvailable = fs.existsSync(engine);
const sessionSuite = engineAvailable ? describe : describe.skip;

let directory;
let documentPath;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "voo-standalone-session-"));
  documentPath = path.join(directory, "document.voo");
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

/** A real RGBA PNG so the native engine decodes the placed asset. */
function makePng(width, height, [red, green, blue, alpha]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const at = y * (width * 4 + 1) + 1 + x * 4;
      raw[at] = red; raw[at + 1] = green; raw[at + 2] = blue; raw[at + 3] = alpha;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function readHeader(filePath) {
  const bytes = fs.readFileSync(filePath);
  const length = bytes.readUInt32LE(8);
  return { header: JSON.parse(bytes.subarray(12, 12 + length).toString("utf8")), payload: bytes.subarray(12 + length) };
}

function exportSvg(filePath) {
  const output = path.join(path.dirname(filePath), `export-${Date.now()}-${Math.random().toString(16).slice(2)}.svg`);
  const result = spawnSync(engine, ["--export-svg", filePath, output], { encoding: "utf8", timeout: 60_000 });
  expect(result.status, result.stderr).toBe(0);
  return fs.readFileSync(output, "utf8");
}

function stdio(localSession) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies = [];
  output.on("data", (chunk) => {
    for (const line of chunk.toString().trim().split("\n")) if (line) replies.push(JSON.parse(line));
  });
  const server = createMcpStdioServer({ input, output, localSession, autoOpenCanvas: false });
  let nextId = 0;
  return {
    input,
    replies,
    close: server.close,
    async request(method, params) {
      const id = ++nextId;
      input.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const reply = replies.find((item) => item.id === id);
        if (reply) return reply;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`Missing stdio reply for ${method}`);
    },
  };
}

function runStdioChild({ cwd, env = {}, calls }) {
  const childEnv = { ...process.env, VOO_MCP_ENGINE_BIN: engine, ...env };
  for (const key of ["VOO_MCP_DOCUMENT", "VOO_DOCUMENT", "VOO_MCP_MODE", "VOO_MCP_EMBED_BRIDGE", "VOO_MCP_AUTO_OPEN_CANVAS", "VOO_CLI_BRIDGE_TOKEN"]) {
    if (!(key in env)) delete childEnv[key];
  }
  const input = `${calls.map((call, index) => JSON.stringify({ jsonrpc: "2.0", id: index + 1, ...call })).join("\n")}\n`;
  const result = spawnSync(process.execPath, [path.resolve("scripts/mcp-server.mjs")], {
    cwd,
    env: childEnv,
    input,
    encoding: "utf8",
    timeout: 120_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe("");
  return result.stdout.trim().split(/\n/).filter(Boolean).map((line) => JSON.parse(line));
}

sessionSuite("standalone document session", () => {
  it("creates, edits, inspects, renders, undoes and reopens one .voo file", async () => {
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      const emptyStatus = await session.status();
      expect(emptyStatus).toMatchObject({ connected: false, standalone: true, exists: false });

      await session.newDocument({ width: 640, height: 480, name: "Offline" });
      const rect = await session.createShape({
        kind: "rect", x: 20, y: 30, width: 120, height: 80, fill: "#ff0000", name: "Card",
      });
      const text = await session.createShape({
        kind: "text", x: 40, y: 50, width: 180, height: 40, text: "Hello", name: "Title",
      });
      await session.mutateLayerText({ layerId: text.layerId, patch: { textContent: "Hello VOO", fontSize: 28 } });
      await session.mutateLayerStyle({ layerId: rect.layerId, patch: { cornerRadius: 12 } });

      const inspected = await session.inspectLayerTree({});
      expect(inspected.nodes).toBe(2);
      expect(inspected.valid).toBe(true);
      expect(inspected.layers.map((layer) => layer.name).sort()).toEqual(["Card", "Title"]);

      const capture = await session.captureCanvas({ maxSize: 128 });
      expect(capture.dataUrl).toMatch(/^data:image\/png;base64,/);

      await session.undo({});
      expect((await session.inspectLayerTree({})).nodes).toBe(2);
      await session.redo({});
      expect((await session.inspectLayerTree({})).nodes).toBe(2);
    } finally {
      await session.close();
    }

    // Reopen in a fresh process-like session: the file is the whole state.
    const reopened = createStandaloneDocumentSession({ documentPath });
    try {
      const info = await reopened.inspectLayerTree({});
      expect(info.valid).toBe(true);
      expect(info.nodes).toBe(2);
      const textLayer = info.layers.find((layer) => layer.kind === "text");
      expect(textLayer).toBeTruthy();
      const selection = await reopened.selectLayers({ layerIds: [textLayer.id] });
      expect(selection.selected).toEqual([textLayer.id]);
    } finally {
      await reopened.close();
    }
  });

  it("places a local PNG, persists its asset and renders it after reopening", async () => {
    const png = makePng(2, 2, [255, 0, 0, 255]);
    const imagePath = path.join(directory, "pixel.png");
    fs.writeFileSync(imagePath, png);
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await session.newDocument({ width: 64, height: 64 });
      const placed = await session.placeImage({ url: imagePath, x: 8, y: 8, width: 16, height: 16, name: "Logo" });
      expect(placed).toMatchObject({ mime: "image/png", width: 16, height: 16 });
      const { header, payload } = readHeader(documentPath);
      const index = header.assetIndex[placed.assetId];
      expect(index).toMatchObject({ mime: "image/png", length: png.length });
      expect(payload.subarray(index.offset, index.offset + index.length)).toEqual(png);
      const svg = exportSvg(documentPath);
      expect(svg).toContain(`data:image/png;base64,${png.toString("base64")}`);
      const capture = await session.captureCanvas({ maxSize: 64 });
      expect(capture.dataUrl).toMatch(/^data:image\/png;base64,/);
    } finally {
      await session.close();
    }

    const reopened = createStandaloneDocumentSession({ documentPath });
    try {
      const info = await reopened.inspectLayerTree({});
      expect(info.assets).toBe(1);
      expect(info.layers.find((layer) => layer.kind === "image")?.name).toBe("Logo");
      expect(exportSvg(documentPath)).toContain(`data:image/png;base64,${png.toString("base64")}`);
    } finally {
      await reopened.close();
    }
  });

  it("rejects traversal, remote URLs and data URLs without changing the document", async () => {
    const outsideDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "voo-outside-"));
    const outside = path.join(outsideDirectory, "outside.png");
    fs.writeFileSync(outside, makePng(1, 1, [0, 255, 0, 255]));
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await session.newDocument({ width: 100, height: 100 });
      const before = fs.readFileSync(documentPath);
      await expect(session.placeImage({ url: outside })).rejects.toThrow(/outside the approved workspace/);
      await expect(session.placeImage({ url: "https://example.com/a.png" })).rejects.toThrow(/remote/);
      await expect(session.placeImage({ url: `data:image/png;base64,${makePng(1, 1, [0, 0, 255, 255]).toString("base64")}` })).rejects.toThrow(/data URLs/);
      const textPath = path.join(directory, "not-image.png");
      fs.writeFileSync(textPath, "not an image");
      await expect(session.placeImage({ url: textPath })).rejects.toThrow(/only PNG and JPEG/);
      expect(fs.readFileSync(documentPath)).toEqual(before);
    } finally {
      await session.close();
      fs.rmSync(outsideDirectory, { recursive: true, force: true });
    }
  });

  it("edits Chinese text and moves a frame hierarchy with its children", async () => {
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await session.newDocument({ width: 420, height: 320 });
      const frame = await session.createFrame({ x: 50, y: 40, width: 220, height: 160, name: "Card" });
      const child = await session.createShape({ kind: "rect", x: 70, y: 60, width: 30, height: 20, name: "Child" });
      await session.mutateLayerLayout({ layerId: child.layerId, patch: { parentId: frame.layerId } });
      await session.mutateLayerLayout({ layerId: frame.layerId, patch: { x: 100, y: 90 } });
      await session.mutateLayerLayout({ layerId: child.layerId, patch: { width: 44, height: 28 } });
      await session.mutateLayerStyle({ layerId: child.layerId, patch: { fill: "#00ff00" } });
      const text = await session.createShape({
        kind: "text", x: 110, y: 180, width: 240, height: 60, text: "你好世界", name: "Chinese",
      });
      await session.mutateLayerText({
        layerId: text.layerId,
        patch: { textContent: "你好，VOO 世界", fontSize: 30, fontFamily: "Microsoft YaHei" },
      });

      const info = await session.inspectLayerTree({});
      const moved = info.layers.find((layer) => layer.id === child.layerId);
      expect(moved).toMatchObject({ parent: frame.layerId, x: 120, y: 110, width: 44, height: 28 });
      const svg = exportSvg(documentPath);
      expect(svg).toContain("<text");
      expect(svg).toContain("你好，VOO 世界");
      const capture = await session.captureCanvas({ maxSize: 200 });
      expect(capture.dataUrl.length).toBeGreaterThan(100);
    } finally {
      await session.close();
    }

    const reopened = createStandaloneDocumentSession({ documentPath });
    try {
      const { header } = readHeader(documentPath);
      const text = header.document.nodes.find((node) => node.kind === "text");
      expect(text.text).toBe("你好，VOO 世界");
      expect(header.document.nodes.find((node) => node.name === "Child").parentId).toBeTruthy();
      expect((await reopened.inspectLayerTree({})).valid).toBe(true);
    } finally {
      await reopened.close();
    }
  });

  it("places a local JPEG and keeps it across save and reopen", async () => {
    const jpeg = fs.readFileSync(path.resolve("docs/screenshots/dashboard.jpg"));
    const imagePath = path.join(directory, "photo.jpg");
    fs.writeFileSync(imagePath, jpeg);
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await session.newDocument({ width: 120, height: 90 });
      const placed = await session.placeImage({ url: imagePath, x: 4, y: 5, width: 40, height: 30, name: "Photo" });
      expect(placed).toMatchObject({ mime: "image/jpeg", width: 40, height: 30 });
      const { header, payload } = readHeader(documentPath);
      const index = header.assetIndex[placed.assetId];
      expect(index).toMatchObject({ mime: "image/jpeg", length: jpeg.length });
      expect(payload.subarray(index.offset, index.offset + index.length)).toEqual(jpeg);
      const svg = exportSvg(documentPath);
      expect(svg).toContain(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
    } finally {
      await session.close();
    }

    const reopened = createStandaloneDocumentSession({ documentPath });
    try {
      const info = await reopened.inspectLayerTree({});
      expect(info.assets).toBe(1);
      expect(info.layers.find((layer) => layer.kind === "image")?.name).toBe("Photo");
    } finally {
      await reopened.close();
    }
  });

  it("creates no file in an empty workspace and lists, opens and creates multiple documents explicitly", async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "voo-workspace-"));
    const outsideDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "voo-workspace-outside-"));
    const session = createStandaloneDocumentSession({ workspacePath: workspace });
    try {
      expect(fs.readdirSync(workspace)).toEqual([]);
      expect(session.listDocuments()).toMatchObject({ count: 0, documents: [] });
      expect(await session.status()).toMatchObject({
        standalone: true, connected: false, documentPath: null, exists: false, error: "document_not_selected", documentCount: 0,
      });
      expect(fs.readdirSync(workspace)).toEqual([]);

      const first = await session.createDocument({ name: "One", width: 120, height: 80 });
      expect(first.documentPath).toBe(path.join(workspace, "One.voo"));
      const second = await session.createDocument({ name: "One", width: 60, height: 40 });
      expect(second.documentPath).toBe(path.join(workspace, "One-2.voo"));
      expect(fs.readdirSync(workspace).filter((name) => name.endsWith(".voo")).sort()).toEqual(["One-2.voo", "One.voo"]);
      expect(session.listDocuments()).toMatchObject({ count: 2 });

      await session.openDocument({ path: "One.voo" });
      expect(session.documentPath).toBe(path.join(workspace, "One.voo"));
      const before = fs.readFileSync(session.documentPath);
      await expect(session.createDocument({ path: "One.voo" })).rejects.toThrow(/document_exists/);
      expect(fs.readFileSync(session.documentPath)).toEqual(before);
      await expect(session.createDocument({ path: "missing/Child.voo" })).rejects.toThrow(/parent directory does not exist/);

      const outside = path.join(outsideDirectory, "outside.voo");
      fs.copyFileSync(session.documentPath, outside);
      await expect(session.openDocument({ path: outside })).rejects.toThrow(/outside_workspace/);
      await expect(session.createDocument({ path: outside })).rejects.toThrow(/outside_workspace/);

      const link = path.join(workspace, "escape.voo");
      let linked = false;
      try { fs.symlinkSync(outside, link, "file"); linked = true; } catch {}
      if (linked) {
        await expect(session.openDocument({ path: "escape.voo" })).rejects.toThrow(/outside_workspace/);
        await expect(session.createDocument({ path: "escape.voo" })).rejects.toThrow(/document_symlink/);
      }
    } finally {
      await session.close();
      fs.rmSync(workspace, { recursive: true, force: true });
      fs.rmSync(outsideDirectory, { recursive: true, force: true });
    }
  });

  it("creates an explicitly named document exclusively when two sessions race", async () => {
    const first = createStandaloneDocumentSession({ workspacePath: directory });
    const second = createStandaloneDocumentSession({ workspacePath: directory });
    try {
      const results = await Promise.allSettled([
        first.createDocument({ path: "Race.voo", name: "First", width: 40, height: 30 }),
        second.createDocument({ path: "Race.voo", name: "Second", width: 50, height: 20 }),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
      const rejected = results.find((result) => result.status === "rejected");
      expect(rejected.reason.message).toMatch(/document_exists/);
      expect(fs.readdirSync(directory).filter((name) => name === "Race.voo")).toEqual(["Race.voo"]);
      const { header } = readHeader(path.join(directory, "Race.voo"));
      expect([header.document.width, header.document.height]).toEqual([40, 30]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("restarts stdio cleanly after a save and does not fall back to connected mode", async () => {
    const initialized = [
      { method: "initialize", params: { protocolVersion: "2025-06-18" } },
    ];
    const first = runStdioChild({
      cwd: directory,
      env: { VOO_MCP_DOCUMENT: documentPath },
      calls: [
        ...initialized,
        { method: "tools/call", params: { name: "new_document", arguments: { width: 80, height: 60, name: "Restart" } } },
      ],
    });
    expect(first.find((reply) => reply.id === 2).result.isError).toBeUndefined();

    const second = runStdioChild({
      cwd: directory,
      env: { VOO_MCP_DOCUMENT: documentPath },
      calls: [
        ...initialized,
        { method: "tools/call", params: { name: "create_shape", arguments: { kind: "rect", x: 1, y: 2, width: 10, height: 10, name: "Saved" } } },
      ],
    });
    expect(second.find((reply) => reply.id === 2).result.isError).toBeUndefined();

    const third = runStdioChild({
      cwd: directory,
      env: { VOO_MCP_DOCUMENT: documentPath },
      calls: [
        ...initialized,
        { method: "tools/call", params: { name: "inspect_layer_tree", arguments: {} } },
      ],
    });
    const reopened = JSON.parse(third.find((reply) => reply.id === 2).result.content[0].text);
    expect(reopened).toMatchObject({ valid: true, nodes: 1 });

    const standaloneDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "voo-standalone-explicit-"));
    try {
      runStdioChild({
        cwd: standaloneDirectory,
        env: { VOO_MCP_MODE: "standalone" },
        calls: [
          { method: "initialize", params: { protocolVersion: "2025-06-18" } },
          { method: "tools/call", params: { name: "create_document", arguments: { name: "NoFallback", width: 50, height: 50 } } },
        ],
      });
      expect(fs.readdirSync(standaloneDirectory).filter((name) => name.endsWith(".voo"))).toEqual(["NoFallback.voo"]);
    } finally {
      fs.rmSync(standaloneDirectory, { recursive: true, force: true });
    }
  });

  it("keeps an explicit connected mode even when a document path is configured", () => {
    expect(resolveStandaloneMode({ VOO_MCP_MODE: "connected", VOO_MCP_DOCUMENT: documentPath })).toBe("connected");
    expect(resolveStandaloneMode({ VOO_MCP_MODE: "bridge", VOO_MCP_DOCUMENT: documentPath })).toBe("connected");
    expect(resolveStandaloneMode({ VOO_MCP_MODE: "standalone" })).toBe("standalone");
  });

  it("never overwrites legacy JSON documents or unsupported container versions", async () => {
    const legacy = Buffer.from(JSON.stringify({ format: "voo", version: 1, width: 10, height: 10, nodes: [] }));
    fs.writeFileSync(documentPath, legacy);
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await expect(session.newDocument({ width: 10, height: 10, force: true })).rejects.toThrow(/unsupported_legacy_document/);
      expect(fs.readFileSync(documentPath)).toEqual(legacy);
    } finally {
      await session.close();
    }

    fs.rmSync(documentPath);
    const modern = createStandaloneDocumentSession({ documentPath });
    try {
      await modern.newDocument({ width: 10, height: 10 });
    } finally {
      await modern.close();
    }
    const { header, payload } = readHeader(documentPath);
    header.version = 3;
    const headerBytes = Buffer.from(JSON.stringify(header));
    const versioned = Buffer.concat([Buffer.from("VOOBIN01"), Buffer.alloc(4), headerBytes, payload]);
    versioned.writeUInt32LE(headerBytes.length, 8);
    fs.writeFileSync(documentPath, versioned);
    const blocked = createStandaloneDocumentSession({ documentPath });
    try {
      await expect(blocked.newDocument({ width: 10, height: 10, force: true })).rejects.toThrow(/unsupported_document_version/);
      expect(fs.readFileSync(documentPath)).toEqual(versioned);
    } finally {
      await blocked.close();
    }
  });

  it("refuses to overwrite an existing document unless forced, and undo restores it", async () => {
    const session = createStandaloneDocumentSession({ documentPath });
    try {
      await session.newDocument({ width: 320, height: 240 });
      await session.createShape({ kind: "rect", x: 1, y: 2, width: 30, height: 40, name: "Keep" });
      const before = fs.readFileSync(documentPath);

      await expect(session.newDocument({ width: 100, height: 100 })).rejects.toThrow(/document_exists/);
      expect(fs.readFileSync(documentPath)).toEqual(before);

      await session.newDocument({ width: 100, height: 100, force: true });
      expect((await session.inspectLayerTree({})).nodes).toBe(0);
      await session.undo({});
      expect((await session.inspectLayerTree({})).nodes).toBe(1);
    } finally {
      await session.close();
    }
  });

  it("serializes concurrent sessions without losing either edit", async () => {
    const first = createStandaloneDocumentSession({ documentPath });
    const second = createStandaloneDocumentSession({ documentPath });
    try {
      await first.newDocument({ width: 500, height: 500 });
      await Promise.all([
        first.createShape({ kind: "rect", x: 0, y: 0, width: 10, height: 10, name: "First" }),
        second.createShape({ kind: "ellipse", x: 20, y: 20, width: 10, height: 10, name: "Second" }),
      ]);
      const info = await first.inspectLayerTree({});
      expect(info.layers.map((layer) => layer.name).sort()).toEqual(["First", "Second"]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("serves MCP tools over stdio without a bridge token or canvas", async () => {
    const session = new StandaloneDocumentSession({ documentPath });
    const previousToken = process.env.VOO_CLI_BRIDGE_TOKEN;
    delete process.env.VOO_CLI_BRIDGE_TOKEN;
    const server = stdio(session);
    try {
      const initialized = await server.request("initialize", { protocolVersion: "2025-06-18" });
      expect(initialized.result.serverInfo.name).toBe("voo");
      const listed = await server.request("tools/list", {});
      const listedNames = listed.result.tools.map((tool) => tool.name);
      expect(listedNames).toContain("place_image");
      expect(listedNames).not.toContain("generate_image");
      expect(listedNames).not.toContain("update_plan");

      const created = await server.request("tools/call", { name: "new_document", arguments: { width: 200, height: 100 } });
      expect(created.result.isError).toBeUndefined();
      const status = await server.request("tools/call", { name: "voo_status", arguments: {} });
      const parsed = JSON.parse(status.result.content[0].text);
      expect(parsed).toMatchObject({ connected: false, canvasConnected: false, standalone: true, valid: true });
      expect([...parsed.supportedTools].sort()).toEqual([...listedNames].sort());
      expect(parsed.limitations.join(" ")).toMatch(/bridge connection/);

      const malformed = await server.request("tools/call", { name: "create_shape", arguments: { kind: "rect" } });
      expect(malformed.result.isError).toBe(true);
      expect(malformed.result.content[0].text).toMatch(/invalid_arguments/);

      const unsupported = await server.request("tools/call", { name: "build_layout", arguments: {} });
      expect(unsupported.result.isError).toBe(true);
      expect(unsupported.result.content[0].text).toMatch(/unsupported_in_standalone/);
    } finally {
      await server.close();
      if (previousToken === undefined) delete process.env.VOO_CLI_BRIDGE_TOKEN;
      else process.env.VOO_CLI_BRIDGE_TOKEN = previousToken;
    }
  });

  it("keeps the packaged copy of the standalone module identical", () => {
    const packaged = path.resolve("packages/voo-create/src/shared/standalone_document_session.js");
    expect(fs.readFileSync(packaged)).toEqual(fs.readFileSync(path.resolve("src/shared/standalone_document_session.js")));
  });
});
