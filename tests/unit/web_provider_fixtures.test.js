import { afterEach, describe, expect, it } from "vitest";
import { GeminiAdapter } from "../../src/content/adapters/gemini.js";
import { ChatGptAdapter } from "../../src/content/adapters/chatgpt.js";
import { collectGeneratedImages } from "../../src/content/result_collection.js";
import { collectGeneratedHtml } from "../../src/content/html_result.js";
import { el, installDocument } from "./helpers/mini_dom.js";

afterEach(() => {
  delete globalThis.document;
  delete globalThis.window;
});

const DESIGN_HTML = `<!DOCTYPE html>
<html><head><style>main{padding:24px;background:#101014;color:#fff}</style></head>
<body><main>
  <h1>Ticket App</h1>
  <p>Tonight at the arena</p>
  <button>Buy tickets</button>
  <svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">
    <rect x="4" y="4" width="48" height="32" fill="#b2ffd6" />
    <circle cx="84" cy="36" r="24" fill="#e5b2ff" />
  </svg>
</main></body></html>`;

function geminiTurn(children) {
  return el("model-response", {}, [el("message-content", {}, children)]);
}

function chatgptTurn(children) {
  return el("div", { "data-turn": "assistant" }, children);
}

function codeBlock(html) {
  return el("pre", {}, [el("code", { text: html })]);
}

function bitmap(src, extra = {}) {
  return el("img", { src, alt: "generated", ...extra });
}

describe("Gemini response fixtures", () => {
  it("collects a generated bitmap and ignores the user attachment and avatar chrome", () => {
    const generated = bitmap("https://lh3.googleusercontent.com/gg-dl/result.png");
    installDocument([
      geminiTurn([
        bitmap("https://lh3.googleusercontent.com/a/avatar.png"),
        el("user-query", {}, [bitmap("https://lh3.googleusercontent.com/uploaded.png")]),
        el("generated-image", {}, [generated]),
      ]),
    ], { hostname: "gemini.google.com", pathname: "/app/1" });
    expect(new GeminiAdapter().collectGeneratedPreviews()).toEqual([generated]);
  });

  it("reads inline SVG, a full HTML document and a design mockup from assistant code blocks", async () => {
    const svgOnly = "<!DOCTYPE html><html><body><svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4' fill='red' /></svg></body></html>";
    for (const html of [svgOnly, DESIGN_HTML]) {
      installDocument([geminiTurn([codeBlock(html)])], { hostname: "gemini.google.com", pathname: "/app/1" });
      let clock = 0;
      const result = await collectGeneratedHtml(new GeminiAdapter(), {
        baseline: new Map(), timeoutMs: 1000, settleMs: 0,
        sleep: async () => { clock += 250; }, now: () => clock,
      });
      expect(result.html).toBe(html);
    }
  });

  it("times out cleanly while the model is still busy", async () => {
    installDocument([geminiTurn([])], { hostname: "gemini.google.com", pathname: "/app/1" });
    const adapter = new GeminiAdapter();
    adapter.isBusy = () => true;
    let clock = 0;
    await expect(collectGeneratedImages(adapter, {
      timeoutMs: 1000, settleMs: 100,
      sleep: async () => { clock += 500; }, now: () => clock,
    })).rejects.toMatchObject({ code: "timeout" });
    clock = 0;
    await expect(collectGeneratedHtml(adapter, {
      baseline: new Map(), timeoutMs: 1000, settleMs: 100,
      sleep: async () => { clock += 500; }, now: () => clock,
    })).rejects.toMatchObject({ code: "noHtml" });
  });
});

describe("ChatGPT response fixtures", () => {
  it("collects a generated bitmap and ignores a user upload", () => {
    const generated = bitmap("https://files.oaiusercontent.com/result.png");
    installDocument([
      chatgptTurn([
        el("div", { "data-message-author-role": "user" }, [bitmap("blob:https://chatgpt.com/upload")]),
        el("div", { "data-testid": "generated-image-preview" }, [generated]),
      ]),
    ], { hostname: "chatgpt.com", pathname: "/c/1" });
    expect(new ChatGptAdapter().collectGeneratedPreviews()).toEqual([generated]);
  });

  it("reads inline SVG and a design mockup from assistant code blocks", async () => {
    for (const html of [DESIGN_HTML]) {
      installDocument([chatgptTurn([codeBlock(html)])], { hostname: "chatgpt.com", pathname: "/c/1" });
      let clock = 0;
      const result = await collectGeneratedHtml(new ChatGptAdapter(), {
        baseline: new Map(), timeoutMs: 1000, settleMs: 0,
        sleep: async () => { clock += 250; }, now: () => clock,
      });
      expect(result.html).toBe(html);
    }
  });

  it("ignores an HTML-only reply that is not a document and keeps waiting for a real one", async () => {
    installDocument([chatgptTurn([codeBlock("Here is a description, not HTML.")])], { hostname: "chatgpt.com", pathname: "/c/1" });
    let clock = 0;
    await expect(collectGeneratedHtml(new ChatGptAdapter(), {
      baseline: new Map(), timeoutMs: 500, settleMs: 100,
      sleep: async () => { clock += 250; }, now: () => clock,
    })).rejects.toMatchObject({ code: "noHtml" });
  });
});
