/**
 * Per-shot title/subtitle drawing shared by the inspector preview and the
 * final MP4. Sizes are authored against a 1080px short edge and scaled to the
 * actual output, then shrunk until the whole block fits the safe area.
 */
export const CAPTION_DEFAULTS = Object.freeze({
  font: "system-ui, -apple-system, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif",
  size: 36,
  color: "#ffffff",
  position: "bottom",
  background: true,
});

export function captionOf(shot) {
  return {
    text: typeof shot?.captionText === "string" ? shot.captionText : "",
    font:
      typeof shot?.captionFont === "string" && shot.captionFont.trim()
        ? shot.captionFont
        : CAPTION_DEFAULTS.font,
    size: Number.isFinite(shot?.captionSize) ? shot.captionSize : CAPTION_DEFAULTS.size,
    color:
      typeof shot?.captionColor === "string" && shot.captionColor
        ? shot.captionColor
        : CAPTION_DEFAULTS.color,
    position: ["top", "center", "bottom"].includes(shot?.captionPosition)
      ? shot.captionPosition
      : CAPTION_DEFAULTS.position,
    background: shot?.captionBackground !== false,
  };
}

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function tokensOf(paragraph) {
  const tokens = [];
  let word = "";
  const flush = () => {
    if (word) tokens.push(word);
    word = "";
  };
  for (const char of paragraph) {
    if (CJK.test(char) || char === " ") {
      flush();
      tokens.push(char);
    } else {
      word += char;
    }
  }
  flush();
  return tokens;
}

/** Greedy wrap that keeps Latin words together and breaks CJK per character. */
export function wrapCaptionText(measure, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text ?? "").split("\n")) {
    let line = "";
    for (const token of tokensOf(paragraph)) {
      if (token === " " && !line) continue;
      const candidate = line + token;
      if (measure(candidate) <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line.trimEnd());
        line = token === " " ? "" : token;
      }
      // A single unbreakable token still has to fit: hard-break it.
      while (measure(line) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut -= 1;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines.filter((line, index, all) => line || all.length === 1);
}

/** Resolve font size, wrapped lines and the block rectangle for an output. */
export function layoutCaption(ctx, shot, width, height) {
  const caption = captionOf(shot);
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  if (!caption.text.trim()) return null;
  const scale = Math.min(w, h) / 1080;
  const margin = Math.min(w, h) * 0.06;
  let size = Math.max(8, caption.size * scale);
  let lines = [];
  let lineHeight = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    ctx.font = `600 ${size}px ${caption.font}`;
    lines = wrapCaptionText(
      (value) => ctx.measureText(value).width,
      caption.text,
      w - margin * 2,
    );
    lineHeight = size * 1.35;
    if (lines.length * lineHeight <= h - margin * 2 || size <= 8) break;
    size *= 0.92;
  }
  const padding = size * 0.4;
  const textWidth = Math.max(
    ...lines.map((line) => {
      ctx.font = `600 ${size}px ${caption.font}`;
      return ctx.measureText(line).width;
    }),
  );
  const blockWidth = Math.min(w - margin * 2 + padding * 2, textWidth + padding * 2);
  const blockHeight = lines.length * lineHeight + padding * 2;
  const x = (w - blockWidth) / 2;
  const y =
    caption.position === "top"
      ? margin
      : caption.position === "center"
        ? Math.max(margin, (h - blockHeight) / 2)
        : h - margin - blockHeight;
  return {
    caption,
    size,
    lines,
    lineHeight,
    padding,
    blockWidth,
    blockHeight,
    x,
    y: Math.max(margin, Math.min(y, h - margin - blockHeight)),
  };
}

/** Draw a shot's caption in output pixels. Text is never clipped. */
export function drawCaption(ctx, shot, width, height) {
  const layout = layoutCaption(ctx, shot, width, height);
  if (!layout) return null;
  const { caption, lines, lineHeight, padding, blockWidth, blockHeight, x, y } = layout;
  ctx.save();
  if (caption.background) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(x, y, blockWidth, blockHeight, Math.max(3, layout.size * 0.16));
      ctx.fill();
    } else {
      ctx.fillRect(x, y, blockWidth, blockHeight);
    }
  }
  ctx.fillStyle = caption.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${layout.size}px ${caption.font}`;
  lines.forEach((line, index) => {
    ctx.fillText(line, width / 2, y + padding + lineHeight * (index + 0.5));
  });
  ctx.restore();
  return layout;
}
