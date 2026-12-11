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
import { TOOL } from "../../src/canvas/editor/editor_constants.js";
import { AI_ACTION } from "../../src/canvas/editor/ai_toolbar_catalog.js";

const handlers = {
  removeBackground: () => {},
  onRepaint: () => {},
  onOutpaint: () => {},
  onUpscale: () => {},
  onAutoEnhance: () => {},
  onVectorize: () => {},
  onImageTo3d: () => {},
};

const node = (patch) => ({ id: `n-${patch.kind ?? "rect"}`, kind: "rect", ...patch });

const SELECTIONS = [
  { selected: node({ kind: "text", name: "Headline" }) },
  { selected: node({ kind: "image", name: "Hero" }) },
  { selected: node({ kind: "rect", name: "Card" }) },
  { selected: node({ kind: "path", name: "Curve" }) },
  { selected: node({ kind: "group", isFrame: true, name: "Frame" }) },
  { selected: node({ kind: "group", name: "Group" }) },
  { selected: node({ kind: "rect" }), selectedIds: ["a", "b", "c"] },
  { selected: node({ kind: "video" }) },
  { selected: node({ kind: "model3d" }) },
  { selected: node({ kind: "text", maskId: "mask-1" }) },
  { tool: TOOL.MARQUEE, engine: {} },
];

const render = (props) =>
  renderToStaticMarkup(<EditorContextualTaskBar {...handlers} {...props} />);

const AI_ACTION_IDS = new Set(Object.values(AI_ACTION));

function countAiElements(html) {
  const ids = [...html.matchAll(/data-testid="editor-taskbar-([^"]+)"/g)]
    .map((match) => match[1])
    .filter((id) => AI_ACTION_IDS.has(id));
  return { total: ids.length, distinct: new Set(ids).size };
}

describe("contextual toolbar render cost", () => {
  it("renders 100 selection changes within budget", () => {
    for (let index = 0; index < SELECTIONS.length; index += 1) {
      render(SELECTIONS[index]);
    }

    const runs = [];
    for (let batch = 0; batch < 3; batch += 1) {
      const start = performance.now();
      let aiElements = 0;
      for (let index = 0; index < 100; index += 1) {
        const html = render(SELECTIONS[index % SELECTIONS.length]);
        aiElements += countAiElements(html).total;
      }
      runs.push({ elapsed: performance.now() - start, aiElements });
    }
    const median = runs.map((run) => run.elapsed).sort((a, b) => a - b)[1];
    const aiPerChange = runs[1].aiElements / 100;
    console.log(
      `100 selection changes: median ${median.toFixed(1)}ms ` +
        `(${(median / 100).toFixed(2)}ms/change), ` +
        `AI action elements per change: ${aiPerChange.toFixed(1)}`,
    );
    expect(median).toBeLessThan(3000);
    expect(aiPerChange).toBeLessThan(40);
  });
});
