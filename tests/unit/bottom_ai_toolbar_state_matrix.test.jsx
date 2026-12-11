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

import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import {
  AI_ACTION,
  AI_CONTEXT,
  aiActionIdsForContexts,
  aiActionIdsForSelection,
  resolveAiContexts,
} from "../../src/canvas/editor/ai_toolbar_catalog.js";

const node = (patch = {}) => ({ id: "node-1", kind: "rect", ...patch });

// S0-S16 in the designer spec, expressed as the 16 states this toolbar can
// resolve. Mask/clipping is the one modifier state: it keeps the base group.
const MATRIX = [
  { state: "none (idle)", options: {}, contexts: [AI_CONTEXT.NONE] },
  { state: "shape", options: { node: node() }, contexts: [AI_CONTEXT.SHAPE] },
  { state: "path", options: { node: node({ kind: "path" }) }, contexts: [AI_CONTEXT.PATH] },
  { state: "text", options: { node: node({ kind: "text" }) }, contexts: [AI_CONTEXT.TEXT] },
  { state: "image", options: { node: node({ kind: "image" }) }, contexts: [AI_CONTEXT.IMAGE] },
  { state: "group", options: { node: node({ kind: "group" }) }, contexts: [AI_CONTEXT.GROUP] },
  {
    state: "multi (homogeneous)",
    options: { node: node(), count: 3 },
    contexts: [AI_CONTEXT.MULTI],
  },
  {
    state: "mask/clipping",
    options: { node: node({ kind: "text", maskId: "mask-1" }) },
    contexts: [AI_CONTEXT.TEXT, AI_CONTEXT.MASK],
  },
  {
    state: "frame",
    options: { node: node({ kind: "group", isFrame: true }) },
    contexts: [AI_CONTEXT.FRAME],
  },
  { state: "video", options: { node: node({ kind: "video" }) }, contexts: [AI_CONTEXT.VIDEO] },
  { state: "3D", options: { node: node({ kind: "model3d" }) }, contexts: [AI_CONTEXT.MODEL3D] },
  {
    state: "pixel selection",
    options: { pixelSelection: true },
    contexts: [AI_CONTEXT.PIXEL],
  },
  {
    state: "canvas instance",
    options: { node: node({ kind: "canvasInstance" }) },
    contexts: [AI_CONTEXT.INSTANCE],
  },
  {
    state: "adjustment",
    options: { node: node({ kind: "adjustment" }) },
    contexts: [AI_CONTEXT.ADJUSTMENT],
  },
  {
    state: "section",
    options: { node: node({ kind: "group", isSection: true }) },
    contexts: [AI_CONTEXT.SECTION],
  },
  {
    state: "mixed multi",
    options: { node: node(), count: 2, mixed: true },
    contexts: [AI_CONTEXT.MIXED],
  },
];

describe("selection state taxonomy matrix", () => {
  it.each(MATRIX)("$state resolves its action set", ({ options, contexts }) => {
    expect(resolveAiContexts(options)).toEqual(contexts);
    const actions = aiActionIdsForSelection(options);
    expect(actions).toEqual(aiActionIdsForContexts(contexts));
    expect(new Set(actions).size).toBe(actions.length);
  });

  it("keeps instances and adjustments out of the shape-only actions", () => {
    for (const kind of ["canvasInstance", "adjustment"]) {
      const actions = aiActionIdsForSelection({ node: node({ kind }) });
      expect(actions, kind).not.toContain(AI_ACTION.EDIT_SHAPE);
      expect(actions, kind).not.toContain(AI_ACTION.RENDER_SHAPE);
      expect(actions, kind).toContain(AI_ACTION.RESTYLE);
    }
  });

  it.each([
    ["canvasInstance", "instance"],
    ["adjustment", "adjustment"],
  ])("renders %s under its own segment, not Shape", (kind, segment) => {
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar selected={{ id: `${kind}-1`, kind }} />,
    );
    expect(html).toContain(`data-testid="editor-taskbar-${segment}-actions"`);
    expect(html).not.toContain('data-testid="editor-taskbar-shape-actions"');
    expect(html).not.toContain('data-testid="editor-taskbar-ai-edit-shape"');
    expect(html).toContain('data-testid="editor-taskbar-ai-restyle"');
  });
});
