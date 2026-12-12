/** Pure document comparisons for the revision + undo phase of a design run.
 * Kept free of Node APIs so the editor page and the runner share one signature. */
const SIGNATURE_FIELDS = ['kind', 'x', 'y', 'width', 'height', 'rotation', 'text', 'fill', 'fontSize', 'fontWeight', 'opacity'];

export function nodeSignature(node = {}) {
  return SIGNATURE_FIELDS.map(field => node[field] ?? '').join('\u0001');
}

/** Order-insensitive document identity: node ids plus their rendered fields. */
export function documentSignature(doc = {}) {
  return (doc.nodes || [])
    .map(node => `${node.id}\u0002${nodeSignature(node)}`)
    .sort()
    .join('\u0003');
}

export function diffDocuments(before = {}, after = {}) {
  const beforeNodes = new Map((before.nodes || []).map(node => [node.id, node]));
  const afterNodes = new Map((after.nodes || []).map(node => [node.id, node]));
  const added = [...afterNodes.keys()].filter(id => !beforeNodes.has(id)).sort();
  const removed = [...beforeNodes.keys()].filter(id => !afterNodes.has(id)).sort();
  const changed = [...afterNodes.keys()]
    .filter(id => beforeNodes.has(id) && nodeSignature(beforeNodes.get(id)) !== nodeSignature(afterNodes.get(id)))
    .sort();
  const preserved = [...afterNodes.keys()]
    .filter(id => beforeNodes.has(id) && nodeSignature(beforeNodes.get(id)) === nodeSignature(afterNodes.get(id)))
    .sort();
  return { added, removed, changed, preserved };
}

const textOf = node => String(node?.text ?? '');

/** A node is related to the revision when it carries an expected string, or is
 * an ancestor/descendant of one: a CTA label change legitimately resizes its
 * button and row too. Everything else changing is unrelated drift. */
function relatedIds(doc, needles) {
  const nodes = doc.nodes || [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const related = new Set();
  const addDescendants = id => {
    for (const node of nodes) if (node.parentId === id && !related.has(node.id)) { related.add(node.id); addDescendants(node.id); }
  };
  for (const node of nodes) {
    if (!needles.some(needle => needle && textOf(node).includes(needle))) continue;
    related.add(node.id);
    for (let parent = byId.get(node.parentId); parent; parent = byId.get(parent.parentId)) related.add(parent.id);
    addDescendants(node.id);
  }
  return related;
}

export function summarizeRevision({ before = {}, after = {}, undone = {}, expect = {}, undoSteps = 0, undoError } = {}) {
  const diff = diffDocuments(before, after);
  const needles = [expect.addedText, expect.removedText].filter(Boolean);
  const related = relatedIds(before, needles);
  for (const id of relatedIds(after, needles)) related.add(id);
  const unrelatedChanges = [...diff.changed, ...diff.removed, ...diff.added]
    .filter(id => !related.has(id))
    .sort();
  const afterText = (after.nodes || []).map(textOf).join('\n');
  const missing = expect.addedText && !afterText.includes(expect.addedText) ? `missing "${expect.addedText}"` : null;
  const stale = expect.removedText && afterText.includes(expect.removedText) ? `"${expect.removedText}" still present` : null;
  return {
    expectedChange: needles.length
      ? { ok: !missing && !stale, detail: [missing, stale].filter(Boolean).join('; ') || 'revision applied' }
      : { ok: true, detail: 'no expectation declared' },
    changed: diff.changed.length,
    added: diff.added.length,
    removed: diff.removed.length,
    preserved: diff.preserved.length,
    unrelatedChanges,
    undoRestored: documentSignature(before) === documentSignature(undone),
    undoSteps,
    undoError: undoError || null,
  };
}
