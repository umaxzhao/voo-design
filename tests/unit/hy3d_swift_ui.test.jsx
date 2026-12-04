if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.document === "undefined") globalThis.document = { body: {} };
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react-dom", async (original) => ({
  ...(await original()),
  createPortal: (node) => node,
}));

const dbMocks = vi.hoisted(() => ({
  putImage: vi.fn(async () => true),
  deleteImage: vi.fn(async () => true),
  getImageBlob: vi.fn(async () => null),
}));

vi.mock("../../src/canvas/store/db.js", () => dbMocks);

import ImageTo3dModal from "../../src/canvas/components/image_to_3d_modal.jsx";
import SettingsHy3dSwift from "../../src/canvas/components/settings_hy3d_swift.jsx";
import { EditorAiMenuSection } from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";
import { importEditorModel3dFile } from "../../src/canvas/components/editor_media_import.js";
import { setEditorEngineReady } from "../../src/canvas/editor-engine-events.js";
import { glbBase64ToBlob } from "../../src/shared/hy3d_swift_client.js";

function buildMinimalGlb() {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint16Array([0, 1, 2, 0]);
  const binLen = positions.byteLength + indices.byteLength;
  const binBuf = Buffer.alloc(binLen);
  Buffer.from(positions.buffer).copy(binBuf, 0);
  Buffer.from(indices.buffer).copy(binBuf, positions.byteLength);

  const gltf = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  };
  let jsonStr = JSON.stringify(gltf);
  while (Buffer.byteLength(jsonStr, "utf8") % 4 !== 0) jsonStr += " ";
  const jsonBuf = Buffer.from(jsonStr, "utf8");
  const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonBuf.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  const binOff = 20 + jsonBuf.byteLength;
  out.writeUInt32LE(binBuf.byteLength, binOff);
  out.writeUInt32LE(0x004e4942, binOff + 4);
  binBuf.copy(out, binOff + 8);
  return out;
}

afterEach(() => {
  vi.clearAllMocks();
  delete globalThis.window.vooDesktop;
});

describe("Hunyuan3D-Swift UI & canvas import", () => {
  it("renders ImageTo3dModal with shape-small default and no high-memory warning initially", () => {
    const html = renderToStaticMarkup(
      <ImageTo3dModal open onClose={() => {}} />,
    );
    expect(html).toContain('data-testid="image-to-3d-modal"');
    expect(html).toContain('data-testid="hy3d-mode-select"');
    expect(html).toContain('data-testid="hy3d-slot-select"');
    expect(html).toContain('data-testid="hy3d-file-input"');
    expect(html).toContain('data-testid="hy3d-generate-btn"');
    expect(html).toContain('value="shape" selected=""');
    expect(html).toContain('value="shape-small" selected=""');
    expect(html).not.toContain('data-testid="hy3d-high-memory-warning"');
  });

  it("renders SettingsHy3dSwift with binary & external weights path configuration", () => {
    const html = renderToStaticMarkup(<SettingsHy3dSwift />);
    expect(html).toContain('data-testid="hy3d-swift-settings"');
    expect(html).toContain('data-testid="hy3d-binary-path-input"');
    expect(html).toContain('data-testid="hy3d-weights-dir-input"');
    expect(html).toContain('data-testid="hy3d-slot-shape-small"');
    expect(html).toContain('data-testid="hy3d-slot-paint-large"');
    expect(html).toContain("/Volumes/TD/models/hunyuan3d-mlx");
  });

  it("exposes Image to 3D entry in EditorAiMenuSection", () => {
    const html = renderToStaticMarkup(
      <EditorAiMenuSection onImageTo3d={() => {}} onDone={() => {}} />,
    );
    expect(html).toContain('data-testid="more-image-to-3d"');
  });

  it("imports a valid GLB buffer into the editor canvas as a model3d layer", async () => {
    const glbBase64 = buildMinimalGlb().toString("base64");
    const blob = glbBase64ToBlob(glbBase64);

    const doc = { width: 1024, height: 1024, canvasId: "canvas-1", nodes: [] };
    const setDoc = vi.fn((next) => {
      doc.nodes = next.nodes;
    });
    const selectExactly = vi.fn();
    const fakeEngine = {
      isDisposed: () => false,
      getDocumentSession: () => 1,
      getDocument: () => doc,
      setDoc,
      selectExactly,
    };
    setEditorEngineReady(fakeEngine, true);

    const imported = await importEditorModel3dFile(fakeEngine, blob, {
      name: "chair-3d.glb",
      modelMeta: { vertices: 3, faces: 1, mode: "shape", modelSlot: "shape-small" },
    });

    expect(imported?.nodeId).toBeTruthy();
    expect(imported?.assetId).toMatch(/^model3d-/);
    expect(dbMocks.putImage).toHaveBeenCalledTimes(1);
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(doc.nodes).toHaveLength(1);
    expect(doc.nodes[0]).toMatchObject({
      kind: "model3d",
      name: "chair-3d",
      assetId: imported.assetId,
    });
    expect(doc.nodes[0].model.vertices).toBe(3);
    expect(doc.nodes[0].model.faces).toBe(1);
    expect(selectExactly).toHaveBeenCalledWith([imported.nodeId]);
  });
});
