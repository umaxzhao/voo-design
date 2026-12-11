import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

import CanvasTabStrip from "../../src/canvas/components/canvas_tab_strip.jsx";
import {
  EDITOR_AUTOSAVE_SETTING,
  isEditorAutoSaveEnabled,
} from "../../src/canvas/use_editor_setting.js";
import { setSetting } from "../../src/shared/settings.js";

afterEach(() => {
  setSetting(EDITOR_AUTOSAVE_SETTING, true);
});

describe("auto-save mode hides unsaved indicator and skips close confirmation", () => {
  it("defaults to auto-save enabled and flips off only when user chooses manual save", () => {
    expect(isEditorAutoSaveEnabled()).toBe(true);
    setSetting(EDITOR_AUTOSAVE_SETTING, false);
    expect(isEditorAutoSaveEnabled()).toBe(false);
    setSetting(EDITOR_AUTOSAVE_SETTING, true);
    expect(isEditorAutoSaveEnabled()).toBe(true);
  });

  it("hides the top tab unsaved dot when showUnsavedIndicator is false (auto-save mode)", () => {
    const html = renderToStaticMarkup(
      <CanvasTabStrip
        documents={[{ id: "d1", fileName: "Design1", isDirty: true }]}
        activeId="d1"
        fileName="Design1"
        isDirty
        showUnsavedIndicator={false}
        welcomeOpen={false}
        onSwitch={() => {}}
        onClose={() => {}}
        onNew={() => {}}
      />,
    );
    expect(html).toContain("Design1");
    expect(html).not.toContain("canvasTabs.unsaved");
    expect(html).not.toContain("border-amber-400");
  });

  it("shows the top tab unsaved dot when showUnsavedIndicator is true (manual-save mode)", () => {
    const html = renderToStaticMarkup(
      <CanvasTabStrip
        documents={[{ id: "d1", fileName: "Design1", isDirty: true }]}
        activeId="d1"
        fileName="Design1"
        isDirty
        showUnsavedIndicator
        welcomeOpen={false}
        onSwitch={() => {}}
        onClose={() => {}}
        onNew={() => {}}
      />,
    );
    expect(html).toContain("canvasTabs.unsaved");
    expect(html).toContain("border-amber-400");
  });
});
