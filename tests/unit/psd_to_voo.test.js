import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initializeCanvas, readPsd, writePsd } from "ag-psd";
import { psdBytesToVooFile } from "../../src/canvas/store/psd_to_voo.js";
import { buildPsd, encodePsd } from "../../src/canvas/editor/psd_export.js";
import { formatSaveLosses } from "../../src/canvas/store/save_formats.js";
import { isValidVooFile } from "../../electron/voo_format.js";

/** ag-psd pixel data for a solid-colour layer. */
function solidPixels(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

/**
 * Node has no DOM canvas. ag-psd needs one to decode layers, and the editor
 * needs one to encode PNGs, so both are replaced with minimal fakes.
 */
function installCanvasStubs() {
  globalThis.ImageData = class {
    constructor(data, width, height) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  };
  const makeImageData = (width, height) =>
    new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
  initializeCanvas(
    (width, height) => ({
      width,
      height,
      getContext: () => ({
        putImageData() {},
        createImageData: makeImageData,
      }),
    }),
    makeImageData,
  );
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ putImageData() {}, save() {}, restore() {}, translate() {}, fillText() {}, getImageData: (_x, _y, w, h) => solidPixels(w, h, [0, 0, 0, 0]), measureText: str => ({ width: str.length * 8 }) }),
      toDataURL: () => "data:image/png;base64,AAAA",
    }),
  };
}

function buildSamplePsdBytes() {
  const psd = {
    width: 40,
    height: 30,
    children: [
      {
        name: "Base",
        left: 10,
        top: 5,
        opacity: 0.5,
        blendMode: "multiply",
        imageData: solidPixels(10, 10, [255, 0, 0, 255]),
      },
      {
        name: "Folder",
        opened: true,
        children: [
          {
            name: "Inside",
            left: 20,
            top: 15,
            imageData: solidPixels(4, 4, [0, 255, 0, 255]),
          },
        ],
      },
      {
        name: "Hidden",
        hidden: true,
        left: 0,
        top: 0,
        imageData: solidPixels(2, 2, [0, 0, 255, 255]),
      },
    ],
  };
  return new Uint8Array(writePsd(psd));
}

describe("psdBytesToVooFile", () => {
  beforeAll(installCanvasStubs);
  afterAll(() => {
    delete globalThis.document;
    delete globalThis.ImageData;
  });

  it("builds a valid v1 .voo envelope with the PSD canvas size", () => {
    const vooFile = psdBytesToVooFile(buildSamplePsdBytes());

    expect(isValidVooFile(vooFile)).toBe(true);
    expect(vooFile.version).toBe(1);
    expect(vooFile.document.width).toBe(40);
    expect(vooFile.document.height).toBe(30);
  });

  it("turns every pixel layer into an image node with its own asset", () => {
    const { document, images } = psdBytesToVooFile(buildSamplePsdBytes());
    const imageNodes = document.nodes.filter((node) => node.kind === "image");

    expect(imageNodes.map((node) => node.name).sort()).toEqual([
      "Base",
      "Hidden",
      "Inside",
    ]);
    for (const node of imageNodes) {
      expect(images[node.imageId]).toBe("data:image/png;base64,AAAA");
    }
  });

  it("keeps folders as group nodes and links their members by parentId", () => {
    const { document } = psdBytesToVooFile(buildSamplePsdBytes());
    const group = document.nodes.find((node) => node.kind === "group");
    const inside = document.nodes.find((node) => node.name === "Inside");

    expect(group.name).toBe("Folder");
    expect(inside.parentId).toBe(group.id);
    expect(document.nodes.find((node) => node.name === "Base").parentId).toBeUndefined();
  });

  it("carries position, visibility, opacity and blend mode over", () => {
    const { document } = psdBytesToVooFile(buildSamplePsdBytes());
    const base = document.nodes.find((node) => node.name === "Base");
    const hidden = document.nodes.find((node) => node.name === "Hidden");

    expect({ x: base.x, y: base.y, width: base.width, height: base.height }).toEqual({
      x: 10,
      y: 5,
      width: 10,
      height: 10,
    });
    // PSD stores opacity as 8 bits, so 0.5 comes back as 128/255.
    expect(base.opacity).toBeCloseTo(0.5, 2);
    expect(base.blendMode).toBe("multiply");
    expect(hidden.visible).toBe(false);
  });

  it("keeps the first PSD record underneath later paint layers, including inside groups", () => {
    const { document } = psdBytesToVooFile(buildSamplePsdBytes());
    const names = document.nodes.filter(node => node.kind === "image").map(node => node.name);
    expect(names).toEqual(["Base", "Inside", "Hidden"]);
  });

  it("writes the solid page below the design and retains a hidden folder's layers", () => {
    const { document } = psdBytesToVooFile(buildSamplePsdBytes());
    const folder = document.nodes.find(node => node.kind === "group");
    Object.assign(folder, { visible: false, opacity: 0.75, blendMode: "multiply" });
    document.backgroundColor = "#112233";
    const psd = buildPsd({ doc: document, renderNode: () => ({ imageData: solidPixels(1, 1, [0, 0, 0, 255]) }) });
    expect(psd.children.map(layer => layer.name)).toEqual(["Background", "Base", "Folder", "Hidden"]);
    expect(psd.children[2]).toMatchObject({
      hidden: true, opacity: 0.75, blendMode: "multiply", children: [{ name: "Inside" }],
    });
  });

  it("opens the composite of a flattened RGB PSD as an editable bitmap", () => {
    // Independent 1x1 RGB PSD, no resources or layer records, raw planar pixels.
    const bytes = Uint8Array.from([
      56, 66, 80, 83, 0, 1, 0, 0, 0, 0, 0, 0, 0, 3,
      0, 0, 0, 1, 0, 0, 0, 1, 0, 8, 0, 3,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 216, 79, 50,
    ]);
    const { document, images } = psdBytesToVooFile(bytes);
    expect(document.nodes).toMatchObject([{ kind: "image", x: 0, y: 0, width: 1, height: 1 }]);
    expect(images[document.nodes[0].imageId]).toMatch(/^data:image\/png/);
  });

  it("opens uniform point type as editable text at its Photoshop baseline", () => {
    const text = {
      text: "Hello\nWorld", transform: [1, 0, 0, 1, 20, 50],
      style: {
        font: { name: "Inter-BoldItalic" }, fontSize: 20, tracking: 50, underline: true,
        autoLeading: false, leading: 26, fillColor: { r: 17, g: 34, b: 51 },
      },
    };
    const children = [{ name: "Folder", children: [{ name: "Type", text }] }];
    const file = psdBytesToVooFile(new Uint8Array(writePsd({ width: 120, height: 100, children })));
    const layer = file.document.nodes.find(n => n.name === "Type");
    expect(layer).toMatchObject({
      kind: "text", text: "Hello\nWorld", fontSize: 20, fontWeight: "700",
      italic: true, underline: true, letterSpacing: 1, lineHeight: 1.3, fill: "#112233",
      x: 20, y: 31, parentId: file.document.nodes.find(n => n.name === "Folder")?.id,
    });
    expect(layer.fontFamily).toContain("Inter");
  });

  it("saves edited point text as a native PSD type layer with a cached preview", () => {
    const text = {
      text: "Original", transform: [1, 0, 0, 1, 20, 50],
      style: { font: { name: "Inter-Regular" }, fontSize: 20, fillColor: { r: 0, g: 0, b: 0 } },
    };
    const input = writePsd({ width: 120, height: 100, children: [{ name: "Title", text }] });
    const { document } = psdBytesToVooFile(new Uint8Array(input));
    const node = document.nodes[0];
    Object.assign(node, { text: "Edit", width: 32, fill: "#001020", fontSize: 24 });
    const losses = sceneDoc => formatSaveLosses("psd", { pageCount: 1, sceneDoc });
    expect(losses(document)).toEqual([]);
    expect(losses({ nodes: [{ ...node, boxWidth: 130 }] })[0].params.count).toBe(1);
    const imageData = solidPixels(32, 28, [0, 0, 0, 0]);
    const bytes = new Uint8Array(encodePsd(buildPsd({ doc: document, renderNode: () => ({ imageData }) })));
    const layer = readPsd(bytes, { useImageData: true }).children[0];
    expect(layer.text).toMatchObject({ text: "Edit", style: { fontSize: 24, font: { name: "Inter-Regular" } } });
    expect(layer.imageData.width).toBe(32);
    expect(psdBytesToVooFile(bytes).document.nodes[0]).toMatchObject({
      kind: "text", text: "Edit", fill: "#001020", x: node.x, y: node.y,
    });
    const mismatched = buildPsd({ doc: document, renderNode: () => ({ imageData: solidPixels(32, 28, [255, 0, 0, 255]) }) });
    expect(psdBytesToVooFile(new Uint8Array(encodePsd(mismatched))).document.nodes[0].kind).toBe("image");
  });

  it("keeps uniform point type editable when the source glyph mask differs from local font rendering", () => {
    const source = { text: "Original", shapeType: "point", transform: [1, 0, 0, 1, 15, 32],
      style: { font: { name: "ArialMT" }, fontSize: 13, fillColor: { r: 0, g: 0, b: 0 } } };
    const imageData = solidPixels(4, 2, [0, 0, 0, 0]);
    imageData.data[3] = 57;
    imageData.data[7] = 255;
    const file = psdBytesToVooFile(writePsd({ width: 80, height: 50,
      children: [{ name: "Type", left: 15, top: 23, text: source, imageData }] }));
    const [node] = file.document.nodes;
    expect(node).toMatchObject({ kind: "text", text: "Original", psdFont: { name: "ArialMT" },
      psdTextPixels: { width: 4, height: 2 } });
    expect(formatSaveLosses("fig", { pageCount: 1, sceneDoc: file.document }))
      .toContainEqual({ key: "fig.save.lossPsdTextPixels", params: { count: 1 } });
    const [layer] = readPsd(encodePsd(buildPsd({ doc: file.document,
      renderNode: () => ({ imageData }) })), { useImageData: true }).children;
    expect(layer.text.text).toBe("Original");
    expect(layer.text.transform).toEqual([1, 0, 0, 1, 15, 32]);
  });

  it("retains the original pixels for type with a nonuniform transform", () => {
    const text = { text: "Tilt", transform: [1, 0.5, 0, 1, 20, 50] };
    const children = [{ name: "Warped type", text, imageData: solidPixels(8, 8, [1, 2, 3, 255]) }];
    const file = psdBytesToVooFile(new Uint8Array(writePsd({ width: 120, height: 100, children })));
    expect(file.document.nodes[0].kind).toBe("image");
    expect(file.images[file.document.nodes[0].imageId]).toBeTruthy();
  });

  it("round-trips neutral and edited global adjustments, including a document-space mask", () => {
    const maskPixels = solidPixels(2, 1, [128, 128, 128, 255]);
    const layers = [
      { name: "Photo", imageData: solidPixels(4, 3, [20, 30, 40, 255]) },
      { name: "Light", hidden: true, opacity: 0.6, adjustment: { type: "brightness/contrast" },
        mask: { left: 1, top: 2, defaultColor: 255, imageData: maskPixels } },
      { name: "Negative", adjustment: { type: "invert" } },
    ];
    const original = psdBytesToVooFile(writePsd({ width: 4, height: 3, children: layers }));
    const [photo, light, invert] = original.document.nodes;
    expect(photo.kind).toBe("image");
    expect(light).toMatchObject({ kind: "adjustment", adjustmentKind: "brightness",
      width: 4, height: 3, x: 0, y: 0, visible: false, opacity: 0.6,
      adjustments: { brightness: { enabled: true, value: 0 }, contrast: { enabled: true, value: 0 } } });
    expect(original.assets[light.maskId]).toMatch(/^data:image\/png/);
    expect(invert).toMatchObject({ kind: "adjustment", adjustments: { invert: { enabled: true } } });
    const documentMask = solidPixels(4, 3, [255, 255, 255, 255]);
    documentMask.data.set(maskPixels.data, 9 * 4);
    function save() {
      return encodePsd(buildPsd({ doc: original.document,
        renderNode: () => ({ imageData: layers[0].imageData }),
        renderAdjustmentMask: () => documentMask,
      }));
    }
    let native = readPsd(save(), { useImageData: true }).children[1];
    expect(native).toMatchObject({ hidden: true, opacity: 0.6, adjustment: {
      type: "brightness/contrast", brightness: 0, contrast: 0,
    } });
    expect(native.mask).toMatchObject({ left: 0, top: 0, right: 4, bottom: 3 });
    expect(Array.from(native.mask.imageData.data)).toEqual(Array.from(documentMask.data));
    light.adjustments.brightness.value = 25;
    light.adjustments.contrast.value = -12;
    const reopened = psdBytesToVooFile(save()).document.nodes;
    expect(reopened.map(n => n.name)).toEqual(["Photo", "Light", "Negative"]);
    expect(reopened[1].adjustments).toMatchObject({ brightness: { value: 25 }, contrast: { value: -12 } });
  });

  it("keeps a global adjustment editable inside the editor's exported page frame", () => {
    const photo = { name: "Photo", imageData: solidPixels(2, 2, [25, 35, 45, 255]) };
    const negative = { name: "Negative", adjustment: { type: "invert" } };
    const folder = { name: "Page", blendMode: "pass through", children: [photo, negative] };
    const file = psdBytesToVooFile(writePsd({ width: 2, height: 2, children: [folder] }));
    const [page, , adjustment] = file.document.nodes;
    expect(adjustment).toMatchObject({ kind: "adjustment", adjustmentKind: "invert", parentId: page.id });
    const saved = encodePsd(buildPsd({ doc: file.document, renderNode: () => ({ imageData: photo.imageData }) }));
    const reopened = psdBytesToVooFile(saved).document.nodes;
    expect(reopened[2]).toMatchObject({ kind: "adjustment", parentId: reopened[0].id });
  });

  it("does not turn a clipped PSD adjustment into a global effect", () => {
    const children = [
      { name: "Base", imageData: solidPixels(2, 2, [40, 50, 60, 255]) },
      { name: "Clip", clipping: true, adjustment: { type: "invert" } },
    ];
    const { document } = psdBytesToVooFile(writePsd({ width: 4, height: 4, children }));
    const [base, clip] = document.nodes;
    expect(clip).toMatchObject({ kind: "adjustment", clipTo: base.id, adjustmentKind: "invert" });
    const bytes = encodePsd(buildPsd({ doc: document, renderNode: () => ({ imageData: children[0].imageData }) }));
    expect(readPsd(bytes, { useImageData: true }).children[1].clipping).toBe(true);
    const reopened = psdBytesToVooFile(bytes).document.nodes;
    expect(reopened[1].clipTo).toBe(reopened[0].id);
  });

  it("retains master hue without applying unsupported ranged edits globally", () => {
    const color = { hue: 124, saturation: 0, lightness: 0 };
    const base = { name: "Base", imageData: solidPixels(2, 2, [255, 0, 0, 255]) };
    const layer = { name: "Color", clipping: true, adjustment: { type: "hue/saturation", master: color } };
    const read = (children) => psdBytesToVooFile(writePsd({width: 2, height: 2, children})).document.nodes;
    const nodes = read([base, layer]);
    expect(nodes[1]).toMatchObject({ clipTo: nodes[0].id, adjustments: { hue: { value: 124 } } });
    expect(read([base, { ...layer, adjustment: { ...layer.adjustment, reds: color } }])).toHaveLength(1);
  });

  it("fails fast on bytes that are not a PSD", () => {
    expect(() => psdBytesToVooFile(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});
