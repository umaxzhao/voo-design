import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/canvas/store/workspace_storage.js", () => ({
  workspaceStorage: { readFileBytes: vi.fn(async () => null) },
}));
vi.mock("../../src/canvas/store/draft_store.js", () => ({
  loadDraftBytes: vi.fn(async () => null),
  loadDraftByName: vi.fn(async () => null),
}));
vi.mock("../../src/canvas/store/recent_files.js", () => ({
  getRecentFiles: vi.fn(() => []),
}));
vi.mock("../../src/canvas/store/open-project.js", () => ({
  openVooProject: vi.fn(),
}));
vi.mock("../../src/store/design_store.js", () => ({
  useDesignStore: { getState: () => ({ setFileName: vi.fn() }) },
}));

import { openRecentItem, DRAFT_MISSING_KEY } from "../../src/canvas/components/welcome_dashboard/open_recent.js";

describe("opening a stale recent item", () => {
  it("reports a missing draft instead of opening a picker or an editor", async () => {
    const result = await openRecentItem({ id: "gone", name: "Gone.voo", path: null });
    expect(result).toEqual({ ok: false, key: DRAFT_MISSING_KEY, reason: "" });
  });
});
