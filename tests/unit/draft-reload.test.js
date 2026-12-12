import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rememberDraft, reloadEntry, restoreReloadEntry, unusedDraftLabel } from "../../src/canvas/store/draft-reload.js";
import { loadDraftBytes } from "../../src/canvas/store/draft_store.js";

vi.mock("../../src/canvas/store/draft_store.js", () => ({ loadDraftBytes: vi.fn(), deleteDraft: vi.fn() }));
const state = { activeDocumentId: "doc", fileName: "Untitled.voo" };
let entries;
beforeEach(() => {
  const data = new Map();
  entries = [{ id: "first", name: state.fileName }, { id: "second", name: "Untitled (2).voo" }];
  vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify(entries) } });
  vi.stubGlobal("sessionStorage", { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) });
  vi.stubGlobal("performance", { getEntriesByType: () => [{ type: "reload" }] });
  rememberDraft(state);
});
afterEach(() => vi.unstubAllGlobals());

it("restores the same ID after a rename and skips a trashed draft", () => {
  expect(unusedDraftLabel()).toBe("Untitled (3)");
  entries[0].name = "Radio.voo";
  expect(reloadEntry()?.name).toBe("Radio.voo");
  entries[0].trashed = true;
  expect(reloadEntry()).toBeFalsy();
});
it("keeps a fresh navigation independent of the previous draft", () => {
  vi.stubGlobal("performance", { getEntriesByType: () => [{ type: "navigate" }] });
  expect(reloadEntry()).toBeFalsy();
});
it.each([{ welcomeOpen: true }, { activeDocumentId: null }, { filePath: "radio.voo" }, { fileHandle: {} }])(
  "clears the reload pointer for %o", change => {
    rememberDraft({ ...state, ...change });
    expect(reloadEntry()).toBeFalsy();
  });
it("abandons pending recovery if another document opened", async () => {
  loadDraftBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]) });
  expect(await restoreReloadEntry(reloadEntry(), () => null)).toBe(false);
  expect(loadDraftBytes).toHaveBeenCalledWith("first");
});
