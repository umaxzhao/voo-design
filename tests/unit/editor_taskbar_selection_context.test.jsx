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

const frame = {
  id: "frame-home",
  name: "Home",
  kind: "frame",
  isFrame: true,
  x: 0,
  y: 0,
  width: 1440,
  height: 900,
  fill: "#ffffff",
};
const title = {
  id: "title",
  name: "Title",
  kind: "text",
  parentId: "frame-home",
  x: 64,
  y: 72,
  width: 520,
  height: 56,
  text: "Plans",
  fill: "#111111",
  fontSize: 48,
};
const engine = {
  getSelectedNodes: () => [frame, title],
  getSelectedIds: () => [frame.id, title.id],
  getDocument: () => ({ nodes: [frame, title] }),
  exportNodePng: (id) => `data:image/png;base64,PNG-${id}`,
};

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

function openMode(props, toolId) {
  let tree = renderBar(props);
  findById(tree, toolId).props.onClick();
  tree = renderBar(props);
  return findByType(tree, EditorContextualAiInput);
}

beforeEach(() => {
  states = [];
  cursor = 0;
  mocks.dispatchToAgent.mockReset();
});

describe("EditorContextualTaskBar selection reference modality", () => {
  it("sends the structured layer tree, not rendered images, for HTML generation", () => {
    const onDispatch = vi.fn();
    const props = {
      engine,
      selected: frame,
      selectedIds: [frame.id, title.id],
      onDispatch,
    };
    const aiInput = openMode(props, "ai-gen-html");
    expect(aiInput).toBeTruthy();
    aiInput.props.onDispatch("build a pricing page", { nodeId: frame.id });

    expect(mocks.dispatchToAgent).toHaveBeenCalledTimes(1);
    const payload = mocks.dispatchToAgent.mock.calls[0][0];
    expect(payload.attachments).toBeUndefined();
    expect(payload.prompt).toContain("[Selection context]");
    expect(payload.prompt).toContain('"target":"code"');
    expect(payload.prompt).toContain('"text":"Plans"');
    expect(payload.prompt).toContain('"w":1440');
  });

  it("keeps rendered images for bitmap generation", () => {
    const onDispatch = vi.fn();
    const props = {
      engine,
      selected: frame,
      selectedIds: [frame.id, title.id],
      onDispatch,
    };
    const aiInput = openMode(props, "ai-gen-image");
    expect(aiInput).toBeTruthy();
    aiInput.props.onDispatch("make a poster", { nodeId: frame.id });

    expect(mocks.dispatchToAgent).toHaveBeenCalledTimes(1);
    const payload = mocks.dispatchToAgent.mock.calls[0][0];
    expect(payload.attachments[0]).toEqual(
      expect.objectContaining({
        kind: "image",
        dataUrl: "data:image/png;base64,PNG-frame-home",
      }),
    );
    expect(payload.prompt).toContain('"target":"raster"');
    expect(payload.prompt).not.toContain('"target":"code"');
  });
});
