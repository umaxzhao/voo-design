/**
 * Draws a `model3d` layer's rendered 3D preview canvas into its box, or a clean
 * geometric placeholder while the GLB mesh is decoding.
 */
export function drawModel3dNode(ctx, node, frame) {
  const { x, y, width, height } = node;
  if (frame) {
    ctx.drawImage(frame, x, y, width, height);
    return;
  }
  ctx.save();
  ctx.fillStyle = "#18181b";
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = "rgba(167,255,212,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 1, y + 1, Math.max(0, width - 2), Math.max(0, height - 2));
  const cx = x + width * 0.5;
  const cy = y + height * 0.5;
  const r = Math.max(12, Math.min(width, height) * 0.16);
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.86, cy - r * 0.5);
  ctx.lineTo(cx + r * 0.86, cy + r * 0.5);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.86, cy + r * 0.5);
  ctx.lineTo(cx - r * 0.86, cy - r * 0.5);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}
