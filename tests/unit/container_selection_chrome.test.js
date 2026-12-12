import { describe, it, expect, vi } from 'vitest';
vi.mock('../../src/canvas/editor/scene_renderer.js', () => ({draw: vi.fn(), resizeCanvas: vi.fn()}));
import { draw } from '../../src/canvas/editor/scene_renderer.js';
import { renderEngineStage } from '../../src/canvas/editor/editor_engine_render.js';
import { drawSelection, drawSelectionSet } from '../../src/canvas/editor/chrome_selection.js';

describe('component selection chrome', () => {
 const viewport = { zoom: 1, panX: 0, panY: 0 };
 const box = { x: 10, y: 10, width: 178, height: 53 };
 const instance = { ...box, kind: 'canvasInstance' };
 const sheet = { ...box, kind: 'group', isFrame: true, isComponentSet: true };
 const ordinary = { ...box, kind: 'rect' };
 function context() {
  return { strokes: [], save() {}, restore() {}, setLineDash() {}, translate() {}, rotate() {},
   strokeRect() { this.strokes.push(this.strokeStyle); }, fillText() {},
   measureText: () => ({ width: 52 }), fillRect(x,y,w,h) { if(h === 18) this.chip = this.fillStyle; } };
 }
 it.each([instance, sheet, ordinary])('colors the $kind handles and dimensions together', node => {
  const ctx = context();
  drawSelection(ctx, box, viewport, true, node);
  const color = node === ordinary ? '#a7ffd4' : '#E5B2FF';
  expect(ctx.strokes.length).toBeGreaterThan(1);
  expect([...new Set(ctx.strokes)]).toEqual([color]);
  expect(ctx.chip).toBe(color);
 });
 it('keeps component outlines purple in mixed selections', () => {
  const ctx = context();
  drawSelectionSet(ctx, [instance, ordinary], viewport);
  expect(ctx.strokes.slice(0,3)).toEqual(['#E5B2FF','#a7ffd4','#a7ffd4']);
  const all = context();
  drawSelectionSet(all, [instance, sheet], viewport);
  expect([...new Set(all.strokes)]).toEqual(['#E5B2FF']);
 });
});

function render(selectedContainer = null) {
  globalThis.window = { devicePixelRatio: 1 };
  const child = {id:'child',kind:'rect',x:40,y:50,width:30,height:20};
  const frame = {id:'frame',kind:'group',isFrame:true,x:10,y:10,width:200,height:150};
  const noop = () => null;
  renderEngineStage({
    ctx: {}, canvas: {}, stage: {clientWidth:800,clientHeight:600},
    doc: {width:800,height:600,nodes:[frame,child]},
    selection: {getId:()=>child.id,getIds:()=>['child','other']},
    selectedContainer, tool:'select', getEffectiveNode:n=>n,
    viewportTools:{getViewport:()=>({zoom:1,x:0,y:0})},
    crop:{getCropRect:noop}, annotations:{getEditingTextId:noop,getEditingRegionId:noop},
    maskTools:{api:{getLasso:noop},maskSourceOf:noop},
    paintTools:{bitmapSourceOf:noop},
    penTools:{api:{getEdit:noop,getDraft:noop,insertionPreview:noop}},
  });
  return draw.mock.calls.at(-1)[1];
}

describe('container selection chrome',()=>{
 it('draws only the selected frame bounds while retaining descendant ids for transforms',()=>{
  const frame={id:'frame',kind:'group',isFrame:true,x:10,y:10,width:200,height:150};
  const options=render(frame);
  expect(options.selectionSet).toBeNull();
  expect(options.selectionNode).toEqual(frame);
  expect(options.selectionRect).toEqual({x:10,y:10,width:200,height:150});
  expect(options.selectionHandles).toBe(true);
 });
 it('keeps ordinary multi-selection outlines',()=>{
  expect(render().selectionSet.map(n=>n.id)).toEqual(['child']);
 });
});

describe('one CSS pixel selection frame', () => {
 it.each([1, 2])('preserves the inset and 6 × 6 handles at %ix DPR', (dpr) => {
  // The renderer scales the backing context by DPR; chrome uses CSS coordinates.
  const strokes = [];
  const fills = [];
  const ctx = {
   save: vi.fn(), restore: vi.fn(),
   strokeRect(...rect) { strokes.push({ rect, width: this.lineWidth }); },
   fillRect(...rect) { fills.push(rect); },
  };
  drawSelection(ctx, { x: 10, y: 20, width: 100, height: 60 },
   { zoom: 1, panX: 0, panY: 0 }, true);
  expect(strokes[0]).toEqual({ rect: [10.5, 20.5, 99, 59], width: 1 });
  // Four corners sit on the stroked centreline; edge midpoints are gone.
  expect(fills.map((rect) => [rect[0] + 3, rect[1] + 3])).toEqual([
   [10.5, 20.5],
   [109.5, 20.5],
   [109.5, 79.5],
   [10.5, 79.5],
  ]);
  // An inside stroke is drawn half its width in from the box, so the
  // corner squares follow that line instead of the geometric edge.
  strokes.length = 0;
  fills.length = 0;
  drawSelection(ctx, { x: 10, y: 20, width: 100, height: 60 },
   { zoom: 1, panX: 0, panY: 0 }, true,
   { kind: 'rect', isFrame: true, x: 10, y: 20, width: 100, height: 60, stroke: '#000', strokeWidth: 1, strokeAlign: 'inside' });
  expect(strokes[0].rect).toEqual([10.5, 20.5, 99, 59]);
  expect(fills[0].slice(0, 2)).toEqual([7.5, 17.5]);
  // The left/top stroke starts exactly on the integer CSS boundary.
  expect((strokes[0].rect[0] - strokes[0].width / 2) * dpr).toBe(10 * dpr);
  expect(strokes[0].width * dpr).toBe(dpr);
  expect(fills).toHaveLength(4);
  for (const [index, rect] of fills.entries()) {
   expect(rect.slice(2)).toEqual([6, 6]);
   expect(strokes[index + 1]).toEqual({ rect, width: 2 });
   expect(rect.slice(2).map(size => size * dpr)).toEqual([6 * dpr, 6 * dpr]);
  }
  // Each 6px square is centred on the stroked corner, not offset by a pixel.
  expect(fills.map((rect) => [rect[0] + 3, rect[1] + 3])).toEqual([
   [10.5, 20.5],
   [109.5, 20.5],
   [109.5, 79.5],
   [10.5, 79.5],
  ]);
 });
});

describe('selection size label placement', () => {
 it('keeps the dimensions below the frame and within the visible stage', () => {
  const labels = [];
  const ctx = {
   canvas: { width: 400, height: 300 },
   getTransform: () => ({ a: 2 }),
   save() {}, restore() {}, strokeRect() {}, fillRect() {}, beginPath() {},
   moveTo() {}, lineTo() {}, stroke() {}, arc() {},
   roundRect(...rect) { labels.push(rect); }, fill() {},
   measureText: () => ({ width: 100 }), fillText() {},
  };
  drawSelection(ctx, { x: 20, y: 40, width: 60, height: 20 },
   { zoom: 1, panX: 0, panY: 0 }, true, { kind: 'rect', width: 60, height: 20 });

  expect(labels).toHaveLength(1);
  expect(labels[0]).toEqual([4, 66, 110, 18, 2]);
 });
});


describe('selection size label viewport policy', () => {
 it.each([
  { zoom: 0.5, dpr: 1, y: 40, height: 20, top: 36 },
  { zoom: 2, dpr: 2, y: 40, height: 20, top: 126 },
  { zoom: 1, dpr: 2, y: 1, height: 20, top: 27 },
  { zoom: 1, dpr: 2, y: 260, height: 20, top: 236 },
 ])('places readable chrome at $zoom zoom / $dpr DPR (y=$y)', ({ zoom, dpr, y, height, top }) => {
  const labels = [];
  const text = [];
  const ctx = {
   canvas: { width: 400 * dpr, height: 300 * dpr },
   getTransform: () => ({ a: dpr }),
   save() {}, restore() {}, strokeRect() {}, fillRect() {}, beginPath() {},
   moveTo() {}, lineTo() {}, stroke() {}, arc() {},
   roundRect(...rect) { labels.push(rect); }, fill() {},
   measureText: () => ({ width: 40 }), fillText(value) { text.push(value); },
  };
  drawSelection(ctx, { x: 100, y, width: 60, height },
   { zoom, panX: 0, panY: 0 }, true, { kind: 'rect', width: 60, height });
  expect(labels[0][1]).toBe(top);
  expect(labels[0][3]).toBe(18);
  expect(text).toEqual([`60 × ${height}`]);
 });
});

describe('rotated Frame size labels', () => {
 it.each([
   { rotation: 42, zoom: 1, dpr: 1, x: 160, y: 120 },
   { rotation: -42, zoom: 0.5, dpr: 2, x: 160, y: 120 },
   { rotation: 90, zoom: 2, dpr: 2, x: 1, y: 40, above: true },
   { rotation: -42, zoom: 1, dpr: 2, x: 160, y: 120, flipH: true, flipV: true },
 ])('anchors the unscaled label to the rotated edge at $rotation° and $zoom×', ({
   rotation, zoom, dpr, x, y, above = false, flipH = false, flipV = false,
 }) => {
   const ctx = {
     canvas: { width: 500 * dpr, height: 400 * dpr }, getTransform: () => ({ a: dpr }),
     save() {}, restore() {}, strokeRect() {}, fillRect() {}, beginPath() {},
     moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {},
     translate: vi.fn(), rotate: vi.fn(), roundRect: vi.fn(), fillText: vi.fn(),
     measureText: () => ({ width: 40 }),
   };
   const frame = { kind: 'group', isFrame: true, x, y, width: 80, height: 80, rotation, flipH, flipV };
   drawSelection(ctx, frame, { zoom, panX: 0, panY: 0 }, true, frame);
   const angle = rotation * Math.PI / 180;
   const offset = (above ? -1 : 1) * (40 * zoom + 6 + 9);
   const expectedX = (x + 40) * zoom - Math.sin(angle) * offset;
   const expectedY = (y + 40) * zoom + Math.cos(angle) * offset;
   expect(ctx.translate).toHaveBeenCalledTimes(1);
   const [cx, cy] = ctx.translate.mock.calls[0];
   expect(cx).toBeCloseTo(expectedX, 5);
   expect(cy).toBeCloseTo(expectedY, 5);
   expect(ctx.rotate).toHaveBeenCalledWith(angle);
   expect(ctx.roundRect).toHaveBeenCalledWith(-25, -9, 50, 18, 2);
   expect(ctx.fillText).toHaveBeenCalledWith('80 × 80', 0, 0);
 });
});

describe('size labels during creation and hover', () => {
 it.each([
   ['hover', null, false, false],
   ['brush outline', 'brush', true, false],
   ['frame creation', 'frame', false, true],
   ['rectangle creation', 'rect', false, true],
   ['ellipse creation', 'ellipse', false, true],
 ])('%s requests the expected size label', (_name, tool, paintOutline, showLabel) => {
   const ctx = {
     save() {}, restore() {}, strokeRect() {}, fillRect() {},
     measureText: () => ({ width: 32 }), fillText: vi.fn(),
   };
   const kind = tool === 'brush' ? 'image' : tool === 'frame' ? 'group' : tool ?? 'rect';
   const node = { kind, isFrame: tool === 'frame', x: 20, y: 30, width: 80, height: 60 };
   drawSelection(ctx, node, { zoom: 1, panX: 0, panY: 0 }, false, node, false, tool, false, null, paintOutline);
   expect(ctx.fillText.mock.calls.map(([label]) => label)).toEqual(showLabel ? ['80 × 60'] : []);
 });
});
