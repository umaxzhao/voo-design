import { describe, expect, it, vi } from "vitest";
import { pruneMissingRecent } from "../../src/canvas/components/welcome_dashboard/recent_file_prune.js";
import { DRAFT_MISSING_KEY } from "../../src/canvas/components/welcome_dashboard/open_recent.js";

describe("pruning a recent item", () => {
  it("removes a missing item and reloads the welcome list", () => {
    const remove = vi.fn();
    const notify = vi.fn();
    expect(pruneMissingRecent({ id: "gone" }, { ok: false, key: DRAFT_MISSING_KEY }, { remove, notify })).toBe(true);
    expect(remove).toHaveBeenCalledWith("gone");
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("falls back to the path and leaves other errors alone", () => {
    const remove = vi.fn(); const notify = vi.fn();
    expect(pruneMissingRecent({ path: "C:/gone.voo" }, { ok: false, key: DRAFT_MISSING_KEY }, { remove, notify })).toBe(true);
    expect(remove).toHaveBeenCalledWith("C:/gone.voo");
    expect(pruneMissingRecent({ id: "x" }, { ok: false, key: "welcome.recent.openFailed" }, { remove, notify })).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
