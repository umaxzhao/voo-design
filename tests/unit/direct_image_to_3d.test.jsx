import React from "react";
import { describe, expect, it, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_HY3D_PREFERENCES,
  isHy3dReadyForPreferences,
  loadHy3dPreferences,
  saveHy3dPreferences,
} from "../../src/canvas/components/hy3d_preferences.js";
import { EditorAiMenuSection } from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";
import { HY3D_MODE } from "../../src/shared/hy3d_swift_contract.js";

describe("Direct 1-click Image-to-3D & inline settings entry", () => {
  beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    };
  });

  it("persists and reloads 3D generation preferences", () => {
    expect(loadHy3dPreferences()).toEqual(DEFAULT_HY3D_PREFERENCES);
    saveHy3dPreferences({
      mode: HY3D_MODE.GENERATE,
      steps: 20,
      octree: 192,
      noSuperres: false,
    });
    const loaded = loadHy3dPreferences();
    expect(loaded.mode).toBe(HY3D_MODE.GENERATE);
    expect(loaded.steps).toBe(20);
    expect(loaded.octree).toBe(192);
    expect(loaded.noSuperres).toBe(false);
  });

  it("checks readiness against the active mode and selected model slots", () => {
    const shapeOnlyReady = {
      available: true,
      binaryFound: true,
      metallibFound: true,
      slots: [
        { id: DEFAULT_HY3D_PREFERENCES.shapeSlot, kind: "shape", ready: true },
        { id: DEFAULT_HY3D_PREFERENCES.paintSlot, kind: "paint", ready: false },
      ],
    };
    expect(isHy3dReadyForPreferences(shapeOnlyReady, { ...DEFAULT_HY3D_PREFERENCES, mode: HY3D_MODE.SHAPE })).toBe(true);
    expect(isHy3dReadyForPreferences(shapeOnlyReady, { ...DEFAULT_HY3D_PREFERENCES, mode: HY3D_MODE.GENERATE })).toBe(false);
    expect(isHy3dReadyForPreferences({ available: false }, DEFAULT_HY3D_PREFERENCES)).toBe(false);
  });

  it("renders direct Image-to-3D action with an inline settings gear button right beside it", () => {
    const html = renderToStaticMarkup(
      <EditorAiMenuSection
        onImageTo3d={() => {}}
        onImageTo3dSettings={() => {}}
        onDone={() => {}}
      />,
    );
    expect(html).toContain('data-testid="more-image-to-3d"');
    expect(html).toContain('data-testid="more-image-to-3d-settings"');
  });
});
