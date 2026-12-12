import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  dispatchToAgent: vi.fn(),
}));

let states = [];
let cursor = 0;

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

vi.mock("../../src/canvas/components/dispatch_to_agent.js", () => ({
  dispatchToAgent: mocks.dispatchToAgent,
}));

import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import EditorContextualAiInput from "../../src/canvas/components/editor_contextual_ai_input.jsx";
import { EditorAiMenuSection } from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";

const renderBar = (props) => {
  cursor = 0;
  return EditorContextualTaskBar.type(props);
};

function findById(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.props?.id === id || tree.props?.["data-testid"] === id) return tree;
  return React.Children.toArray(tree.props?.children)
    .map((child) => findById(child, id))
    .find(Boolean);
}

function findByType(tree, targetType) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.type === targetType) return tree;
  return React.Children.toArray(tree.props?.children)
    .map((child) => findByType(child, targetType))
    .find(Boolean);
}

beforeEach(() => {
  states = [];
  cursor = 0;
  mocks.dispatchToAgent.mockReset();
});

describe("EditorContextualTaskBar repaint vs agent dispatch", () => {
  it("dispatches Generative Fill (no pixel selection) to onRepaint without sending to Agent", () => {
    const onRepaint = vi.fn();
    const onDispatch = vi.fn();
    const props = {
      selected: { id: "img-1", kind: "image", name: "Hero" },
      hasSelection: false,
      onRepaint,
      onDispatch,
    };

    // Trigger Generative Fill (repaint) directly from the AI-first taskbar.
    let tree = renderBar(props);
    findById(tree, "ai-repaint-btn").props.onClick();

    tree = renderBar(props);
    const aiInput = findByType(tree, EditorContextualAiInput);
    expect(aiInput).toBeTruthy();
    expect(aiInput.props.placeholder).toBe(
      "editor.taskbar.repaintPromptPlaceholder",
    );

    aiInput.props.onDispatch("turn the sky into sunset", { nodeId: "img-1" });

    expect(onRepaint).toHaveBeenCalledTimes(1);
    expect(onRepaint).toHaveBeenCalledWith("turn the sky into sunset");
    expect(mocks.dispatchToAgent).not.toHaveBeenCalled();
    expect(onDispatch).not.toHaveBeenCalled();

    // Input closes and resets after submission.
    tree = renderBar(props);
    expect(findByType(tree, EditorContextualAiInput)).toBeFalsy();
  });

  it("dispatches pixel-selection AI submit only to onRepaint without duplicating to Agent", () => {
    const onRepaint = vi.fn();
    const onDispatch = vi.fn();
    const props = {
      selected: { id: "img-1", kind: "image", name: "Hero" },
      hasSelection: true,
      onRepaint,
      onDispatch,
    };

    let tree = renderBar(props);
    findById(tree, "ai-tools").props.onClick();
    tree = renderBar(props);
    findById(tree, "ai-sparkle").props.onClick();
    tree = renderBar(props);

    const aiInput = findByType(tree, EditorContextualAiInput);
    expect(aiInput).toBeTruthy();
    expect(aiInput.props.placeholder).toBe(
      "editor.taskbar.repaintPromptPlaceholder",
    );

    aiInput.props.onDispatch("replace with golden retriever", {
      nodeId: "img-1",
    });

    expect(onRepaint).toHaveBeenCalledTimes(1);
    expect(onRepaint).toHaveBeenCalledWith("replace with golden retriever");
    expect(mocks.dispatchToAgent).not.toHaveBeenCalled();
    expect(onDispatch).not.toHaveBeenCalled();
  });

  it("dispatches AI prompt input (text rewrite without selection) only to Agent and never to onRepaint", () => {
    const onRepaint = vi.fn();
    const onDispatch = vi.fn();
    const props = {
      selected: { id: "txt-1", kind: "text", name: "Hero Title" },
      hasSelection: false,
      onRepaint,
      onDispatch,
    };

    let tree = renderBar(props);
    findById(tree, "ai-tools").props.onClick();
    tree = renderBar(props);
    findById(tree, "ai-rewrite").props.onClick();
    tree = renderBar(props);

    const aiInput = findByType(tree, EditorContextualAiInput);
    expect(aiInput).toBeTruthy();

    aiInput.props.onDispatch("align this hero with the headline", {
      nodeId: "txt-1",
    });

    expect(onRepaint).not.toHaveBeenCalled();
    expect(mocks.dispatchToAgent).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchToAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "align this hero with the headline",
        autoSend: true,
      }),
    );
    expect(onDispatch).toHaveBeenCalledTimes(1);
  });

  it("blocks duplicate repaint submissions while repaintBusy is true", () => {
    const onRepaint = vi.fn();
    const props = {
      selected: { id: "img-1", kind: "image" },
      hasSelection: true,
      initialAiOpen: true,
      repaintBusy: true,
      onRepaint,
    };

    const tree = renderBar(props);
    const aiInput = findByType(tree, EditorContextualAiInput);
    expect(aiInput).toBeTruthy();
    expect(aiInput.props.busy).toBe(true);

    aiInput.props.onDispatch("should not submit while busy", {});
    expect(onRepaint).not.toHaveBeenCalled();
    expect(mocks.dispatchToAgent).not.toHaveBeenCalled();
  });
});
