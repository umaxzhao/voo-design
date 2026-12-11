// Polyfill window & CustomEvent & Element for Node.js test environment if absent
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}

vi.mock("../../src/canvas/components/agent-panel/use_local_service.js", () => ({
  useLocalService: () => ({ native: true, available: false, phase: "checking", statuses: null }),
}));
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import OnboardingGuide from "../../src/canvas/components/onboarding/OnboardingGuide.jsx";
import { OnboardingStepProgress } from "../../src/canvas/components/onboarding/onboarding_step_progress.jsx";
import StepAgentSelect from "../../src/canvas/components/onboarding/step_agent_select.jsx";
import StepLocalDetect from "../../src/canvas/components/onboarding/step_local_detect.jsx";
import StepReady from "../../src/canvas/components/onboarding/step_ready.jsx";
import {
  GUIDE_STEPS,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE_KEY,
  isOnboardingCompleted,
  markOnboardingCompleted,
  resetOnboarding,
} from "../../src/canvas/components/onboarding/onboarding_state.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import { loadLocale } from "../../src/shared/i18n.js";

describe("Onboarding Guide & Local CLI Setup", () => {
  beforeEach(() => {
    resetOnboarding();
  });

  // The guide renders through t(); keep every test on a known locale.
  afterEach(async () => {
    await loadLocale("en");
  });

  it("renders OnboardingStepProgress with progress bar and correct step count", () => {
    const html = renderToStaticMarkup(
      <OnboardingStepProgress stepIndex={0} steps={GUIDE_STEPS} label="Step 1 of 3" />
    );

    expect(html).toContain('data-testid="onboarding-step-indicator"');
    expect(html).toContain('data-step-count="3"');
    expect(html).toContain('aria-valuenow="1"');
  });

  it("renders StepAgentSelect as the shared card grid with Claude Code selected", async () => {
    await loadLocale("en");
    const html = renderToStaticMarkup(
      <StepAgentSelect selectedAgent="claude" onSelectAgent={() => {}} />
    );

    expect(html).toContain('data-testid="onboarding-agent-grid"');
    expect(html).toContain("grid-cols-2");
    expect(html).toContain("sm:grid-cols-4");
    for (const id of ["claude", "codex", "antigravity"]) {
      expect(html).toContain(`data-testid="onboarding-agent-option-${id}"`);
      expect(html).toContain(`data-testid="onboarding-agent-status-${id}"`);
    }
    expect(html).not.toContain("onboarding-agent-option-custom");
    expect(html).toContain("Claude Code");
    // Claude Code stays the default selection; the others are not pressed.
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="onboarding-agent-option-claude"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*data-testid="onboarding-agent-option-codex"/);
    // Each card ends in its live connection status (detection is still pending on first paint).
    expect(html).toMatch(/data-testid="onboarding-agent-status-claude" data-status="checking"/);
    expect(html).toContain("Checking…");
    expect(html).not.toContain("默认推荐");
    // The same cards and status copy come out in Chinese.
    await loadLocale("zh");
    const zh = renderToStaticMarkup(<StepAgentSelect selectedAgent="claude" onSelectAgent={() => {}} />);
    expect(zh).toContain("检测中…");
    await loadLocale("en");
  });

  it("orders the guide cards Claude Code, Codex, Antigravity", () => {
    const html = renderToStaticMarkup(
      <StepAgentSelect selectedAgent="claude" onSelectAgent={() => {}} />
    );
    const at = (id) => html.indexOf(`onboarding-agent-option-${id}`);
    expect(at("claude")).toBeLessThan(at("codex"));
    expect(at("codex")).toBeLessThan(at("antigravity"));
  });

  it("renders StepLocalDetect with transport details and test button", async () => {
    await loadLocale("zh");
    const html = renderToStaticMarkup(
      <StepLocalDetect selectedAgent="claude" />
    );

    expect(html).toContain("没有安装");
    expect(html).toContain('data-testid="onboarding-test-btn"');
    expect(html).toContain("npm install -g @anthropic-ai/claude-code");
  });

  it("renders StepReady with success badge and summary", async () => {
    await loadLocale("zh");
    const html = renderToStaticMarkup(
      <StepReady selectedAgent="claude" />
    );

    expect(html).toContain("智能体");
    expect(html).toContain("Claude Code");
    expect(html).toContain("本地磁盘");
  });

  it("renders OnboardingGuide modal when open is true", async () => {
    await loadLocale("zh");
    const html = renderToStaticMarkup(
      <OnboardingGuide open={true} onClose={() => {}} />
    );

    expect(html).toContain('data-testid="onboarding-guide-modal"');
    expect(html).toContain('data-testid="onboarding-art"');
    expect(html).toContain('data-testid="onboarding-close-btn"');
    expect(html).toContain('data-testid="onboarding-next-btn"');
    expect(html).toContain('data-testid="onboarding-skip-btn"');
    expect(html).toContain("稍后配置");
  });

  it("opens on Lightweight with Gemini checked by default", async () => {
    await loadLocale("en");
    // A fresh install has neither a stored mode nor a stored platform choice.
    setSetting(ONBOARDING_MODE_KEY, "");
    setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, "");
    const html = renderToStaticMarkup(
      <OnboardingGuide open={true} onClose={() => {}} />
    );
    expect(html).toMatch(/aria-checked="true"[^>]*data-testid="onboarding-mode-option-lightweight"/);
    expect(html).toMatch(/aria-checked="true"[^>]*data-testid="onboarding-lightweight-platform-gemini"/);
    expect(html).toMatch(/aria-checked="false"[^>]*data-testid="onboarding-lightweight-platform-chatgpt"/);
    expect(html).toMatch(/aria-checked="false"[^>]*data-testid="onboarding-lightweight-platform-voo-cloud"/);
  });

  it("does not render OnboardingGuide when open is false", () => {
    const html = renderToStaticMarkup(
      <OnboardingGuide open={false} onClose={() => {}} />
    );

    expect(html).toBe("");
  });

  it("correctly tracks and updates onboarding completed state in settings", () => {
    expect(isOnboardingCompleted()).toBe(false);

    markOnboardingCompleted("2.1.0");
    expect(isOnboardingCompleted()).toBe(true);

    resetOnboarding();
    expect(isOnboardingCompleted()).toBe(false);
  });
});
