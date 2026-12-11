import { describe, expect, it } from "vitest";
import {
  KNOWN_UNPRICED_MODELS,
  modelIdOf,
  preflightChatRequest,
  reasoningEffortForTools,
} from "../../src/canvas/agent/agent_request_preflight.js";

const tools = [{ type: "function", function: { name: "create_shape" } }];

describe("agent request preflight", () => {
  it("strips provider prefixes from model ids", () => {
    expect(modelIdOf("credits::gpt-6-luna")).toBe("gpt-6-luna");
    expect(modelIdOf("openai::gpt-6.2-sol")).toBe("gpt-6.2-sol");
    expect(modelIdOf("codex:gpt-6-astra")).toBe("gpt-6-astra");
    expect(modelIdOf("gemini-4-neon")).toBe("gemini-4-neon");
  });

  it("forces reasoning_effort none for gpt-6-luna only when tools are present", () => {
    expect(reasoningEffortForTools("gpt-6-luna", tools, "high")).toBe("none");
    expect(reasoningEffortForTools("gpt-6-luna", [], "high")).toBe("high");
    expect(reasoningEffortForTools("gemini-4-neon", tools, "high")).toBe("high");
    expect(reasoningEffortForTools("gpt-6-luna", tools, undefined)).toBe("none");
  });

  it("reports the corrected reasoning effort without blocking the run", () => {
    const result = preflightChatRequest({ model: "gpt-6-luna", tools, reasoningEffort: "high" });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([
      expect.objectContaining({ code: "reasoningWithToolsUnsupported", severity: "corrected" }),
    ]);
    expect(result.issues[0].message).toContain('reasoning_effort "none"');
  });

  it("blocks models the gateway has no price for, with a readable message", () => {
    expect(KNOWN_UNPRICED_MODELS.has("gpt-6.2-sol")).toBe(true);
    const result = preflightChatRequest({ model: "credits::gpt-6.2-sol", tools: [], reasoningEffort: null });
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toMatchObject({ code: "modelNotPriced", severity: "error" });
    expect(result.issues[0].message).toContain("403 modelNotPriced");
  });

  it("passes ordinary models with no issues", () => {
    expect(preflightChatRequest({ model: "gemini-4-neon", tools, reasoningEffort: "high" })).toEqual({ ok: true, issues: [] });
    expect(preflightChatRequest({ model: "deepseek-v4-flash", tools: [], reasoningEffort: null })).toEqual({ ok: true, issues: [] });
  });
});
