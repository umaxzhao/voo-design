import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";

describe("switching pages with unsaved changes", () => {
  const initial = useDesignStore.getInitialState();
  beforeEach(() => useDesignStore.setState(initial, true));

  it("keeps each page's unsaved document when switching back", () => {
    useDesignStore.getState().newVooProject({ label: "A" });
    const a = useDesignStore.getState().activeDocumentId;
    useDesignStore.setState({ nodes: [{ id: "a1" }], isDirty: true, fileName: "A.voo" });

    useDesignStore.getState().newVooProject({ label: "B" });
    const b = useDesignStore.getState().activeDocumentId;
    expect(b).not.toBe(a);
    expect(useDesignStore.getState().isDirty).toBe(false);

    useDesignStore.getState().switchDocument(a);
    expect(useDesignStore.getState().activeDocumentId).toBe(a);
    expect(useDesignStore.getState().nodes).toEqual([{ id: "a1" }]);
    expect(useDesignStore.getState().isDirty).toBe(true);
    expect(useDesignStore.getState().fileName).toBe("A.voo");

    useDesignStore.getState().switchDocument(b);
    expect(useDesignStore.getState().activeDocumentId).toBe(b);
    expect(useDesignStore.getState().isDirty).toBe(false);
  });

  it("still guards closing a dirty page", () => {
    useDesignStore.getState().newVooProject({ label: "A" });
    const a = useDesignStore.getState().activeDocumentId;
    useDesignStore.setState({ isDirty: true });
    const confirm = () => false;
    expect(useDesignStore.getState().closeDocument(a, confirm)).toBe(false);
    expect(useDesignStore.getState().activeDocumentId).toBe(a);
    expect(useDesignStore.getState().closeDocument(a, () => true)).toBe(true);
    expect(useDesignStore.getState().activeDocumentId).toBe(null);
  });
});
