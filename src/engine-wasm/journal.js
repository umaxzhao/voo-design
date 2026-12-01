// Link revisions by small tokens so pending drag journals never pin old node arrays.
const revisions = new WeakMap();
const structural = new WeakSet();
const journals = new WeakMap();
export const nodesTracked = nodes => revisions.has(nodes);
export function trackNodes(nodes, includeStructural = true) {
  if (!revisions.has(nodes)) revisions.set(nodes, {});
  if (includeStructural) structural.add(nodes);
}
export function journalNodes(before, after, supplied) {
  if (!nodesTracked(before) || before === after) return;
  const includeStructural = structural.has(before);
  // Only the native adapter needs z-order diffs. The R-tree reconciles structural
  // replacements at its next read, without building maps during the mutation.
  if (!supplied && !includeStructural) return;
  trackNodes(after, includeStructural);
  const previous = revisions.get(before);
  const next = revisions.get(after);
  if (supplied) {
    journals.set(next, { before: previous, changes: supplied });
    return;
  }
  const old = new Map(before.map((node, z) => [node.id, { node, z }]));
  const changes = [];
  after.forEach((node, z) => {
    const previous = old.get(node.id);
    if (previous?.node !== node || previous?.z !== z) changes.push({ node, z });
    old.delete(node.id);
  });
  for (const id of old.keys()) changes.push({ id, remove: true });
  journals.set(next, { before: previous, changes });
}
export function changesSince(before, after) {
  const batches = [];
  const consumed = [];
  const visited = new Set();
  const start = revisions.get(before);
  if (!start) return null;
  for (let current = revisions.get(after); current !== start;) {
    if (visited.has(current)) return null;
    visited.add(current);
    const journal = journals.get(current);
    if (!journal) return null;
    batches.push(journal.changes);
    consumed.push(current);
    current = journal.before;
  }
  for (const nodes of consumed) journals.delete(nodes);
  const merged = new Map();
  for (const batch of batches.reverse()) for (const op of batch) merged.set(op.id ?? op.node.id, op);
  return [...merged.values()];
}
