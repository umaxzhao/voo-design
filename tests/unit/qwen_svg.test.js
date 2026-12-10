import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_QWEN_SVG_BASE_URL,
  QWEN_SVG_MODEL_ENTRY,
  getLocalQwenSvg,
  isQwenSvgEnabled,
  isQwenSvgModel,
  probeLocalQwenSvg,
  removeLocalQwenSvg,
  saveLocalQwenSvg,
  setQwenSvgEnabled,
} from "../../src/shared/qwen_svg_local.js";
import {
  buildQwenSvgPrompt,
  extractQwenSvg,
  generateQwenSvgArtwork,
  importQwenSvgToCanvas,
  requestQwenSvg,
} from "../../src/canvas/agent/qwen_svg.js";
import { createSvgLayerActions } from "../../src/canvas/editor/svg-layer-actions.js";
import { createDocument } from "../../src/canvas/editor/scene_doc_factory.js";
import { generateVector } from "../../src/canvas/agent/canvas-tools-vector-assets.js";

const FIXTURE = readFileSync(new URL("../fixtures/qwen-svg/doraemon.svg", import.meta.url), "utf8");
const ANIMATED_AUDIO_FIXTURE = readFileSync(new URL("../fixtures/qwen-svg/animated-audio.svg", import.meta.url), "utf8");
const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120">
  <defs><linearGradient id="g" x2="1"><stop stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>
  <path d="M10 10 L190 10 L100 110 Z" fill="url(#g)"/>
  <text x="20" y="60" font-size="18" fill="#112233">Hello</text>
</svg>`;

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
}

function installEditor() {
  let doc = createDocument(1200, 800);
  const commits = [];
  const select = vi.fn();
  const selectExactly = vi.fn();
  const editor = {
    getDoc: () => doc,
    select,
    selectExactly,
    ...createSvgLayerActions({
      getDoc: () => doc,
      setDoc: (next) => { commits.push(doc); doc = next; },
      select,
      selectExactly,
    }),
  };
  return { editor, getDoc: () => doc, commits };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(async () => {
  await setQwenSvgEnabled(false);
  await removeLocalQwenSvg();
  delete globalThis.window?.__vooEditor;
  vi.unstubAllGlobals();
});

describe("Qwen-SVG experimental model entry", () => {
  it("registers an opt-in vector model with honestly unreleased weights", () => {
    expect(QWEN_SVG_MODEL_ENTRY).toMatchObject({
      id: "qwen-svg",
      capability: "vectorize",
      tier: "experimental",
      enabledByDefault: false,
    });
    expect(QWEN_SVG_MODEL_ENTRY.weights).toMatchObject({ status: "unreleased", hfRepo: null, license: null });
    expect(isQwenSvgModel("Qwen-SVG")).toBe(true);
    expect(isQwenSvgModel("Unlimited-SVG")).toBe(false);
  });

  it("keeps the experimental switch off by default and persists it", async () => {
    expect(await isQwenSvgEnabled()).toBe(false);
    await setQwenSvgEnabled(true);
    expect(await isQwenSvgEnabled()).toBe(true);
    await setQwenSvgEnabled(false);
    expect(await isQwenSvgEnabled()).toBe(false);
  });

  it("probes a compatible local server without saving endpoint credentials", async () => {
    const fetchMock = vi.fn(async () => Response.json({ data: [{ id: "Qwen-SVG" }] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(probeLocalQwenSvg({ baseUrl: DEFAULT_QWEN_SVG_BASE_URL })).resolves.toEqual({ model: "Qwen-SVG" });
    expect(fetchMock).toHaveBeenCalledWith(DEFAULT_QWEN_SVG_BASE_URL + "/models", expect.objectContaining({
      credentials: "omit",
      redirect: "error",
    }));
    expect(await getLocalQwenSvg()).toBeNull();
  });

  it("uses the saved endpoint for generation", async () => {
    await saveLocalQwenSvg({ baseUrl: DEFAULT_QWEN_SVG_BASE_URL, model: "Qwen-SVG" });
    const fetchMock = vi.fn(async () => Response.json({ choices: [{ message: { content: SAMPLE } }] }));
    const result = await requestQwenSvg({ prompt: "draw a mark", fetch: fetchMock });
    expect(fetchMock.mock.calls[0][0]).toBe(DEFAULT_QWEN_SVG_BASE_URL + "/chat/completions");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe("Qwen-SVG");
    expect(result.svg).toBe(SAMPLE);
  });

  it.each(["https://remote.example/v1", "not a url", "http://127.0.0.1:10001/v1?token=secret"])(
    "rejects an invalid local endpoint (%s)",
    async (value) => {
      await expect(saveLocalQwenSvg({ baseUrl: value })).rejects.toMatchObject({ code: "invalidLocalEndpoint" });
    },
  );

  it("still reports missing weights when no endpoint is saved", async () => {
    await removeLocalQwenSvg();
    await expect(requestQwenSvg({ prompt: "draw" })).rejects.toMatchObject({
      code: "qwenSvgModelNotAvailable",
      message: expect.stringContaining("not available"),
    });
  });

  it("stores endpoint-bound credentials and clears them on removal", async () => {
    await saveLocalQwenSvg({ baseUrl: DEFAULT_QWEN_SVG_BASE_URL, apiKey: "secret", model: "Qwen-SVG" });
    expect(await getLocalQwenSvg()).toEqual({ baseUrl: DEFAULT_QWEN_SVG_BASE_URL, model: "Qwen-SVG", hasApiKey: true });
    await removeLocalQwenSvg();
    expect(await getLocalQwenSvg()).toBeNull();
  });
});

describe("Qwen-SVG call entry", () => {
  it("builds a constrained SVG prompt while preserving the user request", () => {
    const prompt = buildQwenSvgPrompt("a mint tin with a leaf mark", { width: 320, height: 240 });
    expect(prompt).toContain("viewBox=\"0 0 320 240\"");
    expect(prompt).toContain("a mint tin with a leaf mark");
    expect(prompt).toContain("no <image>");
  });

  it("extracts a complete SVG from prose and fences but rejects unsafe or incomplete output", () => {
    expect(extractQwenSvg(`Here you go:\n\`\`\`svg\n${SAMPLE}\n\`\`\``)).toBe(SAMPLE);
    expect(() => extractQwenSvg("no drawing here")).toThrow(expect.objectContaining({ code: "qwenSvgEmpty" }));
    expect(() => extractQwenSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/>')).toThrow(
      expect.objectContaining({ code: "qwenSvgEmpty" }),
    );
    // A doctype before the root is discarded rather than imported.
    expect(extractQwenSvg('<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"></svg>')).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    expect(() => extractQwenSvg('<svg xmlns="http://www.w3.org/2000/svg"><!ENTITY x "y"></svg>')).toThrow(
      expect.objectContaining({ code: "qwenSvgInvalid" }),
    );
  });

  it("reads a streamed OpenAI-compatible completion", async () => {
    const chunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: "```svg\\n" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: SAMPLE } }] })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");
    const fetchMock = vi.fn(async () => new Response(chunks, { headers: { "content-type": "text/event-stream" } }));
    const result = await requestQwenSvg({
      prompt: "draw a mark",
      endpoint: { url: "http://127.0.0.1:10001/v1/chat/completions", model: "Qwen-SVG" },
      fetch: fetchMock,
    });
    expect(result.svg).toBe(SAMPLE);
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: "Qwen-SVG", stream: true, temperature: 0 });
  });

  it("reports the model as not available before any network call when nothing serves it", async () => {
    await expect(requestQwenSvg({ prompt: "draw" })).rejects.toMatchObject({
      code: "qwenSvgModelNotAvailable",
      message: expect.stringContaining("not available"),
    });
  });

  it("maps an endpoint that does not serve the model to the same not-available error", async () => {
    const fetchMock = vi.fn(async () => new Response("model not found", { status: 404 }));
    await expect(requestQwenSvg({
      prompt: "draw",
      endpoint: { url: "http://127.0.0.1:10001/v1/chat/completions", model: "Qwen-SVG" },
      fetch: fetchMock,
    })).rejects.toMatchObject({ code: "qwenSvgModelNotAvailable" });
  });
});

describe("Qwen-SVG SVG sanitization", () => {
  const SVG = (body = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">${body}</svg>`;

  it("rejects a real ENTITY declaration in the prolog or the body", () => {
    expect(() =>
      extractQwenSvg('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + SVG("<text>&xxe;</text>")),
    ).toThrow(expect.objectContaining({ code: "qwenSvgInvalid" }));
    expect(() => extractQwenSvg(SVG('<!ENTITY x "y"><path d="M0 0"/>'))).toThrow(
      expect.objectContaining({ code: "qwenSvgInvalid" }),
    );
  });

  it("strips script, style and event handlers and never executes them", () => {
    delete globalThis.__qwenSvgPwned;
    const out = extractQwenSvg(
      SVG('<style>@import url(https://evil.example/x.css); @keyframes a{to{opacity:0}}</style>' +
        '<script>globalThis.__qwenSvgPwned = true;</script>' +
        '<path d="M0 0" onload="globalThis.__qwenSvgPwned = true"/>'),
    );
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<style");
    expect(out).not.toMatch(/@keyframes|@import/);
    expect(out).not.toContain("onload");
    expect(out).toContain('<path d="M0 0"/>');
    expect(globalThis.__qwenSvgPwned).toBeUndefined();
  });

  it("removes external href/src references but keeps internal ones", () => {
    const out = extractQwenSvg(
      SVG('<use href="#local"/><use href="https://evil.example/x.svg#a"/>' +
        '<image src="https://evil.example/a.png" width="1" height="1"/>' +
        '<path d="M0 0" fill="url(https://evil.example/p.svg#g)"/>'),
    );
    expect(out).not.toContain("https://evil.example");
    expect(out).toContain('href="#local"');
    expect(out).toContain('fill="none"');
  });

  it("drops foreignObject HTML subtrees", () => {
    const out = extractQwenSvg(
      SVG('<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">' +
        '<script>globalThis.__qwenSvgPwned = true;</script>hello</div></foreignObject>' +
        '<path d="M1 1"/>'),
    );
    expect(out).not.toContain("foreignObject");
    expect(out).not.toContain("<div");
    expect(out).not.toContain("hello");
    expect(out).toContain('<path d="M1 1"/>');
  });

  it("handles a deeply nested SVG without a recursion blow-up", () => {
    const depth = 4000;
    const nested = SVG("<g>".repeat(depth) + '<path d="M0 0L1 1"/>' + "</g>".repeat(depth));
    const out = extractQwenSvg(nested);
    expect(out).toContain('<path d="M0 0L1 1"/>');
    expect((out.match(/<g>/g) ?? []).length).toBe(depth);
  });
});

describe("Qwen-SVG canvas import", () => {
  it("ignores animation, CSS keyframes and audio tags while importing the static artwork", () => {
    const { editor, getDoc } = installEditor();
    expect(globalThis.__qwenSvgPwned).toBeUndefined();
    const result = importQwenSvgToCanvas(editor, ANIMATED_AUDIO_FIXTURE, { x: 60, y: 40, name: "Animated audio" });
    expect(result.layerIds).toHaveLength(2);
    expect(result.kinds.sort()).toEqual(["path", "text"]);
    expect(result.gradientLayers).toBe(1);
    expect(result.pathLayers).toBe(1);
    expect(result.textLayers).toBe(1);
    expect(getDoc().nodes.every((node) => !["cosine", "band", "animateTransform"].includes(node.kind))).toBe(true);
    expect(globalThis.__qwenSvgPwned).toBeUndefined();
  });

  it("reports unimportable model SVG as a clear error instead of crashing", () => {
    const { editor } = installEditor();
    expect(() => importQwenSvgToCanvas(editor, "not an svg")).toThrow(
      expect.objectContaining({ code: "qwenSvgInvalid" }),
    );
  });

  it("imports the official example SVG as editable path, gradient and text layers", () => {
    const { editor, getDoc, commits } = installEditor();
    const result = importQwenSvgToCanvas(editor, FIXTURE, { x: 300, y: 200, name: "Doraemon" });
    expect(result.ok).toBe(true);
    expect(result.method).toBe("qwen-svg");
    expect(result.layerIds.length).toBeGreaterThan(100);
    expect(result.kinds).toEqual(expect.arrayContaining(["path", "text"]));
    expect(result.pathLayers).toBeGreaterThan(50);
    expect(result.textLayers).toBe(2);
    expect(result.gradientLayers).toBeGreaterThan(0);
    expect(result.sourceSvg).toBe(FIXTURE);
    expect(result.vooFile.document.nodes.length).toBe(result.layerIds.length);
    expect(commits).toHaveLength(1);
    expect(getDoc().nodes.length).toBe(result.layerIds.length);
  });

  it("runs the opt-in generation entry and imports the returned SVG", async () => {
    const { editor, getDoc } = installEditor();
    const requestSvg = vi.fn(async () => ({ svg: SAMPLE }));
    const art = await generateQwenSvgArtwork({
      prompt: "a red triangle mark",
      editor,
      width: 200,
      height: 120,
      x: 100,
      y: 100,
      enabled: true,
      requestSvg,
    });
    expect(requestSvg).toHaveBeenCalledOnce();
    expect(requestSvg.mock.calls[0][0].prompt).toContain("a red triangle mark");
    expect(art.layerIds.length).toBeGreaterThanOrEqual(2);
    expect(art.textLayers).toBe(1);
    expect(art.gradientLayers).toBe(1);
    expect(getDoc().nodes.length).toBe(art.layerIds.length);
  });

  it("stays disabled unless the experimental switch is on", async () => {
    const { editor } = installEditor();
    const requestSvg = vi.fn();
    await expect(generateQwenSvgArtwork({ prompt: "mark", editor, requestSvg })).rejects.toMatchObject({
      code: "qwenSvgDisabled",
    });
    expect(requestSvg).not.toHaveBeenCalled();
  });
});

describe("generate_vector Qwen-SVG route", () => {
  it("routes an explicit qwen-svg request through the call entry and canvas import", async () => {
    const inserted = [];
    const editor = {
      getDocument: () => ({ width: 1200, height: 800, nodes: [] }),
      getDoc: () => ({ width: 1200, height: 800, nodes: [] }),
      insertPreparedSvg: (art) => { inserted.push(art); return art.nodes; },
      selectExactly: vi.fn(),
    };
    globalThis.window = globalThis.window ?? {};
    globalThis.window.__vooEditor = editor;
    await setQwenSvgEnabled(true);
    const requestQwenSvg = vi.fn(async () => ({ svg: SAMPLE }));
    const result = await generateVector(
      { prompt: "a red triangle mark", method: "qwen-svg", width: 200, height: 120, x: 10, y: 20 },
      { requestQwenSvg },
    );
    expect(result).toMatchObject({ ok: true, method: "qwen-svg" });
    expect(result.layerIds.length).toBeGreaterThanOrEqual(2);
    expect(result.sourceSvg).toBe(SAMPLE);
    expect(requestQwenSvg).toHaveBeenCalledOnce();
    expect(inserted).toHaveLength(1);
  });

  it("fails loudly instead of falling back when Qwen-SVG has no weights or endpoint", async () => {
    const llm = { complete: vi.fn(async () => SAMPLE) };
    globalThis.window = globalThis.window ?? {};
    globalThis.window.__vooEditor = {
      getDocument: () => ({ width: 1200, height: 800, nodes: [] }),
      getDoc: () => ({ width: 1200, height: 800, nodes: [] }),
      insertPreparedSvg: vi.fn(),
    };
    await setQwenSvgEnabled(true);
    await expect(generateVector({ prompt: "a mark", method: "qwen-svg" }, { llm })).rejects.toMatchObject({
      code: "qwenSvgModelNotAvailable",
      message: expect.stringContaining("not available"),
    });
    expect(llm.complete).not.toHaveBeenCalled();
  });
});
