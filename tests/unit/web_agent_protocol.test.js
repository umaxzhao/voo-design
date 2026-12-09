import { describe, expect, it } from "vitest";
import {
  WEB_AGENT_PROTOCOL,
  formatWebAgentToolResult,
  parseWebAgentReply,
} from "../../src/canvas/agent/web_agent_protocol.js";

describe("web agent protocol", () => {
  it("documents one JSON tool call per reply", () => {
    expect(WEB_AGENT_PROTOCOL).toContain('"tool"');
    expect(WEB_AGENT_PROTOCOL).toContain('"args"');
  });

  it("parses a fenced JSON tool call", () => {
    expect(
      parseWebAgentReply('```json\n{"tool":"create_frame","args":{"width":320}}\n```'),
    ).toEqual({ tool: "create_frame", args: { width: 320 } });
  });

  it("parses a JSON object surrounded by prose", () => {
    expect(
      parseWebAgentReply('I will move it.\n{"name":"move_layer","arguments":{"x":10}}\nDone.'),
    ).toEqual({ tool: "move_layer", args: { x: 10 } });
  });

  it("defaults missing args to an empty object", () => {
    expect(parseWebAgentReply('{"tool":"done"}')).toEqual({
      tool: "done",
      args: {},
    });
  });

  it.each([
    "I cannot do that.",
    "```json\nnot json\n```",
    '{"args":{}}',
    '{"tool":"x","args":[]}',
    '["not","an","object"]',
  ])("rejects an unusable reply: %s", (reply) => {
    expect(parseWebAgentReply(reply)).toBeNull();
  });

  it("formats a tool result for the next web turn", () => {
    const ok = JSON.parse(formatWebAgentToolResult("move_layer", { ok: true, x: 10 }));
    expect(ok).toEqual({ tool: "move_layer", ok: true, result: { ok: true, x: 10 } });
    const failed = JSON.parse(
      formatWebAgentToolResult("move_layer", { ok: false, error: "NO_LAYER" }),
    );
    expect(failed).toMatchObject({ tool: "move_layer", ok: false, error: "NO_LAYER" });
  });
});
