import { beforeEach, describe, expect, it } from "vitest";
import { setSetting } from "../../src/shared/settings.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";
import {
  getModelForBot,
  setModelForBot,
} from "../../src/canvas/agent/agent-model-selection.js";

const GLOBAL_DEFAULT = "credits::voo-trial";

beforeEach(async () => {
  await setSetting(AGENT_SETTING.MODEL, GLOBAL_DEFAULT);
  await setSetting(AGENT_SETTING.MODEL_BY_BOT, {});
});

describe("per-bot agent model selection", () => {
  it("keeps different models for two bots across switches", async () => {
    await setModelForBot("general", "credits::gpt-6.2-sol");
    await setModelForBot("designer", "credits::deepseek-v4-flash");

    expect(getModelForBot("designer")).toBe("credits::deepseek-v4-flash");
    expect(getModelForBot("general")).toBe("credits::gpt-6.2-sol");
    expect(getModelForBot("designer")).toBe("credits::deepseek-v4-flash");
  });

  it("applies the stored global default to an unset bot", () => {
    expect(getModelForBot("photographer")).toBe(GLOBAL_DEFAULT);
  });

  it("reads a map stored as its JSON mirror and still defaults the rest", async () => {
    await setSetting(
      AGENT_SETTING.MODEL_BY_BOT,
      JSON.stringify({ general: "credits::qwen4-max" }),
    );
    expect(getModelForBot("general")).toBe("credits::qwen4-max");
    expect(getModelForBot("designer")).toBe(GLOBAL_DEFAULT);
  });
});
