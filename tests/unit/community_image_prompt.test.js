import { afterEach, expect, it, vi } from "vitest";
import { inferImagePrompt } from "../../src/canvas/components/community-image-prompt.js";
import { getModelForBot } from "../../src/canvas/agent/agent-model-selection.js";
import { resolveAgentProvider } from "../../src/canvas/agent/agent_provider.js";

vi.mock("../../src/canvas/agent/agent-model-selection.js", () => ({ getModelForBot: vi.fn() }));
vi.mock("../../src/canvas/agent/cli_agent_step.js", () => ({ isCliAgentModel: () => false }));
vi.mock("../../src/canvas/agent/agent_provider.js", () => ({
  resolveAgentProvider: vi.fn(), parseProviderModelSelection: id => ({ providerId: id.split(":")[0] }),
}));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("does not silently fall back to a local model", async () => {
  getModelForBot.mockReturnValue("local:vision");
  await expect(inferImagePrompt("cover", "zh", new AbortController().signal)).rejects.toThrow("vision");
  expect(resolveAgentProvider).not.toHaveBeenCalled();
});

it("sends just the selected picture and request, with no tools or original post", async () => {
  getModelForBot.mockReturnValue("cloud:gpt-6");
  const streamStep = vi.fn().mockResolvedValue({ text: "  浅色背景  " });
  resolveAgentProvider.mockResolvedValue({ config: { model: "gpt-6" }, streamStep });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: () => new Blob() }));
  const bitmap = { width: 2560, height: 1280, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", async () => bitmap);
  const canvas = { getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => "data:image/jpeg;base64,AA==" };
  vi.stubGlobal("document", { createElement: () => canvas });
  const result = await inferImagePrompt("cover", "zh", new AbortController().signal);
  expect(result).toBe("浅色背景");
  expect([canvas.width, canvas.height]).toEqual([1280, 640]);
  expect(bitmap.close).toHaveBeenCalledOnce();
  const request = streamStep.mock.calls[0][0];
  expect(request.tools).toEqual([]);
  expect(request.messages).toHaveLength(1);
  expect(request.messages[0].content[1].image_url.url).toBe(canvas.toDataURL());
});
