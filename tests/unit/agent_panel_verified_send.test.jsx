import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CanvasAgentPanel from '../../src/canvas/components/canvas_agent_panel.jsx';
import { useDesignStore } from '../../src/store/design_store.js';
import { setEditorEngineReady } from '../../src/canvas/editor-engine-events.js';
import { createDocument } from '../../src/canvas/editor/scene_model.js';
import { updateNode } from '../../src/canvas/editor/doc_ops_nodes.js';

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
  return {
    getDoc: () => doc, getDocument: () => doc, getNode: id => doc.nodes.find(n => n.id === id),
    getSelectedIds: () => selected, selectExactly: ids => { selected = ids; },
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
