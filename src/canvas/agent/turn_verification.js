import { useDesignStore } from '../../store/design_store.js';
import { resolveToolEditor } from './canvas_tools.js';
import { validateLayerPatch } from './canvas_mutation_validation.js';
import { resolveAgentAutoLayout } from './resolve-auto-layout.js';

const patchTools = new Set(['mutate_layer_layout', 'mutate_layer_style', 'mutate_layer_text', 'mutate_auto_layout']);
const creates = new Set(['build_layout', 'create_frame', 'create_shape', 'create_path']);
const documentOf = editor => editor?.getDocument?.() ?? editor?.getDoc?.();
const idsKey = ids => JSON.stringify([...new Set(ids)].sort());
const selectionKey = editor => idsKey(editor?.getSelectedIds?.() ?? []);
// Contextual commands may carry only a nodeId. A retry reuses the same
// attachment object and must stay on the page of the original submission.
const attachmentScopes = new WeakMap();

// The model sees a textual description. Only the detached editor snapshot can
// grant a target scope. Never extract layer IDs from user/model prose.
export function createTurnGuard(editor, targetContext) {
  const doc = documentOf(editor);
  const canvasId = doc?.canvasId;
  const boundToActive = editor && resolveToolEditor() === editor;
  const { activeDocumentId, editingNodeId } = useDesignStore.getState();
  // The live chip from readSelectionContext follows the editor's selected
  // IDs. A contextual command can instead attach a specific nodeId, even
  // when the editor selection differs. Both are bound to the sending page.
  const followsSelection = Array.isArray(targetContext?.nodeIds);
  const roots = new Set(targetContext?.nodeIds ?? targetContext?.selection?.map(n => n.nodeId) ?? []);
  const single = targetContext?.nodeId ?? targetContext?.id;
  if (single) roots.add(single);
  const selection = () => selectionKey(editor);
  let expected = followsSelection ? idsKey(roots) : selection();
  const original = new Map(roots.size ? (doc?.nodes ?? []).map(node => [node.id, node.parentId]) : []);
  if ([...roots].some(id => !id || !original.has(id))) {
    throw new DOMException('Agent target no longer exists', 'AbortError');
  }
  if (!followsSelection && roots.size) {
    const scope = JSON.stringify([activeDocumentId, editingNodeId, canvasId]);
    if (attachmentScopes.has(targetContext) && attachmentScopes.get(targetContext) !== scope) {
      throw new DOMException('Agent attachment belongs to a different page', 'AbortError');
    }
    attachmentScopes.set(targetContext, scope);
  }
  const created = new Set();
  const inScope = id => {
    if (created.has(id)) return true;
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
    const pages = globalThis.window?.__vooEditors;
    if (!sameCanvas() || (boundToActive && (resolveToolEditor() !== editor ||
        state.activeDocumentId !== activeDocumentId || state.editingNodeId !== editingNodeId)) ||
        (targetContext?.documentId && targetContext.documentId !== state.activeDocumentId) ||
        (targetContext?.pageId && (targetContext.pageId !== state.editingNodeId ||
          (pages && pages[targetContext.pageId] !== editor))) ||
        expected !== selection()) {
      throw new DOMException('Agent document or selection changed', 'AbortError');
    }
  }
  function checkTargets(name, args) {
    if (!roots.size || name.startsWith('mcp__')) return;
    if (['set_constraints', 'boolean_combine'].includes(name) && args.layerIds == null) args.layerIds = [...roots];
    const ids = name === 'batch_mutate_layers' ? args.mutations?.map(m => m.layerId)
      : [...(args.layerIds ?? []), args.layerId, args.nodeId, args.parentId, args.frameId,
        args.groupId, args.instanceId, args.replaceLayerId, args.targetNodeId];
    for (const id of ids ?? []) {
      if (!id || inScope(id)) continue;
      if (!original.has(id) && !documentOf(editor)?.nodes?.some(node => node.id === id)) {
        throw new Error('agentNodeNotFound');
      }
      throw new Error('outsideSelectedTargets');
    }
  }
  // A document diff can include writes by another actor during an async
  // tool. Only admit new, live IDs explicitly named by its success receipt.
  function recordCreated(result, previousIds) {
    const reported = new Set([
      result?.layerId, result?.groupId, result?.newFrameId,
      ...(Array.isArray(result?.layerIds) ? result.layerIds : []),
      ...(Array.isArray(result?.nodeIds) ? result.nodeIds : []),
      ...(Array.isArray(result?.created) ? result.created.map(n => n?.id) : []),
    ]);
    for (const node of documentOf(editor)?.nodes ?? []) {
      if (node.id && reported.has(node.id) && !previousIds.has(node.id) && !original.has(node.id)) created.add(node.id);
    }
  }
  function protectedIds() {
    return new Set((documentOf(editor)?.nodes ?? []).map(node => node.id).filter(id => !created.has(id)));
  }
  return {
    sameCanvas, assertCurrent, checkTargets, recordCreated, protectedIds, scoped: roots.size > 0,
    singleTarget: roots.size === 1 ? roots.values().next().value : null,
    validTarget: id => roots.size ? inScope(id) : Boolean(editor?.getNode?.(id)),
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

// Track atomic failures by layer and field, including across batch/single
// tool boundaries. Only a unique selected target can replace a mistyped ID.
export function writeKeys(name, args, guard, code) {
  const key = (type, id, field) => JSON.stringify([type, id, field]);
  const invalid = code === 'outsideSelectedTargets' || code === 'agentNodeNotFound';
  const replacement = invalid && guard.singleTarget;
  if (name === 'batch_mutate_layers' || patchTools.has(name)) {
    const type = name === 'mutate_auto_layout' ? 'autoLayout' : name.slice('mutate_layer_'.length);
    let entries = name === 'batch_mutate_layers' ? args?.mutations : [{ ...args, type }];
    if (!Array.isArray(entries) || !entries.length) return [key('emptyBatch', guard.singleTarget)];
    if (invalid) {
      // The batch was rejected before any edit. Repair all authorized
      // entries without requiring a forbidden write to a stray layer.
      const allowed = entries.filter(m => guard.validTarget(m?.layerId));
      if (allowed.length) entries = allowed;
    }
    return entries.flatMap(m => {
      const id = replacement && !guard.validTarget(m?.layerId) ? replacement : m?.layerId;
      const fields = Object.keys(m?.patch ?? m?.config ?? {});
      const aliases = { textContent: 'text', textAlign: 'align', color: 'fill' };
      const keys = fields.map(field => key(m?.type, id, m?.type === 'text' ? aliases[field] ?? field : field));
      if (!keys.length) keys.push(key(m?.type, id));
      if (!code && id === guard.singleTarget) keys.push(key('emptyBatch', id));
      return keys;
    });
  }
  if (Array.isArray(args?.layerIds) && args.layerIds.length) {
    const fields = name === 'set_constraints' ? ['horizontal', 'vertical', 'clear'].filter(k => args[k] != null) : [];
    return args.layerIds.flatMap(id => (fields.length ? fields : [null]).map(field => key(name, id, field)));
  }
  return [key(name, args?.layerId)];
}

export function beforeCreation(editor, name, createsContent) {
  if (!createsContent && !['stream_layout', 'duplicate_layer', 'fork_frame', 'group_layers', 'boolean_combine'].includes(name)) return null;
  return new Set(documentOf(editor)?.nodes?.map(n => n.id));
}
