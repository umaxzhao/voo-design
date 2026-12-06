import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { loadLocale } from "../../src/shared/i18n.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import StepModeSelect from "../../src/canvas/components/onboarding/step_mode_select.jsx";
import StepLightweightConfig from "../../src/canvas/components/onboarding/step_lightweight_config.jsx";
import StepLocalModeConfig from "../../src/canvas/components/onboarding/step_local_mode_config.jsx";
import StepReady from "../../src/canvas/components/onboarding/step_ready.jsx";
import { persistOnboardingConfig } from "../../src/canvas/components/onboarding/OnboardingGuide.jsx";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
} from "../../src/canvas/components/onboarding/onboarding_state.js";

describe("3-mode onboarding setup", () => {
  afterEach(async () => {
    setSetting(ONBOARDING_MODE_KEY, "");
    setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, "");
    setSetting("voo.aiModels.preferredMode", "");
    await loadLocale("en");
  });

  it("renders all 3 modes (Lightweight, Agent, Local) in zh and en", async () => {
    await loadLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <StepModeSelect selectedMode={ONBOARDING_MODE.AGENT} onSelectMode={() => {}} />,
    );
    expect(zhHtml).toContain("轻量模式");
    expect(zhHtml).toContain("智能体模式");
    expect(zhHtml).toContain("本地模式");

    await loadLocale("en");
    const enHtml = renderToStaticMarkup(
      <StepModeSelect selectedMode={ONBOARDING_MODE.LIGHTWEIGHT} onSelectMode={() => {}} />,
    );
    expect(enHtml).toContain("Lightweight Mode");
    expect(enHtml).toContain("Agent Mode");
    expect(enHtml).toContain("Local Mode");
  });

  it("renders Gemini/ChatGPT selector and Chrome extension download in Lightweight mode", async () => {
    await loadLocale("zh");
    const geminiHtml = renderToStaticMarkup(
      <StepLightweightConfig platform={LIGHTWEIGHT_WEB_PLATFORM.GEMINI} onSelectPlatform={() => {}} />,
    );
    expect(geminiHtml).toContain("绑定Gemini");
    expect(geminiHtml).toContain("绑定ChatGPT");
    expect(geminiHtml).toContain("voo-chrome-extension.zip");

    const noneHtml = renderToStaticMarkup(
      <StepLightweightConfig platform={LIGHTWEIGHT_WEB_PLATFORM.NONE} onSelectPlatform={() => {}} />,
    );
    expect(noneHtml).not.toContain("onboarding-chrome-extension-card");
  });

  it("renders hardware guidance and capabilities in Local mode", async () => {
    await loadLocale("zh");
    const localHtml = renderToStaticMarkup(<StepLocalModeConfig onOpenLocalModels={() => {}} />);
    expect(localHtml).toContain("性能提示");
    expect(localHtml).toContain("管理本地模型下载");
  });

  it("persists each onboarding mode and reflects it in StepReady", async () => {
    await loadLocale("zh");
    persistOnboardingConfig({
      mode: ONBOARDING_MODE.LIGHTWEIGHT,
      lightweightPlatform: LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
    });
    expect(getSetting(ONBOARDING_MODE_KEY)).toBe(ONBOARDING_MODE.LIGHTWEIGHT);
    expect(getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY)).toBe(LIGHTWEIGHT_WEB_PLATFORM.CHATGPT);

    const readyLight = renderToStaticMarkup(
      <StepReady
        selectedMode={ONBOARDING_MODE.LIGHTWEIGHT}
        lightweightPlatform={LIGHTWEIGHT_WEB_PLATFORM.CHATGPT}
        selectedAgent="claude"
      />,
    );
    expect(readyLight).toContain("轻量模式");
    expect(readyLight).toContain("绑定ChatGPT");

    persistOnboardingConfig({ mode: ONBOARDING_MODE.LOCAL });
    expect(getSetting(ONBOARDING_MODE_KEY)).toBe(ONBOARDING_MODE.LOCAL);
    expect(getSetting("voo.aiModels.preferredMode")).toBe("local");

    const readyLocal = renderToStaticMarkup(
      <StepReady selectedMode={ONBOARDING_MODE.LOCAL} selectedAgent="claude" />,
    );
    expect(readyLocal).toContain("本地模式");
    expect(readyLocal).toContain("全本地离线模型");
  });
});
