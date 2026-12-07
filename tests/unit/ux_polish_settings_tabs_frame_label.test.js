import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS_TABS } from "../../src/canvas/components/settings_tabs.js";
import { FRAME_TITLE_HIT_AREA } from "../../src/canvas/components/editor_page_title.jsx";
import { canvasFrameTitleStyle } from "../../src/canvas/components/editor_panel_layout.js";
import en from "../../src/shared/i18n/design-systems-en.js";
import zh from "../../src/shared/i18n/design-systems-zh.js";

describe("settings tabs", () => {
  it("gives every tab a distinct icon", () => {
    const icons = SETTINGS_TABS.map((tab) => tab.icon);
    icons.forEach((icon) => expect(icon).toBeTruthy());
    expect(new Set(icons).size).toBe(SETTINGS_TABS.length);
  });

  it("labels every tab through an i18n key present in en and zh, with no inline text", () => {
    for (const tab of SETTINGS_TABS) {
      expect(tab.labelZh).toBeUndefined();
      expect(tab.labelEn).toBeUndefined();
      expect(typeof tab.labelKey).toBe("string");
      expect(en[tab.labelKey]?.trim()).toBeTruthy();
      expect(zh[tab.labelKey]?.trim()).toBeTruthy();
    }
  });

  it("keeps the previous label texts", () => {
    const byId = Object.fromEntries(SETTINGS_TABS.map((tab) => [tab.id, tab.labelKey]));
    expect([en[byId.general], zh[byId.general]]).toEqual(["General", "常规偏好"]);
    expect([en[byId.assistant], zh[byId.assistant]]).toEqual(["AI Bot", "AI Bot"]);
    expect([en[byId.providers], zh[byId.providers]]).toEqual(["Models", "模型"]);
    expect([en[byId.shortcuts], zh[byId.shortcuts]]).toEqual(["Shortcuts", "快捷键速查"]);
  });
});

describe("frame name tag hit area", () => {
  it("pads the header to >= 24px and cancels it with a negative margin", () => {
    expect(FRAME_TITLE_HIT_AREA).toContain("py-1.5");
    expect(FRAME_TITLE_HIT_AREA).toContain("-my-1.5");
  });

  it("applies the class to page headers and canvas-root frame labels", () => {
    const src = ["editor_free_page.jsx", "editor_full_page.jsx", "editor_page_frame_labels.jsx"]
      .map(file => readFileSync(`src/canvas/components/${file}`, "utf8")).join("\n");
    expect(src.match(/\$\{FRAME_TITLE_HIT_AREA\}/g)).toHaveLength(3);
  });

  it("clamps each canvas frame label maxWidth to the frame's zoomed screen width", () => {
    const frame = { x: 100, y: 200, width: 390, height: 844, rotation: 0 };
    expect(canvasFrameTitleStyle(frame, { zoom: 1, panX: 0, panY: 0 }).maxWidth).toBe("390px");
    expect(canvasFrameTitleStyle(frame, { zoom: 0.5, panX: 0, panY: 0 }).maxWidth).toBe("195px");
    expect(canvasFrameTitleStyle(frame, { zoom: 0.25, panX: 10, panY: 20 }).maxWidth).toBe("97px");
  });
});
