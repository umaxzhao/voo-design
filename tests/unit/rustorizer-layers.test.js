import { beforeEach, expect, it, vi } from "vitest";
import { vectorizeImage } from "../../src/canvas/agent/canvas-tools-image-assets.js";
import { runLocalVectorize } from "../../src/canvas/editor/local_vectorize.js";
import { createDocument, createImageNode } from "../../src/canvas/editor/scene_model.js";
import { createSvgLayerActions } from "../../src/canvas/editor/svg-layer-actions.js";

vi.mock("../../src/canvas/editor/local_vectorize.js", () => ({ runLocalVectorize: vi.fn() }));

const svg = `<svg viewBox="0 0 100 50"><defs>
  <linearGradient id="ink"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
  <filter id="soft"><feGaussianBlur stdDeviation="2"/></filter>
  </defs><g id="Shape" filter="url(#soft)"><circle cx="25" cy="15" r="10" fill="url(#ink)"/>
  <path d="M 45 10 C 50 0 60 0 65 10 L 65 28 Z" fill="#ff0000"/></g></svg>`;
let editor, source, before, document, commits;

beforeEach(() => {
  vi.resetAllMocks();
  runLocalVectorize.mockResolvedValue({ svg, width: 100, height: 50 });
  source = createImageNode({ x: 10, y: 20, width: 200, height: 100 });
  before = document = { ...createDocument(800, 600), nodes: [source] };
  commits = [];
  const getDoc = () => document;
  const setDoc = (next) => { commits.push(document); document = next; };
  const selectExactly = vi.fn();
  editor = { getDoc, selectExactly,
    exportSelectionPng: () => ({ dataUrl: "data:image/png;base64,AQID", bounds: source }),
    ...createSvgLayerActions({ getDoc, setDoc, selectExactly }),
  };
});

it("turns rendered image bytes into an editable frame with a gradient, curve and blur in one undo entry", async () => {
  const result = await vectorizeImage({ layerId: source.id, method: "rustorizer" }, { editor });
  expect(runLocalVectorize).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), {}, expect.any(Object));
  expect(result).toMatchObject({ x: 250, y: 20, width: 200, height: 100, paths: 1 });
  const group = document.nodes.find(node => node.name === "Shape");
  expect(group).toMatchObject({ parentId: result.groupId, layerBlur: 4 });
  expect(document.nodes.find(node => node.kind === "ellipse")).toMatchObject({
    parentId: group.id, x: 280, y: 30, width: 40, height: 40, fill: expect.stringMatching(/^linear-gradient\(/),
  });
  expect(document.nodes.find(node => node.kind === "path").points.some(point => point.in || point.out)).toBe(true);
  expect(result.layerIds).toHaveLength(2);
  expect(commits).toEqual([before]);
  document = commits.pop();
  expect(document.nodes).toEqual([source]);
});

it("keeps the document intact if the trace returns after cancellation", async () => {
  const controller = new AbortController();
  runLocalVectorize.mockImplementation(async () => {
    controller.abort();
    return { svg };
  });
  await expect(vectorizeImage({ layerId: source.id, method: "rustorizer" }, { editor, signal: controller.signal }))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(document).toBe(before);
  expect(commits).toHaveLength(0);
});
