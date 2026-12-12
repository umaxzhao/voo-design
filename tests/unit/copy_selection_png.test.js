import { describe, expect, it, vi } from "vitest";
import { copySelectionAsPng } from "../../src/canvas/editor/copy_selection_png.js";

function engineWith(overrides = {}) {
  return {
    getSelectedIds: () => ["a", "b"],
    exportSelectionPng: vi.fn(() => ({ dataUrl: "data:image/png;base64,AAAA" })),
    ...overrides,
  };
}

describe("copySelectionAsPng", () => {
  it("copies the selected layers' PNG to the clipboard", async () => {
    const engine = engineWith();
    const copyImage = vi.fn(async () => {});

    await expect(copySelectionAsPng(engine, copyImage)).resolves.toBe(true);

    expect(engine.exportSelectionPng).toHaveBeenCalledWith(["a", "b"]);
    expect(copyImage).toHaveBeenCalledWith("data:image/png;base64,AAAA");
  });

  it("falls back to the single selected node when ids are not exposed", async () => {
    const engine = engineWith({
      getSelectedIds: undefined,
      getSelected: () => ({ id: "solo" }),
    });
    const copyImage = vi.fn(async () => {});

    await copySelectionAsPng(engine, copyImage);

    expect(engine.exportSelectionPng).toHaveBeenCalledWith(["solo"]);
  });

  it("does nothing without a selection", async () => {
    const engine = engineWith({ getSelectedIds: () => [] });
    const copyImage = vi.fn(async () => {});

    await expect(copySelectionAsPng(engine, copyImage)).resolves.toBe(false);

    expect(engine.exportSelectionPng).not.toHaveBeenCalled();
    expect(copyImage).not.toHaveBeenCalled();
  });

  it("does nothing when the selection has no renderable bounds", async () => {
    const engine = engineWith({ exportSelectionPng: () => null });
    const copyImage = vi.fn(async () => {});

    await expect(copySelectionAsPng(engine, copyImage)).resolves.toBe(false);

    expect(copyImage).not.toHaveBeenCalled();
  });

  it("surfaces clipboard failures so the caller can tell the user", async () => {
    const engine = engineWith();
    const copyImage = vi.fn(async () => {
      throw new Error("clipboardUnavailable");
    });

    await expect(copySelectionAsPng(engine, copyImage)).rejects.toThrow(
      "clipboardUnavailable",
    );
  });
});
