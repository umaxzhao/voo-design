import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({
  callHost: vi.fn(),
  isHostAvailable: vi.fn(),
  isCapabilitySupported: vi.fn(),
  decomposeImageToLayers: vi.fn(),
  captureError: vi.fn(),
}));

let hookStates = [];
let hookCursor = 0;

vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      const index = hookCursor++;
      if (!(index in hookStates)) hookStates[index] = initial;
      return [
        hookStates[index],
        (next) => {
          hookStates[index] =
            typeof next === "function" ? next(hookStates[index]) : next;
        },
      ];
    },
    useCallback: (fn) => fn,
  };
});

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

vi.mock("../../src/canvas/rpc.js", () => ({
  callHost: mocks.callHost,
  isHostAvailable: mocks.isHostAvailable,
}));

vi.mock("../../src/canvas/platform_capabilities.js", async (original) => {
  const actual = await original();
  return {
    ...actual,
    isCapabilitySupported: mocks.isCapabilitySupported,
  };
});

vi.mock("../../src/canvas/editor/layer_split.js", async (original) => {
  const actual = await original();
  return {
    ...actual,
    decomposeImageToLayers: mocks.decomposeImageToLayers,
  };
});

vi.mock("../../src/shared/error_collector.js", () => ({
  captureError: mocks.captureError,
}));

import {
  isLayerSplitAvailable,
  useEditorLayerSplit,
} from "../../src/canvas/components/editor_hooks/use_editor_layer_split.js";
import { EditorAiMenuSection } from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";
import {
  CAPABILITY,
  PLATFORM_CAPABILITY_REGISTRY,
} from "../../src/canvas/platform_capabilities.js";
import { CANVAS_MODE } from "../../src/canvas/environment.js";

function renderHook(args) {
  hookCursor = 0;
  return useEditorLayerSplit(args);
}

beforeEach(() => {
  hookStates = [];
  hookCursor = 0;
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.isHostAvailable.mockReturnValue(false);
  mocks.isCapabilitySupported.mockReturnValue(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AI layer split hostless handling", () => {
  it("excludes desktop and standalone modes from CAPABILITY.AI_LAYER_SPLIT", () => {
    const platforms = PLATFORM_CAPABILITY_REGISTRY[CAPABILITY.AI_LAYER_SPLIT].platforms;
    expect(platforms).not.toContain(CANVAS_MODE.DESKTOP);
    expect(platforms).not.toContain(CANVAS_MODE.STANDALONE);
    expect(platforms).toContain(CANVAS_MODE.EXTENSION);
  });

  it("disables the Split Layers menu item with explanatory tooltip when host is unavailable", () => {
    mocks.isCapabilitySupported.mockReturnValue(true);
    mocks.isHostAvailable.mockReturnValue(false);

    const html = renderToStaticMarkup(
      <EditorAiMenuSection onSplitLayers={vi.fn()} onDone={vi.fn()} />,
    );

    expect(html).toContain('data-testid="more-split-layers"');
    expect(html).toContain("disabled");
    expect(html).toContain('title="editor.taskbar.splitLayersUnavailableWeb"');
    expect(isLayerSplitAvailable()).toBe(false);
  });

  it("returns hostUnavailable without calling callHost or throwing emptyResponse when host is unavailable", async () => {
    const engine = {
      exportNodePng: vi.fn(() => "data:image/png;base64,img"),
    };
    const selected = { id: "img-1", kind: "image" };

    const hook = renderHook({ engine, selected });
    expect(hook.splitLayersAvailable).toBe(false);

    const outcome = await hook.splitLayers();
    expect(outcome).toEqual({ ok: false, error: "hostUnavailable" });
    expect(mocks.callHost).not.toHaveBeenCalled();
    expect(mocks.captureError).not.toHaveBeenCalled();

    const updated = renderHook({ engine, selected });
    expect(updated.splitLayersError).toBe("hostUnavailable");
  });

  it("gracefully reports hostUnavailable instead of emptyResponse if callHost returns null", async () => {
    mocks.isCapabilitySupported.mockReturnValue(true);
    mocks.isHostAvailable.mockReturnValue(true);
    mocks.callHost.mockResolvedValue(null);

    const engine = {
      exportNodePng: vi.fn(() => "data:image/png;base64,img"),
    };
    const selected = { id: "img-1", kind: "image" };

    const hook = renderHook({ engine, selected });
    expect(hook.splitLayersAvailable).toBe(true);

    const outcome = await hook.splitLayers();
    expect(outcome).toEqual({ ok: false, error: "hostUnavailable" });
    expect(mocks.callHost).toHaveBeenCalledTimes(1);
    expect(mocks.captureError).not.toHaveBeenCalled();

    const updated = renderHook({ engine, selected });
    expect(updated.splitLayersError).toBe("hostUnavailable");
  });

  it("decomposes layers when a live host bridge returns valid structured layers", async () => {
    mocks.isCapabilitySupported.mockReturnValue(true);
    mocks.isHostAvailable.mockReturnValue(true);
    mocks.callHost.mockResolvedValue({
      text: '```json\n{"layers":[{"type":"text","text":"Hello","fontSize":32,"color":"#ffffff","box":[100,100,200,500]}]}\n```',
    });
    mocks.decomposeImageToLayers.mockResolvedValue({
      ok: true,
      count: 1,
      textCount: 1,
      imageCount: 0,
    });

    const engine = {
      exportNodePng: vi.fn(() => "data:image/png;base64,img"),
    };
    const selected = { id: "img-1", kind: "image" };

    const hook = renderHook({ engine, selected });
    const outcome = await hook.splitLayers();

    expect(outcome).toEqual({ ok: true, count: 1, textCount: 1, imageCount: 0 });
    expect(mocks.decomposeImageToLayers).toHaveBeenCalledTimes(1);
  });
});
