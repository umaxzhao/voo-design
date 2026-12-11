// Document creation used to write `format: "voo"` into the envelope, which the
// loader then rejected as "Invalid .voo file format". New files use the shared
// constant; files written by the buggy builds stay readable through the legacy
// tag normalisation.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LEGACY_VOO_FILE_FORMAT,
  VOO_FILE_FORMAT,
  VOO_SHARED_PAGE_NODES_VERSION,
  VOO_SUPPORTED_VERSIONS,
  emptyVooFile,
  isValidVooFile,
  normalizeVooFile,
} from "../../electron/voo_format.js";
import { decodeVooBinary, encodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const legacyEnvelope = () => ({
  format: LEGACY_VOO_FILE_FORMAT,
  version: 2,
  kind: "design",
  document: { version: 1, width: 1200, height: 800, nodes: [] },
  assets: {},
});

describe(".voo envelope format", () => {
  it("validates files written with the current tag", () => {
    expect(emptyVooFile().format).toBe(VOO_FILE_FORMAT);
    expect(isValidVooFile(emptyVooFile())).toBe(true);
  });

  it("still opens files written with the legacy 'voo' tag", () => {
    expect(isValidVooFile(legacyEnvelope())).toBe(true);
    expect(normalizeVooFile(legacyEnvelope()).format).toBe(VOO_FILE_FORMAT);
  });

  it("round-trips a legacy file through the binary container", () => {
    const bytes = encodeVooBinary(legacyEnvelope());
    const decoded = decodeVooBinary(bytes);
    expect(isValidVooFile(decoded)).toBe(true);
    expect(normalizeVooFile(decoded).format).toBe(VOO_FILE_FORMAT);
  });

  it("marks shared page nodes with a version older decoders refuse", () => {
    const nodes = [{ id: "a", kind: "rect" }];
    const sceneDoc = { width: 10, height: 10, nodes };
    const file = {
      format: VOO_FILE_FORMAT, version: 2, kind: "design", assets: {},
      document: { ...sceneDoc, pages: [{ id: "page", sceneDoc }] },
    };
    const decoded = decodeVooBinary(encodeVooBinary(file));
    expect(decoded.version).toBe(VOO_SHARED_PAGE_NODES_VERSION);
    expect(VOO_SUPPORTED_VERSIONS).toContain(decoded.version);
    expect(isValidVooFile(decoded)).toBe(true);
    // The previous build accepted only versions 1-2 and showed an empty page.
    expect([1, 2]).not.toContain(decoded.version);
  });

  it("still reads a v2 file that carries the page's own node array", () => {
    const nodes = [{ id: "a", kind: "rect" }];
    const pageNodes = nodes.map((node) => ({ ...node }));
    const file = {
      format: VOO_FILE_FORMAT, version: 2, kind: "design", assets: {},
      document: { width: 10, height: 10, nodes,
        pages: [{ id: "page", sceneDoc: { width: 10, height: 10, nodes: pageNodes } }] },
    };
    const decoded = decodeVooBinary(encodeVooBinary(file));
    expect(decoded.version).toBe(2);
    expect(decoded.document.pages[0].sceneDoc.nodes).toEqual(nodes);
    expect(decoded.document.pages[0].sceneDoc.nodes).not.toBe(decoded.document.nodes);
  });

  it("rejects an unknown format tag", () => {
    expect(isValidVooFile({ ...legacyEnvelope(), format: "voo-something" })).toBe(false);
  });

  it("no source file writes the legacy tag when building a document", () => {
    const files = [
      "src/App.jsx",
      "src/canvas/components/welcome_home_actions.js",
      "src/canvas/components/welcome_dashboard/use_welcome_create.js",
    ];
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toContain('format: "voo"');
    }
  });
});
