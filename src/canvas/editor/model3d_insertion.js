/**
 * Where an image-to-3D result belongs. A Frame/group target becomes the
 * parent, while a leaf target is replaced in place and keeps its Frame.
 */
export function resolveModel3dInsertion(target) {
  if (!target) return null;
  const isContainer =
    target.isFrame === true ||
    target.frame === true ||
    target.kind === "group" ||
    target.containerType === "frame" ||
    target.containerType === "section";
  if (isContainer) {
    const width = Math.max(1, Number(target.width) || 360);
    const height = Math.max(1, Number(target.height) || 360);
    const size = Math.max(80, Math.min(360, Math.round(Math.min(width, height) * 0.6)));
    return {
      parentId: target.id,
      replaceNodeId: null,
      box: {
        x: Math.round((Number(target.x) || 0) + (width - size) / 2),
        y: Math.round((Number(target.y) || 0) + (height - size) / 2),
        width: size,
        height: size,
      },
    };
  }
  return {
    parentId: target.parentId ?? undefined,
    replaceNodeId: target.id,
    box: null,
  };
}
