import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
let states = [],
  cursor = 0;
vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [
        states[index],
        (next) => {
          states[index] =
            typeof next === "function" ? next(states[index]) : next;
        },
      ];
    },
    useRef: (value) => ({
      current: value,
    }),
    useSyncExternalStore: (_subscribe, _snapshot, serverSnapshot) =>
      serverSnapshot(),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useLayoutEffect: () => {},
  };
});
vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({
    t: (key) => key,
  }),
}));
import Quickbar, {
  clampQuickbar,
} from "../../src/canvas/components/editor_contextual_taskbar.jsx";
const render = (props) => {
  cursor = 0;
  return Quickbar.type(props);
};
function find(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.props?.id === id || tree.props?.["data-testid"] === id) return tree;
  return React.Children.toArray(tree.props?.children)
    .map((child) => find(child, id))
    .find(Boolean);
}
beforeEach(() => {
  states = [];
  cursor = 0;
});
describe("selection quickbar", () => {
  it.each([
    ["image", "image-to-video"],
    ["rect", "ai-edit-shape"],
    ["frame", "ai-redesign"],
    ["group", "ai-redesign"],
  ])("renders %s contextual AI quick actions", (kind, specific) => {
    const tree = render({
      selected: {
        id: "one",
        kind,
      },
    });
    expect(find(tree, specific)).toBeTruthy();
    if (kind === "rect") {
      expect(find(tree, "editor-taskbar-fill")).toBeFalsy();
      expect(find(tree, "editor-taskbar-stroke")).toBeFalsy();
    }
    expect(find(tree, "editor-taskbar-ai-input")).toBeFalsy();
  });
  it("leaves text properties in the right panel instead of the taskbar", () => {
    const tree = render({ selected: { id: "one", kind: "text" } });
    expect(find(tree, "editor-taskbar-font-size")).toBeFalsy();
    expect(find(tree, "editor-taskbar-font-family")).toBeFalsy();
    expect(find(tree, "bold")).toBeFalsy();
    expect(find(tree, "text-align-left")).toBeFalsy();
    for (const id of ["ai-rewrite", "ai-polish", "ai-translate"]) {
      expect(find(tree, id)).toBeTruthy();
    }
  });

  it("opens and closes the AI input only through its toggle", () => {
    const props = {
      selected: {
        id: "one",
        kind: "text",
      },
    };
    let tree = render(props);
    find(tree, "ai-rewrite").props.onClick();
    tree = render(props);
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('data-testid="editor-taskbar-ai-input"');
    find(tree, "ai-rewrite").props.onClick();
    expect(renderToStaticMarkup(render(props))).not.toContain(
      'data-testid="editor-taskbar-ai-input"',
    );
  });
  it("renders multi-selection AI layout and restyle actions", () => {
    const engine = {
      getSelectedIds: () => ["a", "b", "c"],
      canCombineSelection: () => true,
      layoutSelection: vi.fn(),
      groupSelection: vi.fn(),
      combineSelected: vi.fn(),
    };
    const tree = render({
      engine,
      selected: {
        id: "a",
        kind: "rect",
      },
    });
    for (const id of ["ai-redesign", "ai-layout", "ai-restyle"]) {
      expect(find(tree, id)).toBeTruthy();
    }
  });
  it("renders frame contextual actions safely when APIs are minimal", () => {
    const tree = render({
      engine: {},
      selected: {
        id: "f",
        isFrame: true,
      },
    });
    for (const id of ["ai-redesign", "ai-layout", "ai-restyle"]) {
      expect(find(tree, id)).toBeTruthy();
    }
  });
  it("consolidates image AI tools into the contextual AI group and menu", () => {
    const props = {
      selected: { id: "img-1", kind: "image" },
      removeBackground: vi.fn(),
      onRepaint: vi.fn(),
      onOutpaint: vi.fn(),
      onUpscale: vi.fn(),
      onAutoEnhance: vi.fn(),
      onPortraitRetouch: vi.fn(),
      onSplitLayers: vi.fn(),
    };
    const tree = render(props);
    const aiGroup = find(tree, "editor-taskbar-ai-group");
    expect(aiGroup).toBeTruthy();
    for (const id of ["ai-remove-bg", "ai-repaint-btn", "ai-outpaint", "ai-upscale", "ai-enhance", "more"]) {
      expect(find(aiGroup, id)).toBeTruthy();
    }
    const groupHtml = renderToStaticMarkup(aiGroup);
    expect(groupHtml).toContain('data-testid="editor-taskbar-ai-remove-bg"');
    expect(groupHtml).toContain('data-testid="editor-taskbar-more"');

    find(aiGroup, "more").props.onClick();
    const openHtml = renderToStaticMarkup(render(props));
    expect(openHtml).toContain('data-testid="editor-taskbar-more-menu"');
  });

  it("clamps horizontally without pushing the bar over a frame near the viewport bottom", () => {
    const result = clampQuickbar(
      {
        x: 999,
        y: 790,
        width: 80,
        height: 80,
      },
      400,
      1000,
    );
    expect(result.left).toBe(792);
    expect(result.top).toBe(876);
    expect(
      clampQuickbar(
        {
          x: -100,
          y: -100,
          width: 1,
          height: 1,
        },
        400,
        1000,
      ),
    ).toEqual({ left: 208, top: -93 });
  });
});
