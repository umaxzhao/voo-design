/**
 * Draft-store growth: many autosaves must stay bounded.
 *
 * 200 saves across two projects and many pages exercise the pruning of the
 * crash-draft store: old pages are removed, a page keeps exactly one slot,
 * the just-saved draft survives, and startup recovery still picks the newest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LS_PREFIX = "voo.crashDraft.";

class MemoryStorage {
  #entries = new Map();
  get length() {
    return this.#entries.size;
  }
  key(index) {
    return [...this.#entries.keys()][index] ?? null;
  }
  getItem(key) {
    const value = this.#entries.get(String(key));
    return value === undefined ? null : value;
  }
  setItem(key, value) {
    this.#entries.set(String(key), String(value));
  }
  removeItem(key) {
    this.#entries.delete(String(key));
  }
  crashKeys() {
    return [...this.#entries.keys()].filter((key) => key.startsWith(LS_PREFIX));
  }
  crashBytes() {
    return this.crashKeys().reduce(
      (total, key) => total + key.length + this.getItem(key).length,
      0,
    );
  }
}

let storage;

beforeEach(() => {
  storage = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  vi.resetModules();
});

afterEach(() => {
  delete globalThis.localStorage;
  vi.resetModules();
});

const PROJECTS = 2;
const PAGES_PER_PROJECT = 20;
const ROUNDS = 5;

const pageId = (project, page) => `project-${project}/page-${page}`;
const draftDoc = (id, round) => ({
  version: 2,
  width: 300,
  height: 200,
  nodes: [{ id: `${id}-node`, kind: "text", text: `edit ${round}` }],
});

describe("draft store growth", () => {
  it("prunes 200 autosaves to a bounded store and still recovers the newest", async () => {
    const {
      MAX_CRASH_DRAFTS,
      clearCrashDraft,
      listCrashDrafts,
      loadCrashDraft,
      loadLatestCrashDraft,
      saveCrashDraft,
    } = await import("../../src/shared/crash_recovery.js");

    const pages = [];
    for (let project = 1; project <= PROJECTS; project++) {
      for (let page = 1; page <= PAGES_PER_PROJECT; page++) {
        pages.push(pageId(project, page));
      }
    }

    const table = [];
    let writes = 0;
    let savedAt = 1000;
    for (let round = 1; round <= ROUNDS; round++) {
      for (const id of pages) {
        await saveCrashDraft(id, draftDoc(id, round), {
          savedAt: ++savedAt,
          label: `${id}.voo`,
        });
        writes++;
        // Bounded after every single write, not only at the end.
        expect(storage.crashKeys().length).toBeLessThanOrEqual(
          MAX_CRASH_DRAFTS,
        );
        if ([20, 50, 100, 150, 200].includes(writes)) {
          table.push({
            writes,
            entries: storage.crashKeys().length,
            bytes: storage.crashBytes(),
          });
        }
      }
    }
    console.log(
      `draft-store: ${table.map((row) => `writes=${row.writes} entries=${row.entries} bytes=${row.bytes}`).join(" | ")}`,
    );

    const latestId = pages[pages.length - 1];
    const oldestId = pages[0];
    const drafts = await listCrashDrafts();
    expect(table).toHaveLength(5);
    expect(drafts).toHaveLength(MAX_CRASH_DRAFTS);
    expect(storage.crashKeys()).toHaveLength(MAX_CRASH_DRAFTS);
    // One slot per page, no duplicate keys.
    expect(new Set(storage.crashKeys()).size).toBe(MAX_CRASH_DRAFTS);
    expect(
      storage.crashKeys().filter((key) => key === LS_PREFIX + latestId),
    ).toHaveLength(1);

    // Old pages were removed; the newest one is kept and recoverable.
    expect(storage.crashKeys()).not.toContain(LS_PREFIX + oldestId);
    expect(await loadCrashDraft(oldestId)).toBeNull();
    expect(storage.crashKeys()).toContain(LS_PREFIX + latestId);
    const latest = await loadLatestCrashDraft();
    expect(latest?.id).toBe(latestId);
    expect(latest.document.nodes[0].text).toBe(`edit ${ROUNDS}`);
    expect((await loadCrashDraft(latestId)).document.nodes[0].text).toBe(
      `edit ${ROUNDS}`,
    );

    // The store stops growing once it reaches the cap.
    expect(table[4].entries).toBe(table[2].entries);
    expect(table[4].bytes).toBeLessThanOrEqual(table[2].bytes * 1.2);

    for (const key of storage.crashKeys()) {
      await clearCrashDraft(key.slice(LS_PREFIX.length));
    }
  });

  it("prunes the in-memory fallback the same way", async () => {
    delete globalThis.localStorage;
    const {
      MAX_CRASH_DRAFTS,
      clearCrashDraft,
      listCrashDrafts,
      loadCrashDraft,
      loadLatestCrashDraft,
      saveCrashDraft,
    } = await import("../../src/shared/crash_recovery.js");

    const ids = [];
    for (let index = 0; index < 200; index++) {
      const id = `memory-page-${index}`;
      ids.push(id);
      await saveCrashDraft(id, draftDoc(id, index), { savedAt: 1000 + index });
    }

    expect(await listCrashDrafts()).toHaveLength(MAX_CRASH_DRAFTS);
    expect(await loadCrashDraft(ids[0])).toBeNull();
    expect((await loadLatestCrashDraft())?.id).toBe(ids[ids.length - 1]);
    for (const id of ids) await clearCrashDraft(id);
  });
});
