import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isAgentEnabled,
  setAgentEnabled,
} from "../../src/canvas/use_editor_setting.js";
import CommentBotMentionBar from "../../src/canvas/components/comment_bot_mention_bar.jsx";
import { dispatchCommentToBot } from "../../src/canvas/components/comment_bot_dispatch.js";
import { persistOnboardingConfig } from "../../src/canvas/components/onboarding/OnboardingGuide.jsx";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  ONBOARDING_MODE,
} from "../../src/canvas/components/onboarding/onboarding_state.js";

describe("AI Agent enable toggle and Lightweight mode gating", () => {
  afterEach(() => {
    setAgentEnabled(true);
  });

  it("disables Agent automatically in Lightweight mode without VOO Cloud and enables it in VOO Cloud/Agent/Local modes", () => {
    expect(isAgentEnabled()).toBe(true);

    persistOnboardingConfig({
      mode: ONBOARDING_MODE.LIGHTWEIGHT,
      lightweightPlatform: LIGHTWEIGHT_WEB_PLATFORM.NONE,
    });
    expect(isAgentEnabled()).toBe(false);

    persistOnboardingConfig({
      mode: ONBOARDING_MODE.LIGHTWEIGHT,
      lightweightPlatform: LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD,
    });
    expect(isAgentEnabled()).toBe(true);

    persistOnboardingConfig({ mode: ONBOARDING_MODE.AGENT });
    expect(isAgentEnabled()).toBe(true);

    persistOnboardingConfig({
      mode: ONBOARDING_MODE.LIGHTWEIGHT,
      lightweightPlatform: LIGHTWEIGHT_WEB_PLATFORM.NONE,
    });
    expect(isAgentEnabled()).toBe(false);

    persistOnboardingConfig({ mode: ONBOARDING_MODE.LOCAL });
    expect(isAgentEnabled()).toBe(true);
  });

  it("hides comment @Bot mention pills and blocks bot dispatch when Agent is disabled", () => {
    setAgentEnabled(false);

    const barHtml = renderToStaticMarkup(
      <CommentBotMentionBar onPick={() => {}} />,
    );
    expect(barHtml).toBe("");

    const dispatched = dispatchCommentToBot({
      body: "@Voo 调整一下布局",
      x: 100,
      y: 120,
    });
    expect(dispatched).toBeNull();
  });
});
