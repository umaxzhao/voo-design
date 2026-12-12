import { useDesignStore } from '../../store/design_store.js';
import { resolveToolEditor } from './canvas_tools.js';
import { validateLayerPatch } from './canvas_mutation_validation.js';
import { resolveAgentAutoLayout } from './resolve-auto-layout.js';

const patchTools = new Set(['mutate_layer_layout', 'mutate_layer_style', 'mutate_layer_text', 'mutate_auto_layout']);
const creates = new Set(['build_layout', 'create_frame', 'create_shape', 'create_path']);
const documentOf = editor => editor?.getDocument?.() ?? editor?.getDoc?.();
const selectionKey = editor => JSON.stringify([...(editor?.getSelectedIds?.() ?? [])].sort());

// The model sees a textual description. Only the detached editor snapshot can
// grant a target scope. Never extract layer IDs from user/model prose.
export function createTurnGuard(editor, targetContext) {
  const doc = documentOf(editor);
  const canvasId = doc?.canvasId;
  const boundToActive = editor && resolveToolEditor() === editor;
  const { activeDocumentId, editingNodeId } = useDesignStore.getState();
  const roots = new Set(targetContext?.nodeIds ?? targetContext?.selection?.map(n => n.nodeId) ?? []);
  const single = targetContext?.nodeId ?? targetContext?.id;
  if (single) roots.add(single);
  const selection = () => selectionKey(editor);
  let expected = selection();
  const original = new Map(roots.size ? (doc?.nodes ?? []).map(node => [node.id, node.parentId]) : []);
  const inScope = id => {
    if (!original.has(id)) return true; // new layers or unknown IDs handled by the tool
    const visited = new Set();
    while (id && !visited.has(id)) {
      if (roots.has(id)) return true;
      visited.add(id);
      id = original.get(id);
    }
    return false;
  };
  const sameCanvas = () => !canvasId || documentOf(editor)?.canvasId === canvasId;
  function assertCurrent() {
    const state = useDesignStore.getState();
    if (!sameCanvas() || (boundToActive && (resolveToolEditor() !== editor ||
        state.activeDocumentId !== activeDocumentId || state.editingNodeId !== editingNodeId)) ||
        (targetContext?.documentId && targetContext.documentId !== state.activeDocumentId) ||
        (targetContext?.pageId && targetContext.pageId !== state.editingNodeId) ||
        expected !== selection()) {
      throw new DOMException('Agent document or selection changed', 'AbortError');
    }
  }
  function checkTargets(name, args) {
    if (!roots.size || name.startsWith('mcp__')) return;
    if (['set_constraints', 'boolean_combine'].includes(name) && args.layerIds == null) args.layerIds = [...roots];
    const ids = name === 'batch_mutate_layers' ? args.mutations?.map(m => m.layerId)
      : [...(args.layerIds ?? []), args.layerId, args.nodeId, args.parentId];
    if (ids?.some(id => id && !inScope(id))) throw new Error('outsideSelectedTargets');
  }
  return {
    sameCanvas, assertCurrent, checkTargets, scoped: roots.size > 0,
    // Creation and selection tools can legitimately select their own output.
    acceptSelection(name) {
      if (!patchTools.has(name) && !['batch_mutate_layers', 'set_constraints'].includes(name)) expected = selection();
    },
  };
}

function noEffect(detail) {
  throw Object.assign(new Error(`toolNoEffect (${detail})`), { code: 'toolNoEffect' });
}

// Validate postconditions on the live scene. A matching idempotent patch is
// valid even when the document fingerprint did not change.
export function verifySceneWrite(editor, name, args, result, previousIds) {
  if (!creates.has(name) && !patchTools.has(name) && !['batch_mutate_layers', 'set_constraints', 'delete_layers'].includes(name)) return;
  const nodes = documentOf(editor)?.nodes;
  if (!Array.isArray(nodes)) return;
  const byId = new Map(nodes.map(n => [n.id, n]));
  if (creates.has(name)) {
    const ids = name === 'build_layout' ? result?.created?.map(n => n.id) : [result?.layerId];
    if (!ids?.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id) || previousIds.has(id))) noEffect(name);
    if (name === 'build_layout') {
      let index = 0;
      function checkTree(items, parentId) {
        for (const item of items) {
          const node = byId.get(ids[index++]);
          if (!node || (parentId && node.parentId !== parentId) ||
              (item.type === 'text' && (node.kind !== 'text' || node.text !== (item.text ?? '')))) noEffect(name);
          if (item.children) checkTree(item.children, node.id);
        }
      }
      checkTree(args.nodes, args.parentId);
      if (index !== ids.length) noEffect(name);
    }
  } else if (patchTools.has(name) || name === 'batch_mutate_layers') {
    const patches = name === 'batch_mutate_layers' ? args.mutations : [args];
    if (!patches?.length || result?.count === 0) noEffect(name);
    const expected = new Map();
    for (const { layerId, type, patch, config } of patches) {
      const requested = name === 'mutate_auto_layout' || type === 'autoLayout'
        ? { autoLayout: resolveAgentAutoLayout(byId.get(layerId), config ?? patch) }
        : name === 'mutate_layer_text' || type === 'text' ? validateLayerPatch('text', patch) : patch;
      expected.set(layerId, { ...expected.get(layerId), ...requested });
    }
    for (const [id, patch] of expected) {
      const node = byId.get(id);
      if (!node) noEffect(id);
      // Compare directly stored values. Auto layout, text measurement and
      // structured paints may normalize or derive other properties.
      if ('autoLayout' in patch) {
        const layout = node.autoLayout;
        if (Boolean(layout) !== Boolean(patch.autoLayout)) noEffect(id);
        for (const key of ['direction', 'gap', 'alignItems', 'justifyContent']) {
          if (patch.autoLayout?.[key] != null && layout?.[key] !== patch.autoLayout[key]) noEffect(`${id}.${key}`);
        }
      }
      for (const key of ['text', 'align', 'fontFamily', 'fontSize', 'fontWeight', 'fill', 'stroke', 'strokeWidth', 'cornerRadius', 'opacity', 'x', 'y', 'width', 'height', 'rotation']) {
        if (!(key in patch) || typeof patch[key] === 'object') continue;
        if (['width', 'height'].includes(key) && node.kind === 'text' && node.textSizing !== 'fixed') continue;
        if (node[key] !== patch[key]) noEffect(`${id}.${key}`);
      }
    }
  } else if (name === 'delete_layers') {
    if (!args.layerIds?.length || args.layerIds.some(id => byId.has(id))) noEffect(name);
  } else if (name === 'set_constraints') {
    const ids = args.layerIds ?? result?.layerIds;
    if (!ids?.length) noEffect(name);
    for (const id of ids) {
      const node = byId.get(id);
      if (!node || (args.clear ? node.constraints != null : ['horizontal', 'vertical'].some(k => args[k] && node.constraints?.[k] !== args[k]))) noEffect(id);
    }
  }
}

// A read or an unrelated successful mutation cannot repair a failed write.
// Treat a rejected target or empty batch as retryable with corrected IDs.
export function writeKeys(name, args) {
  if (name === 'batch_mutate_layers' && Array.isArray(args?.mutations)) {
    return args.mutations.map(m => `${m?.type}:${m?.layerId}`);
  }
  if (patchTools.has(name)) {
    const type = name === 'mutate_auto_layout' ? 'autoLayout' : name.slice('mutate_layer_'.length);
    return [`${type}:${args?.layerId}`];
  }
  if (Array.isArray(args?.layerIds)) return args.layerIds.map(id => `${name}:${id}`);
  return [creates.has(name) ? 'create' : name];
}

export function beforeCreation(editor, name) {
  return creates.has(name) ? new Set(documentOf(editor)?.nodes?.map(n => n.id)) : null;
}
