import { expect, it } from 'vitest';
import { pictureKey, samePictureKey, pictureTransform, pictureCovers } from '../../src/canvas/editor/stage_picture_cache.js';
it('invalidates on document revision, page, size, DPR and theme changes', () => {
  const base = { doc: { id: 'page1', backgroundColor: '#fff' }, docVersion: '1:1', dpr: 1, stageWidth: 800, stageHeight: 600 };
  const key = pictureKey(base);
  expect(samePictureKey(key, pictureKey({ ...base }))).toBe(true);
  for (const change of [{ docVersion: '2:1' }, { docVersion: '1:2' }, { dpr: 2 }, { stageWidth: 900 }, { stageHeight: 700 },
    { doc: { ...base.doc, id: 'page2' } }, { doc: { ...base.doc, backgroundColor: '#000' } }]) {
    expect(samePictureKey(key, pictureKey({ ...base, ...change }))).toBe(false);
  }
});
it('transforms overscan around camera origin and detects exposed edges', () => {
  const camera = { zoom: 1, panX: 10, panY: 20 };
  const t = pictureTransform(camera, { zoom: 2, panX: 30, panY: 50 });
  expect(t).toEqual({ scale: 2, x: -310, y: -310 });
  expect(pictureCovers(t, 800, 600)).toBe(true);
  expect(pictureCovers(pictureTransform(camera, { ...camera, panX: 500 }), 800, 600)).toBe(false);
});

import { vi } from 'vitest';
import { drawCachedStage, releaseStagePictureCache } from '../../src/canvas/editor/stage_picture_cache.js';
import { createRectNode } from '../../src/canvas/editor/scene_model.js';
import { interactionBackdrop } from '../../src/canvas/editor/interaction_backdrop.js';

it('keeps the interaction tier when mixed media cannot use a tile cache', () => {
  const update = vi.spyOn(interactionBackdrop, 'update').mockImplementation(() => {});
  const release = vi.spyOn(interactionBackdrop, 'release').mockImplementation(() => {});
  try {
    const ctx = { canvas: {} };
    const paint = vi.fn();
    drawCachedStage(ctx, { cameraMoving: true, cullOffscreen: false }, paint);
    expect(update).toHaveBeenCalledWith(ctx, true);
    expect(release).not.toHaveBeenCalled();
    expect(paint).toHaveBeenCalledOnce();
    releaseStagePictureCache(ctx);
    expect(release).toHaveBeenCalledOnce();
  } finally { update.mockRestore(); release.mockRestore(); }
});

it('keeps split layers for large drag damage and invalidates changes above the selection', () => {
  const context = () => ({ canvas: { width: 800, height: 600 }, save() {}, restore() {}, setTransform() {}, clearRect() {},
    translate() {}, scale() {}, beginPath() {}, rect() {}, clip() {}, fillRect() {}, drawImage() {} });
  const ctx = context();
  vi.stubGlobal('document', { createElement: () => ({ getContext: context }) });
  try {
    const nodes = [createRectNode({}), createRectNode({}), createRectNode({})];
    const paint = vi.fn();
    const options = { doc: { width: 800, height: 600, nodes }, selectionNode: nodes[1],
      viewport: { zoom: 1, panX: 0, panY: 0 }, dpr: 1, stageWidth: 800, stageHeight: 600,
      cullOffscreen: true, previewMotion: true, docVersion: '1:1',
      dirtyRects: { x: 0, y: 0, width: 800, height: 600 } };
    drawCachedStage(ctx, options, paint);
    expect(paint.mock.calls.filter(c => c[1].artworkOnly).map(c => c[1].doc.nodes)).toEqual([[nodes[0]], [nodes[2]]]);
    const moved = { ...nodes[1], x: 90 };
    drawCachedStage(ctx, { ...options, doc: { ...options.doc, nodes: [nodes[0], moved, nodes[2]] },
      selectionNode: moved, docVersion: '2:1' }, paint);
    expect(paint.mock.calls.filter(c => c[1].artworkOnly)).toHaveLength(2);
    drawCachedStage(ctx, { ...options, doc: { ...options.doc, nodes: [nodes[0], moved, { ...nodes[2], fill: '#ff0000' }] },
      selectionNode: moved, docVersion: '3:1' }, paint);
    expect(paint.mock.calls.filter(c => c[1].artworkOnly)).toHaveLength(4);
  } finally { vi.unstubAllGlobals(); }
});



it('keeps translucent drag previews and filtered layer passes on the exact renderer', () => {
  const ctx = {};
  const paint = vi.fn();
  const options = { doc: { nodes: [createRectNode({ opacity: 0.5 })] }, viewport: { zoom: 1, panX: 0, panY: 0 },
    dpr: 1, stageWidth: 800, stageHeight: 600, cullOffscreen: true, previewMotion: true };
  drawCachedStage(ctx, options, paint);
  expect(paint).toHaveBeenLastCalledWith(ctx, options);
  const filtered = { ...options, cameraMoving: true, paintNodeIds: new Set() };
  drawCachedStage(ctx, filtered, paint);
  expect(paint).toHaveBeenLastCalledWith(ctx, filtered);
});



it('composites drag layers below, moving rectangle, above, then live overlays', () => {
  const events = [];
  const blits = [];
  const context = () => ({ canvas: { width: 800, height: 600 }, save() {}, restore() {}, setTransform() {}, clearRect() {},
    translate() {}, scale() {}, beginPath() {}, rect() {}, clip() {}, fillRect() { events.push('moving'); },
    drawImage(canvas, ...args) { events.push(canvas.label); blits.push(args); } });
  const ctx = context();
  let count = 0;
  vi.stubGlobal('document', { createElement: () => ({ label: ++count === 1 ? 'below' : 'above', getContext: context }) });
  try {
    const nodes = [createRectNode({}), createRectNode({}), createRectNode({})];
    const paint = (_, options) => { if (options.overlaysOnly) events.push('overlays'); };
    const options = { doc: { nodes }, selectionNode: nodes[1], viewport: { zoom: 1, panX: 0, panY: 0 },
      dpr: 1.25, stageWidth: 801, stageHeight: 601, cullOffscreen: true, previewMotion: true };
    drawCachedStage(ctx, options, paint);
    expect(blits).toEqual([
      [0, 0, 1001.25, 751.25, 0, 0, 801, 601],
      [0, 0, 1001.25, 751.25, 0, 0, 801, 601],
    ]);
    expect(events).toEqual(['below', 'moving', 'above', 'overlays']);
    releaseStagePictureCache(ctx);
  } finally { vi.unstubAllGlobals(); }
});

it('repaints when the cached root run carries no top-level node list', () => {
  const ctx = { canvas: { width: 800, height: 600 } };
  const paint = vi.fn();
  const base = { doc: { isCanvasRoot: true, width: 800, height: 600, nodes: [] },
    viewport: { zoom: 1, panX: 0, panY: 0 }, dpr: 1, stageWidth: 800, stageHeight: 600,
    cullOffscreen: true, docVersion: '1:1' };
  drawCachedStage(ctx, { ...base, artworkOnly: true, pageBackground: false }, paint);
  expect(paint).toHaveBeenCalledTimes(1);
  // Leaving the canvas-root mode makes the root-run entry ineligible; it holds
  // nodes only under rootRun, so the tile path must not read prior.nodes.
  drawCachedStage(ctx, { ...base, doc: { ...base.doc, isCanvasRoot: false }, previewMotion: true }, paint);
  expect(paint).toHaveBeenCalledTimes(2);
});

it('repaints small preview damage directly instead of allocating full-stage layers', () => {
  const ctx = {};
  const paint = vi.fn();
  const createElement = vi.fn();
  vi.stubGlobal('document', { createElement });
  try {
    const nodes = [createRectNode({ x: 50, y: 50 })];
    const options = { doc: { nodes }, selectionNode: nodes[0],
      viewport: { zoom: 1, panX: 0, panY: 0 }, dpr: 1,
      stageWidth: 800, stageHeight: 600, cullOffscreen: true,
      previewMotion: true, dirtyRects: { x: 10, y: 10, width: 100, height: 100 } };
    drawCachedStage(ctx, options, paint);
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint).toHaveBeenCalledWith(ctx, options);
    expect(createElement).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('reuses unchanged root runs and repaints only the moving subtree', () => {
  const contexts = [];
  const contextFor = canvas => ({ canvas, save() {}, restore() {}, setTransform() {}, clearRect() {}, drawImage() {} });
  const makeCanvas = () => {
    const canvas = { width: 800, height: 600, getContext: () => canvas.context };
    canvas.context = contextFor(canvas);
    contexts.push(canvas);
    return canvas;
  };
  const main = makeCanvas();
  const ctx = main.getContext('2d');
  const createElement = vi.fn(() => makeCanvas());
  vi.stubGlobal('document', { createElement });
  try {
    const nodes = [
      { id: 'a', kind: 'group', isFrame: true, opacity: 1 },
      { id: 'a-1', kind: 'rect', parentId: 'a', opacity: 1 },
      { id: 'b', kind: 'group', isFrame: true, opacity: 1 },
      { id: 'b-1', kind: 'rect', parentId: 'b', opacity: 1 },
      { id: 'c', kind: 'rect', opacity: 1 },
    ];
    const options = { doc: { isCanvasRoot: true, backgroundColor: 'transparent', nodes },
      viewport: { zoom: 1, panX: 0, panY: 0 }, dpr: 1, stageWidth: 800, stageHeight: 600,
      cullOffscreen: true, artworkOnly: true, pageBackground: false, docVersion: '1:1' };
    const paint = vi.fn();
    drawCachedStage(ctx, options, paint);
    expect(paint).toHaveBeenCalledWith(ctx, options);
    expect(createElement).toHaveBeenCalledTimes(0);

    const moved = nodes.map(node => ['b', 'b-1'].includes(node.id) ? { ...node, x: 20 } : node);
    paint.mockClear();
    drawCachedStage(ctx, { ...options, doc: { ...options.doc, nodes: moved },
      viewport: { ...options.viewport }, docVersion: '2:1' }, paint);
    expect(paint.mock.calls.map(call => call[1].doc.nodes.map(node => node.id))).toEqual([
      ['a', 'a-1'], ['c'], ['b', 'b-1'],
    ]);
    expect(createElement).toHaveBeenCalledTimes(3);

    const movedAgain = moved.map(node => node.id === 'b-1' ? { ...node, x: 40 } : node);
    paint.mockClear();
    drawCachedStage(ctx, { ...options, doc: { ...options.doc, nodes: movedAgain },
      viewport: { ...options.viewport }, docVersion: '3:1' }, paint);
    expect(paint.mock.calls.map(call => call[1].doc.nodes.map(node => node.id))).toEqual([['b', 'b-1']]);
    expect(createElement).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});
