/** Group adjacent paint kinds without changing the document's stacking order. */
export function mixedLayerSegments(nodes) {
  const segments = [];
  let pending = null;
  const flush = () => {
    if (!pending) return;
    segments.push(pending);
    pending = null;
  };
  for (const node of nodes ?? []) {
    if (node.visible === false) continue;
    if (node.kind === "canvasInstance") {
      flush();
      segments.push({ kind: "canvasInstance", id: node.id });
      continue;
    }
    // The engine composites model3d's live GLB frame in renderLayerPass.
    const kind = node.kind === "mesh3d" ? "3d" : "2d";
    if (pending?.kind !== kind) flush();
    if (!pending) pending = { kind, ids: [] };
    pending.ids.push(node.id);
  }
  flush();
  return segments;
}
