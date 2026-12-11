import { describe, expect, it } from "vitest";
import { documentLabel, pageTitle } from "../../src/canvas/components/canvas_tab_label.js";

describe("canvas tab label", () => {
  it("prefers the live file name for the active document", () => {
    expect(documentLabel({ fileName: "old.voo" }, true, "new.voo")).toBe("new");
    expect(documentLabel({ fileName: "stored.voo" }, false, "live.voo")).toBe("stored");
    expect(documentLabel({}, false, "")).toBe("Untitled");
  });

  it("puts the open document in the page title", () => {
    expect(pageTitle("Design1")).toBe("Design1 · VOO Create");
    expect(pageTitle("")).toBe("VOO Create");
    expect(pageTitle(undefined)).toBe("VOO Create");
  });
});
