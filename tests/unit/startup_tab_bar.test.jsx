import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { useDesignStore } from "../../src/store/design_store.js";
import { setSetting } from "../../src/shared/settings.js";
import { EDITOR_AUTOSAVE_SETTING } from "../../src/canvas/use_editor_setting.js";

// Server rendering reads zustand's initial snapshot; read the live state instead.
vi.mock("../../src/store/design_store.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useDesignStore: Object.assign((selector) => selector(actual.useDesignStore.getState()), actual.useDesignStore) };
});
vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: (key) => key }) }));
import CanvasTabBar from "../../src/canvas/components/canvas_tab_bar.jsx";

describe("title bar tabs at startup", () => {
  it("renders no project tab and no + on the workspace home", () => {
    useDesignStore.setState(useDesignStore.getInitialState(), true);
    expect(useDesignStore.getState().nodes[0].data.editorDoc).toMatchObject({ isCanvasRoot: true, nodes: [] });
    const html = renderToStaticMarkup(<CanvasTabBar />);
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain("Untitled");
    // The dashboard owns the home screen; a second creation entry beside the
    // logo would compete with it.
    expect(html).not.toContain("canvasTabs.new");
  });

  it("distinguishes saved and unsaved by shape, not only colour", () => {
    setSetting(EDITOR_AUTOSAVE_SETTING, false);
    useDesignStore.setState(useDesignStore.getInitialState(), true);
    useDesignStore.getState().newVooProject();
    useDesignStore.setState({ isDirty: true });
    const dirty = renderToStaticMarkup(<CanvasTabBar />);
    expect(dirty).toContain("border-amber-400");
    expect(dirty).not.toContain("bg-amber-400");
    useDesignStore.setState({ isDirty: false });
    const saved = renderToStaticMarkup(<CanvasTabBar />);
    expect(saved).toContain("bg-[#a7ffd4]/75");
    setSetting(EDITOR_AUTOSAVE_SETTING, true);
  });

  it("renders exactly one tab and the + after New from welcome", () => {
    useDesignStore.setState(useDesignStore.getInitialState(), true);
    useDesignStore.getState().newVooProject();
    const html = renderToStaticMarkup(<CanvasTabBar />);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).not.toContain('role="tab"');
    expect(html).toContain("Design 1");
    expect(html).not.toContain("Untitled");
    expect(html).toContain("canvasTabs.new");
  });
});
