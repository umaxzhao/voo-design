import { docToScreenRect } from "./chrome_coords.js";
import { roundRectPath } from "./render_basic_shapes.js";

const SECTION_COLOR = "rgba(178, 255, 214, 0.58)";
const SECTION_LABEL_BG = "rgba(22, 22, 22, 0.88)";

// Sections are rare in a large document; rescanning every layer per frame is
// wasted work. The node array is immutable, so the candidates stay valid.
const sectionsByNodes = new WeakMap();

function sectionsOf(nodes) {
  let cached = sectionsByNodes.get(nodes);
  if (!cached) {
    cached = nodes.filter(node => node.section === true);
    sectionsByNodes.set(nodes, cached);
  }
  return cached;
}

/** Draws organizational Sections in stage chrome only; they never enter exports. */
export function drawSections(ctx, nodes, viewport) {
  const sections = sectionsOf(nodes);
  if (sections.length === 0) return;

  ctx.save();
  ctx.font = "500 11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (const section of sections) {
    if (section.visible === false) continue;
    const rect = docToScreenRect(section, viewport);
    const radius = Math.max(0, Number(section.cornerRadius) || 0) * viewport.zoom;
    ctx.strokeStyle = SECTION_COLOR;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    roundRectPath(
      ctx,
      rect.x + 0.5,
      rect.y + 0.5,
      Math.max(0, rect.width - 1),
      Math.max(0, rect.height - 1),
      radius,
    );
    ctx.stroke();
    ctx.setLineDash([]);

    const title = section.name?.trim();
    if (!title) continue;
    const width = ctx.measureText(title).width + 12;
    const labelY = Math.max(2, rect.y - 20);
    ctx.fillStyle = SECTION_LABEL_BG;
    ctx.fillRect(rect.x, labelY, width, 18);
    ctx.fillStyle = SECTION_COLOR;
    ctx.fillText(title, rect.x + 6, labelY + 9);
  }
  ctx.restore();
}
