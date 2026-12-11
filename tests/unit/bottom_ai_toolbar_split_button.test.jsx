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

describe("AI split button", () => {
  it("keeps the AI prompt on the main button and the menu on its chevron", () => {
    const props = { selected: { id: "txt-1", kind: "text" } };
    let tree = render(props);
    const main = find(tree, "editor-taskbar-ai-tools");
    const chevron = find(tree, "editor-taskbar-ai-menu");
    expect(main).toBeTruthy();
    expect(chevron).toBeTruthy();
    expect(main.props["aria-label"]).toBe("editor.bottomBar.askAi");
    expect(chevron.props["aria-label"]).toBe("editor.bottomBar.aiMenu");
    expect(chevron.props["aria-haspopup"]).toBe("menu");
    expect(chevron.props["aria-expanded"]).toBe(false);
    expect(main.props["aria-haspopup"]).toBeUndefined();

    chevron.props.onClick();
    tree = render(props);
    expect(find(tree, "editor-taskbar-ai-menu").props["aria-expanded"]).toBe(
      true,
    );

    find(tree, "editor-taskbar-ai-tools").props.onClick();
    tree = render(props);
    expect(renderToStaticMarkup(tree)).toContain('data-testid="editor-taskbar-ai-input"');
  });
});
