const NORMAL_BLEND_MODES = new Set(["source-over", "normal", "pass-through"]);
const BACKDROP_EFFECT = /(?:backdrop|background|glass)/i;

/**
 * A root run is a top-level layer and its contiguous descendants. Immutable
 * document edits replace every object in the moved subtree, so changes anywhere
 * in one run can reuse the pictures of every other run.
 */
export function rootRuns(nodes) {
  const positions = new Map(nodes.map((node, index) => [node.id, index]));
  const runs = [];
  let current = null;
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.parentId == null) {
      current = { start: index, end: index + 1, rootId: node.id };
      runs.push(current);
      continue;
    }
    const parent = positions.get(node.parentId);
    if (!current || parent == null || parent < current.start || parent >= index) return null;
    current.end = index + 1;
  }
  return runs;
}

/** Reject content whose pixels can depend on a backdrop outside its own run. */
export function rootRunDocumentSupported(nodes) {
  if (nodes.length < 2) return false;
  for (const node of nodes) {
    if (["adjustment", "boolean", "video", "model3d"].includes(node.kind)) return false;
    if (node.clipTo || node.maskBase || node.maskId || node.layerBlur > 0 || node.backgroundBlur > 0) return false;
    if (node.warpMesh || node.perspectiveCorners || node.perspectiveQuad || node.puppetPins?.length) return false;
    if (node.animations?.length || node.timing) return false;
    if (!NORMAL_BLEND_MODES.has(node.blendMode ?? "source-over")) return false;
    if (node.fillBlendMode && node.fillBlendMode !== "source-over") return false;
    if (Object.entries(node.effects ?? {}).some(([name, effect]) => effect?.enabled && BACKDROP_EFFECT.test(name))) return false;
  }
  return true;
}

/**
 * Return the single changed run, or null for insertion, deletion, reorder,
 * multi-root edits, malformed ancestry and frames with no changed objects.
 */
export function changedRootRun(previous, next) {
  if (!previous || previous.length !== next.length || !rootRunDocumentSupported(next)) return null;
  const runs = rootRuns(next);
  if (!runs || runs.length < 2) return null;
  let first = -1;
  let last = -1;
  for (let index = 0; index < next.length; index += 1) {
    if (previous[index] === next[index]) continue;
    if (previous[index]?.id !== next[index].id) return null;
    if (first < 0) first = index;
    last = index;
  }
  if (first < 0) return null;
  const run = runs.find(candidate => first >= candidate.start && last < candidate.end);
  return run ? { start: run.start, end: run.end, rootId: run.rootId } : null;
}

export function sameRootRunViewport(previous, next) {
  return !!previous && previous.zoom === next.zoom && previous.panX === next.panX && previous.panY === next.panY;
}
