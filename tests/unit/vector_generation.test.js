import { describe, expect, it, vi } from "vitest";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import {
  buildVectorConceptPrompt,
  mountVectorArtworkIntoSlot,
  stripSolidBackdropRect,
  vectorizeConceptBitmap,
} from "../../src/canvas/agent/vector_generation.js";
import { generateVector } from "../../src/canvas/agent/canvas-tools-vector-assets.js";
import { htmlToNodes } from "../../src/canvas/agent/html_pipeline/html_to_nodes.js";
import { runAntiAiChecks } from "../../src/canvas/agent/html_pipeline/anti_ai_checks.js";

const SAMPLE_UNLIMITED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect x="0" y="0" width="100" height="100" fill="#ffffff"/>
  <circle cx="50" cy="50" r="34" fill="#e84565"/>
  <path d="M 35 50 L 50 32 L 65 50 L 50 68 Z" fill="#ffe14d"/>
</svg>`;

describe("Unlimited-SVG shared vector generation pipeline", () => {
  it("builds a clean flat-vector white-backdrop concept prompt", () => {
    const out = buildVectorConceptPrompt("retro soda bottle cap and donut emblem");
    expect(out).toContain("#FFFFFF");
    expect(out).toContain("zero text");
    expect(out).toContain("retro soda bottle cap and donut emblem");
  });

  it("strips a full-canvas solid near-white backdrop rect while keeping artwork shapes", () => {
    const viewport = { x: 0, y: 0, width: 100, height: 100 };
    const raw = [
      { id: "bg", kind: NODE_KIND.RECT, x: 0, y: 0, width: 100, height: 100, fill: "#fdfdfd", stroke: "transparent", strokeWidth: 0 },
      { id: "mark", kind: NODE_KIND.ELLIPSE, x: 16, y: 16, width: 68, height: 68, fill: "#e84565" },
    ];
    const stripped = stripSolidBackdropRect(raw, viewport);
    expect(stripped.map((n) => n.id)).toEqual(["mark"]);

    // Never strip when it is the sole visible shape.
    const sole = stripSolidBackdropRect([raw[0]], viewport);
    expect(sole.map((n) => n.id)).toEqual(["bg"]);
  });

  it("vectorizes a concept bitmap via Unlimited-SVG, strips white backdrop, and scales cleanly into target bounds", async () => {
    const requestSvg = vi.fn(async () => ({
      svg: SAMPLE_UNLIMITED_SVG,
      contentBox: { x: 0, y: 0, width: 1, height: 1 },
    }));
    const art = await vectorizeConceptBitmap({
      bitmap: { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) },
      bounds: { x: 40, y: 20, width: 80, height: 80 },
      name: "Pop Fizz Emblem",
      transparentBackdrop: true,
      requestSvg,
    });
    expect(requestSvg).toHaveBeenCalledOnce();
    // White backdrop rect stripped -> 2 artwork shapes remain (circle + diamond path)
    expect(art.drawings).toHaveLength(2);
    expect(art.frame).toMatchObject({ x: 40, y: 20, width: 80, height: 80, name: "Pop Fizz Emblem" });
    expect(art.nodes.some((n) => n.fill === "#ffffff")).toBe(false);
  });

  it("mounts vectorized layers inside an existing HTML slot frame transparently without extra wrapper frame", async () => {
    const art = await vectorizeConceptBitmap({
      bitmap: { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) },
      bounds: { x: 40, y: 20, width: 80, height: 80 },
      name: "Brand Mark",
      requestSvg: async () => ({ svg: SAMPLE_UNLIMITED_SVG, contentBox: { x: 0, y: 0, width: 1, height: 1 } }),
    });
    let liveDoc = {
      nodes: [
        { id: "root", kind: NODE_KIND.GROUP, x: 0, y: 0, width: 1440, height: 800 },
        { id: "slot-1", kind: NODE_KIND.GROUP, parentId: "root", x: 40, y: 20, width: 80, height: 80, fill: "#E5E7EB", fillOpacity: 1 },
        { id: "old-fallback", kind: NODE_KIND.PATH, parentId: "slot-1", x: 40, y: 20, width: 80, height: 80 },
      ],
    };
    const editor = {
      getDocument: () => liveDoc,
      setDoc: (next) => { liveDoc = next; },
      requestRender: vi.fn(),
    };
    const res = mountVectorArtworkIntoSlot(editor, "slot-1", art);
    expect(res.ok).toBe(true);
    expect(res.layerIds).toHaveLength(2);
    expect(liveDoc.nodes.find((n) => n.id === "old-fallback")).toBeUndefined();
    const slot = liveDoc.nodes.find((n) => n.id === "slot-1");
    expect(slot.fill).toBe("transparent");
    expect(slot.fillOpacity).toBe(0);
    const mounted = liveDoc.nodes.filter((n) => n.parentId === "slot-1");
    expect(mounted).toHaveLength(2);
    expect(mounted.every((n) => n.layoutPosition === "absolute")).toBe(true);
  });

  it("routes generate_vector automatically through Unlimited-SVG when installed", async () => {
    const inserted = [];
    const editor = {
      getDocument: () => ({ width: 1200, height: 800, nodes: [] }),
      insertPreparedSvg: (art) => { inserted.push(art); },
      selectExactly: vi.fn(),
    };
    globalThis.window = globalThis.window || {};
    const prevEditor = globalThis.window.__vooEditor;
    globalThis.window.__vooEditor = editor;
    try {
      const result = await generateVector(
        { prompt: "vintage soda cap crest", width: 120, height: 120, x: 10, y: 20, name: "Crest" },
        {
          unlimitedSvgReady: true,
          imageGenerator: async () => ({ src: "data:image/png;base64,AAAA" }),
          decodeBitmap: async () => ({ width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) }),
          requestUnlimitedSvg: async () => ({ svg: SAMPLE_UNLIMITED_SVG, contentBox: { x: 0, y: 0, width: 1, height: 1 } }),
        },
      );
      expect(result.ok).toBe(true);
      expect(result.method).toBe("unlimited-svg");
      expect(result.layerIds).toHaveLength(2);
      expect(inserted).toHaveLength(1);
    } finally {
      globalThis.window.__vooEditor = prevEditor;
    }
  });

  it("converts data-vector-prompt HTML slots into fixed-size transparent frames and strips dummy captions", () => {
    const baseCss = {
      display: "flex", visibility: "visible", opacity: "1", backgroundColor: "transparent",
      backgroundImage: "none", borderWidth: "0px", borderRadius: "0px", fontSize: "14px",
      lineHeight: "20px", color: "rgb(20,20,20)",
    };
    const label = {
      nodeType: 1, tagName: "SPAN", dataset: {}, css: { ...baseCss, display: "block" },
      childNodes: [{ nodeType: 3, textContent: "品牌徽标" }], children: [],
      getAttribute: () => null, getBoundingClientRect: () => ({ x: 40, y: 20, width: 64, height: 20 }),
    };
    const slot = {
      nodeType: 1, tagName: "DIV", dataset: { vooId: "brand-emblem", vectorPrompt: "Minimalist geometric soda cap mark, 2 flat colors" },
      css: { ...baseCss }, childNodes: [label], children: [label],
      getAttribute: (k) => (k === "data-vector-prompt" ? "Minimalist geometric soda cap mark, 2 flat colors" : null),
      getBoundingClientRect: () => ({ x: 40, y: 20, width: 72, height: 72 }),
    };
    label.parentElement = slot;
    const body = {
      nodeType: 1, tagName: "BODY", dataset: { vooId: "body" },
      css: { ...baseCss, flexDirection: "column" }, childNodes: [slot], children: [slot],
      getAttribute: () => null, getBoundingClientRect: () => ({ x: 0, y: 0, width: 1440, height: 800 }),
    };
    slot.parentElement = body;
    const doc = {
      body,
      defaultView: { getComputedStyle: (el) => el.css },
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => null }),
    };
    const nodes = htmlToNodes(doc);
    const slotNode = nodes.find((n) => n.name === "brand-emblem");
    expect(slotNode).toMatchObject({
      type: "frame",
      vectorPrompt: "Minimalist geometric soda cap mark, 2 flat colors",
      layoutWidth: "fixed",
      layoutHeight: "fixed",
    });
    expect(slotNode.autoLayout).toBeUndefined();
    expect(nodes.filter((n) => n.type === "text")).toHaveLength(0);
  });

  it("allows multi-fill bespoke brand mark SVGs while still hard-failing tiny decorative multi-fill UI icons", () => {
    expect(
      runAntiAiChecks({ html: '<svg data-voo-id="brand-logo" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#E84565"/><path d="M16 32h32" fill="#FFE14D"/></svg>' }).hardFail,
    ).toBe(false);
    expect(
      runAntiAiChecks({ html: '<svg><path fill="red"/><path fill="blue"/></svg>' }).hardFail,
    ).toBe(true);
  });
});
