import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CanvasAgentPanel from '../../src/canvas/components/canvas_agent_panel.jsx';
import { useDesignStore } from '../../src/store/design_store.js';
import { setEditorEngineReady } from '../../src/canvas/editor-engine-events.js';
import { createDocument } from '../../src/canvas/editor/scene_model.js';
import { addNode, updateNode } from '../../src/canvas/editor/doc_ops_nodes.js';
import { createDrawingShapesApi } from '../../src/canvas/editor/drawing_api_shapes.js';

// Capture the real panel's send handler. Only the presentation, model and MCP
// discovery are replaced. Dispatch still goes through the canvas executor.
let panel, provider, streamStep, editor, original;
vi.mock('../../src/canvas/components/agent-panel/agent_panel_view.jsx', () => ({
  default: props => { panel = props; return null; },
}));
vi.mock('../../src/canvas/agent/agent_provider.js', () => ({ resolveAgentProvider: () => provider() }));
vi.mock('../../src/canvas/agent/external_mcp_tools.js', () => ({ externalMcpTools: async () => ({ tools: [] }) }));

function scene() {
  let selected = ['A'];
  let doc = { ...createDocument(800, 600), nodes: ['A', 'B'].map(id => ({ id, kind: 'text', name: id, text: id, x: 0, y: 0, width: 100, height: 30 })) };
  const getDoc = () => doc;
  const setDoc = next => { doc = next; };
  const selectExactly = ids => { selected = ids; };
  return {
    ...createDrawingShapesApi({ getDoc, setDoc, selectMany: selectExactly }),
    getDoc, setDoc, getDocument: getDoc, getNode: id => doc.nodes.find(n => n.id === id),
    getSelectedIds: () => selected, selectExactly,
    updateNode: vi.fn((id, patch) => { doc = updateNode(doc, id, patch); }),
  };
}
function mount() {
  renderToStaticMarkup(<CanvasAgentPanel onClose={() => {}} />);
  expect(panel.activeContext.nodeIds).toEqual(['A']);
}
const change = id => ({ text: '', toolCalls: [{ name: 'mutate_layer_text', id: 'change', arguments: JSON.stringify({ layerId: id, patch: { text: 'Updated' } }) }] });
beforeEach(() => {
  editor = scene();
  original = useDesignStore.getState();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { __vooEditor: editor, __vooEditors: { p: editor } }));
  setEditorEngineReady(editor, true);
  useDesignStore.setState({ activeDocumentId: 'doc', editingNodeId: 'p', agentPanelOpen: true, welcomeOpen: false, editorBridges: { p: { engine: editor } } });
  streamStep = vi.fn().mockResolvedValue({ text: 'Done', toolCalls: [] }).mockResolvedValueOnce(change('A'));
  provider = vi.fn(async () => ({ streamStep, config: {} }));
  mount();
});
afterEach(() => {
  setEditorEngineReady(editor, false);
  useDesignStore.setState(original, true);
  vi.unstubAllGlobals();
});

it('sends the live chip through the panel and applies the selected change', async () => {
  await panel.send('Update the title');
  expect(editor.getNode('A').text).toBe('Updated');
  expect(editor.getNode('B').text).toBe('B');
});

it('rejects the previous selection when it changed before send', async () => {
  editor.selectExactly(['B']);
  await panel.send('Update the title');
  expect(editor.updateNode).not.toHaveBeenCalled();
  expect(streamStep).not.toHaveBeenCalled();
});

it('does not turn a discarded chip into an unscoped request', async () => {
  window.__vooEditors.p = scene();
  await panel.send('Update the title');
  expect(editor.updateNode).not.toHaveBeenCalled();
  expect(streamStep).not.toHaveBeenCalled();
});

it('rejects a remounted editor even when page, canvas and selected IDs are identical', async () => {
  const replacement = scene();
  replacement.setDoc(structuredClone(editor.getDoc()));
  setEditorEngineReady(replacement, true);
  try {
    window.__vooEditor = replacement;
    window.__vooEditors.p = replacement;
    useDesignStore.setState({ editorBridges: { p: { engine: replacement } } });
    await panel.send('Update the title');
    expect(editor.updateNode).not.toHaveBeenCalled();
    expect(replacement.updateNode).not.toHaveBeenCalled();
    expect(streamStep).not.toHaveBeenCalled();
    // The replacement's own fresh snapshot must still work.
    mount();
    await panel.send('Update the title');
    expect(replacement.getNode('A').text).toBe('Updated');
    expect(editor.getNode('A').text).toBe('A');
  } finally {
    setEditorEngineReady(replacement, false);
  }
});

it('does not extend the selected scope to an external layer inserted during inference', async () => {
  const external = { ...editor.getNode('B'), id: 'external', text: 'Keep' };
  streamStep.mockReset().mockImplementationOnce(async () => {
    editor.setDoc(addNode(editor.getDoc(), external));
    return change(external.id);
  }).mockResolvedValueOnce(change('A')).mockResolvedValue({ text: 'Done', toolCalls: [] });
  await panel.send('Update the selected title');
  expect(editor.getNode('external').text).toBe('Keep');
  expect(editor.getNode('A').text).toBe('Updated');
  expect(editor.updateNode.mock.calls.map(([id]) => id)).toEqual(['A']);
  expect(JSON.parse(streamStep.mock.calls[1][0].messages.find(m => m.role === 'tool').content).error).toBe('outsideSelectedTargets');
});

it('leaves externally added frames alone during end-of-turn nesting', async () => {
  streamStep.mockReset().mockImplementationOnce(async () => {
    for (const size of [400, 200]) {
      editor.setDoc(addNode(editor.getDoc(), { id: `external-${size}`, kind: 'group', isFrame: true, x: 0, y: 0, width: size, height: size }));
    }
    return change('A');
  }).mockResolvedValue({ text: 'Done', toolCalls: [] });
  await panel.send('Update the selected title');
  expect(editor.getNode('A').text).toBe('Updated');
  expect(editor.getNode('external-200').parentId).toBeFalsy();
});

it('admits the new shape but not a concurrent insertion during the same tool call', async () => {
  const addText = editor.addTextAt;
  editor.addTextAt = (...args) => {
    const node = addText(...args);
    editor.setDoc(addNode(editor.getDoc(), { ...editor.getNode('B'), id: 'concurrent', text: 'Preserve' }));
    return node;
  };
  const args = { kind: 'text', name: 'Added', text: 'New', x: 340, y: 20, width: 140, height: 24 };
  let addedId;
  streamStep.mockReset().mockResolvedValueOnce({ text: '', toolCalls: [{ name: 'create_shape', id: 'add', arguments: JSON.stringify(args) }] })
    .mockImplementationOnce(async ({ messages }) => {
      addedId = JSON.parse(messages.at(-1).content).layerId;
      return change('concurrent');
    }).mockImplementationOnce(async () => change(addedId))
    .mockResolvedValue({ text: 'Done', toolCalls: [] });
  await panel.send('Add a new text label and update it');
  expect(editor.getNode('concurrent').text).toBe('Preserve');
  expect(editor.getNode(addedId)).toMatchObject({ name: 'Added', text: 'Updated' });
});

it('can edit the text of a layout committed through stream_layout', async () => {
  const args = { html: '<div><p>Streamed</p></div>', final: true };
  streamStep.mockReset().mockResolvedValueOnce({ text: '', toolCalls: [{ name: 'stream_layout', id: 'layout', arguments: JSON.stringify(args) }] })
    .mockImplementationOnce(async () => change(editor.getDoc().nodes.find(n => n.text === 'Streamed').id))
    .mockResolvedValue({ text: 'Done', toolCalls: [] });
  await panel.send('Add a layout and update its label');
  expect(editor.getDoc().nodes.filter(n => n.kind === 'text').map(n => n.text)).toEqual(['A', 'B', 'Updated']);
});

it('allows later edits to tool-created descendants using the verified build receipt', async () => {
  const args = { nodes: [{ type: 'frame', name: 'Card', x: 240, y: 0, width: 220, height: 120,
    children: [{ type: 'text', name: 'Label', x: 260, y: 10, width: 180, height: 24, text: 'Draft' }] }] };
  streamStep.mockReset().mockResolvedValueOnce({ text: '', toolCalls: [{ name: 'build_layout', id: 'build', arguments: JSON.stringify(args) }] })
    .mockImplementationOnce(async ({ messages }) => change(JSON.parse(messages.at(-1).content).created[1].id))
    .mockResolvedValue({ text: 'Done', toolCalls: [] });
  await panel.send('Add a card and update its new label');
  const card = editor.getDoc().nodes.find(n => n.name === 'Card');
  expect(card?.isFrame).toBe(true);
  expect(editor.getDoc().nodes.find(n => n.parentId === card.id)).toMatchObject({ kind: 'text', text: 'Updated' });
  expect(editor.getNode('B').text).toBe('B');
});

it('rejects a removed target before model dispatch', async () => {
  await panel.send('Change the attached title', { nodeId: 'deleted', name: 'Old' });
  expect(streamStep).not.toHaveBeenCalled();
  expect(editor.updateNode).not.toHaveBeenCalled();
});

it('rejects a switch during provider resolution', async () => {
  provider.mockImplementationOnce(async () => {
    editor.selectExactly(['B']);
    return { streamStep, config: {} };
  });
  await panel.send('Update the title');
  expect(editor.updateNode).not.toHaveBeenCalled();
  expect(streamStep).not.toHaveBeenCalled();
});

it('keeps an explicit node attachment scoped to its intended node', async () => {
  editor.selectExactly(['B']);
  await panel.send('Update the attached title', { nodeId: 'A', name: 'A', layerType: 'text' });
  expect(editor.getNode('A').text).toBe('Updated');
  expect(editor.getNode('B').text).toBe('B');
});

it('rejects a fixed attachment on retry if the new page reuses its node ID', async () => {
  const attachment = { nodeId: 'A', name: 'A', layerType: 'text' };
  provider.mockRejectedValueOnce(new Error('Temporarily unavailable'));
  await panel.send('Update the title', attachment);
  const other = scene();
  window.__vooEditor = other;
  window.__vooEditors.q = other;
  useDesignStore.setState({ editingNodeId: 'q', editorBridges: { q: { engine: other } } });
  await panel.send('Update the title', attachment);
  expect(editor.updateNode).not.toHaveBeenCalled();
  expect(other.updateNode).not.toHaveBeenCalled();
  expect(streamStep).not.toHaveBeenCalled();
});

it('never follows identical layer IDs to another page during provider resolution', async () => {
  const other = scene();
  provider.mockImplementationOnce(async () => {
    window.__vooEditor = other;
    window.__vooEditors.q = other;
    useDesignStore.setState({ editingNodeId: 'q', editorBridges: { q: { engine: other } } });
    return { streamStep, config: {} };
  });
  await panel.send('Update the attached title', { nodeId: 'A', name: 'A', layerType: 'text' });
  expect(editor.updateNode).not.toHaveBeenCalled();
  expect(other.updateNode).not.toHaveBeenCalled();
  expect(streamStep).not.toHaveBeenCalled();
});
