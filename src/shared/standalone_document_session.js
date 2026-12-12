/**
 * Standalone MCP document session.
 *
 * The connected MCP path forwards every tool call to the editor page over the
 * CLI bridge. This session is the offline counterpart: it owns one `.voo` file,
 * reads and writes the real binary container, and uses the native GPUI document
 * engine for inspection, validation and PNG/SVG rendering.
 *
 * It deliberately has no bridge, token, port or browser dependency. When a
 * document is configured, a missing engine or a missing file is reported as
 * such; the session never falls back to another canvas or document.
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAGIC = Buffer.from("VOOBIN01", "ascii");
const PREFIX_BYTES = 12;
const MAX_ENGINE_OUTPUT_BYTES = 32 * 1024 * 1024;
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 10_000;
const HISTORY_LIMIT = 40;
const MAX_ASSET_BYTES = 32 * 1024 * 1024;

/** Tools implemented by the offline document session. */
export const STANDALONE_TOOL_NAMES = Object.freeze([
  "voo_status",
  "list_documents",
  "open_document",
  "create_document",
  "inspect_layer_tree",
  "describe_selection",
  "find_layers",
  "select_layers",
  "new_document",
  "resize_document",
  "create_shape",
  "create_frame",
  "duplicate_layer",
  "fork_frame",
  "group_layers",
  "ungroup_layers",
  "delete_layers",
  "rename_layer",
  "reorder_layer",
  "mutate_layer_layout",
  "mutate_layer_style",
  "mutate_layer_text",
  "mutate_auto_layout",
  "batch_mutate_layers",
  "set_constraints",
  "align_layers",
  "distribute_layers",
  "find_empty_space",
  "place_image",
  "undo",
  "redo",
  "capture_canvas",
  "export_layers",
  "export_code",
  "lint_design",
  "inspect_layout",
]);
const STANDALONE_TOOLS = new Set(STANDALONE_TOOL_NAMES);

const STANDALONE_DOCUMENT_TOOLS = Object.freeze([
  {
    name: "list_documents",
    description: "List the .voo documents in the standalone workspace directory. This never creates a file.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "open_document",
    description: "Open an existing .voo document in the standalone workspace by explicit path. No file is modified.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Relative or absolute .voo path inside the workspace." } },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "create_document",
    description: "Create a new .voo document in the standalone workspace without overwriting an existing file. Omit path to use a unique Untitled name.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative or absolute .voo path inside the workspace. The parent directory must already exist." },
        name: { type: "string", description: "Document name; also the file base name when path is omitted." },
        width: { type: "number" },
        height: { type: "number" },
      },
      additionalProperties: false,
    },
  },
]);

const STANDALONE_LIMITATIONS = Object.freeze([
  "No editor canvas or bridge connection is used.",
  "place_image accepts only local PNG or JPEG files inside the document directory or the current working directory.",
  "Legacy JSON .voo files and .voo versions newer than the native engine supports are never overwritten.",
  "Document paths are confined to the workspace directory; symlinks that escape it are rejected.",
  "Tools not listed in supportedTools are unavailable offline.",
]);

const STANDALONE_TOOL_NOTES = {
  place_image: "Standalone mode only accepts a local PNG or JPEG path inside the document directory or the current working directory; network URLs and data URLs are rejected.",
  new_document: "Standalone mode replaces the open document only with force=true; undo restores the previous document. With no open document, it creates a unique file in the workspace.",
  capture_canvas: "Standalone mode renders with the native document engine, including image assets stored in the .voo file.",
  export_code: "Standalone mode exports simple HTML/React/CSS from layer geometry and text properties; it is not the full editor code generator.",
  voo_status: "Standalone mode reports the offline document engine; there is no editor canvas or bridge connection.",
};

const DOCUMENT_ENV_KEYS = ["VOO_MCP_DOCUMENT", "VOO_DOCUMENT"];
const ENGINE_ENV_KEYS = ["VOO_MCP_ENGINE_BIN", "VOO_ENGINE_BIN", "VOO_GPUI_EDITOR_BIN"];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Keep tools/list honest in standalone mode: advertise only implemented tools
 * and state the offline limitations where the connected description differs.
 */
export function standaloneToolCatalog(tools) {
  if (!Array.isArray(tools)) return [];
  const listed = tools
    .filter((tool) => tool && STANDALONE_TOOLS.has(tool.name))
    .map((tool) => {
      const note = STANDALONE_TOOL_NOTES[tool.name];
      if (!note) return tool;
      const next = { ...tool, description: `${tool.description || ""} ${note}`.trim() };
      if (tool.name === "place_image" && tool.inputSchema?.properties?.url) {
        next.inputSchema = {
          ...tool.inputSchema,
          properties: {
            ...tool.inputSchema.properties,
            url: {
              ...tool.inputSchema.properties.url,
              description: "Local PNG or JPEG file path inside the document directory or current working directory.",
            },
          },
        };
      }
      return next;
    });
  const names = new Set(listed.map((tool) => tool.name));
  for (const tool of STANDALONE_DOCUMENT_TOOLS) {
    if (!names.has(tool.name)) listed.push(tool);
  }
  return listed;
}

export function resolveStandaloneDocumentPath(env = process.env) {
  for (const key of DOCUMENT_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.trim()) return path.resolve(value.trim());
  }
  return null;
}

/**
 * `connected` keeps the historical bridge behaviour. `standalone` owns a
 * document or a workspace directory. Without an explicit mode a document path
 * selects standalone.
 */
export function resolveStandaloneMode(env = process.env) {
  const mode = String(env.VOO_MCP_MODE || "").trim().toLowerCase();
  if (mode === "connected" || mode === "bridge") return "connected";
  if (mode === "standalone" || mode === "offline") return "standalone";
  return resolveStandaloneDocumentPath(env) ? "standalone" : "connected";
}

function executableName() {
  return process.platform === "win32" ? "voo-gpui-editor.exe" : "voo-gpui-editor";
}

function ancestorDirectories(start) {
  const directories = [];
  let current = path.resolve(start);
  for (let depth = 0; depth < 8; depth += 1) {
    directories.push(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return directories;
}

export function resolveEngineBinary(env = process.env, moduleUrl = import.meta.url) {
  for (const key of ENGINE_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.trim()) return path.resolve(value.trim());
  }
  const exe = executableName();
  const moduleDirectory = path.dirname(fileURLToPath(moduleUrl));
  const bases = [...ancestorDirectories(process.cwd()), ...ancestorDirectories(moduleDirectory)];
  const seen = new Set();
  for (const base of bases) {
    for (const profile of ["release", "debug"]) {
      const candidate = path.join(base, "native", "gpui-editor", "target", profile, exe);
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // Keep looking.
      }
    }
  }
  return exe;
}

function runEngine(binary, args, { timeoutMs = 60_000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(binary, args, {
        cwd,
        env: process.env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(error);
      return;
    }
    const stdout = [];
    const stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(new Error(`Document engine timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_ENGINE_OUTPUT_BYTES) {
        try { child.kill(); } catch {}
        finish(new Error("Document engine produced too much output"));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= MAX_ENGINE_OUTPUT_BYTES) stderr.push(chunk);
    });
    child.once("error", (error) => finish(error));
    child.once("close", (code, signal) => {
      const out = Buffer.concat(stdout).toString("utf8");
      const err = Buffer.concat(stderr).toString("utf8").trim();
      if (code === 0) {
        finish(null, { stdout: out, stderr: err });
        return;
      }
      finish(new Error(err || `Document engine exited with ${signal || code}`));
    });
  });
}

function readContainer(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < PREFIX_BYTES || !bytes.subarray(0, 8).equals(MAGIC)) {
    const head = Buffer.isBuffer(bytes)
      ? bytes.subarray(0, 64).toString("utf8").replace(/^\uFEFF/, "").trimStart()
      : "";
    if (head.startsWith("{")) {
      throw new Error("unsupported_legacy_document: legacy JSON .voo files are read-only in the editor and are never overwritten by standalone mode");
    }
    throw new Error("Not a binary .voo document (VOOBIN01 magic missing)");
  }
  const headerLength = bytes.readUInt32LE(8);
  const headerEnd = PREFIX_BYTES + headerLength;
  if (headerEnd > bytes.length) throw new Error("Invalid .voo header length");
  let header;
  try {
    header = JSON.parse(bytes.subarray(PREFIX_BYTES, headerEnd).toString("utf8"));
  } catch (error) {
    throw new Error(`Invalid .voo header JSON: ${error.message}`);
  }
  if (!header || typeof header !== "object" || !header.document || typeof header.document !== "object") {
    throw new Error("Invalid .voo header: document is missing");
  }
  if (Number(header.version) > 2) {
    throw new Error(`unsupported_document_version: .voo version ${header.version} cannot be edited by the native document engine; the file was not changed`);
  }
  return { header, payload: bytes.subarray(headerEnd) };
}

function encodeContainer(header, payload) {
  const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
  const out = Buffer.alloc(PREFIX_BYTES + headerBytes.length + payload.length);
  MAGIC.copy(out, 0);
  out.writeUInt32LE(headerBytes.length, 8);
  headerBytes.copy(out, PREFIX_BYTES);
  payload.copy(out, PREFIX_BYTES + headerBytes.length);
  return out;
}

function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function newId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function finiteNumber(value, label, { min = -Infinity, max = Infinity } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`invalid_arguments: ${label} must be a finite number${min !== -Infinity ? ` >= ${min}` : ""}${max !== Infinity ? ` <= ${max}` : ""}`);
  }
  return value;
}

function requireString(value, label, { allowEmpty = false } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new Error(`invalid_arguments: ${label} must be a non-empty string`);
  }
  return value;
}

function optionalString(value, label) {
  if (value === undefined || value === null) return undefined;
  return requireString(value, label, { allowEmpty: true });
}

function stringArray(value, label, { min = 1 } = {}) {
  if (!Array.isArray(value) || value.length < min || !value.every((item) => typeof item === "string" && item)) {
    throw new Error(`invalid_arguments: ${label} must be an array of at least ${min} layer id(s)`);
  }
  return value;
}

function plainObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`invalid_arguments: ${label} must be an object`);
  }
  return value;
}

function pathInside(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function realDirectory(value) {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function confinedExistingDocument(workspace, requested) {
  const candidate = path.resolve(workspace, requireString(requested, "path"));
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    throw new Error(`document_not_found: ${candidate}`);
  }
  if (!pathInside(workspace, real)) {
    throw new Error(`document_outside_workspace: ${candidate} resolves outside ${workspace}`);
  }
  if (!real.toLowerCase().endsWith(".voo")) {
    throw new Error("invalid_arguments: document path must end with .voo");
  }
  let stat;
  try { stat = fs.statSync(real); } catch { throw new Error(`document_not_found: ${candidate}`); }
  if (!stat.isFile()) throw new Error(`invalid_arguments: not a file: ${candidate}`);
  return real;
}

function confinedNewDocument(workspace, requested) {
  const candidate = path.resolve(workspace, requireString(requested, "path"));
  if (!candidate.toLowerCase().endsWith(".voo")) {
    throw new Error("invalid_arguments: document path must end with .voo");
  }
  const parent = path.dirname(candidate);
  let realParent;
  try {
    realParent = fs.realpathSync(parent);
  } catch {
    throw new Error(`invalid_arguments: parent directory does not exist: ${parent}`);
  }
  if (!pathInside(workspace, realParent)) {
    throw new Error(`document_outside_workspace: ${candidate} resolves outside ${workspace}`);
  }
  const full = path.join(realParent, path.basename(candidate));
  if (!pathInside(workspace, full)) {
    throw new Error(`document_outside_workspace: ${candidate} resolves outside ${workspace}`);
  }
  try {
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error(`document_symlink: refusing to create through a symlink: ${full}`);
    if (stat.isDirectory()) throw new Error(`invalid_arguments: path is a directory: ${full}`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return full;
}

function safeDocumentFileName(value, fallback = "Untitled") {
  let base = typeof value === "string" ? value.trim() : "";
  if (!base) base = fallback;
  if (base.toLowerCase().endsWith(".voo")) base = base.slice(0, -4);
  if (!base || base === "." || base === ".." || /[<>:"/\\|?*\u0000-\u001f]/.test(base) || /[. ]$/.test(base)) {
    throw new Error("invalid_arguments: document name contains unsafe characters");
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(base)) {
    throw new Error("invalid_arguments: document name is reserved on Windows");
  }
  return `${base}.voo`;
}

function sniffPngJpeg(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

function pngJpegDimensions(bytes, mime) {
  if (mime === "image/png" && bytes.length >= 24) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (mime === "image/jpeg") {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
      if (marker === 0xd9 || marker === 0xda) break;
      const length = bytes.readUInt16BE(offset + 2);
      if (length < 2) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

function approvedAssetRoots(documentDirectory) {
  const roots = [];
  for (const candidate of [documentDirectory, process.cwd()]) {
    let resolved;
    try { resolved = fs.realpathSync(candidate); } catch { resolved = path.resolve(candidate); }
    if (!roots.some((root) => root.toLowerCase() === resolved.toLowerCase())) roots.push(resolved);
  }
  return roots;
}

function resolveLocalAssetPath(raw, documentDirectory) {
  const value = requireString(raw, "url").trim();
  if (/^data:/i.test(value)) {
    throw new Error("invalid_arguments: standalone place_image does not accept data URLs; pass a local PNG or JPEG file path");
  }
  let requested = value;
  if (/^file:/i.test(value)) {
    try { requested = fileURLToPath(value); } catch { throw new Error("invalid_arguments: invalid file URL"); }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^(https?|blob):/i.test(value)) {
    throw new Error("invalid_arguments: standalone place_image does not fetch remote images; pass a local PNG or JPEG file path");
  }
  const candidates = path.isAbsolute(requested)
    ? [requested]
    : [path.resolve(requested), path.resolve(documentDirectory, requested)];
  const roots = approvedAssetRoots(documentDirectory);
  for (const candidate of candidates) {
    let real;
    try { real = fs.realpathSync(candidate); } catch { continue; }
    if (!roots.some((root) => pathInside(root, real))) {
      throw new Error(`invalid_arguments: image path is outside the approved workspace: ${candidate}`);
    }
    return real;
  }
  throw new Error(`invalid_arguments: local image not found: ${requested}`);
}

function assertSafeKey(key) {
  if (["__proto__", "constructor", "prototype"].includes(key)) {
    throw new Error(`invalid_arguments: unsafe property ${key}`);
  }
  return key;
}

function validatePatchValue(value, depth = 0) {
  if (depth > 8) throw new Error("invalid_arguments: patch is nested too deeply");
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("invalid_arguments: patch numbers must be finite");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 10_000) throw new Error("invalid_arguments: patch array is too large");
    for (const item of value) validatePatchValue(item, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      assertSafeKey(key);
      validatePatchValue(item, depth + 1);
    }
    return;
  }
  throw new Error("invalid_arguments: patch contains an unsupported value");
}

function nodeLists(document) {
  const lists = [document.nodes];
  for (const page of Array.isArray(document.pages) ? document.pages : []) {
    const scene = page?.sceneDoc || page?.document;
    if (Array.isArray(scene?.nodes) && scene.nodes !== document.nodes) lists.push(scene.nodes);
  }
  return lists.filter(Array.isArray);
}

function allNodes(document) {
  return nodeLists(document).flat();
}

function findNodeEverywhere(document, id) {
  for (const list of nodeLists(document)) {
    const node = list.find((candidate) => candidate?.id === id);
    if (node) return node;
  }
  return null;
}

function isDuplicateOfRoot(list, rootIds) {
  if (list.length !== rootIds.size) return false;
  return list.every((node) => rootIds.has(node?.id));
}

/** Keep the active page's duplicated node array pointing at the root array. */
function syncDuplicatePageLists(document, previousRootIds) {
  for (const page of Array.isArray(document.pages) ? document.pages : []) {
    const scene = page?.sceneDoc || page?.document;
    if (!scene || !Array.isArray(scene.nodes) || scene.nodes === document.nodes) continue;
    if (isDuplicateOfRoot(scene.nodes, previousRootIds)) scene.nodes = document.nodes;
  }
}

function subtreeIds(document, rootId) {
  const nodes = allNodes(document);
  const byParent = new Map();
  const known = new Set();
  for (const node of nodes) {
    if (!node?.id) continue;
    known.add(node.id);
    if (node.parentId) {
      if (!byParent.has(node.parentId)) byParent.set(node.parentId, []);
      byParent.get(node.parentId).push(node.id);
    }
  }
  if (!known.has(rootId)) return new Set();
  const result = new Set([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift();
    for (const child of byParent.get(id) || []) {
      if (!result.has(child)) {
        result.add(child);
        queue.push(child);
      }
    }
  }
  return result;
}

function nodeBounds(nodes, ids) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let found = false;
  for (const node of nodes) {
    if (!ids.has(node?.id)) continue;
    const x = Number(node.x) || 0;
    const y = Number(node.y) || 0;
    const width = Number(node.width) || 0;
    const height = Number(node.height) || 0;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
    found = true;
  }
  if (!found) throw new Error("No matching layers");
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

function cloneSubtree(document, rootId, { offsetX = 0, offsetY = 0 } = {}) {
  const ids = subtreeIds(document, rootId);
  const source = allNodes(document).filter((node) => ids.has(node?.id));
  const idMap = new Map(source.map((node) => [node.id, newId(node.kind || "layer")]));
  return source.map((node) => {
    const clone = JSON.parse(JSON.stringify(node));
    clone.id = idMap.get(node.id);
    if (node.parentId && idMap.has(node.parentId)) clone.parentId = idMap.get(node.parentId);
    else if (node.parentId && !ids.has(node.parentId)) clone.parentId = node.parentId;
    clone.x = (Number(node.x) || 0) + offsetX;
    clone.y = (Number(node.y) || 0) + offsetY;
    if (clone.name) clone.name = `${clone.name} copy`;
    return clone;
  });
}

function summaryOf(node) {
  if (!node) return null;
  return {
    id: node.id,
    kind: node.kind,
    name: node.name || node.kind,
    parentId: node.parentId ?? null,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
  };
}

function applyPatch(node, patch) {
  for (const [rawKey, value] of Object.entries(patch)) {
    const key = assertSafeKey(rawKey);
    validatePatchValue(value);
    node[key] = value;
  }
}

function mapTextPatch(patch) {
  const next = { ...patch };
  if (Object.hasOwn(next, "textContent") && !Object.hasOwn(next, "text")) next.text = next.textContent;
  if (Object.hasOwn(next, "color") && !Object.hasOwn(next, "fill")) next.fill = next.color;
  if (Object.hasOwn(next, "align") && !Object.hasOwn(next, "textAlign")) next.textAlign = next.align;
  return next;
}

function normalizeNode(node, fallbackKind = "rect") {
  if (!node.id) node.id = newId(fallbackKind);
  if (!node.kind) node.kind = fallbackKind;
  if (!Number.isFinite(node.x)) node.x = 0;
  if (!Number.isFinite(node.y)) node.y = 0;
  if (!Number.isFinite(node.width)) node.width = 1;
  if (!Number.isFinite(node.height)) node.height = 1;
  if (node.opacity === undefined) node.opacity = 1;
  if (node.visible === undefined) node.visible = true;
  if (!node.name) node.name = node.kind;
  return node;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function cssColor(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "transparent";
}

function nodeToHtml(node, byParent, depth = 0) {
  const children = (byParent.get(node.id) || []).map((child) => nodeToHtml(child, byParent, depth + 1)).join("");
  const style = [
    "position:absolute",
    `left:${Number(node.x) || 0}px`,
    `top:${Number(node.y) || 0}px`,
    `width:${Math.max(0, Number(node.width) || 0)}px`,
    `height:${Math.max(0, Number(node.height) || 0)}px`,
    `opacity:${node.opacity ?? 1}`,
    node.visible === false ? "display:none" : "",
  ];
  if (node.rotation) style.push(`transform:rotate(${node.rotation}deg)`);
  if (node.kind === "text") {
    style.push(`color:${cssColor(node.fill)}`);
    if (node.fontSize) style.push(`font-size:${node.fontSize}px`);
    if (node.fontFamily) style.push(`font-family:${JSON.stringify(node.fontFamily)}`);
    if (node.fontWeight) style.push(`font-weight:${node.fontWeight}`);
    if (node.italic) style.push("font-style:italic");
    if (node.underline) style.push("text-decoration:underline");
    if (node.lineHeight) style.push(`line-height:${node.lineHeight}`);
    if (node.letterSpacing) style.push(`letter-spacing:${node.letterSpacing}px`);
    if (node.textAlign || node.align) style.push(`text-align:${node.textAlign || node.align}`);
    const text = escapeHtml(node.text ?? node.textContent ?? "").replace(/\n/g, "<br>");
    return `<div data-layer="${escapeHtml(node.id)}" style="${style.join(";")}">${text}${children}</div>`;
  }
  if (node.fill) style.push(`background:${cssColor(node.fill)}`);
  if (node.stroke) style.push(`border:${Number(node.strokeWidth) || 1}px solid ${cssColor(node.stroke)}`);
  if (node.cornerRadius) style.push(`border-radius:${Number(node.cornerRadius)}px`);
  if (node.kind === "ellipse") style.push("border-radius:50%");
  if (node.clipContent) style.push("overflow:hidden");
  return `<div data-layer="${escapeHtml(node.id)}" style="${style.join(";")}">${children}</div>`;
}

export class StandaloneDocumentSession {
  constructor({ documentPath, workspacePath, engineBinary, env = process.env } = {}) {
    let requested = documentPath ? path.resolve(documentPath) : resolveStandaloneDocumentPath(env);
    let workspaceCandidate = workspacePath ? path.resolve(workspacePath) : null;
    if (!requested && !workspaceCandidate) {
      throw new Error("standalone_document_required: set VOO_MCP_DOCUMENT to a .voo file or workspace directory");
    }
    let requestedIsDirectory = false;
    if (requested) {
      try { requestedIsDirectory = fs.statSync(requested).isDirectory(); } catch {}
    }
    if (requestedIsDirectory) {
      workspaceCandidate = requested;
      requested = null;
    }
    this.workspaceDirectory = realDirectory(workspaceCandidate || path.dirname(requested));
    this.engineBinary = engineBinary ? path.resolve(engineBinary) : resolveEngineBinary(env);
    this.selection = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.lastHash = null;
    this.closed = false;
    this.mode = "standalone";
    this.#useDocument(null);
    if (requested) {
      let initial = null;
      try { initial = fs.realpathSync(requested); } catch {}
      if (initial) {
        if (!pathInside(this.workspaceDirectory, initial)) {
          throw new Error(`document_outside_workspace: ${requested} resolves outside ${this.workspaceDirectory}`);
        }
        this.#useDocument(initial);
      } else {
        const parent = realDirectory(path.dirname(requested));
        if (!pathInside(this.workspaceDirectory, parent)) {
          throw new Error(`document_outside_workspace: ${requested} resolves outside ${this.workspaceDirectory}`);
        }
        this.#useDocument(path.join(parent, path.basename(requested)));
      }
    }
  }

  #useDocument(filePath) {
    this.documentPath = filePath ? path.resolve(filePath) : null;
    this.documentDirectory = this.documentPath ? path.dirname(this.documentPath) : this.workspaceDirectory;
    this.documentName = this.documentPath ? path.basename(this.documentPath) : null;
    this.lockPath = this.documentPath
      ? path.join(this.documentDirectory, `.${this.documentName}.mcp.lock`)
      : path.join(this.workspaceDirectory, ".voo-mcp.lock");
    this.selection.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.lastHash = null;
  }

  async close() {
    this.closed = true;
    this.selection.clear();
    this.undoStack = [];
    this.redoStack = [];
  }

  async ready() {
    return undefined;
  }

  #assertOpen() {
    if (this.closed) throw new Error("MCP server closed");
  }

  #readBytes() {
    if (!this.documentPath) return null;
    try {
      return fs.readFileSync(this.documentPath);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  #requireContainer() {
    if (!this.documentPath) throw new Error("document_not_selected: call list_documents, open_document or create_document first");
    const bytes = this.#readBytes();
    if (!bytes) throw new Error(`document_not_found: ${this.documentPath}`);
    const container = readContainer(bytes);
    this.lastHash = sha256(bytes);
    return { bytes, ...container };
  }

  async #engine(args, options) {
    return runEngine(this.engineBinary, args, options);
  }

  async #inspectRaw() {
    if (!this.documentPath) throw new Error("document_not_selected: call list_documents, open_document or create_document first");
    const { stdout } = await this.#engine(["--inspect", this.documentPath]);
    try {
      return JSON.parse(stdout);
    } catch (error) {
      throw new Error(`Document engine returned invalid inspection JSON: ${error.message}`);
    }
  }

  async #validatePath(filePath) {
    await this.#engine(["--validate", filePath]);
  }

  async #writeAtomicValidated(bytes, { exclusive = false } = {}) {
    if (!this.documentPath) throw new Error("document_not_selected: no document path is open");
    const directory = this.documentDirectory;
    const temporary = path.join(directory, `.${this.documentName}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`);
    let handle = null;
    try {
      handle = fs.openSync(temporary, "wx", 0o600);
      fs.writeFileSync(handle, bytes);
      fs.fsyncSync(handle);
      fs.closeSync(handle);
      handle = null;
      await this.#validatePath(temporary);
      if (exclusive) {
        try {
          fs.linkSync(temporary, this.documentPath);
        } catch (error) {
          if (error.code === "EEXIST") {
            throw new Error(`document_exists: ${this.documentPath} already exists; no file was overwritten`);
          }
          throw error;
        }
        fs.unlinkSync(temporary);
      } else {
        fs.renameSync(temporary, this.documentPath);
      }
      this.lastHash = sha256(bytes);
      try {
        const dirHandle = fs.openSync(directory, "r");
        try { fs.fsyncSync(dirHandle); } finally { fs.closeSync(dirHandle); }
      } catch {
        // Directory fsync is not available on every platform.
      }
    } catch (error) {
      if (handle !== null) {
        try { fs.closeSync(handle); } catch {}
      }
      try { fs.unlinkSync(temporary); } catch {}
      throw error;
    }
  }

  async #acquireLock() {
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (true) {
      try {
        const handle = fs.openSync(this.lockPath, "wx", 0o600);
        fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
        fs.fsyncSync(handle);
        fs.closeSync(handle);
        return () => { try { fs.unlinkSync(this.lockPath); } catch {} };
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        let stale = false;
        try {
          const stat = fs.statSync(this.lockPath);
          if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) stale = true;
          else {
            const owner = JSON.parse(fs.readFileSync(this.lockPath, "utf8"));
            if (Number.isInteger(owner?.pid) && owner.pid > 0) {
              try { process.kill(owner.pid, 0); } catch { stale = true; }
            }
          }
        } catch {
          stale = true;
        }
        if (stale) {
          try { fs.unlinkSync(this.lockPath); } catch {}
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error(`document_locked: another session is editing ${this.documentPath}`);
        }
        await sleep(50);
      }
    }
  }

  async #mutate(mutator, { allowCreate = false, force = false, exclusive = false } = {}) {
    this.#assertOpen();
    if (!this.documentPath) throw new Error("document_not_selected: call list_documents, open_document or create_document first");
    const release = await this.#acquireLock();
    try {
      const current = this.#readBytes();
      if (!current && !allowCreate) throw new Error(`document_not_found: ${this.documentPath}`);
      const currentHash = current ? sha256(current) : null;
      if (current && this.lastHash && currentHash !== this.lastHash) {
        // Another process changed the file. Reload it instead of overwriting
        // the change; the local history no longer describes this document.
        this.undoStack = [];
        this.redoStack = [];
      }
      const container = current ? readContainer(current) : null;
      if (!container && !allowCreate) throw new Error(`document_not_found: ${this.documentPath}`);
      if (container && !force && allowCreate) {
        throw new Error(`document_exists: ${this.documentPath} already exists; pass force=true to replace it`);
      }
      const document = container?.header.document;
      const previousRootIds = new Set((document?.nodes || []).map((node) => node?.id).filter(Boolean));
      const value = await mutator(document, container);
      if (document) syncDuplicatePageLists(document, previousRootIds);
      const header = value.header ?? (container ? container.header : null);
      const payload = value.payload ?? (container ? container.payload : Buffer.alloc(0));
      if (!header) throw new Error("invalid_document: no header was produced");
      const next = encodeContainer(header, payload);
      await this.#writeAtomicValidated(next, { exclusive });
      this.undoStack.push(current);
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
      this.redoStack = [];
      return value.result ?? value;
    } finally {
      release();
    }
  }

  async #readDocument() {
    const { header } = this.#requireContainer();
    return header.document;
  }

  async status() {
    if (!this.documentPath) {
      return {
        connected: false,
        canvasConnected: false,
        standalone: true,
        mode: "standalone",
        documentPath: null,
        workspaceDirectory: this.workspaceDirectory,
        documentCount: this.listDocuments().count,
        engine: this.engineBinary,
        exists: false,
        valid: false,
        error: "document_not_selected",
        selection: [],
        canUndo: false,
        canRedo: false,
        supportedTools: [...STANDALONE_TOOL_NAMES],
        limitations: [...STANDALONE_LIMITATIONS],
      };
    }
    let info;
    try {
      info = await this.#inspectRaw();
    } catch (error) {
      if (!this.#readBytes()) {
        return {
          connected: false,
          canvasConnected: false,
          standalone: true,
          mode: "standalone",
          documentPath: this.documentPath,
          workspaceDirectory: this.workspaceDirectory,
          engine: this.engineBinary,
          exists: false,
          valid: false,
          error: "document_not_found",
          selection: [...this.selection],
          canUndo: this.undoStack.length > 0,
          canRedo: this.redoStack.length > 0,
          supportedTools: [...STANDALONE_TOOL_NAMES],
          limitations: [...STANDALONE_LIMITATIONS],
        };
      }
      throw error;
    }
    return {
      ...info,
      exists: true,
      connected: false,
      canvasConnected: false,
      standalone: true,
      mode: "standalone",
      documentPath: this.documentPath,
      workspaceDirectory: this.workspaceDirectory,
      engine: this.engineBinary,
      selection: [...this.selection],
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      supportedTools: [...STANDALONE_TOOL_NAMES],
      limitations: [...STANDALONE_LIMITATIONS],
    };
  }

  async inspectLayerTree(args = {}) {
    const info = await this.#inspectRaw();
    const selection = [...this.selection];
    if (!args.layerId) return { ...info, selection, depth: args.depth ?? 4 };
    const document = await this.#readDocument();
    const ids = subtreeIds(document, requireString(args.layerId, "layerId"));
    if (!ids.size) throw new Error(`Layer not found: ${args.layerId}`);
    return { ...info, selection, layers: info.layers.filter((layer) => ids.has(layer.id)) };
  }

  async describeSelection() {
    const info = await this.#inspectRaw();
    const selection = [...this.selection];
    if (!selection.length) return { selection, layers: [] };
    const ids = new Set(selection);
    return { selection, layers: info.layers.filter((layer) => ids.has(layer.id)) };
  }

  async findLayers(args = {}) {
    const info = await this.#inspectRaw();
    const name = typeof args.name === "string" ? args.name.toLowerCase() : null;
    const kind = typeof args.kind === "string" ? args.kind : null;
    return {
      layers: info.layers.filter((layer) =>
        (!name || String(layer.name || "").toLowerCase().includes(name)) &&
        (!kind || layer.kind === kind)),
    };
  }

  async selectLayers(args = {}) {
    const ids = stringArray(args.layerIds, "layerIds");
    const document = await this.#readDocument();
    const known = new Set(allNodes(document).map((node) => node?.id).filter(Boolean));
    for (const id of ids) if (!known.has(id)) throw new Error(`Layer not found: ${id}`);
    this.selection = new Set(ids);
    return { selected: [...this.selection] };
  }

  #readLocalImage(raw) {
    const filePath = resolveLocalAssetPath(raw, this.documentDirectory);
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new Error(`invalid_arguments: image path is not a file: ${filePath}`);
    if (stat.size > MAX_ASSET_BYTES) throw new Error(`invalid_arguments: image is larger than ${MAX_ASSET_BYTES} bytes`);
    const bytes = fs.readFileSync(filePath);
    const mime = sniffPngJpeg(bytes);
    if (!mime) throw new Error("invalid_arguments: only PNG and JPEG images are supported");
    return { bytes, mime, dimensions: pngJpegDimensions(bytes, mime), filePath };
  }

  async placeImage(args = {}) {
    const image = this.#readLocalImage(args.url);
    const parentId = args.parentId === null ? null : optionalString(args.parentId, "parentId");
    const name = optionalString(args.name, "name") || path.basename(image.filePath);
    const naturalWidth = image.dimensions?.width || 512;
    const naturalHeight = image.dimensions?.height || 512;
    const width = args.width === undefined ? naturalWidth : finiteNumber(args.width, "width", { min: 1 });
    const height = args.height === undefined ? naturalHeight : finiteNumber(args.height, "height", { min: 1 });
    const x = args.x === undefined ? 0 : finiteNumber(args.x, "x");
    const y = args.y === undefined ? 0 : finiteNumber(args.y, "y");
    const assetId = newId("img");
    return this.#mutate((document, container) => {
      if (!container) throw new Error("document_not_found: place_image needs an open document");
      if (parentId && !findNodeEverywhere(document, parentId)) throw new Error(`Parent not found: ${parentId}`);
      const header = container.header;
      const assetIndex = header.assetIndex && typeof header.assetIndex === "object" ? header.assetIndex : {};
      const payload = container.payload;
      assetIndex[assetId] = { offset: payload.length, length: image.bytes.length, mime: image.mime };
      header.assetIndex = assetIndex;
      const node = normalizeNode({
        id: newId("image"),
        kind: "image",
        x, y, width, height,
        name,
        imageId: assetId,
        src: null,
        maskId: null,
        locked: false,
        opacity: 1,
        visible: true,
        parentId: parentId ?? null,
      }, "image");
      document.nodes.push(node);
      return {
        payload: Buffer.concat([payload, image.bytes]),
        result: { ok: true, layerId: node.id, layer: summaryOf(node), assetId, mime: image.mime, width, height },
      };
    });
  }

  listDocuments() {
    const documents = [];
    let entries = [];
    try { entries = fs.readdirSync(this.workspaceDirectory, { withFileTypes: true }); } catch {}
    for (const entry of entries) {
      if (!entry.name.toLowerCase().endsWith(".voo")) continue;
      const full = path.join(this.workspaceDirectory, entry.name);
      let real;
      try { real = fs.realpathSync(full); } catch { continue; }
      if (!pathInside(this.workspaceDirectory, real)) continue;
      let stat;
      try { stat = fs.statSync(real); } catch { continue; }
      if (!stat.isFile()) continue;
      let symlink = false;
      try { symlink = fs.lstatSync(full).isSymbolicLink(); } catch {}
      documents.push({
        name: entry.name,
        path: path.relative(this.workspaceDirectory, full),
        absolutePath: full,
        size: stat.size,
        modifiedAt: stat.mtimeMs,
        symlink,
        open: this.documentPath === real,
      });
    }
    documents.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, workspaceDirectory: this.workspaceDirectory, documentPath: this.documentPath, count: documents.length, documents };
  }

  async openDocument(args = {}) {
    const target = confinedExistingDocument(this.workspaceDirectory, args.path ?? args.documentPath ?? args.file);
    const bytes = fs.readFileSync(target);
    readContainer(bytes);
    this.#useDocument(target);
    this.lastHash = sha256(bytes);
    return { ok: true, documentPath: target, name: path.basename(target), workspaceDirectory: this.workspaceDirectory };
  }

  async #createDocumentAt(target, { name, width, height }) {
    const previous = {
      path: this.documentPath,
      selection: new Set(this.selection),
      undo: [...this.undoStack],
      redo: [...this.redoStack],
      lastHash: this.lastHash,
    };
    this.#useDocument(target);
    try {
      const canvasId = newId("page");
      const header = {
        format: "voo-editor",
        version: 2,
        kind: "design",
        document: {
          version: 2,
          canvasId,
          name,
          width,
          height,
          backgroundColor: "#ffffff",
          isCanvasRoot: true,
          nodes: [],
        },
        assetIndex: {},
      };
      const result = await this.#mutate(() => ({
        header,
        payload: Buffer.alloc(0),
        result: { ok: true, documentPath: target, width, height, name },
      }), { allowCreate: true, force: false, exclusive: true });
      this.selection.clear();
      return result;
    } catch (error) {
      this.#useDocument(previous.path);
      this.selection = previous.selection;
      this.undoStack = previous.undo;
      this.redoStack = previous.redo;
      this.lastHash = previous.lastHash;
      throw error;
    }
  }

  async createDocument(args = {}) {
    const width = finiteNumber(args.width ?? 1440, "width", { min: 1, max: 100_000 });
    const height = finiteNumber(args.height ?? 900, "height", { min: 1, max: 100_000 });
    const name = optionalString(args.name, "name") || "Untitled";
    if (args.path) {
      const target = confinedNewDocument(this.workspaceDirectory, requireString(args.path, "path"));
      return this.#createDocumentAt(target, { name, width, height });
    }
    const base = safeDocumentFileName(name).replace(/\.voo$/i, "");
    for (let index = 0; index < 1000; index += 1) {
      const candidate = `${base}${index ? `-${index + 1}` : ""}.voo`;
      try {
        return await this.#createDocumentAt(confinedNewDocument(this.workspaceDirectory, candidate), { name, width, height });
      } catch (error) {
        if (String(error.message).startsWith("document_exists:") && index < 999) continue;
        throw error;
      }
    }
    throw new Error("document_exists: no unique document name is available");
  }

  async newDocument(args = {}) {
    const width = finiteNumber(args.width ?? 1440, "width", { min: 1, max: 100_000 });
    const height = finiteNumber(args.height ?? 900, "height", { min: 1, max: 100_000 });
    const name = optionalString(args.name, "name") || "Untitled";
    const force = args.force === true;
    if (!this.documentPath) {
      const requested = args.path ? requireString(args.path, "path") : safeDocumentFileName(name);
      if (args.path) return this.#createDocumentAt(confinedNewDocument(this.workspaceDirectory, requested), { name, width, height });
      const base = requested.replace(/\.voo$/i, "");
      for (let index = 0; index < 1000; index += 1) {
        const candidate = `${base}${index ? `-${index + 1}` : ""}.voo`;
        try {
          return await this.#createDocumentAt(confinedNewDocument(this.workspaceDirectory, candidate), { name, width, height });
        } catch (error) {
          if (String(error.message).startsWith("document_exists:") && index < 999) continue;
          throw error;
        }
      }
      throw new Error("document_exists: no unique document name is available");
    }
    const canvasId = newId("page");
    const header = {
      format: "voo-editor",
      version: 2,
      kind: "design",
      document: {
        version: 2,
        canvasId,
        name,
        width,
        height,
        backgroundColor: "#ffffff",
        isCanvasRoot: true,
        nodes: [],
      },
      assetIndex: {},
    };
    const result = await this.#mutate((document, container) => {
      if (container) container.header = header;
      return { header, payload: Buffer.alloc(0), result: { ok: true, documentPath: this.documentPath, width, height, name } };
    }, { allowCreate: true, force, exclusive: !force });
    this.selection.clear();
    return result;
  }

  async resizeDocument(args = {}) {
    const width = finiteNumber(args.width, "width", { min: 1, max: 100_000 });
    const height = finiteNumber(args.height, "height", { min: 1, max: 100_000 });
    return this.#mutate((document) => {
      document.width = width;
      document.height = height;
      return { ok: true, width, height };
    });
  }

  async createShape(args = {}) {
    const kind = args.kind;
    if (!["rect", "ellipse", "text"].includes(kind)) {
      throw new Error("invalid_arguments: kind must be rect, ellipse or text");
    }
    const x = finiteNumber(args.x, "x");
    const y = finiteNumber(args.y, "y");
    const width = finiteNumber(args.width, "width", { min: 1 });
    const height = finiteNumber(args.height, "height", { min: 1 });
    const name = optionalString(args.name, "name");
    const fill = optionalString(args.fill, "fill");
    return this.#mutate((document) => {
      const node = normalizeNode({
        id: newId(kind),
        kind,
        x, y, width, height,
        name: name || `${kind} ${allNodes(document).length + 1}`,
        fill: fill || (kind === "text" ? "#191919" : "#d9d9d9"),
        opacity: 1,
        visible: true,
        ...(kind === "text" ? {
          text: typeof args.text === "string" ? args.text : "Text",
          fontSize: 24,
          fontFamily: "Inter",
          fontWeight: "normal",
          align: "left",
          lineHeight: 1.25,
        } : {}),
      }, kind);
      document.nodes.push(node);
      return { ok: true, layerId: node.id, layer: summaryOf(node) };
    });
  }

  async createFrame(args = {}) {
    const x = finiteNumber(args.x, "x");
    const y = finiteNumber(args.y, "y");
    const width = finiteNumber(args.width, "width", { min: 1 });
    const height = finiteNumber(args.height, "height", { min: 1 });
    const name = optionalString(args.name, "name");
    const fill = optionalString(args.fill, "fill");
    const parentId = args.parentId === null ? null : optionalString(args.parentId, "parentId");
    const layout = args.layout;
    if (layout !== undefined && !["none", "horizontal", "vertical"].includes(layout)) {
      throw new Error("invalid_arguments: layout must be none, horizontal or vertical");
    }
    return this.#mutate((document) => {
      if (parentId && !findNodeEverywhere(document, parentId)) throw new Error(`Parent not found: ${parentId}`);
      const node = normalizeNode({
        id: newId("frame"),
        kind: "group",
        x, y, width, height,
        name: name || `Frame ${allNodes(document).length + 1}`,
        fill: fill || "#ffffff",
        opacity: 1,
        visible: true,
        parentId: parentId ?? null,
        frame: true,
        isFrame: true,
        containerType: "frame",
        clipContent: true,
        ...(layout && layout !== "none" ? {
          autoLayout: {
            direction: layout,
            gap: finiteNumber(args.gap ?? 0, "gap", { min: 0 }),
            padding: typeof args.padding === "number"
              ? { top: args.padding, right: args.padding, bottom: args.padding, left: args.padding }
              : { top: 0, right: 0, bottom: 0, left: 0 },
          },
        } : {}),
      }, "group");
      document.nodes.push(node);
      return { ok: true, layerId: node.id, layer: summaryOf(node) };
    });
  }

  async duplicateLayer(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    return this.#mutate((document) => {
      const sourceIndex = document.nodes.findIndex((node) => node?.id === layerId);
      if (sourceIndex < 0) throw new Error(`Layer not found: ${layerId}`);
      const clones = cloneSubtree(document, layerId, { offsetX: 10, offsetY: 10 });
      document.nodes.splice(sourceIndex + 1, 0, ...clones);
      return { ok: true, layerIds: clones.map((clone) => clone.id), rootId: clones[0]?.id };
    });
  }

  async forkFrame(args = {}) {
    const frameId = requireString(args.frameId, "frameId");
    const direction = args.direction === "bottom" ? "bottom" : "right";
    const padding = finiteNumber(args.padding ?? 80, "padding", { min: 0 });
    const name = optionalString(args.name, "name");
    return this.#mutate((document) => {
      const source = findNodeEverywhere(document, frameId);
      if (!source) throw new Error(`Frame not found: ${frameId}`);
      const offsetX = direction === "right" ? (Number(source.width) || 0) + padding : 0;
      const offsetY = direction === "bottom" ? (Number(source.height) || 0) + padding : 0;
      const clones = cloneSubtree(document, frameId, { offsetX, offsetY });
      if (clones[0] && name) clones[0].name = name;
      document.nodes.push(...clones);
      return { ok: true, layerIds: clones.map((clone) => clone.id), rootId: clones[0]?.id };
    });
  }

  async groupLayers(args = {}) {
    const layerIds = stringArray(args.layerIds, "layerIds");
    const name = optionalString(args.name, "name");
    const section = args.section === true;
    return this.#mutate((document) => {
      const ids = new Set(layerIds);
      for (const id of layerIds) if (!findNodeEverywhere(document, id)) throw new Error(`Layer not found: ${id}`);
      const nodes = allNodes(document).filter((node) => ids.has(node?.id));
      const bounds = nodeBounds(nodes, ids);
      const parents = new Set(nodes.map((node) => node.parentId ?? null));
      const parentId = parents.size === 1 ? [...parents][0] : null;
      const group = normalizeNode({
        id: newId(section ? "section" : "group"),
        kind: "group",
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        name: name || (section ? "Section" : "Group"),
        parentId,
        opacity: 1,
        visible: true,
        ...(section ? { section: true, isFrame: true, containerType: "section" } : {}),
      }, "group");
      const insertAt = Math.min(...layerIds.map((id) => document.nodes.findIndex((node) => node?.id === id)).filter((index) => index >= 0));
      for (const node of nodes) node.parentId = group.id;
      document.nodes.splice(Number.isFinite(insertAt) ? insertAt : document.nodes.length, 0, group);
      return { ok: true, layerId: group.id, layer: summaryOf(group) };
    });
  }

  async ungroupLayers(args = {}) {
    const groupId = requireString(args.groupId, "groupId");
    return this.#mutate((document) => {
      const group = findNodeEverywhere(document, groupId);
      if (!group) throw new Error(`Group not found: ${groupId}`);
      if (group.kind !== "group") throw new Error(`${groupId} is not a group or frame`);
      const children = allNodes(document).filter((node) => node.parentId === groupId);
      for (const child of children) child.parentId = group.parentId ?? null;
      for (const list of nodeLists(document)) {
        const index = list.findIndex((node) => node?.id === groupId);
        if (index >= 0) list.splice(index, 1);
      }
      return { ok: true, ungrouped: children.map((child) => child.id) };
    });
  }

  async deleteLayers(args = {}) {
    const layerIds = stringArray(args.layerIds, "layerIds");
    return this.#mutate((document) => {
      const remove = new Set();
      for (const id of layerIds) {
        const node = findNodeEverywhere(document, id);
        if (!node) throw new Error(`Layer not found: ${id}`);
        if (node.isCanvasRoot) throw new Error(`Cannot delete the canvas root: ${id}`);
        for (const child of subtreeIds(document, id)) remove.add(child);
      }
      document.nodes.splice(0, document.nodes.length, ...document.nodes.filter((node) => !remove.has(node?.id)));
      for (const list of nodeLists(document)) {
        if (list === document.nodes) continue;
        for (let index = list.length - 1; index >= 0; index -= 1) if (remove.has(list[index]?.id)) list.splice(index, 1);
      }
      for (const id of remove) this.selection.delete(id);
      return { ok: true, deleted: [...remove] };
    });
  }

  async renameLayer(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const name = requireString(args.name, "name", { allowEmpty: true });
    return this.#mutate((document) => {
      let found = false;
      for (const list of nodeLists(document)) {
        const node = list.find((candidate) => candidate?.id === layerId);
        if (node) { node.name = name; found = true; }
      }
      if (!found) throw new Error(`Layer not found: ${layerId}`);
      return { ok: true, layerId, name };
    });
  }

  async reorderLayer(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const position = args.position;
    return this.#mutate((document) => {
      const index = document.nodes.findIndex((node) => node?.id === layerId);
      if (index < 0) throw new Error(`Layer not found: ${layerId}`);
      const [node] = document.nodes.splice(index, 1);
      if (position === "front") document.nodes.push(node);
      else if (position === "back") document.nodes.unshift(node);
      else if (typeof position === "number" && Number.isFinite(position)) {
        document.nodes.splice(Math.max(0, Math.min(document.nodes.length, Math.trunc(position))), 0, node);
      } else throw new Error("invalid_arguments: position must be front, back or a number");
      return { ok: true, layerId, index: document.nodes.indexOf(node) };
    });
  }

  async mutateLayerLayout(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const patch = plainObject(args.patch, "patch");
    return this.#mutateLayerPatch("layout", layerId, patch);
  }

  async mutateLayerStyle(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const patch = plainObject(args.patch, "patch");
    return this.#mutateLayerPatch("style", layerId, patch);
  }

  async mutateLayerText(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const patch = mapTextPatch(plainObject(args.patch, "patch"));
    return this.#mutateLayerPatch("text", layerId, patch);
  }

  async mutateAutoLayout(args = {}) {
    const layerId = requireString(args.layerId, "layerId");
    const config = plainObject(args.config, "config");
    if (typeof config.enabled !== "boolean") throw new Error("invalid_arguments: config.enabled must be boolean");
    return this.#mutateLayerPatch("autoLayout", layerId, config);
  }

  async #mutateLayerPatch(type, layerId, patch) {
    return this.#mutate((document) => {
      let found = false;
      const root = document.nodes.find((candidate) => candidate?.id === layerId);
      const before = root ? { x: Number(root.x) || 0, y: Number(root.y) || 0 } : null;
      for (const list of nodeLists(document)) {
        const node = list.find((candidate) => candidate?.id === layerId);
        if (!node) continue;
        found = true;
        this.#applyLayerPatch(node, type, patch);
      }
      if (!found) throw new Error(`Layer not found: ${layerId}`);
      if (type === "layout" && root && before) {
        this.#shiftDescendants(document, layerId, (Number(root.x) || 0) - before.x, (Number(root.y) || 0) - before.y);
      }
      return { ok: true, layerId, type, patch };
    });
  }

  /** Moving a frame or group moves its descendants with it. */
  #shiftDescendants(document, rootId, dx, dy) {
    if (!dx && !dy) return;
    const byId = new Map();
    const children = new Map();
    for (const node of document.nodes) {
      if (!node?.id) continue;
      byId.set(node.id, node);
      if (node.parentId) {
        if (!children.has(node.parentId)) children.set(node.parentId, []);
        children.get(node.parentId).push(node.id);
      }
    }
    const seen = new Set([rootId]);
    const queue = [rootId];
    while (queue.length) {
      const id = queue.shift();
      for (const childId of children.get(id) || []) {
        if (seen.has(childId)) continue;
        seen.add(childId);
        const child = byId.get(childId);
        if (child) {
          child.x = (Number(child.x) || 0) + dx;
          child.y = (Number(child.y) || 0) + dy;
        }
        queue.push(childId);
      }
    }
  }

  #applyLayerPatch(node, type, patch) {
    if (type === "autoLayout") {
      const current = node.autoLayout && typeof node.autoLayout === "object" ? node.autoLayout : {};
      const next = { ...current, ...patch };
      if (patch.enabled === false) delete node.autoLayout;
      else node.autoLayout = next;
      return;
    }
    if (type === "layout") {
      for (const [key, value] of Object.entries(patch)) {
        assertSafeKey(key);
        if (["x", "y", "width", "height", "rotation"].includes(key)) node[key] = finiteNumber(value, key);
        else if (["layoutWidth", "layoutHeight"].includes(key)) {
          if (!["fixed", "hug", "fill"].includes(value)) throw new Error(`invalid_arguments: ${key} must be fixed, hug or fill`);
          node[key] = value;
        } else if (key === "layoutPosition") {
          if (!["flow", "absolute"].includes(value)) throw new Error("invalid_arguments: layoutPosition must be flow or absolute");
          node[key] = value;
        } else {
          validatePatchValue(value);
          node[key] = value;
        }
      }
      return;
    }
    applyPatch(node, type === "text" ? mapTextPatch(patch) : patch);
  }

  async batchMutateLayers(args = {}) {
    if (!Array.isArray(args.mutations) || !args.mutations.length) {
      throw new Error("invalid_arguments: mutations must be a non-empty array");
    }
    return this.#mutate((document) => {
      const applied = [];
      for (const mutation of args.mutations) {
        plainObject(mutation, "mutation");
        const type = mutation.type;
        if (!["layout", "style", "text", "autoLayout"].includes(type)) {
          throw new Error(`invalid_arguments: unknown mutation type ${type}`);
        }
        const layerId = requireString(mutation.layerId, "mutation.layerId");
        const patch = plainObject(mutation.patch, "mutation.patch");
        const node = findNodeEverywhere(document, layerId);
        if (!node) throw new Error(`Layer not found: ${layerId}`);
        const before = { x: Number(node.x) || 0, y: Number(node.y) || 0 };
        this.#applyLayerPatch(node, type, type === "text" ? mapTextPatch(patch) : patch);
        if (type === "layout") {
          this.#shiftDescendants(document, layerId, (Number(node.x) || 0) - before.x, (Number(node.y) || 0) - before.y);
        }
        applied.push({ type, layerId });
      }
      return { ok: true, applied };
    });
  }

  async setConstraints(args = {}) {
    const layerIds = args.layerIds ? stringArray(args.layerIds, "layerIds") : [...this.selection];
    if (!layerIds.length) throw new Error("invalid_arguments: layerIds or a selection is required");
    const clear = args.clear === true;
    return this.#mutate((document) => {
      for (const id of layerIds) {
        const node = findNodeEverywhere(document, id);
        if (!node) throw new Error(`Layer not found: ${id}`);
        if (clear) delete node.constraints;
        else {
          node.constraints = {
            ...(node.constraints && typeof node.constraints === "object" ? node.constraints : {}),
            ...(args.horizontal ? { horizontal: args.horizontal } : {}),
            ...(args.vertical ? { vertical: args.vertical } : {}),
          };
        }
      }
      return { ok: true, layerIds };
    });
  }

  async alignLayers(args = {}) {
    const layerIds = stringArray(args.layerIds, "layerIds");
    const align = args.align;
    if (!["left", "center", "right", "top", "middle", "bottom"].includes(align)) {
      throw new Error("invalid_arguments: unknown align value");
    }
    const relativeTo = args.relativeTo || "selection";
    return this.#mutate((document) => {
      const nodes = layerIds.map((id) => {
        const node = findNodeEverywhere(document, id);
        if (!node) throw new Error(`Layer not found: ${id}`);
        return node;
      });
      let reference;
      if (relativeTo === "first") {
        const node = nodes[0];
        reference = { x: node.x, y: node.y, width: node.width, height: node.height };
      } else if (relativeTo === "parent") {
        const parentId = nodes[0].parentId;
        const parent = parentId ? findNodeEverywhere(document, parentId) : null;
        reference = parent
          ? { x: parent.x, y: parent.y, width: parent.width, height: parent.height }
          : { x: 0, y: 0, width: document.width, height: document.height };
      } else {
        reference = nodeBounds(nodes, new Set(layerIds));
      }
      for (const node of nodes) {
        if (align === "left") node.x = reference.x;
        if (align === "center") node.x = reference.x + (reference.width - node.width) / 2;
        if (align === "right") node.x = reference.x + reference.width - node.width;
        if (align === "top") node.y = reference.y;
        if (align === "middle") node.y = reference.y + (reference.height - node.height) / 2;
        if (align === "bottom") node.y = reference.y + reference.height - node.height;
      }
      return { ok: true, layerIds, align };
    });
  }

  async distributeLayers(args = {}) {
    const layerIds = stringArray(args.layerIds, "layerIds", { min: 3 });
    const axis = args.axis === "vertical" ? "vertical" : "horizontal";
    const spacing = args.spacing === undefined ? null : finiteNumber(args.spacing, "spacing", { min: 0 });
    return this.#mutate((document) => {
      const nodes = layerIds.map((id) => {
        const node = findNodeEverywhere(document, id);
        if (!node) throw new Error(`Layer not found: ${id}`);
        return node;
      }).sort((a, b) => axis === "horizontal" ? a.x - b.x : a.y - b.y);
      if (spacing === null) {
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const total = axis === "horizontal"
          ? (last.x + last.width) - first.x
          : (last.y + last.height) - first.y;
        const used = nodes.reduce((sum, node) => sum + (axis === "horizontal" ? node.width : node.height), 0);
        const gap = (total - used) / (nodes.length - 1);
        let cursor = axis === "horizontal" ? first.x : first.y;
        for (const node of nodes) {
          if (axis === "horizontal") { node.x = cursor; cursor += node.width + gap; }
          else { node.y = cursor; cursor += node.height + gap; }
        }
      } else {
        let cursor = axis === "horizontal" ? nodes[0].x : nodes[0].y;
        for (const node of nodes) {
          if (axis === "horizontal") { node.x = cursor; cursor += node.width + spacing; }
          else { node.y = cursor; cursor += node.height + spacing; }
        }
      }
      return { ok: true, layerIds, axis, spacing };
    });
  }

  async findEmptySpace(args = {}) {
    const width = finiteNumber(args.width ?? 1440, "width", { min: 1 });
    const height = finiteNumber(args.height ?? 900, "height", { min: 1 });
    const padding = finiteNumber(args.padding ?? 80, "padding", { min: 0 });
    const direction = args.direction || "auto";
    const document = await this.#readDocument();
    let anchor = args.nodeId ? findNodeEverywhere(document, args.nodeId) : null;
    if (args.nodeId && !anchor) throw new Error(`Layer not found: ${args.nodeId}`);
    const frames = document.nodes.filter((node) => node?.isFrame || node?.kind === "group");
    if (anchor) {
      const x = direction === "bottom" ? anchor.x : anchor.x + anchor.width + padding;
      const y = direction === "bottom" ? anchor.y + anchor.height + padding : anchor.y;
      return { x, y, width, height };
    }
    const right = frames.reduce((max, node) => Math.max(max, (Number(node.x) || 0) + (Number(node.width) || 0)), 0);
    const bottom = frames.reduce((max, node) => Math.max(max, (Number(node.y) || 0) + (Number(node.height) || 0)), 0);
    if (direction === "right") return { x: right + padding, y: 0, width, height };
    if (direction === "bottom") return { x: 0, y: bottom + padding, width, height };
    return right + padding + width <= document.width
      ? { x: right + padding, y: 0, width, height }
      : { x: 0, y: bottom + padding, width, height };
  }

  async undo(args = {}) {
    const steps = args.steps === undefined ? 1 : Math.trunc(finiteNumber(args.steps, "steps", { min: 1, max: HISTORY_LIMIT }));
    this.#assertOpen();
    const release = await this.#acquireLock();
    try {
      const current = this.#readBytes();
      if (!current) throw new Error(`document_not_found: ${this.documentPath}`);
      if (this.lastHash && sha256(current) !== this.lastHash) {
        throw new Error("document_changed_externally: reopen the session before undoing");
      }
      let snapshot = current;
      for (let index = 0; index < steps; index += 1) {
        if (!this.undoStack.length) throw new Error("nothing to undo");
        const previous = this.undoStack.pop();
        this.redoStack.push(snapshot);
        snapshot = previous;
      }
      if (snapshot === null) {
        try { fs.unlinkSync(this.documentPath); } catch {}
        this.lastHash = null;
      } else {
        await this.#writeAtomicValidated(snapshot);
      }
      return { ok: true, undo: true, steps, canUndo: this.undoStack.length > 0, canRedo: true };
    } finally {
      release();
    }
  }

  async redo(args = {}) {
    const steps = args.steps === undefined ? 1 : Math.trunc(finiteNumber(args.steps, "steps", { min: 1, max: HISTORY_LIMIT }));
    this.#assertOpen();
    const release = await this.#acquireLock();
    try {
      const current = this.#readBytes();
      if (!current) throw new Error(`document_not_found: ${this.documentPath}`);
      if (this.lastHash && sha256(current) !== this.lastHash) {
        throw new Error("document_changed_externally: reopen the session before redoing");
      }
      let snapshot = current;
      for (let index = 0; index < steps; index += 1) {
        if (!this.redoStack.length) throw new Error("nothing to redo");
        const next = this.redoStack.pop();
        this.undoStack.push(snapshot);
        snapshot = next;
      }
      await this.#writeAtomicValidated(snapshot);
      return { ok: true, redo: true, steps, canUndo: true, canRedo: this.redoStack.length > 0 };
    } finally {
      release();
    }
  }

  async #exportPngForLayer(layerId, maxSize) {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "voo-mcp-preview-"));
    try {
      let inputPath = this.documentPath;
      if (layerId) {
        const { header, payload } = this.#requireContainer();
        const document = header.document;
        const ids = subtreeIds(document, layerId);
        if (!ids.size) throw new Error(`Layer not found: ${layerId}`);
        const kept = document.nodes.filter((node) => ids.has(node?.id));
        const bounds = nodeBounds(kept, ids);
        const clone = JSON.parse(JSON.stringify(header));
        clone.document.width = bounds.width;
        clone.document.height = bounds.height;
        clone.document.nodes = kept.map((node) => ({
          ...node,
          x: (Number(node.x) || 0) - bounds.x,
          y: (Number(node.y) || 0) - bounds.y,
          parentId: node.parentId && ids.has(node.parentId) ? node.parentId : null,
        }));
        if (Array.isArray(clone.document.pages)) delete clone.document.pages;
        inputPath = path.join(temporary, "layer.voo");
        fs.writeFileSync(inputPath, encodeContainer(clone, payload));
      }
      const info = await this.#inspectRaw();
      const size = Math.max(1, Number(maxSize) || 1024);
      const scale = Math.min(2, size / Math.max(1, info.width, info.height));
      const outputPath = path.join(temporary, "preview.png");
      await this.#engine(["--export-png", inputPath, outputPath, String(Math.max(0.01, scale))]);
      const bytes = fs.readFileSync(outputPath);
      return `data:image/png;base64,${bytes.toString("base64")}`;
    } finally {
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  }

  async captureCanvas(args = {}) {
    const layerId = args.layerId === undefined ? null : requireString(args.layerId, "layerId");
    const maxSize = args.maxSize === undefined ? 1024 : finiteNumber(args.maxSize, "maxSize", { min: 16, max: 8192 });
    const dataUrl = await this.#exportPngForLayer(layerId, maxSize);
    return { dataUrl, layerId, maxSize };
  }

  async exportLayers(args = {}) {
    const layerIds = args.layerIds ? stringArray(args.layerIds, "layerIds") : [...this.selection];
    if (!layerIds.length) throw new Error("invalid_arguments: layerIds or a selection is required");
    const scale = args.scale === undefined ? 1 : finiteNumber(args.scale, "scale", { min: 0.01, max: 16 });
    const maxSize = Math.min(8192, Math.max(16, 1024 * scale));
    const layers = [];
    for (const layerId of layerIds) layers.push({ layerId, dataUrl: await this.#exportPngForLayer(layerId, maxSize) });
    return { layers, includeDataUrl: args.includeDataUrl === true };
  }

  async exportCode(args = {}) {
    const format = args.format || "html";
    if (!["html", "react", "css"].includes(format)) throw new Error("invalid_arguments: format must be html, react or css");
    const scope = args.scope || "selection";
    const document = await this.#readDocument();
    let ids;
    if (args.layerIds) ids = new Set(stringArray(args.layerIds, "layerIds"));
    else if (scope === "page") ids = new Set(document.nodes.map((node) => node?.id));
    else ids = new Set(this.selection);
    if (!ids.size) throw new Error("invalid_arguments: no layers selected");
    const nodes = document.nodes.filter((node) => ids.has(node?.id));
    const byParent = new Map();
    for (const node of nodes) {
      const parent = node.parentId && ids.has(node.parentId) ? node.parentId : null;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(node);
    }
    const body = (byParent.get(null) || []).map((node) => nodeToHtml(node, byParent)).join("\n");
    let output;
    if (format === "css") output = nodes.map((node) => `[data-layer="${node.id}"] { left:${node.x}px; top:${node.y}px; width:${node.width}px; height:${node.height}px; }`).join("\n");
    else if (format === "react") output = `export function VooExport() {\n  return (\n    <div style={{ position: "relative", width: ${document.width}, height: ${document.height} }}>\n      ${body}\n    </div>\n  );\n}\n`;
    else output = `<div style="position:relative;width:${document.width}px;height:${document.height}px">\n${body}\n</div>`;
    const maxChars = args.maxChars === undefined ? 48_000 : Math.trunc(finiteNumber(args.maxChars, "maxChars", { min: 100, max: 1_000_000 }));
    return { format, scope, code: output.slice(0, maxChars), truncated: output.length > maxChars };
  }

  async lintDesign(args = {}) {
    const document = await this.#readDocument();
    const rootId = args.rootId ? requireString(args.rootId, "rootId") : null;
    const ids = rootId ? subtreeIds(document, rootId) : null;
    if (rootId && !ids.size) throw new Error(`Layer not found: ${rootId}`);
    const issues = [];
    const seen = new Set();
    for (const node of allNodes(document)) {
      if (ids && !ids.has(node?.id)) continue;
      if (seen.has(node.id)) issues.push({ layerId: node.id, severity: "error", message: "Duplicate layer id" });
      seen.add(node.id);
      if (!(node.width > 0) || !(node.height > 0)) issues.push({ layerId: node.id, severity: "error", message: "Layer has no area" });
      if (node.parentId && !findNodeEverywhere(document, node.parentId)) issues.push({ layerId: node.id, severity: "error", message: `Missing parent ${node.parentId}` });
      if (node.kind === "text" && !String(node.text || "").trim()) issues.push({ layerId: node.id, severity: "warning", message: "Text layer is empty" });
      const parent = node.parentId ? findNodeEverywhere(document, node.parentId) : null;
      if (parent && (node.x < parent.x || node.y < parent.y ||
          node.x + node.width > parent.x + parent.width + 0.5 ||
          node.y + node.height > parent.y + parent.height + 0.5)) {
        issues.push({ layerId: node.id, severity: "warning", message: `Layer overflows ${parent.id}` });
      }
    }
    return { ok: issues.length === 0, issues };
  }

  async inspectLayout(args = {}) {
    const document = await this.#readDocument();
    const rootId = args.rootId ? requireString(args.rootId, "rootId") : null;
    if (rootId && !findNodeEverywhere(document, rootId)) throw new Error(`Layer not found: ${rootId}`);
    const frames = document.nodes.filter((node) => (node?.isFrame || node?.autoLayout) && (!rootId || subtreeIds(document, rootId).has(node.id)));
    return {
      frames: frames.map((frame) => {
        const children = allNodes(document).filter((node) => node.parentId === frame.id);
        const overflow = children.some((child) => child.x < frame.x || child.y < frame.y ||
          child.x + child.width > frame.x + frame.width + 0.5 ||
          child.y + child.height > frame.y + frame.height + 0.5);
        return {
          layerId: frame.id,
          name: frame.name,
          autoLayout: frame.autoLayout ?? null,
          children: children.length,
          overflow,
        };
      }),
    };
  }

  async call(name, args = {}) {
    this.#assertOpen();
    if (typeof name !== "string" || !name) throw new Error("invalid_arguments: tool name is required");
    if (args === null || args === undefined) args = {};
    if (typeof args !== "object" || Array.isArray(args)) throw new Error("invalid_arguments: arguments must be an object");
    const handlers = {
      voo_status: () => this.status(),
      list_documents: () => this.listDocuments(),
      open_document: () => this.openDocument(args),
      create_document: () => this.createDocument(args),
      inspect_layer_tree: () => this.inspectLayerTree(args),
      describe_selection: () => this.describeSelection(),
      find_layers: () => this.findLayers(args),
      select_layers: () => this.selectLayers(args),
      new_document: () => this.newDocument(args),
      resize_document: () => this.resizeDocument(args),
      create_shape: () => this.createShape(args),
      create_frame: () => this.createFrame(args),
      duplicate_layer: () => this.duplicateLayer(args),
      fork_frame: () => this.forkFrame(args),
      group_layers: () => this.groupLayers(args),
      ungroup_layers: () => this.ungroupLayers(args),
      delete_layers: () => this.deleteLayers(args),
      rename_layer: () => this.renameLayer(args),
      reorder_layer: () => this.reorderLayer(args),
      mutate_layer_layout: () => this.mutateLayerLayout(args),
      mutate_layer_style: () => this.mutateLayerStyle(args),
      mutate_layer_text: () => this.mutateLayerText(args),
      mutate_auto_layout: () => this.mutateAutoLayout(args),
      batch_mutate_layers: () => this.batchMutateLayers(args),
      set_constraints: () => this.setConstraints(args),
      align_layers: () => this.alignLayers(args),
      distribute_layers: () => this.distributeLayers(args),
      find_empty_space: () => this.findEmptySpace(args),
      place_image: () => this.placeImage(args),
      undo: () => this.undo(args),
      redo: () => this.redo(args),
      capture_canvas: () => this.captureCanvas(args),
      export_layers: () => this.exportLayers(args),
      export_code: () => this.exportCode(args),
      lint_design: () => this.lintDesign(args),
      inspect_layout: () => this.inspectLayout(args),
    };
    const handler = handlers[name];
    if (!STANDALONE_TOOLS.has(name) || !handler) {
      throw new Error(`unsupported_in_standalone: ${name} is not available in offline document mode`);
    }
    return handler();
  }
}

export function createStandaloneDocumentSession(options = {}) {
  return new StandaloneDocumentSession(options);
}
