import { describe, expect, it, vi } from "vitest";
import { createClipboard } from "../../src/canvas/editor/editor_clipboard.js";
import { pasteLayerNodes } from "../../src/canvas/editor/layer-paste.js";

const shape = { kind: "rect", id: "shared", x: 10, y: 20, width: 20, height: 30, fill: "#123456" };
const frame = { ...shape, kind: "group", isFrame: true, x: 100, y: 200, width: 200, height: 100 };
const destination = { canvasId: "target", nodes: [frame] };

describe("internal layer clipboard boundaries", () => {
  it("distinguishes a destination Frame from a copied layer with the same id", () => {
    const { doc, selectedIds } = pasteLayerNodes(destination, { sourceCanvasId: "source", nodes: [shape] }, [frame.id]);
    const copy = doc.nodes[1];
    expect(copy).toMatchObject({ parentId: frame.id, x: 190, y: 235 });
    expect(selectedIds).toEqual([copy.id]);
    expect(doc.nodes[0]).toEqual(frame);
  });

  it("does not reattach external references in another editor of the same saved canvas", async () => {
    const source = { canvasId: "target", nodes: [{ ...shape, parentId: "folder", clipTo: "base" }] };
    const target = { canvasId: "target", nodes: [{ ...frame, id: "folder" }, { ...shape, parentId: "folder", id: "base" }] };
    const editor = (doc, ids) => createClipboard({ getDoc: () => doc, setDoc: next => { doc.nodes = next.nodes; },
      selection: { getIds: () => ids }, getPixelSelection: () => null, selectMany: vi.fn() });
    await editor(source, [shape.id]).copy();
    expect(editor(target, []).paste()).toBe(true);
    expect(target.nodes.at(-1)).toMatchObject({ parentId: null, clipTo: null });
  });

  it.each([
    ["unknown layer kind", [shape, { ...shape, id: "other", kind: "invalid" }]],
    ["duplicate ids", [shape, { ...shape }]],
    ["missing id", [shape, { ...shape, id: "" }]],
    ["invalid coordinate", [shape, { ...shape, id: "other", x: Infinity }]],
    ["parent cycle", [{ ...shape, parentId: "other" }, { ...shape, id: "other", parentId: shape.id }]],
  ])("rejects the full batch for %s", (_, nodes) => {
    expect(pasteLayerNodes(destination, { sourceCanvasId: "source", nodes }, [])).toBeNull();
    expect(destination.nodes).toEqual([frame]);
  });

  it("does not remove the previous copy or a partial selection when cut cannot serialize", async () => {
    const bad = { ...shape, id: "broken", fill: "#000000" };
    let ids = [shape.id];
    const removeIds = vi.fn();
    const setDoc = vi.fn();
    const clipboard = createClipboard({ getDoc: () => ({ canvasId: "source", nodes: [shape, bad] }),
      selection: { getIds: () => ids }, getPixelSelection: () => null, selectMany: vi.fn(), removeIds, setDoc });
    await clipboard.copy();
    ids = [shape.id, bad.id];
    bad.x = Infinity;
    expect(await clipboard.cut()).toBe(false);
    bad.x = 0;
    bad.circular = bad;
    ids = [bad.id];
    expect(await clipboard.cut()).toBe(false);
    expect(removeIds).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
    expect(clipboard.paste()).toBe(true);
    expect(setDoc.mock.calls[0][0].nodes.at(-1).fill).toBe(shape.fill);
  });
});
