/**
 * Disk-change detection while a document is open.
 *
 * The watcher is tested with injected readers so the poll logic (stamp
 * pre-check, hash fallback, own-save race, no repeated prompt) is deterministic;
 * the reload action is tested with an injected opener and prompt.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDiskChangeWatcher,
  reloadDocumentFromDisk,
} from "../../src/canvas/store/project_io.js";

const baseState = () => ({
  filePath: "/shared/open.voo",
  fileHandle: null,
  fileName: "open.voo",
  fileStamp: "1000:100",
  fileFingerprint: "sha256:old:100",
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("disk change watcher", () => {
  it("reports an external modification with its new fingerprint", async () => {
    const onChange = vi.fn();
    const watcher = createDiskChangeWatcher({
      getState: baseState,
      onExternalChange: onChange,
      readStamp: async () => "2000:120",
      readFingerprint: async () => "sha256:new:120",
    });

    await watcher.check();

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0][0]).toMatchObject({
      filePath: "/shared/open.voo",
      fingerprint: "sha256:new:120",
      stamp: "2000:120",
    });
  });

  it("skips the hash when mtime+size is unchanged", async () => {
    const readFingerprint = vi.fn();
    const onChange = vi.fn();
    const watcher = createDiskChangeWatcher({
      getState: baseState,
      onExternalChange: onChange,
      readStamp: async () => "1000:100",
      readFingerprint,
    });

    expect(await watcher.check()).toBeNull();
    expect(readFingerprint).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not report a false positive when its own save lands during the read", async () => {
    const state = baseState();
    const onChange = vi.fn();
    const watcher = createDiskChangeWatcher({
      getState: () => state,
      onExternalChange: onChange,
      readStamp: async () => "2000:120",
      readFingerprint: async () => {
        // The save completes while the watcher is hashing the old bytes.
        state.fileStamp = "2000:120";
        state.fileFingerprint = "sha256:new:120";
        return "sha256:new:120";
      },
    });

    expect(await watcher.check()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("uses the directory watch instead of the poll and reports promptly", async () => {
    let fire;
    let resolvePrompt;
    const prompted = new Promise((resolve) => {
      resolvePrompt = resolve;
    });
    const unwatch = vi.fn();
    const watch = vi.fn(({ onChange }) => {
      fire = onChange;
      return unwatch;
    });
    const schedule = vi.fn();
    const watcher = createDiskChangeWatcher({
      getState: baseState,
      onExternalChange: () => resolvePrompt(),
      watch,
      setInterval: schedule,
      readStamp: async () => "2000:120",
      readFingerprint: async () => "sha256:new:120",
    });

    watcher.start();
    expect(watch).toHaveBeenCalledOnce();
    expect(schedule).not.toHaveBeenCalled();

    const started = performance.now();
    fire();
    await prompted;
    const elapsedMs = performance.now() - started;
    console.log(
      `disk-watch latency: event -> detected ${elapsedMs.toFixed(2)}ms (poll fallback 3000ms)`,
    );
    expect(elapsedMs).toBeLessThan(500);

    watcher.stop();
    expect(unwatch).toHaveBeenCalledOnce();
  });

  it("releases the file watch on close and when switching documents", () => {
    let active = 0;
    const watch = vi.fn(() => {
      active++;
      return () => {
        active--;
      };
    });

    // Ten open/close cycles must not accumulate watchers.
    for (let cycle = 0; cycle < 10; cycle++) {
      const watcher = createDiskChangeWatcher({ getState: baseState, watch });
      watcher.start();
      expect(active).toBe(1);
      watcher.stop();
      expect(active).toBe(0);
    }
    expect(watch).toHaveBeenCalledTimes(10);

    // Opening another document stops the previous watcher before starting one.
    const first = createDiskChangeWatcher({ getState: baseState, watch });
    first.start();
    expect(active).toBe(1);
    first.stop();
    const second = createDiskChangeWatcher({ getState: baseState, watch });
    second.start();
    expect(active).toBe(1);
    second.stop();
    expect(active).toBe(0);

    // Stopping twice must not release the same watch twice.
    const last = createDiskChangeWatcher({ getState: baseState, watch });
    last.start();
    last.stop();
    last.stop();
    expect(active).toBe(0);
    expect(watch).toHaveBeenCalledTimes(13);
  });

  it("clears the poll fallback on close for ten cycles", () => {
    const cancel = vi.fn();
    let nextTimer = 0;
    const schedule = vi.fn(() => ++nextTimer);
    for (let cycle = 1; cycle <= 10; cycle++) {
      const watcher = createDiskChangeWatcher({
        getState: baseState,
        watch: () => null,
        setInterval: schedule,
        clearInterval: cancel,
      });
      watcher.start();
      expect(schedule).toHaveBeenCalledTimes(cycle);
      watcher.stop();
      expect(cancel).toHaveBeenCalledTimes(cycle);
      // A second stop does not cancel an already-cleared timer.
      watcher.stop();
      expect(cancel).toHaveBeenCalledTimes(cycle);
    }
  });

  it("falls back to the 3s poll when no watch is available or it throws", async () => {
    for (const watch of [() => null, () => { throw new Error("no watch"); }]) {
      const schedule = vi.fn(() => 42);
      const cancel = vi.fn();
      const watcher = createDiskChangeWatcher({
        getState: baseState,
        watch,
        setInterval: schedule,
        clearInterval: cancel,
      });
      watcher.start();
      expect(schedule).toHaveBeenCalledWith(expect.any(Function), 3000);
      watcher.stop();
      expect(cancel).toHaveBeenCalledWith(42);
    }
  });

  it("wires the default watch through the electronAPI bridge", () => {
    const unwatch = vi.fn();
    vi.stubGlobal("window", {
      electronAPI: { watchFile: vi.fn(() => unwatch) },
    });
    const watcher = createDiskChangeWatcher({ getState: baseState });

    watcher.start();
    expect(window.electronAPI.watchFile).toHaveBeenCalledWith(
      "/shared/open.voo",
      expect.any(Function),
    );
    watcher.stop();
    expect(unwatch).toHaveBeenCalledOnce();
  });

  it("prompts once per external fingerprint until the file changes again", async () => {
    const onChange = vi.fn();
    const watcher = createDiskChangeWatcher({
      getState: baseState,
      onExternalChange: onChange,
      readStamp: async () => "2000:120",
      readFingerprint: async () => "sha256:new:120",
    });

    await watcher.check();
    await watcher.check();
    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe("reload from disk", () => {
  it("reloads the file and closes the previous tab, losing local edits", async () => {
    vi.stubGlobal("window", {
      electronAPI: { readFileBytes: vi.fn(async () => new Uint8Array([1, 2, 3])) },
    });
    const store = {
      activeDocumentId: "doc-1",
      filePath: "/shared/open.voo",
      fileHandle: null,
      fileName: "open.voo",
      closeDocument: vi.fn(() => true),
    };
    const open = vi.fn(async ({ pickedSource }) => {
      expect([...pickedSource.bytes]).toEqual([1, 2, 3]);
      expect(pickedSource.path).toBe("/shared/open.voo");
      return { success: true };
    });
    const prompt = vi.fn(async () => "reload");

    const result = await reloadDocumentFromDisk({ store, open, prompt });

    expect(result.reloaded).toBe(true);
    expect(open).toHaveBeenCalledOnce();
    expect(store.closeDocument).toHaveBeenCalledWith("doc-1", expect.any(Function));
    expect(store.closeDocument.mock.calls[0][1]()).toBe(true);
  });

  it("keeps the document when the user declines the reload", async () => {
    const store = {
      activeDocumentId: "doc-1",
      filePath: "/shared/open.voo",
      fileHandle: null,
      fileName: "open.voo",
      closeDocument: vi.fn(),
    };
    const open = vi.fn();
    const result = await reloadDocumentFromDisk({
      store,
      open,
      prompt: async () => "keep",
    });

    expect(result).toMatchObject({ reloaded: false, choice: "keep" });
    expect(open).not.toHaveBeenCalled();
    expect(store.closeDocument).not.toHaveBeenCalled();
  });

  it("reads through a File System Access handle when there is no path", async () => {
    const handle = {
      getFile: async () => ({
        arrayBuffer: async () => new Uint8Array([9, 8]).buffer,
      }),
    };
    const store = {
      activeDocumentId: "doc-2",
      filePath: null,
      fileHandle: handle,
      fileName: "handle.voo",
      closeDocument: vi.fn(),
    };
    const open = vi.fn(async ({ pickedSource }) => {
      expect([...pickedSource.bytes]).toEqual([9, 8]);
      expect(pickedSource.handle).toBe(handle);
      return { success: true };
    });

    const result = await reloadDocumentFromDisk({
      store,
      open,
      prompt: async () => "reload",
    });

    expect(result.reloaded).toBe(true);
    expect(open).toHaveBeenCalledOnce();
  });
});
