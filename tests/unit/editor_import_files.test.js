import { describe, expect, it, vi } from "vitest";
import { importPickedEditorFile } from "../../src/canvas/components/editor_import_files.js";

const engine = (overrides = {}) => ({
  insertImage: vi.fn(async () => ({ id: "image" })),
  insertSvg: vi.fn(async () => ({ id: "svg" })),
  ...overrides,
});

describe("importPickedEditorFile", () => {
  it("rejects a file that is neither image, video, PSD nor model", async () => {
    await expect(
      importPickedEditorFile(engine(), new File(["text"], "notes.txt", { type: "text/plain" }), {}),
    ).rejects.toThrow("editor.media.unsupportedFile");
  });

  it("routes a video to importMedia", async () => {
    const importMedia = vi.fn(async () => ({ id: "video" }));
    const result = await importPickedEditorFile(
      engine(), new File(["v"], "clip.mp4", { type: "video/mp4" }), { importMedia },
    );
    expect(result).toEqual({ id: "video" });
    expect(importMedia).toHaveBeenCalledOnce();
  });

  it("falls back to the image decoder for a malformed SVG", async () => {
    const e = engine({ insertSvg: vi.fn(async () => { throw new Error("bad svg"); }) });
    await importPickedEditorFile(
      e, new File(["<svg"], "bad.svg", { type: "image/svg+xml" }), {},
    );
    expect(e.insertImage).toHaveBeenCalledOnce();
  });
});
