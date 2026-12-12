import { afterEach, expect, it, vi } from 'vitest';
import { runAgentTurn } from '../../src/canvas/agent/canvas_agent.js';
import { CANVAS_TOOL_SCHEMAS, executeCanvasTool } from '../../src/canvas/agent/canvas_tools.js';
import { promptWithSelection, readSelectionContext } from '../../src/canvas/components/agent-panel/selection_context.js';
import { createDocument } from '../../src/canvas/editor/scene_model.js';
import { updateNode, updateNodes } from '../../src/canvas/editor/doc_ops_nodes.js';
import { createDrawingShapesApi } from '../../src/canvas/editor/drawing_api_shapes.js';
import { createHistory } from '../../src/canvas/editor/editor_history.js';

// Headless adapter around the production scene, drawing operations and undo stack.
function canvas() {
  let doc = createDocument(1440, 900), selected = [];
  const history = createHistory();
  const snapshot = () => ({ doc: JSON.stringify(doc) });
  history.reset(snapshot());
  const commit = name => history.push(snapshot(), name);
  const getDoc = () => doc;
  const setDoc = (next, options = {}) => {
    doc = next;
    if (options.commit !== false) commit(options.name);
  };
  const select = ids => { selected = [...ids]; };
  const editor = {
    ...createDrawingShapesApi({ getDoc, setDoc, selectMany: select }),
    getDoc, getDocument: getDoc, setDoc, getNode: id => doc.nodes.find(n => n.id === id),
    getSelectedIds: () => selected, selectExactly: select, selectionUnits: () => selected.map(id => ({ id })),
    updateNode: (id, patch) => setDoc(updateNode(doc, id, patch)),
    updateNodes: updates => setDoc(updateNodes(doc, updates)),
    beginBatch: history.beginBatch, endBatch: history.endBatch, commit,
    undo: () => { doc = JSON.parse(history.undo().doc); },
    redo: () => { doc = JSON.parse(history.redo().doc); },
  };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { __vooEditor: editor }));
  return editor;
}
afterEach(() => vi.unstubAllGlobals());

const layout = { nodes: [{ type: 'frame', name: 'Landing', x: 0, y: 0, width: 960, height: 720,
  children: [{ type: 'text', name: 'Title', x: 24, y: 24, width: 240, height: 48, text: 'Studio', fontSize: 28, color: '#123456' }] },
{ type: 'rect', name: 'Outside', x: 1200, y: 0, width: 100, height: 100, fill: '#fedcba' }] };
const call = (name, args = {}, id = name) => ({ id, name, arguments: JSON.stringify(args) });
const build = call('build_layout', layout);
const plan = call('update_plan', { steps: [{ id: '1', title: 'Compose', status: 'in_progress' }] });
const inspect = call('inspect_layer_tree');
const resize = layerId => call('mutate_layer_layout', { layerId, patch: { width: 390 } });
const empty = call('batch_mutate_layers', { mutations: [] });
const finish = { text: 'Done', toolCalls: [] };
const tools = CANVAS_TOOL_SCHEMAS.filter(t => t.function.name !== 'capture_canvas');
function turn(editor, text, steps, options = {}) {
  const targetContext = readSelectionContext(editor);
  return runAgentTurn({ editor, targetContext, userText: promptWithSelection(text, targetContext),
    config: {}, history: [], tools, executeTool: executeCanvasTool, maxSteps: 8,
    streamStep: async input => {
      const next = steps.shift();
      if (typeof next === 'function') return next(input);
      return next ? { text: '', toolCalls: next } : finish;
    }, ...options });
}
async function seeded() {
  const editor = canvas();
  await executeCanvasTool('build_layout', layout, { editor });
  editor.selectExactly([editor.getDoc().nodes[0].id]);
  return editor;
}

it('creates editable nodes after a plan and supports one-step undo and redo', async () => {
  const editor = canvas();
  await turn(editor, 'Build a landing page', [[plan], null, [build], [inspect]]);
  const [frame, title] = editor.getDoc().nodes;
  expect(title).toMatchObject({ kind: 'text', parentId: frame.id, text: 'Studio' });
  editor.undo();
  expect(editor.getDoc().nodes).toHaveLength(0);
  editor.redo();
  expect(editor.getNode(title.id)).toEqual(title);
});

it('adapts a selected frame then edits only its title, preserving style, constraints and siblings', async () => {
  const editor = await seeded();
  const [frame, title, outside] = editor.getDoc().nodes;
  const mobile = 'Make this selected layout mobile at 390px';
  await turn(editor, mobile, [
    [call('describe_selection')],
    [call('set_constraints', { layerIds: [title.id], horizontal: 'left', vertical: 'top' }), resize(frame.id)],
    [call('mutate_auto_layout', { layerId: frame.id, config: { enabled: true, direction: 'vertical', gap: 16 } })],
  ]);
  expect(editor.getNode(frame.id)).toMatchObject({ width: 390, autoLayout: { direction: 'vertical', gap: 16 } });
  const adapted = editor.getDoc().nodes;
  expect(adapted[1]).toMatchObject({ parentId: frame.id, constraints: { horizontal: 'left', vertical: 'top' } });
  editor.selectExactly([title.id]);
  const edit = call('mutate_layer_text', { layerId: title.id, patch: { text: 'Workshop' } });
  const turnOptions = { history: [{ role: 'user', content: mobile }, { role: 'assistant', content: 'Done' }] };
  const mistargeted = call('mutate_layer_text', { layerId: outside.id, patch: { text: 'Workshop' } });
  await turn(editor, '只把选中的标题改为 Workshop', [[mistargeted], [edit]], turnOptions);
  expect(editor.getNode(title.id)).toEqual({ ...adapted[1], text: 'Workshop' });
  expect(editor.getNode(outside.id)).toEqual(outside);
  editor.undo();
  expect(editor.getDoc().nodes).toEqual(adapted);
  editor.undo();
  expect(editor.getDoc().nodes).toEqual([frame, title, outside]);
});

it('recovers a selection edit after a plan without adding a new layout', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  await turn(editor, 'Make the layout mobile', [[plan], null, [resize(frame.id)]]);
  expect(editor.getNode(frame.id).width).toBe(390);
  expect(editor.getDoc().nodes).toHaveLength(3);
});

it('keeps an empty batch pending across inspection and accepts a corrected write', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  await turn(editor, 'Resize', [[empty, inspect], null, [resize(frame.id)]]);
  expect(editor.getNode(frame.id).width).toBe(390);
});

it('does not accept locked moves even when the model insists on success', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  editor.updateNode(frame.id, { locked: true });
  const move = call('mutate_layer_layout', { layerId: frame.id, patch: { x: 99 } });
  await expect(turn(editor, 'Move', [[move], [inspect]])).rejects.toThrow(/locked/);
  expect(editor.getNode(frame.id).x).toBe(0);
});

it('checks the target value even when the editor silently drops a patch and returns a receipt', async () => {
  const editor = await seeded();
  const [, title] = editor.getDoc().nodes;
  editor.selectExactly([title.id]);
  editor.updateNode = () => {};
  await expect(turn(editor, 'Rename heading', [[call('mutate_layer_text', { layerId: title.id, patch: { text: 'New' } })]])).rejects.toThrow(/toolNoEffect/);
  expect(editor.getNode(title.id)).toEqual(title);
});

it('rejects a mixed-target batch before either write and accepts the corrected batch', async () => {
  const editor = await seeded();
  const [, title, outside] = editor.getDoc().nodes;
  editor.selectExactly([title.id]);
  const target = { type: 'text', layerId: title.id, patch: { text: 'New' } };
  const stray = { type: 'style', layerId: outside.id, patch: { fill: '#000000' } };
  const batch = mutations => call('batch_mutate_layers', { mutations });
  await turn(editor, 'Change the heading', [[batch([target, stray])], () => {
    expect(editor.getNode(outside.id)).toEqual(outside);
    expect(editor.getNode(title.id)).toEqual(title);
    return { text: '', toolCalls: [batch([target])] };
  }]);
  expect(editor.getNode(title.id).text).toBe('New');
  expect(editor.getNode(outside.id)).toEqual(outside);
});

it('does not clear a failed move on a successful text edit and preserves undo', async () => {
  const editor = await seeded();
  const [frame, title] = editor.getDoc().nodes;
  editor.updateNode(frame.id, { locked: true });
  const move = call('mutate_layer_layout', { layerId: frame.id, patch: { x: 80 } });
  const edit = call('mutate_layer_text', { layerId: title.id, patch: { text: 'New' } });
  await expect(turn(editor, 'Move and edit', [[move, edit]])).rejects.toThrow(/locked/);
  expect(editor.getNode(title.id).text).toBe('New');
  editor.undo();
  expect(editor.getNode(title.id)).toEqual(title);
});

it('allows a matching idempotent patch and reads the pinned editor selection', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  canvas(); // another engine is mounted as the singleton
  await turn(editor, 'Keep the current width', [[call('describe_selection')], ({ messages }) => {
    expect(JSON.parse(messages.at(-1).content).selectedIds).toEqual([frame.id]);
    return { text: '', toolCalls: [call('mutate_layer_layout', { layerId: frame.id, patch: { width: frame.width } })] };
  }]);
  expect(editor.getNode(frame.id)).toEqual(frame);
});

it('does not count a text edit as a repair of an out-of-scope resize', async () => {
  const editor = await seeded();
  const [, title, outside] = editor.getDoc().nodes;
  editor.selectExactly([title.id]);
  const edit = call('mutate_layer_text', { layerId: title.id, patch: { text: 'Workshop' } });
  await expect(turn(editor, 'Resize and rename', [[resize(outside.id)], [edit]])).rejects.toThrow(/outsideSelectedTargets/);
  expect(editor.getNode(outside.id)).toEqual(outside);
});

it('keeps missing-target failures pending when an unrelated write succeeds', async () => {
  const editor = await seeded();
  const [, title] = editor.getDoc().nodes;
  const edit = call('mutate_layer_text', { layerId: title.id, patch: { text: 'Other' } });
  await expect(turn(editor, 'Resize and rename', [[resize('missing'), edit]])).rejects.toThrow(/agentNodeNotFound/);
  expect(editor.getNode(title.id).text).toBe('Other');
});

it('does not clear a rejected width with a height change on the same target', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  const patch = values => call('mutate_layer_layout', { layerId: frame.id, patch: values });
  await expect(turn(editor, 'Resize both dimensions', [[patch({ width: -1 }), patch({ height: 600 })]])).rejects.toThrow(/agentInvalidArgs/);
  expect(editor.getNode(frame.id)).toMatchObject({ width: 960, height: 600 });
});

it('only clears the fields repaired after an atomic multi-field failure', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  const patch = values => call('mutate_layer_layout', { layerId: frame.id, patch: values });
  await expect(turn(editor, 'Resize both dimensions', [[patch({ width: -1, height: 600 }), resize(frame.id)]])).rejects.toThrow();
  expect(editor.getNode(frame.id)).toMatchObject({ width: 390, height: 720 });
});

it('accepts a corrected target and a corrected field via a batch', async () => {
  const editor = await seeded();
  const [frame] = editor.getDoc().nodes;
  const fix = call('batch_mutate_layers', { mutations: [{ type: 'layout', layerId: frame.id, patch: { width: 390 } }] });
  await turn(editor, 'Resize to mobile', [[resize('missing')], [fix]]);
  expect(editor.getNode(frame.id).width).toBe(390);
});

it('rejects a stale default target even without a panel', async () => {
  const editor = await seeded();
  const targetContext = readSelectionContext(editor);
  const [frame,, outside] = editor.getDoc().nodes;
  editor.selectExactly([outside.id]);
  await expect(turn(editor, 'Resize', [[resize(frame.id)]], { targetContext })).rejects.toMatchObject({ name: 'AbortError' });
  expect(editor.getNode(frame.id)).toEqual(frame);
});

it('does not create a second copy on replay of the same successful call', async () => {
  const editor = canvas();
  await turn(editor, 'Build a landing page', [[build], [build]]);
  expect(editor.getDoc().nodes).toHaveLength(3);
});

for (const change of ['canvas', 'editor', 'selection']) {
  it(`stops on ${change} switch during inference without writing stale targets`, async () => {
    const editor = await seeded();
    const [frame,, outside] = editor.getDoc().nodes;
    await expect(turn(editor, 'Pin selected layer', [() => {
      if (change === 'canvas') editor.setDoc({ ...editor.getDoc(), canvasId: 'new' });
      if (change === 'editor') canvas();
      if (change === 'selection') editor.selectExactly([outside.id]);
      return { text: '', toolCalls: [call('set_constraints', { horizontal: 'right' })] };
    }])).rejects.toMatchObject({ name: 'AbortError' });
    expect(editor.getNode(frame.id)).toEqual(frame);
    expect(editor.getNode(outside.id)).toEqual(outside);
  });
}

it('cancels between writes and leaves partial work undoable before a clean retry', async () => {
  const editor = canvas();
  const controller = new AbortController();
  await expect(turn(editor, 'Build a landing page', [[build, build]], { signal: controller.signal,
    onToolEvent: event => { if (event.status === 'completed') controller.abort(); },
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect(editor.getDoc().nodes).toHaveLength(3);
  editor.undo();
  await turn(editor, 'Build a landing page', [[build]]);
  expect(editor.getDoc().nodes).toHaveLength(3);
});
