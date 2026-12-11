/**
 * Safe, dependency-free SKILL.md preview parsing.
 *
 * Returns fenced code blocks and text blocks whose markdown links are turned
 * into segments. Only http(s) links become link segments; javascript:, data:
 * and other schemes stay literal text, so the renderer never creates an
 * unsafe anchor.
 */

export function isSafePreviewUrl(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const LINK_PATTERN = /\[([^\]]+)\]\(([^)\s]+)\)/g;

function withSegments(block) {
  if (block.type !== "text") return block;
  const segments = [];
  let last = 0;
  for (const match of block.text.matchAll(LINK_PATTERN)) {
    if (match.index > last) segments.push({ type: "text", text: block.text.slice(last, match.index) });
    if (isSafePreviewUrl(match[2])) segments.push({ type: "link", label: match[1], href: match[2] });
    else segments.push({ type: "text", text: match[0] });
    last = match.index + match[0].length;
  }
  if (last < block.text.length) segments.push({ type: "text", text: block.text.slice(last) });
  return { ...block, segments };
}

export function parseSkillPreview(raw) {
  const text = String(raw ?? "").replace(/\r\n/g, "\n");
  const blocks = [];
  let buffer = [];
  let code = null;
  const flushText = () => {
    if (!buffer.length) return;
    const text = buffer.join("\n");
    // Whitespace around fences (and an empty document) is not a visible block.
    if (text.trim()) blocks.push({ type: "text", text });
    buffer = [];
  };
  for (const line of text.split("\n")) {
    const fence = line.match(/^```(\w*)\s*$/);
    if (code) {
      if (fence) {
        blocks.push({ type: "code", language: code.language, text: code.lines.join("\n") });
        code = null;
      } else {
        code.lines.push(line);
      }
      continue;
    }
    if (fence) {
      flushText();
      code = { language: fence[1] || "", lines: [] };
      continue;
    }
    buffer.push(line);
  }
  if (code) blocks.push({ type: "code", language: code.language, text: code.lines.join("\n") });
  flushText();
  return blocks.map(withSegments);
}
