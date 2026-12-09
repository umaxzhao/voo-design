import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { loadLocale } from "../../src/shared/i18n.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import StepModeSelect from "../../src/canvas/components/onboarding/step_mode_select.jsx";
import StepLightweightConfig, {
  lightweightNeedsExtension,
  toggleLightweightPlatform,
} from "../../src/canvas/components/onboarding/step_lightweight_config.jsx";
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
    expect(enHtml).toContain("Lightweight");
    expect(enHtml).toContain("Agent");
    expect(enHtml).toContain("Local");
  });

  it("renders Gemini/ChatGPT selector and Chrome extension download in Lightweight mode", async () => {
    await loadLocale("zh");
    const geminiHtml = renderToStaticMarkup(
      <StepLightweightConfig platform={LIGHTWEIGHT_WEB_PLATFORM.GEMINI} onSelectPlatform={() => {}} />,
    );
    expect(geminiHtml).toContain("Gemini网页版");
    expect(geminiHtml).toContain("ChatGPT网页版");
    expect(geminiHtml).toContain("voo-chrome-extension.zip");
    expect(geminiHtml).toContain("onboarding-recheck-chrome-ext");
    expect(geminiHtml.indexOf("onboarding-browser-platform-group")).toBeLessThan(
      geminiHtml.indexOf("onboarding-fallback-platform-group"),
    );
    expect(geminiHtml.indexOf("onboarding-lightweight-platform-gemini")).toBeLessThan(
      geminiHtml.indexOf("onboarding-lightweight-platform-chatgpt"),
    );
    expect(geminiHtml.indexOf("onboarding-lightweight-platform-voo-cloud")).toBeLessThan(
      geminiHtml.indexOf("onboarding-lightweight-platform-none"),
    );
    expect(lightweightNeedsExtension(LIGHTWEIGHT_WEB_PLATFORM.GEMINI)).toBe(true);
    expect(lightweightNeedsExtension(LIGHTWEIGHT_WEB_PLATFORM.CHATGPT)).toBe(true);
    expect(lightweightNeedsExtension(LIGHTWEIGHT_WEB_PLATFORM.NONE)).toBe(false);
    expect(lightweightNeedsExtension(LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD)).toBe(false);

    const both = toggleLightweightPlatform(
      LIGHTWEIGHT_WEB_PLATFORM.GEMINI,
      LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
    );
    expect(both).toEqual([LIGHTWEIGHT_WEB_PLATFORM.GEMINI, LIGHTWEIGHT_WEB_PLATFORM.CHATGPT]);
    expect(toggleLightweightPlatform(both, LIGHTWEIGHT_WEB_PLATFORM.NONE)).toBe(
      LIGHTWEIGHT_WEB_PLATFORM.NONE,
    );

    const noneHtml = renderToStaticMarkup(
      <StepLightweightConfig platform={LIGHTWEIGHT_WEB_PLATFORM.NONE} onSelectPlatform={() => {}} />,
    );
    expect(noneHtml).not.toContain("onboarding-chrome-extension-card");

    const vooCloudHtml = renderToStaticMarkup(
      <StepLightweightConfig platform={LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD} onSelectPlatform={() => {}} />,
    );
    expect(vooCloudHtml).toContain("VOO Cloud");
    expect(vooCloudHtml).toContain("onboarding-voo-cloud-card");
    expect(vooCloudHtml).toContain("onboarding-voo-cloud-login");
    expect(vooCloudHtml.indexOf("onboarding-voo-cloud-login")).toBeGreaterThan(
      vooCloudHtml.indexOf("onboarding-lightweight-platform-voo-cloud"),
    );
    expect(vooCloudHtml.indexOf("onboarding-voo-cloud-login")).toBeGreaterThan(
      vooCloudHtml.indexOf("onboarding-lightweight-platform-chatgpt"),
    );
    expect(vooCloudHtml.indexOf("onboarding-voo-cloud-login")).toBeLessThan(
      vooCloudHtml.indexOf("onboarding-lightweight-platform-none"),
    );
    expect(vooCloudHtml).not.toContain("onboarding-chrome-extension-card");
  });

  it("renders hardware-recommended models and download cards in Local mode", async () => {
    await loadLocale("zh");
    const localHtml = renderToStaticMarkup(<StepLocalModeConfig onOpenLocalModels={() => {}} />);
    expect(localHtml).toContain("硬件推荐");
    expect(localHtml).toContain("onboarding-detect-hardware-btn");
    expect(localHtml).toContain("onboarding-local-recommended-grid");
    expect(localHtml).toContain("onboarding-local-group-llm");
    expect(localHtml).toContain("onboarding-local-model-qwen4-35b-a3b-iq4xs");
    expect(localHtml).toContain("onboarding-local-model-u2netp");
    expect(localHtml).toContain("onboarding-local-model-ben3-fp16");
    expect(localHtml.indexOf("onboarding-local-model-u2netp")).toBeLessThan(
      localHtml.indexOf("onboarding-local-model-ben3-fp16"),
    );
    expect(localHtml).toContain("onboarding-local-model-lama-512-int8");
    expect(localHtml).toContain("管理全部模型");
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
    expect(readyLight).toContain("ChatGPT网页版");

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
