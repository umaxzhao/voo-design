if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let states = [];
let cursor = 0;

vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      const index = cursor++;
      if (!(index in states)) {
        states[index] = typeof initial === "function" ? initial() : initial;
      }
      return [
        states[index],
        (next) => {
          states[index] =
            typeof next === "function" ? next(states[index]) : next;
        },
      ];
    },
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
    useSyncExternalStore: (_subscribe, _snapshot, serverSnapshot) =>
      serverSnapshot(),
    useEffect: () => {},
    useLayoutEffect: () => {},
  };
});

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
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

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import Quickbar from "../../src/canvas/components/editor_contextual_taskbar.jsx";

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

describe("AI entry", () => {
  it("keeps the AI prompt on its button and moves the AI actions into More", () => {
    const props = { selected: { id: "txt-1", kind: "text" } };
    let tree = render(props);
    const main = find(tree, "editor-taskbar-ai-tools");
    expect(main).toBeTruthy();
    expect(main.props["aria-label"]).toBe("editor.bottomBar.askAi");
    expect(main.props["aria-haspopup"]).toBeUndefined();
    const html = renderToStaticMarkup(tree);
    expect(html).not.toContain('data-testid="editor-taskbar-ai-menu"');
    expect(html).toContain('data-testid="editor-taskbar-more"');
    expect(html).toContain('data-testid="editor-taskbar-ai-tools-menu"');

    main.props.onClick();
    tree = render(props);
    expect(find(tree, "editor-taskbar-ai-popover")).toBeTruthy();
  });
});
