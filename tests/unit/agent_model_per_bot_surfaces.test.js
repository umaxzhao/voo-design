import { beforeEach, describe, expect, it } from "vitest";
import { setSetting } from "../../src/shared/settings.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";
import {
  getModelForBot,
  readModelByBot,
} from "../../src/canvas/agent/agent-model-selection.js";
import {
  AGENT_DEFAULT_MODELS,
  applyAgentModel,
} from "../../src/canvas/components/onboarding/onboarding_agent_model.js";

beforeEach(async () => {
  await setSetting("voo.agent.activePersonaId", "designer");
  await setSetting(AGENT_SETTING.MODEL, "credits::voo-trial");
  await setSetting(AGENT_SETTING.MODEL_BY_BOT, {});
});

describe("onboarding agent model surface", () => {
  it("writes the model to the active second bot instead of every bot", () => {
    expect(applyAgentModel("codex")).toBe(true);

    expect(getModelForBot("designer")).toBe(AGENT_DEFAULT_MODELS.codex);
    expect(readModelByBot()).toMatchObject({
      designer: AGENT_DEFAULT_MODELS.codex,
    });
    expect(readModelByBot().general).toBeUndefined();
  });

  it("keeps the stored global default for a bot without an entry", async () => {
    await setSetting(AGENT_SETTING.MODEL, "credits::voo-trial");
    expect(getModelForBot("photographer")).toBe("credits::voo-trial");
  });
});
