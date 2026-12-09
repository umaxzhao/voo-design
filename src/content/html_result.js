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
  for (const block of turn?.querySelectorAll?.("pre, code-block, code") ?? []) {
    const text = block.textContent?.trim() ?? "";
    if (text.length > MAX_HTML_LENGTH) continue;
    const fenced = text.match(/^```html\s*([\s\S]+?)\s*```$/i);
    const html = fenced?.[1] ?? text;
    const svgFenced = text.match(/^```svg\s*([\s\S]+?)\s*```$/i);
    const svg = svgFenced?.[1]
      ?? (/^\s*<svg\b/i.test(text) && /<\/svg>\s*$/i.test(text) ? text : null);
    if (svg) {
      return `<!doctype html><html><head><meta charset="utf-8"></head><body>${svg}</body></html>`;
    }
    if (/^\s*(?:<!doctype\s+html\s*>\s*)?<(?:html|head|style|body|main|div|section|article)\b/i.test(html) &&
        /<\/(?:html|body|main|div|section|article)>\s*$/i.test(html)) return html;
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
