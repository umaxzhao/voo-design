import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";
import { CANVAS_TOOL_SCHEMAS, executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { streamCliStep } from "../../src/canvas/agent/cli_agent_step.js";
import { createDocument } from "../../src/canvas/editor/scene_model.js";
import { updateNode } from "../../src/canvas/editor/doc_ops_nodes.js";
import { createDrawingShapesApi } from "../../src/canvas/editor/drawing_api_shapes.js";
import { createHistory } from "../../src/canvas/editor/editor_history.js";
import recorded from "../fixtures/codex_recorded_steps.json";

function setBridge(localCli) {
  const desktop = { localCli: { onText: () => () => {}, ...localCli } };
  if (globalThis.window) globalThis.window.vooDesktop = desktop;
  else globalThis.window = { vooDesktop: desktop };
}

function signal() {
  return new AbortController().signal;
}

/**
 * A native-session double that enforces the real bridge contract: a session
 * keeps the tool mode it started with, so reusing one across a text/canvas
 * boundary fails with cli.toolModeChanged.
 */
function createModeAwareBridge() {
  const modes = new Map();
  const calls = [];
  let nextId = 0;
  return {
    calls,
    async advance(options) {
      calls.push(options);
      const mode = options.tools.length > 0 ? "canvas" : "text";
      if (options.sessionId) {
        if (modes.get(options.sessionId) !== mode) throw new Error("cli.toolModeChanged");
        return { ok: true, sessionId: options.sessionId, done: false, text: "" };
      }
      const sessionId = `native-${++nextId}`;
      modes.set(sessionId, mode);
      return { ok: true, sessionId, done: false, text: "" };
    },
    async cancel() {
      return { ok: true };
    },
  };
}

const CANVAS_TOOL = { type: "function", function: { name: "create_frame", parameters: { type: "object" } } };

describe("CLI session identity across tool modes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never falls back to the canvas registry for a structured text step", async () => {
    const bridge = createModeAwareBridge();
    setBridge(bridge);
    await streamCliStep({ config: { model: "codex:gpt-6-astra" }, messages: [], signal: signal() });
    expect(bridge.calls[0].tools).toEqual([]);
  });

  it("forwards the ordinary canvas tool surface unchanged", async () => {
    const bridge = createModeAwareBridge();
    setBridge(bridge);
    const tools = [CANVAS_TOOL];
    await streamCliStep({ config: { model: "codex:gpt-6-astra" }, messages: [], tools, signal: signal() });
    expect(bridge.calls[0].tools).toBe(tools);
  });

  it("starts a fresh native session on a user follow-up from HTML text to canvas operations", async () => {
    const bridge = createModeAwareBridge();
    setBridge(bridge);
    const config = { model: "codex:gpt-6-astra" };
    await streamCliStep({ config, messages: [], tools: [], signal: signal() });
    expect(bridge.calls[0].sessionId).toBeUndefined();
    // The follow-up is a new turn: one signal per turn, so no session is reused
    // and cli.toolModeChanged never reaches the user.
    await expect(
      streamCliStep({ config, messages: [], tools: [CANVAS_TOOL], signal: signal() }),
    ).resolves.toMatchObject({ toolCalls: [] });
    expect(bridge.calls[1].sessionId).toBeUndefined();
  });

  it("starts a fresh native session on a user follow-up from canvas operations to HTML text", async () => {
    const bridge = createModeAwareBridge();
    setBridge(bridge);
    const config = { model: "codex:gpt-6-astra" };
    await streamCliStep({ config, messages: [], tools: [CANVAS_TOOL], signal: signal() });
    await expect(streamCliStep({ config, messages: [], tools: [], signal: signal() })).resolves.toMatchObject({ toolCalls: [] });
    expect(bridge.calls[1].sessionId).toBeUndefined();
  });

  it("reuses the native session within one turn while the tool mode is unchanged", async () => {
    const bridge = createModeAwareBridge();
    setBridge(bridge);
    const turnSignal = signal();
    const config = { model: "codex:gpt-6-astra" };
    await streamCliStep({ config, messages: [], tools: [CANVAS_TOOL], signal: turnSignal });
    await streamCliStep({ config, messages: [], tools: [CANVAS_TOOL], signal: turnSignal });
    expect(bridge.calls[1].sessionId).toBe("native-1");
  });
});

// Headless adapter around the production scene, drawing operations and undo
// stack: real document writes and real history, no browser or network.
function createCanvas() {
  let doc = createDocument(1440, 900), selected = [];
  const history = createHistory();
  const snapshot = () => ({ doc: JSON.stringify(doc) });
  history.reset(snapshot());
  const commit = name => history.push(snapshot(), name);
  const getDoc = () => doc;
  const setDoc = (next, options = {}) => {
    doc = next;
    if (options.commit !== false) commit(options.name);
  };
  const select = ids => { selected = [...ids]; };
  const editor = {
    ...createDrawingShapesApi({ getDoc, setDoc, selectMany: select }),
    getDoc, getDocument: getDoc, setDoc, getNode: id => doc.nodes.find(n => n.id === id),
    getSelectedIds: () => selected, selectExactly: select, selectionUnits: () => selected.map(id => ({ id })),
    updateNode: (id, patch) => setDoc(updateNode(doc, id, patch)),
    beginBatch: history.beginBatch, endBatch: history.endBatch, commit,
    undo: () => { doc = JSON.parse(history.undo().doc); },
    redo: () => { doc = JSON.parse(history.redo().doc); },
    history,
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __vooEditor: editor }));
  return editor;
}

const layout = {
  nodes: [{
    type: "frame", name: "Landing", x: 0, y: 0, width: 960, height: 720,
    children: [{ type: "text", name: "Title", x: 24, y: 24, width: 240, height: 48, text: "Studio", fontSize: 28, color: "#123456" }],
  }],
};

const tools = CANVAS_TOOL_SCHEMAS.filter(tool => tool.function.name !== "capture_canvas");

/** Bounded recorded replies: one canvas write, then a plain text finish. */
function recordedReplies() {
  return [
    {
      ok: true, sessionId: "native-turn", done: false, text: "",
      toolCalls: [{ id: "call-build", function: { name: "build_layout", arguments: JSON.stringify(layout) } }],
    },
    {
      ok: true, sessionId: "native-turn", done: true,
      text: `${recorded.textDeltas[0].slice(0, 40)}\nglobalThis.__codexArbitraryCode = 1;`,
    },
  ];
}

function turnOptions(editor, advance, extra = {}) {
  return {
    config: { model: "codex:gpt-6-astra" },
    history: [],
    userText: "Build a landing page",
    tools,
    executeTool: executeCanvasTool,
    streamStep: streamCliStep,
    maxSteps: 8,
    editor,
    ...extra,
  };
}

describe("recorded CLI turn against the real editor", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("creates editable nonempty output, accepts a local edit and undoes both", async () => {
    vi.stubGlobal("__codexArbitraryCode", undefined);
    const editor = createCanvas();
    const replies = recordedReplies();
    const advance = vi.fn(async () => replies.shift());
    setBridge({ advance, cancel: vi.fn().mockResolvedValue({ ok: true }) });

    const reply = await runAgentTurn(turnOptions(editor, advance));
    expect(reply).toContain(recorded.textDeltas[0].slice(0, 40));
    const [frame, title] = editor.getDoc().nodes;
    expect(frame).toMatchObject({ name: "Landing" });
    expect(title).toMatchObject({ kind: "text", parentId: frame.id, text: "Studio" });
    expect(editor.getDoc().nodes.length).toBeGreaterThan(0);
    // Model text is data, never executed.
    expect(globalThis.__codexArbitraryCode).toBeUndefined();

    editor.selectExactly([title.id]);
    expect(await executeCanvasTool("mutate_layer_text", { layerId: title.id, patch: { text: "Workshop" } }, { editor }))
      .toMatchObject({ ok: true });
    expect(editor.getNode(title.id).text).toBe("Workshop");

    editor.undo();
    expect(editor.getNode(title.id).text).toBe("Studio");
    editor.undo();
    expect(editor.getDoc().nodes).toEqual([]);
  });

  it("commits a cancelled turn once, so no per-call partial commits survive", async () => {
    const editor = createCanvas();
    const replies = recordedReplies();
    const advance = vi.fn(async () => replies.shift());
    setBridge({ advance, cancel: vi.fn().mockResolvedValue({ ok: true }) });
    const controller = new AbortController();

    await expect(runAgentTurn(turnOptions(editor, advance, {
      signal: controller.signal,
      onToolEvent: event => { if (event.status === "completed") controller.abort(); },
    }))).rejects.toMatchObject({ name: "AbortError" });

    expect(editor.getDoc().nodes).toHaveLength(2);
    const entries = editor.history.getEntries();
    // Initial state + exactly one cancellation commit; never one per write.
    expect(entries).toHaveLength(2);
    expect(entries.at(-1).name).toBe("AI: Agent turn (cancelled)");
    editor.undo();
    expect(editor.getDoc().nodes).toEqual([]);
  });
});
