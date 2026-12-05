import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

import SettingsAiModels, {
  resolveDefaultAiModelMode,
} from "../../src/canvas/components/settings_ai_models.jsx";
import {
  ALL_PROVIDERS,
  PROVIDER_CATEGORY,
  PROVIDER_CATEGORY_TABS,
} from "../../src/canvas/components/provider_definitions.js";

describe("SettingsAiModels unified page", () => {
  it("defaults to local mode for full desktop builds with bundled models", () => {
    expect(resolveDefaultAiModelMode({ hasBundledModels: true })).toBe("local");
  });

  it("defaults to cloud provider mode for lite/web builds without bundled models", () => {
    expect(resolveDefaultAiModelMode({ hasBundledModels: false })).toBe("cloud");
  });

  it("respects saved user preference over edition default and initialSection over both", () => {
    expect(
      resolveDefaultAiModelMode({ savedMode: "cloud", hasBundledModels: true }),
    ).toBe("cloud");
    expect(
      resolveDefaultAiModelMode({
        savedMode: "cloud",
        hasBundledModels: false,
        initialSection: "local",
      }),
    ).toBe("local");
  });

  it("renders model selection (Agent -> Image -> 3D) above Local Models and Cloud Providers tabs", () => {
    const html = renderToStaticMarkup(<SettingsAiModels />);
    expect(html).toContain('data-testid="settings-ai-models"');
    const agentIdx = html.indexOf('data-testid="settings-agent-model-picker"');
    const imageIdx = html.indexOf('data-testid="settings-image-model-picker"');
    const videoIdx = html.indexOf('data-testid="settings-video-model-picker"');
    const model3dIdx = html.indexOf('data-testid="settings-3d-model-picker"');
    const localTabIdx = html.indexOf('data-testid="ai-mode-local"');
    const cloudTabIdx = html.indexOf('data-testid="ai-mode-cloud"');
    expect(agentIdx).toBeGreaterThan(-1);
    expect(imageIdx).toBeGreaterThan(agentIdx);
    expect(videoIdx).toBeGreaterThan(imageIdx);
    expect(model3dIdx).toBeGreaterThan(videoIdx);
    expect(localTabIdx).toBeGreaterThan(model3dIdx);
    expect(cloudTabIdx).toBeGreaterThan(localTabIdx);
    expect(html).toContain('data-testid="settings-local-cli-agents"');
    expect(html).toContain('data-testid="cli-agent-row-antigravity"');
    expect(html).toContain('data-testid="cli-agent-row-claude"');
    expect(html).toContain('data-testid="cli-agent-row-codex"');
    expect(html).toContain("settings.assistant.localImageQwen");
    expect(html).toContain("settings.assistant.localVideoWan");
    expect(html).toContain("settings.assistant.local3dHy3d");
    for (const tab of PROVIDER_CATEGORY_TABS) {
      expect(html).toContain(`data-testid="provider-category-${tab.id}"`);
    }
  });

  it("assigns every built-in provider to a clear category", () => {
    const valid = new Set([
      PROVIDER_CATEGORY.DOMESTIC,
      PROVIDER_CATEGORY.GLOBAL,
      PROVIDER_CATEGORY.AGGREGATOR,
    ]);
    for (const entry of ALL_PROVIDERS) {
      expect(valid.has(entry.category)).toBe(true);
    }
  });
});
