import { describe, it, expect, vi } from "vitest";
import { createCodexAgentSession } from "../../electron/codex_agent_session.js";
import recorded from "../fixtures/codex_recorded_steps.json";

/**
 * Offline harness for the native Codex session: a fake app-server connection
 * records every JSON-RPC call and lets a test emit the same notifications the
 * real CLI sends (agent message deltas, turn completion).
 */
function createFakeConnection() {
  const calls = [];
  let listener = null;
  return {
    calls,
    async call(method, params) {
      calls.push({ method, params });
      if (method === "thread/start") return { thread: { id: "thread-1" } };
      if (method === "turn/start") return { turn: { id: "turn-1" } };
      return {};
    },
    subscribe(handler) {
      listener = handler;
      return () => {
        listener = null;
      };
    },
    emit(method, params = {}) {
      listener?.({ method, params: { threadId: "thread-1", ...params } });
    },
    get listening() {
      return Boolean(listener);
    },
  };
}

const CANVAS_TOOL = Object.freeze({
  type: "function",
  function: { name: "create_frame", description: "Create a frame", parameters: { type: "object", properties: {} } },
});
const SYSTEM_RULES = "UI rules for the supplied brief. Return ONLY JSON.";

async function startSession({ tools, mcpServers = [] }) {
  const connection = createFakeConnection();
  const onText = vi.fn();
  const onFinish = vi.fn();
  const session = createCodexAgentSession({ connection, tools, onText, onFinish });
  await session.start({
    model: "gpt-6.3-astra",
    messages: [
      { role: "system", content: SYSTEM_RULES },
      { role: "user", content: "Design a keyboard editorial page" },
    ],
    mcpUrl: "http://127.0.0.1:4179/mcp",
    cwd: "/tmp",
    mcpServers,
  });
  return { connection, session, onText, onFinish };
}

const startCall = (connection) => connection.calls.find((call) => call.method === "thread/start").params;

describe("Codex session tool modes", () => {
  it("keeps a structured text step out of the MCP tool-first session", async () => {
    const { connection } = await startSession({ tools: [] });
    const params = startCall(connection);
    expect(params.baseInstructions).toContain(SYSTEM_RULES);
    expect(params.baseInstructions).toContain("Return the requested content directly.");
    expect(params.baseInstructions).not.toContain("list_tools");
    expect(params.baseInstructions).not.toContain("voo MCP server");
    expect(params.config.mcp_servers).toBeUndefined();
    expect(params.config.web_search).toBe("disabled");
    // The system rules travel as instructions, not as a user turn.
    const turn = connection.calls.find((call) => call.method === "turn/start").params;
    expect(turn.input.some((part) => part.text?.includes(SYSTEM_RULES))).toBe(false);
    expect(turn.input.some((part) => part.text?.includes("keyboard editorial"))).toBe(true);
  });

  it("gives a canvas step the voo MCP server and tool-first instructions", async () => {
    const { connection, session } = await startSession({
      tools: [CANVAS_TOOL],
      mcpServers: [{ id: "figma", type: "http", url: "https://mcp.figma.com/mcp", headers: {} }],
    });
    const params = startCall(connection);
    expect(params.baseInstructions).toContain("list_tools");
    expect(params.baseInstructions).toContain("Do not use shell or filesystem tools to modify the canvas.");
    expect(params.config.mcp_servers.voo).toMatchObject({
      url: `http://127.0.0.1:4179/mcp/${session.id}`,
      bearer_token_env_var: "VOO_AGENT_MCP_TOKEN",
      required: true,
      default_tools_approval_mode: "approve",
    });
    expect(params.config.mcp_servers.figma).toMatchObject({ url: "https://mcp.figma.com/mcp" });
  });

  it("replays a recorded text reply without inventing tool calls", async () => {
    const { connection, session, onText, onFinish } = await startSession({ tools: [] });
    for (const delta of recorded.textDeltas) connection.emit("item/agentMessage/delta", { delta });
    connection.emit("turn/completed", { turn: { id: "turn-1", status: "completed", error: null } });
    const step = await session.advance({ messages: [], isEnded: () => false });
    expect(step).toMatchObject({ done: true });
    expect(step.text).toBe(recorded.textDeltas.join(""));
    expect(onText.mock.calls.map(([delta]) => delta)).toEqual(recorded.textDeltas);
    // Offsets are cumulative boundaries, so a transport can drop duplicates.
    expect(onText.mock.calls.map(([, offset]) => offset)).toEqual([0, recorded.textDeltas[0].length]);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("runs a genuine canvas tool request through advance and back", async () => {
    const { session } = await startSession({ tools: [CANVAS_TOOL] });
    const parked = session.callTool(recorded.toolRequest.name, recorded.toolRequest.arguments);
    const step = await session.advance({ messages: [], tools: [CANVAS_TOOL], isEnded: () => false });
    expect(step.done).toBe(false);
    expect(step.toolCalls).toHaveLength(1);
    const call = step.toolCalls[0];
    expect(call.function).toEqual({
      name: recorded.toolRequest.name,
      arguments: JSON.stringify(recorded.toolRequest.arguments),
    });
    // VOO returns the real receipt; the next step hands it to the same request.
    const receipt = { ok: true, nonce: recorded.toolReply };
    const next = session.advance({
      messages: [{ role: "tool", tool_call_id: call.id, content: JSON.stringify(receipt) }],
      tools: [CANVAS_TOOL],
      isEnded: () => false,
    });
    await expect(parked).resolves.toMatchObject({ content: [{ type: "text", text: JSON.stringify(receipt) }] });
    expect(session.tools).toEqual([CANVAS_TOOL]);
    session.close();
    await expect(next).resolves.toMatchObject({ done: true, error: "cli.cancelled" });
  });

  it("cancels a pending step, interrupts the native turn and ignores late events", async () => {
    const { connection, session, onText, onFinish } = await startSession({ tools: [] });
    const pending = session.advance({ messages: [], isEnded: () => false });
    session.close();
    await expect(pending).resolves.toMatchObject({ done: true, error: "cli.cancelled" });
    expect(connection.calls.some((call) => call.method === "turn/interrupt")).toBe(true);
    expect(onFinish).toHaveBeenCalledTimes(1);
    // A late delta from the cancelled turn must not reach the UI.
    connection.emit("item/agentMessage/delta", { delta: "late" });
    expect(onText).not.toHaveBeenCalled();
    // Closing twice is a no-op, and the subscription is gone.
    session.close();
    expect(connection.listening).toBe(false);
  });

  it("reports a failed native turn as an error step", async () => {
    const { connection, session } = await startSession({ tools: [] });
    connection.emit("turn/completed", { turn: { id: "turn-1", status: "failed", error: { message: "cli.failed" } } });
    await expect(session.advance({ messages: [], isEnded: () => false })).resolves.toMatchObject({
      done: true,
      error: "cli.failed",
    });
  });

  it("refuses to switch a started thread between text and canvas steps", async () => {
    const text = await startSession({ tools: [] });
    await expect(
      text.session.advance({ messages: [], tools: [CANVAS_TOOL], isEnded: () => false }),
    ).rejects.toThrow("cli.toolModeChanged");
    const canvas = await startSession({ tools: [CANVAS_TOOL] });
    await expect(
      canvas.session.advance({ messages: [], tools: [], isEnded: () => false }),
    ).rejects.toThrow("cli.toolModeChanged");
  });
});
