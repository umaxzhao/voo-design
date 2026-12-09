import { describe, expect, it } from "vitest";
import { restoreDraft } from "../../src/canvas/components/agent-panel/draft_recovery.js";

describe("draft recovery after a failed turn", () => {
  it("restores the sent prompt when the composer is empty", () => {
    expect(restoreDraft("", "make a red card")).toBe("make a red card");
    expect(restoreDraft(undefined, "make a red card")).toBe("make a red card");
  });

  it("never overwrites anything typed after sending", () => {
    expect(restoreDraft("a newer prompt", "make a red card")).toBe("a newer prompt");
    expect(restoreDraft("  ", "make a red card")).toBe("make a red card");
  });
});
