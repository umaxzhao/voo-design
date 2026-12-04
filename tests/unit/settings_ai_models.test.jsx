import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

import SettingsAiModels, {
  resolveDefaultAiModelMode,
} from "../../src/canvas/components/settings_ai_models.jsx";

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

  it("renders both Local Models and Cloud Providers tabs in one unified page", () => {
    const html = renderToStaticMarkup(<SettingsAiModels />);
    expect(html).toContain('data-testid="settings-ai-models"');
    expect(html).toContain('data-testid="ai-mode-local"');
    expect(html).toContain('data-testid="ai-mode-cloud"');
  });
});
