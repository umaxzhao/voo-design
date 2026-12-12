import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";

// Dogfooding repro: docs/qa/dogfood-flows.md, flow 18.
// Switching back to a page restores its camera into the store, but the
// shared-canvas fit effect then overwrites it because nothing tells the
// canvas that this change was a restore. focusEditorPage must raise the
// pendingEditorCameraRestore flag whenever it restores a saved camera.

const initial = useDesignStore.getInitialState();
const store = () => useDesignStore.getState();

beforeEach(() => useDesignStore.setState(initial, true));

describe("page camera restore", () => {
  it("keeps a restored page camera instead of letting the fit pass overwrite it", () => {
    const first = store().addEditorPage({ label: "First" });
    const second = store().addEditorPage({ label: "Second" });
    useDesignStore.setState({
      editorPageCameras: { [first]: { zoom: 0.9114583333333335, panX: 234.875, panY: 215.29166666666657 } },
      pendingEditorCameraRestore: false,
    });
    store().focusEditorPage(first, { rememberCamera: true, exclusive: true });
    expect(store().editorCamera).toEqual({ zoom: 0.9114583333333335, panX: 234.875, panY: 215.29166666666657 });
    expect(store().pendingEditorCameraRestore).toBe(true);
    expect(store().editingNodeId).toBe(first);
    expect(second).not.toBe(first);
  });

  it("still lets the canvas fit a page that has no saved camera", () => {
    const first = store().addEditorPage({ label: "First" });
    const second = store().addEditorPage({ label: "Second" });
    useDesignStore.setState({
      editorPageCameras: { [first]: { zoom: 0.9114583333333335, panX: 234.875, panY: 215.29166666666657 } },
      pendingEditorCameraRestore: false,
    });
    store().focusEditorPage(second, { rememberCamera: true, exclusive: true });
    expect(store().pendingEditorCameraRestore).toBe(false);
  });
});
