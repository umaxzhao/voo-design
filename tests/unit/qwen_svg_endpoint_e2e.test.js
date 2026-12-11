import http from "node:http";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runQwenSvgPrompt } from "../../src/canvas/components/editor_hooks/use_qwen_svg_command.js";
import { createSvgLayerActions } from "../../src/canvas/editor/svg-layer-actions.js";
import { createDocument } from "../../src/canvas/editor/scene_doc_factory.js";
import {
  removeLocalQwenSvg,
  saveLocalQwenSvg,
  setQwenSvgEnabled,
} from "../../src/shared/qwen_svg_local.js";
import sceneEditorEn from "../../src/shared/i18n/scene-editor-en.js";

const FIXTURE = readFileSync(new URL("../fixtures/qwen-svg/doraemon.svg", import.meta.url), "utf8");

let server;
let baseUrl;
let responseMode = "ok";
const requests = [];

beforeAll(async () => {
  server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      requests.push({ method: request.method, url: request.url, body });
      if (responseMode === "error") {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "mock inference failed" } }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: FIXTURE } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  responseMode = "ok";
  requests.length = 0;
  await saveLocalQwenSvg({ baseUrl, model: "Qwen-SVG" });
  await setQwenSvgEnabled(true);
});

afterEach(async () => {
  await removeLocalQwenSvg();
  await setQwenSvgEnabled(false);
});

function makeEditor() {
  let doc = createDocument(1200, 800);
  const commits = [];
  const hints = [];
  const engine = {
    getDoc: () => doc,
    setRegionHint: (key, tone) => hints.push([key, tone]),
    ...createSvgLayerActions({
      getDoc: () => doc,
      setDoc: (next) => { commits.push(doc); doc = next; },
      select: () => {},
      selectExactly: () => {},
    }),
  };
  return { engine, getDoc: () => doc, commits, hints };
}

describe("Qwen-SVG end to end through a mock local endpoint", () => {
  it("imports the doraemon example as editable path/gradient/text layers and shows success", async () => {
    const { engine, getDoc, hints, commits } = makeEditor();
    const result = await runQwenSvgPrompt({
      engine,
      prompt: "Doraemon with a teacup",
      width: 512,
      height: 288,
    });

    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("POST");
    expect(requests[0].url).toBe("/v1/chat/completions");
    expect(JSON.parse(requests[0].body)).toMatchObject({ model: "Qwen-SVG", stream: true });

    const nodes = getDoc().nodes;
    expect(nodes.length).toBeGreaterThan(100);
    expect(nodes.some((node) => node.kind === "path")).toBe(true);
    expect(nodes.some((node) => node.kind === "text")).toBe(true);
    expect(nodes.some((node) => String(node.fill ?? "").includes("gradient"))).toBe(true);
    expect(commits).toHaveLength(1);
    expect(hints).toEqual([
      ["editor.qwenSvg.working", undefined],
      ["editor.qwenSvg.done", undefined],
    ]);
  });

  it("shows the readable error notice when the endpoint returns 500", async () => {
    responseMode = "error";
    const { engine, getDoc, hints } = makeEditor();
    const result = await runQwenSvgPrompt({ engine, prompt: "Doraemon" });

    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ code: "qwenSvgHttpError", status: 500 });
    expect(getDoc().nodes).toHaveLength(0);
    expect(hints).toEqual([
      ["editor.qwenSvg.working", undefined],
      ["editor.qwenSvg.failed", "error"],
    ]);
    expect(sceneEditorEn["editor.qwenSvg.failed"]).toMatch(/failed/i);
  });
});
