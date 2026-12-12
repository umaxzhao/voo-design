// The editor owns a flat, page-local node list. Only index it at send time.
const MAX_BYTES = 12_000;
const encoder = new TextEncoder();
const bytes = value => encoder.encode(JSON.stringify(value)).length;

function clip(value, limit) {
  if (typeof value !== 'string' || value.length <= limit) return value;
  return value.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function fields(source, keys) {
  const result = {};
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' || Number.isFinite(value) || typeof value === 'boolean') {
      result[key] = clip(value, 128);
    }
  }
  return result;
}

export function describeLayer(node, getNode) {
  let frame = null;
  let locked = false;
  let hidden = false;
  const seen = new Set();
  for (let current = node; current && !seen.has(current.id); current = current.parentId && getNode(current.parentId)) {
    seen.add(current.id);
    if (current.isFrame || ['frame', 'artboard'].includes(current.kind)) frame = current;
    locked ||= !!current.locked;
    hidden ||= !!current.hidden || current.visible === false;
  }
  const layout = node.autoLayout;
  return {
    nodeId: node.id, name: clip(node.name || node.label || '', 128),
    kind: node.isFrame ? 'frame' : node.kind, parentId: node.parentId ?? null,
    frameId: frame?.id ?? null, frameName: clip(frame?.name ?? null, 128),
    locked, ...(hidden && { hidden }),
    ...fields(node, ['x', 'y', 'width', 'height', 'lockPosition', 'layoutWidth', 'layoutHeight',
      'layoutPosition', 'fill', 'stroke', 'strokeWidth', 'cornerRadius', 'fontSize', 'fontWeight', 'fontFamily']),
    ...(node.sourceCanvasId && { sourceCanvasId: node.sourceCanvasId }),
    ...(typeof node.text === 'string' && { text: clip(node.text, 1000) }),
    ...(node.constraints && { constraints: fields(node.constraints, ['horizontal', 'vertical']) }),
    ...(layout && { autoLayout: {
      ...fields(layout, ['direction', 'gap', 'widthMode', 'heightMode', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'wrap']),
      padding: typeof layout.padding === 'object' && layout.padding
        ? fields(layout.padding, ['top', 'right', 'bottom', 'left']) : layout.padding,
    } }),
  };
}

// Keep exact IDs before spending space on text or neighbours. Reserve envelope
// space for commas, truncation flags and counts, then check the final JSON.
export function selectionPayload({ documentId, pageId }, selection, byId, request) {
  const payload = { documentId, pageId, selection: [] };
  let remaining = MAX_BYTES - bytes(payload) - 128;
  function append(list, item) {
    const size = bytes(item) + 1;
    if (size > remaining) return false;
    remaining -= size;
    list.push(item);
    return true;
  }
  for (const item of selection) {
    const share = remaining / (selection.length - payload.selection.length);
    if (bytes(item) <= share && append(payload.selection, item)) continue;
    payload.truncated = true;
    const { nodeId, parentId, kind, locked } = item;
    if (!append(payload.selection, { nodeId, parentId, kind, locked })) break;
  }
  if (selection.length !== payload.selection.length) payload.omittedSelection = selection.length - payload.selection.length;
  if (byId && remaining > 100 && !payload.omittedSelection) {
    const related = [];
    for (const item of relatedLayers(byId, selection, request)) {
      if (!append(related, item)) {
        payload.truncated = true;
        break;
      }
    }
    if (related.length) payload.related = related;
  }
  return payload.selection.length && bytes(payload) <= MAX_BYTES ? payload : null;
}

function* relatedLayers(byId, selection, request) {
  const children = new Map();
  for (const node of byId.values()) {
    if (!node.parentId) continue;
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node);
  }
  const get = id => byId.get(id);
  const included = new Set(selection.map(item => item.nodeId));
  // Emit parent chains once, in order, even when a deep match wins.
  function* include(node) {
    const chain = [];
    while (node && !included.has(node.id)) {
      included.add(node.id);
      chain.push(node);
      node = get(node.parentId);
    }
    while (chain.length) {
      const item = describeLayer(chain.pop(), get);
      if (item.text) item.text = clip(item.text, 96);
      yield item;
    }
  }
  const roots = selection.map(item => get(item.nodeId)).filter(Boolean);
  for (const root of roots) yield* include(get(root.parentId));

  const query = String(request).toLowerCase();
  const named = node => {
    const name = String(node.name || node.label || '').trim().toLowerCase();
    return (name.length >= 2 && query.includes(name)) ||
      (typeof node.text === 'string' && node.text.length >= 2 && node.text.length <= query.length && query.includes(node.text.toLowerCase()));
  };
  const peers = new Set();
  const neighbours = new Set();
  const selectedByParent = new Map();
  for (const root of roots) {
    if (!root.parentId) continue;
    if (!selectedByParent.has(root.parentId)) selectedByParent.set(root.parentId, []);
    selectedByParent.get(root.parentId).push(root);
  }
  for (const [parentId, selected] of selectedByParent) {
    const siblings = children.get(parentId);
    const names = new Set(selected.map(node => node.name).filter(Boolean));
    const sources = new Set(selected.map(node => node.sourceCanvasId).filter(Boolean));
    const kinds = new Set(selected.map(node => node.kind));
    for (const sibling of siblings) {
      if (included.has(sibling.id) || !kinds.has(sibling.kind)) continue;
      if (sources.has(sibling.sourceCanvasId) || names.has(sibling.name) || named(sibling)) peers.add(sibling);
    }
    // For renamed siblings, sample the layers adjacent in stacking order.
    for (const [i, sibling] of siblings.entries()) {
      if (!included.has(sibling.id)) continue;
      for (const other of [siblings[i - 1], siblings[i + 1]]) {
        if (other && kinds.has(other.kind) && neighbours.size < 4) neighbours.add(other);
      }
    }
  }
  const queue = [...roots];
  const visited = new Set(included);
  const matches = [], layouts = [], text = [];
  const containers = [];
  for (let i = 0; i < queue.length; i++) {
    for (const child of children.get(queue[i].id) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      queue.push(child);
      if (named(child)) matches.push(child);
      else if (child.autoLayout || child.constraints || child.layoutWidth) layouts.push(child);
      else if (child.kind === 'text' && text.length < 4) text.push(child);
      else if (child.kind !== 'text' && containers.length < 4) containers.push(child);
    }
  }
  // Limit generic examples. Hundreds of interchangeable labels should not fill a turn.
  for (const group of [matches, peers, layouts, neighbours, text, containers]) {
    for (const node of group) yield* include(node);
  }
}
