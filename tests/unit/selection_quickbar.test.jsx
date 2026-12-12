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
      if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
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
// The taskbar subscribes to the design store, and that hook's
// use-sync-external-store shim needs a React dispatcher the partial React mock
// above does not provide. Keep the real store state and actions, but evaluate
// selectors directly so the component under test still sees real store data.
vi.mock("../../src/store/design_store.js", async (importOriginal) => {
  const actual = await importOriginal();
  const useDesignStore = (selector) => selector(actual.useDesignStore.getState());
  useDesignStore.getState = actual.useDesignStore.getState;
  useDesignStore.setState = actual.useDesignStore.setState;
  useDesignStore.subscribe = actual.useDesignStore.subscribe;
  return { ...actual, useDesignStore };
});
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
    let tree = render({
      selected: {
        id: "one",
        kind,
      },
    });
    if (kind === "image") find(tree, "more").props.onClick();
    else find(tree, "ai-tools").props.onClick();
    tree = render({
      selected: { id: "one", kind },
    });
    expect(find(tree, specific)).toBeTruthy();
    if (kind === "rect") {
      expect(find(tree, "editor-taskbar-fill")).toBeFalsy();
      expect(find(tree, "editor-taskbar-stroke")).toBeFalsy();
    }
    expect(find(tree, "editor-taskbar-ai-input")).toBeFalsy();
  });
  it("leaves text properties in the right panel instead of the taskbar", () => {
    let tree = render({ selected: { id: "one", kind: "text" } });
    expect(find(tree, "editor-taskbar-font-size")).toBeFalsy();
    expect(find(tree, "editor-taskbar-font-family")).toBeFalsy();
    expect(find(tree, "bold")).toBeFalsy();
    expect(find(tree, "text-align-left")).toBeFalsy();
    find(tree, "ai-tools").props.onClick();
    tree = render({ selected: { id: "one", kind: "text" } });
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
    find(tree, "ai-tools").props.onClick();
    tree = render(props);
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
    let tree = render({
      engine,
      selected: {
        id: "a",
        kind: "rect",
      },
    });
    find(tree, "ai-tools").props.onClick();
    tree = render({
      engine,
      selected: { id: "a", kind: "rect" },
    });
    for (const id of ["ai-redesign", "ai-layout", "ai-restyle"]) {
      expect(find(tree, id)).toBeTruthy();
    }
  });
  it("renders frame contextual actions safely when APIs are minimal", () => {
    const props = {
      engine: {},
      selected: {
        id: "f",
        isFrame: true,
      },
    };
    let tree = render(props);
    find(tree, "ai-tools").props.onClick();
    tree = render(props);
    for (const id of ["ai-redesign", "ai-layout", "ai-restyle"]) {
      expect(find(tree, id)).toBeTruthy();
    }
  });
  it("keeps up to three image actions in the bar and the rest in More", () => {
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
    let tree = render(props);
    const quick = find(tree, "editor-taskbar-quick-ai");
    expect(quick).toBeTruthy();
    const quickIds = ["ai-remove-bg", "ai-repaint-btn", "ai-upscale"];
    expect(quickIds).toHaveLength(3);
    for (const id of quickIds) {
      expect(find(quick, id)).toBeTruthy();
    }
    expect(find(quick, "ai-outpaint")).toBeFalsy();
    expect(find(tree, "editor-taskbar-ai-group")).toBeTruthy();

    find(tree, "more").props.onClick();
    tree = render(props);
    const moreMenu = find(tree, "editor-taskbar-more-menu");
    expect(moreMenu).toBeTruthy();
    const moreHtml = renderToStaticMarkup(moreMenu);
    // Every AI action has one home: the grouped AI section of More. The bar
    // only repeats the quick subset, so overflowed actions stay reachable.
    expect(moreHtml).toContain('data-testid="editor-taskbar-ai-enhance"');
    expect(moreHtml).toContain('data-testid="editor-taskbar-image-to-video"');
    expect(moreHtml).toContain('data-testid="editor-taskbar-crop"');
    const aiMenuHtml = renderToStaticMarkup(find(tree, "editor-taskbar-ai-tools-menu"));
    expect(aiMenuHtml).toContain('data-testid="editor-taskbar-ai-enhance"');
    expect(aiMenuHtml).toContain('data-testid="editor-taskbar-image-to-video"');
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
