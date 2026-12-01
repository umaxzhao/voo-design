import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { vectorizeImage } from "../../src/canvas/agent/canvas-tools-image-assets.js";
import { requestUnlimitedSvg } from "../../src/canvas/agent/unlimited-svg-client.js";
import { createSvgLayerActions } from "../../src/canvas/editor/svg-layer-actions.js";
import { createDocument, createImageNode } from "../../src/canvas/editor/scene_model.js";
import { useDesignStore } from "../../src/store/design_store.js";

vi.mock("../../src/canvas/agent/unlimited-svg-client.js", () => ({ requestUnlimitedSvg: vi.fn() }));

const svg = '<svg viewBox="-100 50 1000 1000"><rect x="-100" y="50" width="1000" height="200" fill="#808080"/><g id="Ink"><g id="Items"><rect x="0" y="350" width="100" height="50" rx="10" fill="#334455" stroke="#000" stroke-width="10"/><path d="M-110 290 Q-45 260 900 320" fill="none" stroke="red"/><text x="40" y="430" font-size="30">Ink</text></g></g></svg>';
const result = { svg, contentBox: { x: 0, y: 0.25, width: 1, height: 0.5 } };
const bitmap = { data: new Uint8ClampedArray(20 * 10 * 4), width: 20, height: 10 };
let doc, before, editor, commits, source, projectId;
const invoke = (args = {}, context = {}) => vectorizeImage({ layerId: source.id, method: "unlimited-svg", ...args },
  { editor, decodeImage: async () => bitmap, ...context });

beforeEach(() => {
  vi.clearAllMocks();
  projectId = useDesignStore.getState().activeDocumentId;
  source = { ...createImageNode({ x: 12, y: 20, width: 200, height: 100 }), src: "data:image/png;base64,raw" };
  before = doc = { ...createDocument(1200, 800), nodes: [source] };
  commits = [];
  const setDoc = next => { commits.push(doc); doc = next; };
  const select = vi.fn(), selectExactly = vi.fn();
  editor = { getDoc: () => doc, selectExactly, exportNodePng: vi.fn(() => "data:image/png;base64,edited"),
    ...createSvgLayerActions({ getDoc: () => doc, setDoc, select, selectExactly }) };
  vi.stubGlobal("window", { __vooEditor: editor, __vooStore: { activeDocumentId: "one" } });
  requestUnlimitedSvg.mockResolvedValue(result);
});
afterEach(() => {
  useDesignStore.setState({activeDocumentId: projectId});
  vi.unstubAllGlobals();
});

it("places a clipped editable frame using the image area, native text, curves, named groups and one undo entry", async () => {
  const decodeImage = vi.fn(async () => bitmap);
  const response = await invoke({}, { decodeImage });
  expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,edited");
  expect(requestUnlimitedSvg).toHaveBeenCalledWith(bitmap, { signal: expect.any(AbortSignal) });
  expect(doc.nodes[0]).toBe(source);
  const frame = doc.nodes.find(n => n.id === response.groupId);
  expect(frame).toMatchObject({ x: 252, y: 20, width: 200, height: 100, isFrame: true, clipContent: true });
  const rect = doc.nodes.find(n => n.fill === "#334455");
  expect(rect).toMatchObject({ x: 272, y: 30, width: 20, height: 10, cornerRadius: 2, strokeWidth: 2 });
  expect(doc.nodes.find(n => n.fill === "#808080")).toBeUndefined();
  expect(doc.nodes.find(n => n.id === rect.parentId)).toMatchObject({ name: "Items", parentId: doc.nodes.find(n => n.name === "Ink").id });
  expect(doc.nodes.find(n => n.kind === "text")).toMatchObject({ text: "Ink", fontSize: 6 });
  expect(doc.nodes.find(n => n.kind === "path").points.some(point => point.in || point.out)).toBe(true);
  expect(response.layerIds).toHaveLength(3);
  expect(commits).toEqual([before]);
  doc = commits.pop();
  expect(doc.nodes).toEqual([source]);
});

it("maps portrait inputs and sparse artwork from viewport coordinates rather than its ink bounds", async () => {
  requestUnlimitedSvg.mockResolvedValue({ svg: '<svg viewBox="20 10 800 800"><circle cx="420" cy="410" r="10" fill="blue"/></svg>',
    contentBox: { x: 0.25, y: 0, width: 0.5, height: 1 } });
  const response = await invoke({ x: 0, y: 0, height: 400 }, { decodeImage: async () => ({ ...bitmap, width: 10, height: 20 }) });
  expect(response).toMatchObject({ x: 0, y: 0, width: 200, height: 400 });
  expect(doc.nodes.find(n => n.kind === "ellipse")).toMatchObject({ x: 95, y: 195, width: 10, height: 10 });
});

it.each([
  '<g id="Empty"/>', '<script/>', '<use href="https://example.com/art.svg#x"/>',
  '<path d="M0 0L1 1" onclick="ignored()"/>', '<rect width="12" height="12" fill="url(https://example.com/p)"/>',
  '<defs><clipPath id="pad"><rect width="20" height="20"/></clipPath></defs><rect x="50" y="300" width="50" height="50" clip-path="url(#pad)"/>',
  '<rect x="0" y="0" width="10" height="12"/>', '<defs><g id="bad"><use href="#bad"/></g></defs><use href="#bad"/>',
])("rejects unsafe, unsupported or empty artwork without creating history (%s)", async content => {
  requestUnlimitedSvg.mockResolvedValue({ ...result, svg: '<svg viewBox="0 0 1000 1000">'+content+'</svg>' });
  await expect(invoke()).rejects.toMatchObject({ code: "agentVectorEmpty" });
  expect(requestUnlimitedSvg).toHaveBeenCalledOnce();
  expect(commits).toHaveLength(0);
});

it.each(["abort","close","switch","store-switch","delete"])("drops a pending reply after %s", async reason => {
  const controller = new AbortController();
  requestUnlimitedSvg.mockImplementation(async () => {
    if (reason === "abort") controller.abort();
    if (reason === "close") window.__vooEditor = null;
    if (reason === "switch") window.__vooStore.activeDocumentId = "two";
    if (reason === "store-switch") useDesignStore.setState({ activeDocumentId: "other-tab" });
    if (reason === "delete") doc = { ...doc, nodes: [] };
    return result;
  });
  await expect(invoke({}, { signal: controller.signal })).rejects.toThrow();
  expect(requestUnlimitedSvg).toHaveBeenCalledOnce();
  expect(commits).toHaveLength(0);
});

it("rejects unknown methods before contacting a model", async () => {
  await expect(invoke({ method: "remote" })).rejects.toMatchObject({ code: "agentInvalidArgs" });
  expect(requestUnlimitedSvg).not.toHaveBeenCalled();
});

it("requires an image layer before rendering or sending artwork", async () => {
  doc = { ...doc, nodes: [{ ...source, kind: "group" }] };
  await expect(invoke()).rejects.toThrow(/image layer/i);
  expect(editor.exportNodePng).not.toHaveBeenCalled();
  expect(requestUnlimitedSvg).not.toHaveBeenCalled();
});

it("keeps the source-aspect gallery wrapper, including the nested SVG transform, while reporting unsupported paints", async () => {
  requestUnlimitedSvg.mockResolvedValue({ ...result, svg: '<svg viewBox="0 0 200 100"><defs><pattern id="tiles"/><filter id="shadow"><feDropShadow/></filter></defs><g transform="translate(0 -50) scale(.2)"><svg viewBox="0 0 1000 1000" width="1000" height="1000"><rect x="100" y="300" width="100" height="50" fill="red" filter="url(#shadow)"/><rect width="1000" height="1000" fill="url(#tiles)"/></svg></g></svg>' });
  const saved = await invoke({ x: 0, y: 0 });
  expect(doc.nodes.find(n => n.fill === "red")).toMatchObject({ x: 20, y: 10, width: 20, height: 10 });
  expect(saved.warnings).toEqual(expect.arrayContaining([expect.stringContaining("filter"), expect.stringContaining("pattern")]));
});

it("sends the rendered source layer including its edits", async () => {
  editor.exportSelectionPng = vi.fn(() => ({ dataUrl: "data:image/png;base64,composited", bounds: { x: 62, y: -30, width: 100, height: 200 } }));
  const decodeImage = vi.fn(async () => bitmap);
  const placed = await invoke({}, { decodeImage });
  expect(placed).toMatchObject({ x: 202, y: -30, width: 100 });
  expect(editor.exportSelectionPng).toHaveBeenCalledWith([source.id]);
  expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,composited");
});

it.each(["switch-back", "delete-undo"])("cancels a stale request even when the original target returns (%s)", async reason => {
  let notify;
  const off = vi.fn();
  editor.subscribeRender = listener => { notify = listener; return off; };
  requestUnlimitedSvg.mockImplementation(async () => {
    if (reason === "switch-back") {
      useDesignStore.setState({activeDocumentId: "other-tab"});
      useDesignStore.setState({activeDocumentId: projectId});
    } else {
      doc = { ...doc, nodes: [] };
      notify();
      doc = before;
    }
    return result;
  });
  await expect(invoke()).rejects.toMatchObject({ name: "AbortError" });
  expect(off).toHaveBeenCalledOnce();
  expect(commits).toHaveLength(0);
});
