import { describe, expect, it } from "vitest";
import { isEditorReady } from "../e2e/editor-readiness.mjs";

describe("stable editor readiness", () => {
  it("is not ready without an editor or an active document", () => {
    expect(isEditorReady({ editorToken: null, activeDocumentId: "d", previousToken: null }).ready).toBe(false);
    expect(isEditorReady({ editorToken: "e1", activeDocumentId: null, previousToken: null }).ready).toBe(false);
  });

  it("needs the same editor on two consecutive checks", () => {
    const first = isEditorReady({ editorToken: "e1", activeDocumentId: "d", previousToken: null });
    expect(first).toEqual({ ready: false, nextPrevious: "e1" });
    const second = isEditorReady({ editorToken: "e1", activeDocumentId: "d", previousToken: first.nextPrevious });
    expect(second.ready).toBe(true);
  });

  it("resets when the editor is replaced or disappears", () => {
    const replaced = isEditorReady({ editorToken: "e2", activeDocumentId: "d", previousToken: "e1" });
    expect(replaced).toEqual({ ready: false, nextPrevious: "e2" });
    const gone = isEditorReady({ editorToken: null, activeDocumentId: "d", previousToken: "e2" });
    expect(gone).toEqual({ ready: false, nextPrevious: null });
  });
});
