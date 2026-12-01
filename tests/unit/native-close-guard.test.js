import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const { createCloseGuard } = createRequire(import.meta.url)("../../electron/close-guard.cjs");

function fixture(dirty = true, response = 0, locale = "en") {
  const handlers = new Map();
  const window = { isDestroyed: () => false, close: vi.fn(),
    on: (event, handler) => handlers.set(event, handler),
    webContents: { on: (event, handler) => handlers.set(event, handler), executeJavaScript: vi.fn(async () => dirty) } };
  const dialog = { showMessageBox: vi.fn(async () => ({ response })) };
  const guard = createCloseGuard({ app: { getLocale: () => locale }, dialog, getWindow: () => window });
  guard.attach(window);
  return { guard, handlers, window, dialog };
}

describe("native dirty-close confirmation", () => {
  it("keeps editing by default and permits a later explicit discard", async () => {
    const f = fixture();
    expect(await f.guard.confirm()).toBe(false);
    expect(f.dialog.showMessageBox.mock.calls[0][1]).toMatchObject({ defaultId: 0, cancelId: 0 });
    const unload = { preventDefault: vi.fn() }; f.handlers.get("will-prevent-unload")(unload);
    expect(unload.preventDefault).not.toHaveBeenCalled();
    f.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await f.guard.confirm()).toBe(true);
    f.handlers.get("will-prevent-unload")(unload); expect(unload.preventDefault).toHaveBeenCalledOnce();
  });
  it("shares one pending choice between concurrent window-close and quit requests", async () => {
    const f = fixture(); let resolve;
    f.dialog.showMessageBox.mockImplementation(() => new Promise(r => { resolve = r; }));
    const first = f.guard.confirm(); expect(f.guard.confirm()).toBe(first);
    await vi.waitFor(() => expect(f.dialog.showMessageBox).toHaveBeenCalledOnce());
    resolve({ response: 1 }); expect(await first).toBe(true);
    expect(f.dialog.showMessageBox).toHaveBeenCalledOnce();
  });
  it("closes clean windows without prompting, and localizes dirty prompts", async () => {
    const clean = fixture(false);
    expect(await clean.guard.confirm()).toBe(true); expect(clean.dialog.showMessageBox).not.toHaveBeenCalled();
    const zh = fixture(true, 1, "zh-CN"); expect(await zh.guard.confirm()).toBe(true);
    expect(zh.dialog.showMessageBox.mock.calls[0][1].buttons).toEqual(["继续编辑", "放弃并关闭"]);
  });
  it("requires an explicit discard to close a crashed renderer", async () => {
    const f = fixture();
    f.window.webContents.isCrashed = () => true;
    expect(await f.guard.confirm()).toBe(false);
    f.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await f.guard.confirm()).toBe(true);
    expect(f.window.webContents.executeJavaScript).not.toHaveBeenCalled();
  });

  it("still prompts when the renderer exits during the unsaved-work query", async () => {
    const f = fixture();
    const contents = Object.assign(new EventEmitter(), {
      executeJavaScript: vi.fn(() => new Promise(() => {})),
    });
    f.window.webContents = contents;
    const closing = f.guard.confirm();
    contents.emit("render-process-gone");
    expect(await closing).toBe(false);
    expect(contents.listenerCount("render-process-gone")).toBe(0);
    expect(f.dialog.showMessageBox).toHaveBeenCalledOnce();
  });
  it("keeps a failed renderer query visible to the caller instead of assuming work is saved", async () => {
    const f = fixture(); f.window.webContents.executeJavaScript.mockRejectedValueOnce(new Error("renderer gone"));
    await expect(f.guard.confirm()).rejects.toThrow("renderer gone");
    expect(f.dialog.showMessageBox).not.toHaveBeenCalled();
  });
});
