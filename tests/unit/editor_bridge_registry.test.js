import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";
import { resolveTargetEditorBridge } from "../../src/canvas/editor/editor_target_resolver.js";

// The editor command bridge is runtime state: useEditorEngine registers it on
// mount and unregisters it on dispose. Agent tooling resolves a page through
// this registry, so a missing action silently sends every command to the
// global "last mounted editor" fallback instead of the requested artboard.
const initial = useDesignStore.getInitialState();
const store = () => useDesignStore.getState();

function makeBridge(nodeId) {
  return {
    nodeId,
    engine: { sourceWorkflowNodeId: nodeId },
    execute: async () => ({ ok: true }),
  };
}

beforeEach(() => useDesignStore.setState(initial, true));

describe("editor bridge registry", () => {
  it("registers a page bridge so the target resolver finds the real artboard", () => {
    const bridge = makeBridge("page-1");
    store().registerEditorBridge("page-1", bridge);

    expect(store().editorBridges["page-1"]).toBe(bridge);
    expect(
      resolveTargetEditorBridge(store(), { targetNodeId: "page-1" }),
    ).toBe(bridge);
  });

  it("only unregisters the bridge instance that is still registered", () => {
    const first = makeBridge("page-1");
    const second = makeBridge("page-1");
    store().registerEditorBridge("page-1", first);
    store().registerEditorBridge("page-1", second);

    // A late cleanup from the replaced engine must not remove its successor.
    store().unregisterEditorBridge("page-1", first);
    expect(store().editorBridges["page-1"]).toBe(second);

    store().unregisterEditorBridge("page-1", second);
    expect(store().editorBridges["page-1"]).toBeUndefined();
  });

  it("drops a page's bridge when the page is deleted", () => {
    const pageId = store().addEditorPage({ label: "Bridge page" });
    const bridge = makeBridge(pageId);
    store().registerEditorBridge(pageId, bridge);
    expect(store().editorBridges[pageId]).toBe(bridge);

    store().deleteEditorPage(pageId);
    expect(store().editorBridges[pageId]).toBeUndefined();
  });
});
