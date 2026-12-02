const CHROME_FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const SIZE_LABEL_FONT_SIZE = 11;
const SIZE_LABEL_HEIGHT = 18;
const SIZE_LABEL_PADDING_X = 5;
const SIZE_LABEL_GAP = 6;
const SIZE_LABEL_RADIUS = 2;
const SIZE_LABEL_TEXT = "#111111";

const VIEWPORT_MARGIN = 4;

function clampToViewport(value, end, inset) {
  if (!Number.isFinite(end)) return value;
  return Math.max(inset, Math.min(value, end - inset));
}

function placeRotatedChip(ctx, corners, node, width, stageWidth, stageHeight) {
  const angle = (node.rotation || 0) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const offset = SIZE_LABEL_GAP + SIZE_LABEL_HEIGHT / 2;
  const extentX = (Math.abs(cos) * width + Math.abs(sin) * SIZE_LABEL_HEIGHT) / 2;
  const extentY = (Math.abs(sin) * width + Math.abs(cos) * SIZE_LABEL_HEIGHT) / 2;
  const insetX = extentX + VIEWPORT_MARGIN, insetY = extentY + VIEWPORT_MARGIN;
  // nodeCorners returns NW, NE, SE, SW in local order. A vertical flip
  // exchanges the physical edges but the chrome text must stay unmirrored.
  const edgeCenter = (below) => {
    const start = below !== Boolean(node.flipV) ? 2 : 0;
    const sign = below ? 1 : -1;
    return {
      x: (corners[start].x + corners[start + 1].x) / 2 - sign * sin * offset,
      y: (corners[start].y + corners[start + 1].y) / 2 + sign * cos * offset,
    };
  };
  const below = edgeCenter(true);
  const above = edgeCenter(false);
  const displacement = point =>
    Math.abs(clampToViewport(point.x, stageWidth, insetX) - point.x) +
    Math.abs(clampToViewport(point.y, stageHeight, insetY) - point.y);
  const center = displacement(below) <= displacement(above) ? below : above;
  ctx.translate(clampToViewport(center.x, stageWidth, insetX), clampToViewport(center.y, stageHeight, insetY));
  ctx.rotate(angle);
}

/** Selection dimensions and the gap from the edge stay in CSS pixels. */
export function paintSizeLabel(ctx, box, text, color, frameCorners, node) {
  if (typeof ctx.measureText !== "function" || typeof ctx.fillText !== "function") return;
  ctx.save();
  ctx.font = `500 ${SIZE_LABEL_FONT_SIZE}px ${CHROME_FONT_FAMILY}`;
  const textWidth = ctx.measureText(text)?.width;
  if (!Number.isFinite(textWidth)) {
    ctx.restore();
    return;
  }
  const width = textWidth + SIZE_LABEL_PADDING_X * 2;
  const scale = ctx.getTransform?.().a || 1;
  const stageWidth = ctx.canvas?.width / scale;
  const stageHeight = ctx.canvas?.height / scale;
  let left, top;
  if (frameCorners) {
    placeRotatedChip(ctx, frameCorners, node, width, stageWidth, stageHeight);
    left = -width / 2;
    top = -SIZE_LABEL_HEIGHT / 2;
  } else {
    left = clampToViewport(Math.round(box.x + box.width / 2 - width / 2), stageWidth - width, VIEWPORT_MARGIN);
    const below = Math.round(box.y + box.height + SIZE_LABEL_GAP);
    const fitsBelow = !Number.isFinite(stageHeight) || below + SIZE_LABEL_HEIGHT <= stageHeight - VIEWPORT_MARGIN;
    const above = Math.round(box.y - SIZE_LABEL_HEIGHT - SIZE_LABEL_GAP);
    top = clampToViewport(fitsBelow ? below : above, stageHeight - SIZE_LABEL_HEIGHT, VIEWPORT_MARGIN);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(left, top, width, SIZE_LABEL_HEIGHT, SIZE_LABEL_RADIUS);
    ctx.fill();
  } else {
    ctx.fillRect(left, top, width, SIZE_LABEL_HEIGHT);
  }
  ctx.fillStyle = SIZE_LABEL_TEXT;
  ctx.fillText(text, left + width / 2, top + SIZE_LABEL_HEIGHT / 2);
  ctx.restore();
}
