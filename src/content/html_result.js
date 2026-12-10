import { codedError } from "./errors.js";

const MAX_HTML_LENGTH = 180_000;

export function editableHtmlPrompt(prompt) {
  return [
    "Rebuild the attached design as editable webpage layout. Follow the requested changes below.",
    "Return a single fenced html code block containing a complete, self-contained HTML document.",
    "Use semantic HTML, embedded CSS and inline SVG. Keep headings, buttons and cards as separate elements.",
    "Use no JavaScript, remote assets, external fonts, embedded pages or network requests.",
    "Use inline SVG placeholders for photography. Do not return only a screenshot or wrap the reference in an image.",
    "",
    prompt,
  ].join("\n");
}

export function htmlFromTurn(turn) {
  const blocks = [...(turn?.querySelectorAll?.("pre, code-block, code") ?? [])]
    .map((block) => block.textContent?.trim() ?? "")
    .filter((text) => text && text.length <= MAX_HTML_LENGTH);
  const wrapSvg = (svg) => `<!doctype html><html><head><meta charset="utf-8"></head><body>${svg}</body></html>`;
  const parse = (text) => {
    const fenced = text.match(/^```html\s*([\s\S]+?)\s*```$/i);
    const html = fenced?.[1] ?? text;
    const svgFenced = text.match(/^```svg\s*([\s\S]+?)\s*```$/i);
    const svg = svgFenced?.[1]
      ?? (/^\s*<svg\b/i.test(text) && /<\/svg>\s*$/i.test(text) ? text : null);
    if (svg) return wrapSvg(svg);
    if (/^\s*(?:<!doctype\s+html\s*>\s*)?<(?:html|head|style|body|main|div|section|article)\b/i.test(html) &&
        /<\/(?:html|body|main|div|section|article)>\s*$/i.test(html)) return html;
    return "";
  };
  // Prefer an explicitly fenced html/svg block over unrelated code blocks.
  for (const text of blocks) {
    if (!/^```(?:html|svg)\b/i.test(text)) continue;
    const result = parse(text);
    if (result) return result;
  }
  for (const text of blocks) {
    if (/^```/i.test(text)) continue;
    const result = parse(text);
    if (result) return result;
  }
  return "";
}

export async function collectGeneratedHtml(adapter, { baseline, timeoutMs, settleMs, sleep, now }) {
  const deadline = now() + timeoutMs;
  const priorHtml = new Set(baseline.values());
  let last = "";
  let stableSince = 0;
  while (now() < deadline) {
    const turns = adapter.getAssistantTurns();
    const turn = turns.at(-1);
    const html = htmlFromTurn(turn);
    const unchanged = baseline.has(turn) ? html === baseline.get(turn) : turns.length <= baseline.size && priorHtml.has(html);
    if (!html || unchanged || adapter.isBusy()) {
      last = "";
    } else if (html !== last) {
      last = html;
      stableSince = now();
    } else if (now() - stableSince >= settleMs) {
      return { html };
    }
    await sleep(250);
  }
  throw codedError("noHtml");
}
