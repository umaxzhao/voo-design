import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";

describe("deleting the current page", () => {
  const initial = useDesignStore.getInitialState();
  beforeEach(() => useDesignStore.setState(initial, true));

  it("falls back to the next page and restores its selection", () => {
    useDesignStore.getState().newVooProject({ label: "A" });
    const a = useDesignStore.getState().activeDocumentId;
    useDesignStore.getState().newVooProject({ label: "B" });
    const b = useDesignStore.getState().activeDocumentId;
    useDesignStore.getState().newVooProject({ label: "C" });
    const c = useDesignStore.getState().activeDocumentId;

    // Park B's selection in openDocuments before activating A.
    useDesignStore.getState().switchDocument(b);
    useDesignStore.setState({ selectedIds: ["selection-b"] });
    useDesignStore.getState().switchDocument(a);
    expect(useDesignStore.getState().closeDocument(a, () => true)).toBe(true);
    expect(useDesignStore.getState().activeDocumentId).toBe(b);
    expect(useDesignStore.getState().selectedIds).toEqual(["selection-b"]);

    // The middle page falls to its next neighbour, the last page to the previous.
    useDesignStore.getState().switchDocument(b);
    useDesignStore.getState().closeDocument(b, () => true);
    expect(useDesignStore.getState().activeDocumentId).toBe(c);
    useDesignStore.getState().closeDocument(c, () => true);
    expect(useDesignStore.getState().activeDocumentId).toBe(null);
  });
});
