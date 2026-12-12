/**
 * Binary `.voo` container: a JSON header followed by the raw image bytes.
 *
 * Layout:
 *   magic        8 bytes   "VOOBIN01"
 *   header size  u32 LE    byte length of the header
 *   header       UTF-8 JSON: the document envelope, with the asset map replaced
 *                by an index of { offset, length, mime } into the payload
 *   payload      each asset's bytes, back to back, in their own encoding
 *                (PNG, JPEG, video, ...) rather than base64 text
 *
 * Images in a JSON `.voo` are base64 strings, which add a third to their size
 * and then get escaped inside the JSON. Storing the bytes directly makes the
 * file the size of its images. Older JSON `.voo` files stay readable: the
 * magic tells the two apart.
 */

import { base64ToBytes, bytesToBase64 } from "../../shared/base64.js";
import { NEUTRAL_ADJUSTMENTS } from "../editor/scene_doc_factory.js";
import { isDefaultAdjustments } from "../editor/scene_model_core.js";

export const VOO_BINARY_MAGIC = "VOOBIN01";
const MAGIC_BYTES = new TextEncoder().encode(VOO_BINARY_MAGIC);
const HEADER_LENGTH_OFFSET = MAGIC_BYTES.length;
const PAYLOAD_PREFIX_BYTES = MAGIC_BYTES.length + 4;
/** Key of the flattened preview PNG inside the asset index. */
const PREVIEW_ASSET_ID = "__preview";
const DATA_URL_PATTERN = /^data:([^;,]+);base64,(.*)$/s;

export function isVooBinary(bytes) {
  if (bytes.length < PAYLOAD_PREFIX_BYTES) return false;
  return MAGIC_BYTES.every((byte, index) => bytes[index] === byte);
}

/** MIME type of raw image bytes, from their signature. */
export function sniffImageMime(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  return isWebp ? "image/webp" : "application/octet-stream";
}

/**
 * MIME type of raw media bytes, from their signature. Images keep the
 * existing image sniffer; video containers (MP4/QuickTime and WebM/Matroska)
 * are recognised so a saved clip reopens as a video asset, not octets.
 */
export function sniffMediaMime(bytes) {
  const image = sniffImageMime(bytes);
  if (image !== "application/octet-stream") return image;
  // ISO base media file format: a `ftyp` box at offset 4 names the brand.
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).trim();
    if (brand.startsWith("qt")) return "video/quicktime";
    if (brand === "M4A") return "audio/mp4";
    return "video/mp4";
  }
  // EBML magic is shared by WebM and Matroska; the DocType names which.
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    const head = String.fromCharCode(...bytes.subarray(0, Math.min(bytes.length, 64)));
    if (head.includes("webm")) return "video/webm";
    if (head.includes("matroska")) return "video/x-matroska";
    return "video/webm";
  }
  return "application/octet-stream";
}

/** Raw bytes and MIME type of one asset, whether it is a data URL or bytes already. */
function assetBytes(id, value) {
  if (value instanceof Uint8Array) return { bytes: value, mime: sniffMediaMime(value) };
  if (typeof value === "string") {
    const match = DATA_URL_PATTERN.exec(value);
    if (!match) throw new Error(`voo-asset-not-base64-data-url:${id}`);
    return { bytes: base64ToBytes(match[2]), mime: match[1] };
  }
  throw new Error(`voo-asset-unsupported:${id}`);
}

/**
 * The focused page is spread into the document root, so its node array is
 * serialized twice in the header. Write it once (at the root); decode restores
 * the page reference. Only an identical array is dropped, never equal content.
 */
function withoutDuplicatedPageNodes(envelope) {
  const document = envelope?.document;
  if (!Array.isArray(document?.pages) || !Array.isArray(document.nodes)) return envelope;
  let changed = false;
  const pages = document.pages.map((page) => {
    if (!page?.sceneDoc || page.sceneDoc.nodes !== document.nodes) return page;
    const { nodes, ...sceneDoc } = page.sceneDoc;
    changed = true;
    return { ...page, sceneDoc };
  });
  // Version 3 marks a header whose focused page shares the root node array.
  // A decoder that only knows versions 1-2 rejects it instead of opening an
  // empty focused page; this decoder restores the reference below.
  return changed
    ? { ...envelope, version: Math.max(Number(envelope.version) || 0, 3), document: { ...document, pages } }
    : envelope;
}

/**
 * Restores a page whose node array was deduplicated at write time. Files that
 * carry their own page nodes (all older files) are untouched.
 */
function withRestoredPageNodes(envelope) {
  const document = envelope?.document;
  if (!Array.isArray(document?.pages) || !Array.isArray(document.nodes)) return envelope;
  let changed = false;
  const pages = document.pages.map((page) => {
    const sceneDoc = page?.sceneDoc;
    if (!sceneDoc || typeof sceneDoc !== "object" || Object.hasOwn(sceneDoc, "nodes")) return page;
    changed = true;
    return { ...page, sceneDoc: { ...sceneDoc, nodes: document.nodes } };
  });
  return changed ? { ...envelope, document: { ...document, pages } } : envelope;
}

/** The asset map of an envelope: `assets` for v2, `images` for v1. */
function assetMapOf(vooFile) {
  return vooFile.version === 1 ? vooFile.images ?? {} : vooFile.assets ?? {};
}

const isNeutralAdjustments = (value) =>
  value === NEUTRAL_ADJUSTMENTS || isDefaultAdjustments(value);

/** Bound on the per-document exception list; beyond it the list stays as-is. */
const MAX_ABSENT_NODES = 512;

/**
 * Strips neutral adjustment trees from one node list. Nodes that never had an
 * adjustments field are recorded as exceptions so decode can leave them
 * exactly as they were; the marker is the list of their indices.
 */
function stripNodeList(nodes, cache) {
  if (cache.has(nodes)) return cache.get(nodes);
  let omitted = 0;
  const absent = [];
  const next = nodes.map((node, index) => {
    if (!node || node.adjustments === undefined) {
      absent.push(index);
      return node;
    }
    if (!isNeutralAdjustments(node.adjustments)) return node;
    const { adjustments, ...rest } = node;
    omitted += 1;
    return rest;
  });
  const result =
    omitted > 0 && absent.length <= MAX_ABSENT_NODES
      ? { nodes: next, absent }
      : { nodes, absent: null };
  cache.set(nodes, result);
  return result;
}

function restoreNodeList(nodes, absent, cache) {
  if (cache.has(nodes)) return cache.get(nodes);
  const keepAbsent = new Set(absent);
  let restored = false;
  const next = nodes.map((node, index) => {
    if (!node || keepAbsent.has(index) || node.adjustments !== undefined) return node;
    restored = true;
    const out = {};
    let inserted = false;
    for (const key of Object.keys(node)) {
      out[key] = node[key];
      if (key === "clipTo") {
        out.adjustments = NEUTRAL_ADJUSTMENTS;
        inserted = true;
      }
    }
    if (!inserted) out.adjustments = NEUTRAL_ADJUSTMENTS;
    return out;
  });
  const result = restored ? next : nodes;
  cache.set(nodes, result);
  return result;
}

/**
 * Drops neutral adjustment trees from the nodes before writing. They are the
 * bulk of a large document's JSON and carry no signal; `deserialiseDocument`
 * (and decodeVooBinary below) restores the default for a missing field. Each
 * changed document records the nodes it did not touch, so decode restores
 * exactly what was written, and page scene copies (draft snapshots) are
 * walked as well.
 */
function withoutNeutralAdjustments(document) {
  const cache = new Map();
  const strip = (value) => {
    if (!value || typeof value !== "object") return value;
    let next = value;
    if (Array.isArray(value.nodes)) {
      const { nodes, absent } = stripNodeList(value.nodes, cache);
      if (absent) next = { ...next, nodes, adjustmentsOmitted: absent };
    }
    if (Array.isArray(value.pages)) {
      const pages = value.pages.map(strip);
      if (pages.some((page, index) => page !== value.pages[index])) next = { ...next, pages };
    }
    // A page carries its scene as `sceneDoc` (or an older `document` key).
    for (const key of ["sceneDoc", "document"]) {
      if (value[key] && typeof value[key] === "object") {
        const mapped = strip(value[key]);
        if (mapped !== value[key]) next = { ...next, [key]: mapped };
      }
    }
    return next;
  };
  return strip(document);
}

/**
 * Puts the neutral adjustment tree back on documents written without it and
 * removes the marker. The key is inserted where the node factories put it
 * (after `clipTo`) so the decoded document serialises to the same bytes.
 */
function withNeutralAdjustments(document) {
  const cache = new Map();
  const restore = (value) => {
    if (!value || typeof value !== "object") return value;
    let next = value;
    if (Array.isArray(value.adjustmentsOmitted) && Array.isArray(value.nodes)) {
      const { adjustmentsOmitted, ...rest } = value;
      next = { ...rest, nodes: restoreNodeList(value.nodes, adjustmentsOmitted, cache) };
    }
    if (Array.isArray(next.pages)) {
      const pages = next.pages.map(restore);
      if (pages.some((page, index) => page !== next.pages[index])) next = { ...next, pages };
    }
    for (const key of ["sceneDoc", "document"]) {
      if (next[key] && typeof next[key] === "object") {
        const mapped = restore(next[key]);
        if (mapped !== next[key]) next = { ...next, [key]: mapped };
      }
    }
    return next;
  };
  return restore(document);
}

/**
 * Serialises a `.voo` envelope (v1 or v2) to the binary container.
 *
 * @param {object} vooFile the envelope from `buildVooFile`
 * @returns {Uint8Array}
 */
export function encodeVooBinary(vooFile) {
  const envelope = { ...withoutDuplicatedPageNodes(vooFile) };
  const { preview } = envelope;
  delete envelope.assets;
  delete envelope.images;
  delete envelope.preview;
  const entries = Object.entries(assetMapOf(vooFile));
  if (preview) entries.push([PREVIEW_ASSET_ID, preview]);

  const index = {};
  const parts = [];
  let payloadBytes = 0;
  for (const [id, value] of entries) {
    const { bytes, mime } = assetBytes(id, value);
    index[id] = { offset: payloadBytes, length: bytes.length, mime };
    parts.push(bytes);
    payloadBytes += bytes.length;
  }

  const header = new TextEncoder().encode(
    JSON.stringify({
      ...envelope,
      document: withoutNeutralAdjustments(envelope.document),
      assetIndex: index,
    }),
  );
  const out = new Uint8Array(PAYLOAD_PREFIX_BYTES + header.length + payloadBytes);
  out.set(MAGIC_BYTES, 0);
  new DataView(out.buffer).setUint32(HEADER_LENGTH_OFFSET, header.length, true);
  out.set(header, PAYLOAD_PREFIX_BYTES);
  let cursor = PAYLOAD_PREFIX_BYTES + header.length;
  for (const bytes of parts) {
    out.set(bytes, cursor);
    cursor += bytes.length;
  }
  return out;
}

/**
 * Parses a binary container back into a `.voo` envelope. Assets come back as
 * data URLs, the form the editor's image store and hydration already use.
 */
export function decodeVooBinary(bytes) {
  if (!isVooBinary(bytes)) throw new Error("voo-binary-magic-missing");
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
    HEADER_LENGTH_OFFSET,
    true,
  );
  const payloadStart = PAYLOAD_PREFIX_BYTES + headerLength;
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(PAYLOAD_PREFIX_BYTES, payloadStart)));
  const { assetIndex, ...stored } = header;
  // Restore the omitted adjustment trees before a deduplicated page is
  // re-pointed at the root node array: the page must reference the restored
  // nodes, not the stripped ones.
  const envelope = withRestoredPageNodes({
    ...stored,
    document: withNeutralAdjustments(stored.document),
  });

  const assets = {};
  let preview = null;
  for (const [id, entry] of Object.entries(assetIndex ?? {})) {
    const start = payloadStart + entry.offset;
    const end = start + entry.length;
    if (end > bytes.length) throw new Error(`voo-asset-out-of-range:${id}`);
    const dataUrl = `data:${entry.mime};base64,${bytesToBase64(bytes.subarray(start, end))}`;
    if (id === PREVIEW_ASSET_ID) preview = dataUrl;
    else assets[id] = dataUrl;
  }

  const assetKey = envelope.version === 1 ? "images" : "assets";
  return {
    ...envelope,
    document: envelope.document,
    [assetKey]: assets,
    ...(preview ? { preview } : {}),
  };
}
