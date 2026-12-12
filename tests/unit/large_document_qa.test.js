/**
 * Large-document persistence QA.
 *
 * Builds a ~20k-node document by repeating the real legacy fixture content
 * with unique ids, opens it, saves it through the app's save pipeline to a
 * real file, and reopens it. Asserts save time, file size, reopen time, peak
 * memory and field-identical persistence (count, ids, names, text, styles).
 */
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";
import {
  openVooProject,
  saveVooProject,
} from "../../src/canvas/store/project_io.js";

/** 305 fixture nodes per copy -> 20,130 nodes, inside the 20k-50k target. */
const COPIES = 66;
const SAVE_BUDGET_MS = 60_000;
const REOPEN_BUDGET_MS = 60_000;
// Neutral adjustment trees are omitted on save, so the 20k-node file is much
// smaller than the old 50 MB floor; the reopen checks below cover field loss.
const FILE_SIZE_MIN_BYTES = 1 * 1024 * 1024;
const FILE_SIZE_MAX_BYTES = 150 * 1024 * 1024;
const PEAK_MEMORY_BUDGET_MB = 2048;

const tempDir = mkdtempSync(join(tmpdir(), "voo-large-document-qa-"));
const savedPath = join(tempDir, "large-document.voo");
const memoryPath = join(tempDir, "memory-cycle.voo");

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  useDesignStore.setState(useDesignStore.getInitialState(), true);
});

function readBaseFixture() {
  const bytes = gunzipSync(
    readFileSync(
      new URL("../fixtures/old-format/double11-original.voo.gz", import.meta.url),
    ),
  );
  return JSON.parse(new TextDecoder().decode(bytes)).document;
}

/** Repeats the fixture tree with unique ids and remapped parent links. */
function buildLargeDocument(baseDoc, copies) {
  const nodes = [];
  for (let copy = 0; copy < copies; copy++) {
    const prefix = `qa${copy}-`;
    for (const node of baseDoc.nodes) {
      const next = { ...node, id: prefix + node.id };
      if (node.parentId) next.parentId = prefix + node.parentId;
      else delete next.parentId;
      nodes.push(next);
    }
  }
  return { ...baseDoc, canvasId: "qa-large-document", nodes };
}

/** Opens bytes through the same entry point the Open command uses. */
async function openBytes(bytes, name) {
  const result = await openVooProject({
    store: useDesignStore.getState(),
    pickedSource: { bytes, name, path: null, handle: null },
  });
  expect(result.success).toBe(true);
  const state = useDesignStore.getState();
  const page = state.nodes.find((node) => node.id === state.editingNodeId);
  expect(page).toBeDefined();
  return page.data.editorDoc;
}

const fingerprint = (value) =>
  createHash("sha1")
    .update(JSON.stringify(value) ?? "undefined")
    .digest("hex");

function firstMismatch(sourceNodes, migratedById, label, pick) {
  for (const node of sourceNodes) {
    const next = migratedById.get(node.id);
    if (!next) return `${label}: node ${node.id} missing`;
    if (fingerprint(pick(node)) !== fingerprint(pick(next))) {
      return `${label}: node ${node.id} changed`;
    }
  }
  return null;
}

const STYLE_FIELDS = [
  "style",
  "fill",
  "fills",
  "fillOpacity",
  "fillHidden",
  "stroke",
  "strokes",
  "strokeWidth",
  "strokeOpacity",
  "strokeHidden",
  "strokeAlign",
  "strokeCap",
  "strokeJoin",
  "effects",
  "opacity",
  "blendMode",
  "cornerRadius",
  "cornerRadii",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "italic",
  "underline",
  "align",
  "letterSpacing",
  "lineHeight",
  "paragraphSpacing",
  "baselineShift",
  "direction",
];
const pickStyle = (node) =>
  Object.fromEntries(STYLE_FIELDS.map((key) => [key, node[key]]));

describe("large-document persistence", () => {
  it(
    "saves and reopens a 20k-node document within budget without field loss",
    async () => {
      const baseDoc = readBaseFixture();
      const sourceDoc = buildLargeDocument(baseDoc, COPIES);
      const sourceNodes = sourceDoc.nodes;
      expect(sourceNodes).toHaveLength(COPIES * baseDoc.nodes.length);

      // Peak RSS is a high-water mark: record it before allocating anything.
      const baselineMaxRssKb = process.resourceUsage().maxRSS;
      const baselineHeap = process.memoryUsage().heapUsed;

      const envelope = {
        format: "voo-editor",
        version: 2,
        kind: "design",
        document: sourceDoc,
        assets: {},
      };
      const sourceBytes = new TextEncoder().encode(JSON.stringify(envelope));
      const migratedDoc = await openBytes(sourceBytes, "large-source.voo");
      const migratedById = new Map(
        migratedDoc.nodes.map((node) => [node.id, node]),
      );

      // --- migration of the large document is lossless -------------------
      expect(migratedDoc.nodes).toHaveLength(sourceNodes.length + 1);
      expect(new Set(migratedDoc.nodes.map((node) => node.id)).size).toBe(
        migratedDoc.nodes.length,
      );
      expect(migratedDoc.nodes.slice(1).map((node) => node.id)).toEqual(
        sourceNodes.map((node) => node.id),
      );
      expect(
        firstMismatch(sourceNodes, migratedById, "name", (node) => node.name),
      ).toBeNull();
      expect(
        firstMismatch(
          sourceNodes.filter((node) => node.kind === "text"),
          migratedById,
          "text",
          (node) => node.text,
        ),
      ).toBeNull();
      expect(
        firstMismatch(sourceNodes, migratedById, "style", pickStyle),
      ).toBeNull();

      // --- save to a real file, through the real save pipeline -----------
      const pageId = useDesignStore.getState().editingNodeId;
      useDesignStore.setState({ filePath: savedPath, fileName: "large.voo" });
      vi.stubGlobal("window", {
        electronAPI: {
          saveFileDialog: async () => savedPath,
          writeFileBytes: async (path, data) => writeFileSync(path, data),
          readFileBytes: async (path) => readFileSync(path),
          statFile: async (path) => {
            const info = statSync(path);
            return { mtimeMs: info.mtimeMs, size: info.size };
          },
          renameFile: async (from, to) => renameSync(from, to),
          deleteFile: async (path) => rmSync(path, { force: true }),
        },
      });
      const engine = {
        serialise: () => migratedDoc,
        exportPng: () => null,
        exportFullResPng: () => null,
        flushTransforms: async () => {},
        flushPaints: async () => {},
        flushMasks: async () => {},
        hasUnpersistedPixels: () => false,
      };
      const enginesRef = {
        current: new Map([[pageId, { ready: true, engine }]]),
      };
      const saveStart = performance.now();
      const saveResult = await saveVooProject({
        store: useDesignStore.getState(),
        enginesRef,
      });
      const saveMs = performance.now() - saveStart;
      expect(saveResult.success).toBe(true);
      expect(saveResult.filePath).toBe(savedPath);
      const savedSize = statSync(savedPath).size;
      const savedBytes = readFileSync(savedPath);
      // What the mtime+size pre-check avoids paying on an unchanged save.
      const statStart = performance.now();
      statSync(savedPath);
      const statMs = performance.now() - statStart;
      const hashStart = performance.now();
      await globalThis.crypto.subtle.digest("SHA-256", savedBytes);
      const hashMs = performance.now() - hashStart;

      // --- reopen and compare every field --------------------------------
      const reopenStart = performance.now();
      const reopenedDoc = await openBytes(savedBytes, "large-roundtrip.voo");
      const reopenMs = performance.now() - reopenStart;

      expect(reopenedDoc.nodes).toHaveLength(migratedDoc.nodes.length);
      expect(reopenedDoc.nodes.map((node) => node.id)).toEqual(
        migratedDoc.nodes.map((node) => node.id),
      );
      const reopenedById = new Map(
        reopenedDoc.nodes.map((node) => [node.id, node]),
      );
      let fieldMismatch = null;
      for (const node of migratedDoc.nodes) {
        const again = reopenedById.get(node.id);
        if (!again) {
          fieldMismatch = `missing node ${node.id}`;
          break;
        }
        if (fingerprint(node) !== fingerprint(again)) {
          fieldMismatch = `field mismatch on node ${node.id}`;
          break;
        }
      }
      expect(fieldMismatch).toBeNull();
      expect(
        firstMismatch(sourceNodes, reopenedById, "name", (node) => node.name),
      ).toBeNull();
      expect(
        firstMismatch(
          sourceNodes.filter((node) => node.kind === "text"),
          reopenedById,
          "text",
          (node) => node.text,
        ),
      ).toBeNull();
      expect(
        firstMismatch(sourceNodes, reopenedById, "style", pickStyle),
      ).toBeNull();

      // --- measured budgets ---------------------------------------------
      const peakMaxRssKb = process.resourceUsage().maxRSS;
      const peakMemoryMb = peakMaxRssKb / 1024;
      const peakDeltaMb = (peakMaxRssKb - baselineMaxRssKb) / 1024;
      const heapUsedMb = process.memoryUsage().heapUsed / 1024 / 1024;

      console.log(
        `large-document: nodes=${migratedDoc.nodes.length} size=${(savedSize / 1024 / 1024).toFixed(1)}MB save=${saveMs.toFixed(0)}ms reopen=${reopenMs.toFixed(0)}ms sha256=${hashMs.toFixed(0)}ms stat=${statMs.toFixed(2)}ms peakRSS=${peakMemoryMb.toFixed(0)}MB deltaRSS=${peakDeltaMb.toFixed(0)}MB heap=${heapUsedMb.toFixed(0)}MB (baseline heap ${(baselineHeap / 1024 / 1024).toFixed(0)}MB)`,
      );

      expect(savedSize).toBeGreaterThan(FILE_SIZE_MIN_BYTES);
      expect(savedSize).toBeLessThan(FILE_SIZE_MAX_BYTES);
      expect(saveMs).toBeLessThan(SAVE_BUDGET_MS);
      expect(reopenMs).toBeLessThan(REOPEN_BUDGET_MS);
      expect(peakDeltaMb).toBeLessThan(PEAK_MEMORY_BUDGET_MB);
    },
    180_000,
  );

  it(
    "keeps retained heap flat across five open/save cycles",
    async () => {
      // --expose-gc when the runner provides it; otherwise the same flag via v8.
      let gcFunction = null;
      const forceGc = () => {
        if (!gcFunction) {
          gcFunction =
            typeof globalThis.gc === "function"
              ? globalThis.gc
              : (() => {
                  setFlagsFromString("--expose_gc");
                  return runInNewContext("gc");
                })();
        }
        gcFunction();
      };
      const measureHeap = () => {
        forceGc();
        forceGc();
        return process.memoryUsage();
      };

      const baseDoc = readBaseFixture();
      const sourceDoc = buildLargeDocument(baseDoc, COPIES);
      const sourceBytes = new TextEncoder().encode(
        JSON.stringify({
          format: "voo-editor",
          version: 2,
          kind: "design",
          document: sourceDoc,
          assets: {},
        }),
      );
      writeFileSync(memoryPath, sourceBytes);
      vi.stubGlobal("window", {
        electronAPI: {
          saveFileDialog: async () => memoryPath,
          writeFileBytes: async (path, data) => writeFileSync(path, data),
          readFileBytes: async (path) => readFileSync(path),
          statFile: async (path) => {
            const info = statSync(path);
            return { mtimeMs: info.mtimeMs, size: info.size };
          },
          renameFile: async (from, to) => renameSync(from, to),
          deleteFile: async (path) => rmSync(path, { force: true }),
        },
      });
      const initial = useDesignStore.getInitialState();

      // One warm-up cycle so the recorded cycles all read the saved binary
      // format and the lazy import/cache costs are already paid.
      const runCycle = async () => {
        const bytes = readFileSync(memoryPath);
        const doc = await openBytes(bytes, "memory-cycle.voo");
        const pageId = useDesignStore.getState().editingNodeId;
        useDesignStore.setState({ filePath: memoryPath, fileName: "memory-cycle.voo" });
        const engine = {
          serialise: () => doc,
          exportPng: () => null,
          exportFullResPng: () => null,
          flushTransforms: async () => {},
          flushPaints: async () => {},
          flushMasks: async () => {},
          hasUnpersistedPixels: () => false,
        };
        const result = await saveVooProject({
          store: useDesignStore.getState(),
          enginesRef: { current: new Map([[pageId, { ready: true, engine }]]) },
        });
        expect(result.success).toBe(true);
        // Drop every reference the cycle produced, then collect.
        useDesignStore.setState(initial, true);
      };

      await runCycle();
      measureHeap();
      const samples = [];
      for (let cycle = 1; cycle <= 5; cycle++) {
        await runCycle();
        const usage = measureHeap();
        samples.push({
          cycle,
          heapMb: usage.heapUsed / 1024 / 1024,
          externalMb: usage.external / 1024 / 1024,
          arrayBuffersMb: usage.arrayBuffers / 1024 / 1024,
        });
      }
      console.log(
        `memory-stability: ${samples.map((sample) => `#${sample.cycle} heap=${sample.heapMb.toFixed(1)}MB external=${sample.externalMb.toFixed(1)}MB arrayBuffers=${sample.arrayBuffersMb.toFixed(1)}MB`).join(" | ")}`,
      );

      // Small threshold: 12 MB over five cycles (~2.4 MB/cycle), not a leak.
      const HEAP_GROWTH_BUDGET_MB = 12;
      const growthMb = samples[4].heapMb - samples[0].heapMb;
      expect(growthMb).toBeLessThan(HEAP_GROWTH_BUDGET_MB);
      // No single cycle may jump far beyond the whole budget either.
      for (let index = 1; index < samples.length; index++) {
        expect(samples[index].heapMb - samples[index - 1].heapMb).toBeLessThan(
          HEAP_GROWTH_BUDGET_MB,
        );
      }
    },
    180_000,
  );
});
