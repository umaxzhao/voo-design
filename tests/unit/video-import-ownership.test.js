import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEditorEngineReady } from "../../src/canvas/editor-engine-events.js";
import { importEditorMediaFile } from "../../src/canvas/components/editor_media_import.js";
import { deleteImage, putImage } from "../../src/canvas/store/db.js";

vi.mock("../../src/canvas/store/db.js", () => ({ putImage: vi.fn(), deleteImage: vi.fn() }));
const clip = new File(["local bytes"], "clip.webm", { type: "video/webm" });

function fixture() {
  let doc = { canvasId: "first", width: 200, height: 100, nodes: [] };
  let session = 0;
  const engine = {
    getDocument: () => doc, getDocumentSession: () => session,
    setDoc: next => { doc = next; }, selectExactly: vi.fn(),
    reopen: () => { session += 1; },
  };
  setEditorEngineReady(engine, true);
  return engine;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("document", { createElement: () => ({
    videoWidth: 96, videoHeight: 64, removeAttribute() {}, load() {},
    set src(value) { queueMicrotask(() => this.onloadeddata?.()); },
  }) });
});
afterEach(() => vi.unstubAllGlobals());

describe("video import ownership", () => {
  it("cancels an in-flight decode when the live engine opens a new session", async () => {
    const engine = fixture();
    const pending = importEditorMediaFile(engine, clip);
    engine.reopen();
    await pending;
    expect(putImage).not.toHaveBeenCalled();
    expect(engine.getDocument().nodes).toEqual([]);
  });

  it("releases the staged asset if the document changes during persistence", async () => {
    const engine = fixture();
    putImage.mockImplementationOnce(async () => engine.setDoc({ ...engine.getDocument(), canvasId: "second" }));
    await importEditorMediaFile(engine, clip);
    expect(deleteImage).toHaveBeenCalledWith(putImage.mock.calls[0][0]);
    expect(engine.getDocument().nodes).toEqual([]);
  });

  it("retains the committed asset after a selection callback fails", async () => {
    const engine = fixture();
    engine.selectExactly.mockImplementationOnce(() => { throw new Error("selection failed"); });
    await expect(importEditorMediaFile(engine, clip)).rejects.toThrow("selection failed");
    expect(engine.getDocument().nodes[0].assetId).toBe(putImage.mock.calls[0][0]);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("replaces a drawn media region with a video while keeping its bounds", async () => {
    const engine = fixture();
    engine.setDoc({
      ...engine.getDocument(),
      nodes: [{ id: "media-region", kind: "rect", x: 14, y: 22, width: 180, height: 96 }],
    });

    await importEditorMediaFile(engine, clip, null, undefined, {
      replaceNodeId: "media-region",
      box: { x: 14, y: 22, width: 180, height: 96 },
    });

    expect(engine.getDocument().nodes).toHaveLength(1);
    expect(engine.getDocument().nodes[0]).toMatchObject({
      id: "media-region", kind: "video", x: 14, y: 22, width: 180, height: 96,
    });
  });
});
