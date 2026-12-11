if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import EditorContextualTaskBar, {
  nextAiMenuIndex,
} from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { TOOL } from "../../src/canvas/editor/editor_constants.js";
import {
  AI_ACTION,
  AI_ACTION_IDS_BY_CONTEXT,
  AI_CONTEXT,
  AI_CONTEXT_LABEL_KEYS,
  aiActionGroupsForContexts,
  aiActionIdsForContexts,
  aiActionIdsForSelection,
  allMappedAiActionIds,
  isMaskOrClipSelection,
  resolveAiContext,
  resolveAiContexts,
} from "../../src/canvas/editor/ai_toolbar_catalog.js";

const node = (patch = {}) => ({ id: "node-1", kind: "rect", ...patch });

const EXPECTED_ACTIONS = {
  [AI_CONTEXT.NONE]: [
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ],
  [AI_CONTEXT.PIXEL]: [AI_ACTION.PIXEL_REPAINT],
  [AI_CONTEXT.SHAPE]: [
    AI_ACTION.EDIT_SHAPE,
    AI_ACTION.RESTYLE,
    AI_ACTION.RENDER_SHAPE,
  ],
  [AI_CONTEXT.PATH]: [
    AI_ACTION.EDIT_SHAPE,
    AI_ACTION.RESTYLE,
    AI_ACTION.RENDER_SHAPE,
  ],
  [AI_CONTEXT.TEXT]: [
    AI_ACTION.REWRITE,
    AI_ACTION.POLISH,
    AI_ACTION.TRANSLATE,
  ],
  [AI_CONTEXT.IMAGE]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.REMOVE_BG,
    AI_ACTION.REPAINT,
    AI_ACTION.OUTPAINT,
    AI_ACTION.UPSCALE,
    AI_ACTION.ENHANCE,
    AI_ACTION.VECTORIZE,
    AI_ACTION.IMAGE_TO_3D,
    AI_ACTION.IMAGE_TO_VIDEO,
  ],
  [AI_CONTEXT.GROUP]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ],
  [AI_CONTEXT.MULTI]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ],
  [AI_CONTEXT.MIXED]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ],
  [AI_CONTEXT.INSTANCE]: [AI_ACTION.RESTYLE],
  [AI_CONTEXT.ADJUSTMENT]: [AI_ACTION.RESTYLE],
  [AI_CONTEXT.MASK]: [
    AI_ACTION.REMOVE_BG,
    AI_ACTION.REPAINT,
    AI_ACTION.OUTPAINT,
    AI_ACTION.UPSCALE,
    AI_ACTION.ENHANCE,
    AI_ACTION.VECTORIZE,
  ],
  [AI_CONTEXT.FRAME]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
  ],
  [AI_CONTEXT.SECTION]: [
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ],
  [AI_CONTEXT.VIDEO]: [AI_ACTION.VIDEO_TO_VIDEO],
  [AI_CONTEXT.MODEL3D]: [AI_ACTION.EDIT_3D],
};

describe("AI toolbar selection mapping", () => {
  it.each([
    ["empty selection", {}, AI_CONTEXT.NONE],
    ["pixel selection", { pixelSelection: true }, AI_CONTEXT.PIXEL],
    ["rectangle", { node: node() }, AI_CONTEXT.SHAPE],
    ["ellipse", { node: node({ kind: "ellipse" }) }, AI_CONTEXT.SHAPE],
    ["boolean shape", { node: node({ kind: "boolean" }) }, AI_CONTEXT.SHAPE],
    ["path", { node: node({ kind: "path" }) }, AI_CONTEXT.PATH],
    ["pen node", { node: node({ kind: "pen" }) }, AI_CONTEXT.PATH],
    ["pen flag on a rect", { node: node({ pen: true }) }, AI_CONTEXT.PATH],
    ["text", { node: node({ kind: "text" }) }, AI_CONTEXT.TEXT],
    ["image", { node: node({ kind: "image" }) }, AI_CONTEXT.IMAGE],
    ["group", { node: node({ kind: "group" }) }, AI_CONTEXT.GROUP],
    ["frame", { node: node({ kind: "group", isFrame: true }) }, AI_CONTEXT.FRAME],
    ["section", { node: node({ kind: "group", isSection: true }) }, AI_CONTEXT.SECTION],
    ["video", { node: node({ kind: "video" }) }, AI_CONTEXT.VIDEO],
    ["3D model", { node: node({ kind: "model3d" }) }, AI_CONTEXT.MODEL3D],
    ["multiple selection", { node: node(), count: 3 }, AI_CONTEXT.MULTI],
  ])("classifies %s", (_label, options, expected) => {
    expect(resolveAiContext(options)).toBe(expected);
  });

  it.each([
    ["mask id", { maskId: "mask-1" }, {}],
    ["clip target", { clipTo: "base-1" }, {}],
    ["mask base", { maskBase: true }, {}],
    ["active mask edit", {}, { maskEditing: true }],
  ])("detects mask/clip work from %s", (_label, patch, options) => {
    expect(isMaskOrClipSelection(node(patch), options)).toBe(true);
  });

  it("keeps the base group and appends mask/clip instead of replacing it", () => {
    expect(resolveAiContexts({ node: node({ kind: "text" }) })).toEqual([
      AI_CONTEXT.TEXT,
    ]);
    expect(
      resolveAiContexts({ node: node({ kind: "text", maskId: "mask-1" }) }),
    ).toEqual([AI_CONTEXT.TEXT, AI_CONTEXT.MASK]);
    expect(
      resolveAiContexts({ node: node({ kind: "image", clipTo: "base-1" }) }),
    ).toEqual([AI_CONTEXT.IMAGE, AI_CONTEXT.MASK]);
    expect(resolveAiContexts({ node: node({ kind: "text" }), maskEditing: true }))
      .toEqual([AI_CONTEXT.TEXT, AI_CONTEXT.MASK]);
    expect(resolveAiContexts({})).toEqual([AI_CONTEXT.NONE]);
  });

  it.each(Object.entries(EXPECTED_ACTIONS))(
    "maps %s to exactly its AI action set",
    (context, expected) => {
      expect(AI_ACTION_IDS_BY_CONTEXT[context]).toEqual(expected);
      expect(new Set(AI_ACTION_IDS_BY_CONTEXT[context]).size).toBe(
        expected.length,
      );
    },
  );

  it("has no duplicate actions inside a context and no duplicates across groups", () => {
    for (const context of Object.values(AI_CONTEXT)) {
      const actions = AI_ACTION_IDS_BY_CONTEXT[context];
      expect(new Set(actions).size, context).toBe(actions.length);
    }
    const groups = aiActionGroupsForContexts([
      AI_CONTEXT.TEXT,
      AI_CONTEXT.MASK,
    ]);
    expect(groups.map((group) => group.context)).toEqual([
      AI_CONTEXT.TEXT,
      AI_CONTEXT.MASK,
    ]);
    const flattened = groups.flatMap((group) => group.actionIds);
    expect(new Set(flattened).size).toBe(flattened.length);
    // Mask actions already in the image set do not create a second group.
    expect(
      aiActionGroupsForContexts([AI_CONTEXT.IMAGE, AI_CONTEXT.MASK]).map(
        (group) => group.context,
      ),
    ).toEqual([AI_CONTEXT.IMAGE]);
  });

  it("covers every AI action in at least one context", () => {
    const mapped = new Set(allMappedAiActionIds());
    expect([...mapped].sort()).toEqual(Object.values(AI_ACTION).sort());
  });

  it("labels every context and resolves masked selections through the helper", () => {
    for (const context of Object.values(AI_CONTEXT)) {
      expect(AI_CONTEXT_LABEL_KEYS[context], context).toBeTruthy();
    }
    expect(
      aiActionIdsForSelection({ node: node({ kind: "text", maskId: "m" }) }),
    ).toEqual(aiActionIdsForContexts([AI_CONTEXT.TEXT, AI_CONTEXT.MASK]));
  });
});

describe("AI tools menu roving focus", () => {
  it.each([
    [3, -1, "next", 0],
    [3, 0, "next", 1],
    [3, 2, "next", 0],
    [3, 0, "prev", 2],
    [3, 1, "prev", 0],
    [3, 1, "first", 0],
    [3, 1, "last", 2],
    [0, 0, "next", -1],
  ])("length %i, current %i, %s -> %i", (length, current, direction, expected) => {
    expect(nextAiMenuIndex(length, current, direction)).toBe(expected);
  });
});

const AI_ACTION_IDS = new Set(Object.values(AI_ACTION));

const renderBar = (props = {}) =>
  renderToStaticMarkup(
    <EditorContextualTaskBar
      removeBackground={() => {}}
      onRepaint={() => {}}
      onOutpaint={() => {}}
      onUpscale={() => {}}
      onAutoEnhance={() => {}}
      onVectorize={() => {}}
      onImageTo3d={() => {}}
      onPortraitRetouch={() => {}}
      onSplitLayers={() => {}}
      {...props}
    />,
  );

const renderedAiActionIds = (html) => {
  const found = [...html.matchAll(/data-testid="editor-taskbar-([^"]+)"/g)]
    .map((match) => match[1])
    .filter((id) => AI_ACTION_IDS.has(id));
  return [...new Set(found)];
};

const IMAGE_PRIMARY = new Set([
  AI_ACTION.REMOVE_BG,
  AI_ACTION.REPAINT,
  AI_ACTION.OUTPAINT,
  AI_ACTION.UPSCALE,
]);

describe("contextual toolbar renders the mapped AI set per selection", () => {
  it.each([
    ["rectangle", { selected: node() }, AI_CONTEXT.SHAPE],
    ["path", { selected: node({ kind: "path" }) }, AI_CONTEXT.PATH],
    ["text", { selected: node({ kind: "text" }) }, AI_CONTEXT.TEXT],
    ["group", { selected: node({ kind: "group" }) }, AI_CONTEXT.GROUP],
    ["frame", { selected: node({ kind: "group", isFrame: true }) }, AI_CONTEXT.FRAME],
    ["section", { selected: node({ kind: "group", isSection: true }) }, AI_CONTEXT.SECTION],
    ["video", { selected: node({ kind: "video" }) }, AI_CONTEXT.VIDEO],
    ["3D model", { selected: node({ kind: "model3d" }) }, AI_CONTEXT.MODEL3D],
    [
      "multiple selection",
      { selected: node(), selectedIds: ["a", "b", "c"] },
      AI_CONTEXT.MULTI,
    ],
    [
      "empty selection with a selection tool",
      { tool: TOOL.MARQUEE },
      AI_CONTEXT.NONE,
    ],
    [
      "pixel selection",
      { selected: node({ kind: "image" }), hasSelection: true },
      AI_CONTEXT.PIXEL,
    ],
  ])("shows exactly the %s actions", (_label, props, context) => {
    const html = renderBar(props);
    expect(renderedAiActionIds(html)).toEqual(
      AI_ACTION_IDS_BY_CONTEXT[context],
    );
  });

  it("keeps every image AI action reachable on the face or in its menu", () => {
    const html = renderBar({ selected: node({ kind: "image" }) });
    expect(renderedAiActionIds(html)).toEqual(
      AI_ACTION_IDS_BY_CONTEXT[AI_CONTEXT.IMAGE],
    );
    for (const id of IMAGE_PRIMARY) {
      expect(renderedAiActionIds(html)).toContain(id);
    }
  });

  it("shows text actions and a separate mask group for a masked text layer", () => {
    const html = renderBar({
      selected: node({ kind: "text", maskId: "mask-1" }),
    });
    expect(renderedAiActionIds(html)).toEqual(
      aiActionIdsForSelection({
        node: node({ kind: "text", maskId: "mask-1" }),
      }),
    );
    expect(html).toContain(
      'data-testid="editor-taskbar-ai-group-text"',
    );
    expect(html).toContain(
      'data-testid="editor-taskbar-ai-group-mask"',
    );
    expect(html).toContain('data-ai-contexts="text mask"');
  });

  it("shows shape actions and a mask group for a clipped shape", () => {
    const html = renderBar({ selected: node({ clipTo: "base-1" }) });
    expect(renderedAiActionIds(html)).toEqual(
      aiActionIdsForSelection({ node: node({ clipTo: "base-1" }) }),
    );
    expect(html).toContain(
      'data-testid="editor-taskbar-ai-group-shape"',
    );
    expect(html).toContain(
      'data-testid="editor-taskbar-ai-group-mask"',
    );
  });

  it("exposes the AI menu as an accessible, keyboard-operable menu", () => {
    const html = renderBar({ selected: node({ kind: "text" }) });
    expect(html).toContain('aria-label="editor.bottomBar.askAi"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-controls="editor-taskbar-ai-tools-menu"');
    expect(html).toContain('role="menu"');
    expect(html).toContain('aria-label="editor.bottomBar.aiMenu"');
    expect(html).toContain('data-testid="editor-taskbar-ai-context"');
    // Menu items use roving focus; the arrow-key handler owns Tab order.
    expect(html.match(/tabindex="-1"/g)?.length).toBe(
      AI_ACTION_IDS_BY_CONTEXT[AI_CONTEXT.TEXT].length + 2,
    );
  });
});
