/**
 * Import -> export -> re-import integrity for the repo's FIG, PSD and SVG
 * fixtures. Compares layer count, names, text, style projection and image
 * assets. Semantically equivalent normalisations (hex colour case, quoted
 * font families, "normal" vs 400 weight) are folded before comparing; real
 * structural losses stay visible.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { initializeCanvas } from "ag-psd";
import { svgBytesToVooFile, svgSaveLosses } from "../../src/canvas/store/svg_document_io.js";
import { documentToSvg } from "../../src/canvas/editor/editor_svg.js";
import { booleanRingChain, orderRingsForChain } from "../../src/canvas/editor/svg-boolean.js";
import { psdBytesToVooFile } from "../../src/canvas/store/psd_to_voo.js";
import { buildPsd, encodePsd } from "../../src/canvas/editor/psd_export.js";
import { importFigFile } from "../../src/canvas/figma/figma_import_client.js";
import { createFigmaExportTemplate } from "../../src/canvas/figma/figma-schema.js";
import { buildFigContainer } from "../../src/canvas/figma/voo-to-fig.js";
import { serializeFigArchive } from "../../src/canvas/figma/fig-file.js";

const FIG = ["layout-1.fig", "layout-2.fig", "layout-3.fig"];
const PSD = ["poster-1.psd", "poster-2.psd", "poster-3.psd"];
const SVG = ["graphic-1.svg", "graphic-2.svg", "graphic-3.svg"];

const fixture = (name) =>
  new Uint8Array(
    readFileSync(new URL(`../fixtures/roundtrip/${name}`, import.meta.url)),
  );

const makeImageData = (width, height) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
});

beforeAll(() => {
  initializeCanvas(
    (width, height) => ({
      width,
      height,
      getContext: () => ({
        createImageData: makeImageData,
        putImageData() {},
      }),
    }),
    makeImageData,
  );
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({ putImageData() {} }),
      toDataURL: () => "data:image/png;base64,AAAA",
    }),
  });
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(data, width, height) {
        Object.assign(this, { data, width, height });
      }
    },
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** Node lists of a project document: every page once, never the flat duplicate. */
function nodeLists(document) {
  if (Array.isArray(document?.pages) && document.pages.length) {
    return document.pages.map(
      (page) => (page.sceneDoc ?? page.document)?.nodes ?? [],
    );
  }
  return [document?.nodes ?? []];
}

const allNodes = (document) => nodeLists(document).flat();
const assetMap = (file) => ({ ...(file?.images ?? {}), ...(file?.assets ?? {}) });

const normalise = (value) => {
  if (typeof value === "string") {
    return value
      .replace(/#[0-9a-f]{3,8}/gi, (hex) => hex.toLowerCase())
      .replace(/['"]/g, "");
  }
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalise(item)]),
    );
  }
  return value;
};

const STYLE_FIELDS = [
  "fill",
  "fills",
  "stroke",
  "strokes",
  "strokeWidth",
  "strokeOpacity",
  "opacity",
  "blendMode",
  "effects",
  "cornerRadius",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "italic",
  "underline",
  "align",
  "letterSpacing",
  "lineHeight",
];

function styleOf(node) {
  const raw = Object.fromEntries(
    STYLE_FIELDS.map((key) => [key, node?.[key]]),
  );
  if (raw.fontWeight === "normal") raw.fontWeight = 400;
  if (raw.fontWeight === "bold") raw.fontWeight = 700;
  return JSON.stringify(normalise(raw));
}

function multiset(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** How many occurrences of `before` are still present in `after`. */
function kept(before, after) {
  const remaining = multiset(after);
  let matched = 0;
  for (const [value, count] of multiset(before)) {
    matched += Math.min(count, remaining.get(value) ?? 0);
  }
  return { kept: matched, total: before.length };
}

/** Pixel dimensions from a PNG data URL, without decoding the image. */
function pngSize(value) {
  const match = /^data:image\/png;base64,(.*)$/s.exec(String(value));
  if (!match) return null;
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length < 24) return null;
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

function assetStats(file, document) {
  const assets = assetMap(file);
  const referenced = allNodes(document)
    .flatMap((node) => [node.imageId, node.maskId])
    .filter(Boolean);
  return {
    count: Object.keys(assets).length,
    referenced: referenced.length,
    missing: referenced.filter((id) => !assets[id]).length,
    hashes: Object.values(assets)
      .map((value) => createHash("sha1").update(String(value)).digest("hex"))
      .sort(),
    sizes: Object.values(assets)
      .map(pngSize)
      .filter(Boolean)
      .sort(),
  };
}

function compare(first, second) {
  const firstDoc = first.document;
  const secondDoc = second.document;
  return {
    layers: [allNodes(firstDoc).length, allNodes(secondDoc).length],
    names: kept(
      allNodes(firstDoc).map((node) => node.name ?? ""),
      allNodes(secondDoc).map((node) => node.name ?? ""),
    ),
    text: kept(
      allNodes(firstDoc)
        .filter((node) => node.kind === "text" || node.type === "text")
        .map((node) => node.text ?? "")
        .filter(Boolean),
      allNodes(secondDoc)
        .filter((node) => node.kind === "text" || node.type === "text")
        .map((node) => node.text ?? "")
        .filter(Boolean),
    ),
    styles: kept(
      allNodes(firstDoc).map(styleOf),
      allNodes(secondDoc).map(styleOf),
    ),
    assets: [assetStats(first.file, firstDoc), assetStats(second.file, secondDoc)],
  };
}

function log(format, name, result) {
  const [beforeAssets, afterAssets] = result.assets;
  console.log(
    `${format} ${name}: layers ${result.layers[0]}->${result.layers[1]} ` +
      `names ${result.names.kept}/${result.names.total} ` +
      `text ${result.text.kept}/${result.text.total} ` +
      `styles ${result.styles.kept}/${result.styles.total} ` +
      `assets ${beforeAssets.count}->${afterAssets.count} ` +
      `(missing refs ${afterAssets.missing})`,
  );
}

async function roundtripFig(name) {
  const first = await importFigFile(fixture(name));
  const template = await createFigmaExportTemplate(first.figSource);
  const container = buildFigContainer(first.vooFile.document, template, {
    pageName: "Page 1",
    imageAssets: new Map(),
  });
  const exported = await serializeFigArchive(container, {
    name: "roundtrip.fig",
    images: new Map(),
  });
  const second = await importFigFile(new Uint8Array(exported));
  return {
    first: { file: first.vooFile, document: first.vooFile.document },
    second: { file: second.vooFile, document: second.vooFile.document },
  };
}

async function roundtripPsd(name) {
  const first = psdBytesToVooFile(fixture(name));
  const exported = encodePsd(
    buildPsd({
      doc: first.document,
      renderNode: (node) => {
        const imageData = makeImageData(1, 1);
        return node.maskId ? { imageData, maskData: imageData } : { imageData };
      },
    }),
  );
  const second = psdBytesToVooFile(new Uint8Array(exported));
  return {
    first: { file: first, document: first.document },
    second: { file: second, document: second.document },
  };
}

async function roundtripSvg(name) {
  const first = svgBytesToVooFile(fixture(name));
  const exported = documentToSvg(first.document, {});
  const second = svgBytesToVooFile(new TextEncoder().encode(exported));
  return {
    first: { file: first, document: first.document },
    second: { file: second, document: second.document },
  };
}

describe("format import/export roundtrip", () => {
  it.each(FIG)("FIG %s keeps every layer field", async (name) => {
    const { first, second } = await roundtripFig(name);
    const result = compare(first, second);
    log("FIG", name, result);
    expect(result.layers[1]).toBe(result.layers[0]);
    expect(result.names.kept).toBe(result.names.total);
    expect(result.text.kept).toBe(result.text.total);
    expect(result.styles.kept).toBe(result.styles.total);
    expect(result.assets[1]).toMatchObject({
      count: result.assets[0].count,
      missing: 0,
    });
    expect(result.assets[1].sizes).toEqual(result.assets[0].sizes);
  });

  it.each(PSD)("PSD %s keeps every layer field", async (name) => {
    const { first, second } = await roundtripPsd(name);
    const result = compare(first, second);
    log("PSD", name, result);
    expect(result.layers[1]).toBe(result.layers[0]);
    expect(result.names.kept).toBe(result.names.total);
    expect(result.text.kept).toBe(result.text.total);
    expect(result.styles.kept).toBe(result.styles.total);
    expect(result.assets[1]).toMatchObject({
      count: result.assets[0].count,
      missing: 0,
    });
    expect(result.assets[1].sizes).toEqual(result.assets[0].sizes);
  });

  it.each(SVG)("SVG %s keeps names, text and styles", async (name) => {
    const { first, second } = await roundtripSvg(name);
    const result = compare(first, second);
    log("SVG", name, result);
    expect(result.names.kept).toBe(result.names.total);
    expect(result.text.kept).toBe(result.text.total);
    expect(result.styles.kept).toBe(result.styles.total);
    expect(result.assets[1]).toMatchObject({
      count: result.assets[0].count,
      missing: 0,
    });
    expect(result.assets[1].sizes).toEqual(result.assets[0].sizes);
    // The tagged boolean is rebuilt, so the writer has nothing to warn about.
    expect(
      svgSaveLosses({ pageCount: 1, sceneDoc: first.document }),
    ).toEqual([]);
  });

  // The clipPath is emitted once and referenced once; the boolean child keeps
  // its clipTo, and no duplicate clip base appears on reimport.
  for (const name of SVG) {
    it(`SVG ${name} keeps one clip group and the boolean child's clipTo`, async () => {
      const { first, second } = await roundtripSvg(name);
      const firstNodes = allNodes(first.document);
      const secondNodes = allNodes(second.document);
      expect(secondNodes).toHaveLength(firstNodes.length);
      const firstBoolean = firstNodes.find((node) => node.kind === "boolean");
      expect(firstBoolean).toBeDefined();
      // The boolean keeps its clipTo: its mask region, clipped by the shared
      // clip base. The region is a layer of its own since masks gained an
      // explicit region, so the chain is boolean -> region -> clip base.
      const firstRegion = firstNodes.find((node) => node.id === firstBoolean.clipTo);
      expect(firstRegion).toBeDefined();
      expect(firstRegion.clipTo).toBe(firstNodes[0].id);
      const secondMask = secondNodes.find(
        (node) => node.maskBase && node.maskType === "luminance",
      );
      expect(secondMask).toBeDefined();
      expect(secondMask.kind).toBe("boolean");
      expect(secondMask.operation).toBe("subtract");
      expect(secondMask.sources.length).toBeGreaterThanOrEqual(2);
      const secondRegion = secondNodes.find((node) => node.id === secondMask.clipTo);
      expect(secondRegion).toBeDefined();
      expect(secondRegion.clipTo).toBe(secondNodes[0].id);
      expect(secondNodes.filter((node) => node.maskBase && !node.clipTo)).toHaveLength(1);
    });
  }

  it("rebuilds a nested even-odd chain from the operation sequence", async () => {
    // Union of a square frame plus a centre square: outer ring, hole, island.
    const nestedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
      <defs><clipPath id="frame">
        <rect x="0" y="0" width="100" height="20"/>
        <rect x="0" y="80" width="100" height="20"/>
        <rect x="0" y="0" width="20" height="100"/>
        <rect x="80" y="0" width="20" height="100"/>
        <rect x="40" y="40" width="20" height="20"/>
      </clipPath></defs>
      <rect x="0" y="0" width="100" height="100" fill="#00ff00" clip-path="url(#frame)"/>
    </svg>`;
    const first = svgBytesToVooFile(new TextEncoder().encode(nestedSvg));
    const booleanBefore = allNodes(first.document).find(
      (node) => node.kind === "boolean",
    );
    expect(booleanBefore).toBeDefined();
    const chain = booleanRingChain(booleanBefore);
    expect(chain.rings).toHaveLength(3);
    expect(chain.operations).toEqual(["subtract", "union"]);
    expect(svgSaveLosses({ pageCount: 1, sceneDoc: first.document })).toEqual([]);

    const exported = documentToSvg(first.document, {});
    expect(exported).toContain('data-voo-boolean="subtract,union"');
    const second = svgBytesToVooFile(new TextEncoder().encode(exported));
    const booleanAfter = allNodes(second.document).find(
      (node) => node.kind === "boolean",
    );
    expect(booleanAfter).toBeDefined();
    expect(allNodes(second.document)).toHaveLength(
      allNodes(first.document).length,
    );
    expect(booleanAfter.operation).toBe("union");
    expect(booleanAfter.sources).toHaveLength(2);
    expect(booleanAfter.sources[0]).toMatchObject({
      type: "boolean",
      booleanOperation: "subtract",
    });
    expect(
      allNodes(second.document).find((node) => node.clipTo === booleanAfter.id),
    ).toBeDefined();
  });

  it("tags an ordinary boolean and rebuilds it on reimport", () => {
    const rect = (x, y, w, h) => ({ type: "rect", x, y, w, h });
    const boolean = {
      id: "ordinary-boolean",
      kind: "boolean",
      operation: "subtract",
      visible: true,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      fill: "#ff0000",
      sources: [rect(0, 0, 100, 100), rect(25, 25, 50, 50)],
    };
    const doc = { width: 120, height: 120, nodes: [boolean] };
    expect(svgSaveLosses({ pageCount: 1, sceneDoc: doc })).toEqual([]);
    const exported = documentToSvg(doc, {});
    expect(exported).toContain('data-voo-boolean="subtract"');

    const second = svgBytesToVooFile(new TextEncoder().encode(exported));
    const rebuilt = allNodes(second.document).find(
      (node) => node.kind === "boolean",
    );
    expect(rebuilt).toBeDefined();
    expect(rebuilt.operation).toBe("subtract");
    expect(rebuilt.sources).toHaveLength(2);
  });

  it("keeps a nested boolean mask base tagged inside the mask", () => {
    const rect = (x, y, w, h) => ({ type: "rect", x, y, w, h });
    const maskBase = {
      id: "mask-base",
      kind: "boolean",
      operation: "union",
      maskBase: true,
      maskType: "luminance",
      visible: true,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      fill: "#ffffff",
      sources: [
        rect(0, 0, 100, 20),
        rect(0, 80, 100, 20),
        rect(0, 0, 20, 100),
        rect(80, 0, 20, 100),
        rect(40, 40, 20, 20),
      ],
    };
    const child = {
      id: "masked-child",
      kind: "rect",
      visible: true,
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      fill: "#00ff00",
      clipTo: "mask-base",
    };
    const doc = { width: 120, height: 120, nodes: [maskBase, child] };
    expect(svgSaveLosses({ pageCount: 1, sceneDoc: doc })).toEqual([]);
    const exported = documentToSvg(doc, {});
    expect(exported).toContain('data-voo-boolean="subtract,union"');

    const second = svgBytesToVooFile(new TextEncoder().encode(exported));
    const rebuilt = allNodes(second.document).find(
      (node) => node.maskBase && node.maskType === "luminance",
    );
    expect(rebuilt).toBeDefined();
    expect(rebuilt.kind).toBe("boolean");
    expect(rebuilt.operation).toBe("union");
    expect(rebuilt.sources[0]).toMatchObject({
      type: "boolean",
      booleanOperation: "subtract",
    });
  });

  it("keeps a single-ring boolean as a path and reports the loss", () => {
    const boolean = {
      id: "single-ring",
      kind: "boolean",
      operation: "union",
      visible: true,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      fill: "#000000",
      sources: [{ type: "rect", x: 0, y: 0, w: 10, h: 10 }],
    };
    const doc = { width: 20, height: 20, nodes: [boolean] };
    expect(svgSaveLosses({ pageCount: 1, sceneDoc: doc }).map((loss) => loss.key)).toEqual([
      "svg.save.lossBoolean",
    ]);
    expect(documentToSvg(doc, {})).not.toContain("data-voo-boolean");
  });

  it("orders sibling holes and islands in containment pre-order", () => {
    const square = (x, y, size) => [
      { x, y },
      { x: x + size, y },
      { x: x + size, y: y + size },
      { x, y: y + size },
    ];
    const outer = square(0, 0, 100);
    const holeA = square(10, 10, 30);
    const islandA = square(15, 15, 10);
    const holeB = square(60, 60, 30);
    const islandB = square(65, 65, 10);
    // A depth sort would reorder this to outer, holeA, holeB, islandA, islandB
    // and union holeB into the filled region; pre-order keeps each subtree whole.
    const ordered = orderRingsForChain([outer, holeA, islandA, holeB, islandB]);
    expect(ordered.map((entry) => entry.depth)).toEqual([0, 1, 2, 1, 2]);
    expect(ordered.map((entry) => entry.ring)).toEqual([
      outer,
      holeA,
      islandA,
      holeB,
      islandB,
    ]);
  });

  // The tagged two-ring subtract mask is rebuilt as a boolean group.
  for (const name of SVG) {
    it(`SVG ${name} keeps boolean nodes as boolean`, async () => {
      const { first, second } = await roundtripSvg(name);
      expect(allNodes(second.document).map((node) => node.kind)).toEqual(
        allNodes(first.document).map((node) => node.kind),
      );
      const rebuilt = allNodes(second.document).find(
        (node) => node.kind === "boolean",
      );
      expect(rebuilt.operation).toBe("subtract");
      expect(rebuilt.sources.length).toBeGreaterThanOrEqual(2);
    });
  }
});
