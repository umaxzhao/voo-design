export function sourceSize(sourceDoc) {
  return {
    width: Math.max(1, sourceDoc.width || 1),
    height: Math.max(1, sourceDoc.height || 1),
  };
}

export function fitTransform(sourceDoc, targetWidth, targetHeight, layoutMode) {
  const source = sourceSize(sourceDoc);
  const scaleX = targetWidth / source.width;
  const scaleY = targetHeight / source.height;
  if (layoutMode === "fill") {
    return { scaleX, scaleY, left: 0, top: 0 };
  }
  const scale = Math.min(scaleX, scaleY);
  return {
    scaleX: scale,
    scaleY: scale,
    left: (targetWidth - source.width * scale) / 2,
    top: (targetHeight - source.height * scale) / 2,
  };
}
