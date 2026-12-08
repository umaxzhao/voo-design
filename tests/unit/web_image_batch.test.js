import { describe, expect, it, vi } from "vitest";
import { insertWebImageBatch, runWebImageBatch } from "../../src/canvas/agent/web_image_batch.js";

describe("web image batches", () => {
  it("stops after a failed turn and preserves the completed result and remaining prompts", async () => {
    const generate = vi.fn()
      .mockResolvedValueOnce({ images: [{ dataUrl: "first-image" }] })
      .mockResolvedValueOnce({ ok: false, code: "loginRequired" });
    const onTurn = vi.fn();
    const result = await runWebImageBatch(["first", "second", "third"], generate, { onTurn, canCommit: () => true });
    expect(generate.mock.calls).toEqual([["first"], ["second"]]);
    expect(onTurn.mock.calls).toEqual([[1, 3], [2, 3]]);
    expect(result.images).toEqual(["first-image"]);
    expect(result.error.code).toBe("loginRequired");
    expect(result.remainingPrompts).toEqual(["second", "third"]);
  });

  it("does not start a second generation after switching documents", async () => {
    const generate = vi.fn(async () => ({ images: [{ dataUrl: "first-image" }] }));
    const canCommit = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(runWebImageBatch(["first", "second"], generate, { canCommit, onTurn() {} }))
      .rejects.toMatchObject({ code: "editorChanged" });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("inserts the completed images side by side in one history transaction", async () => {
    const editor = {
      prepareImageInsertion: vi.fn(async () => ({ bitmap: { width: 500, height: 400 } })),
      getDocument: () => ({ width: 250, height: 200, nodes: [{ x: 40, width: 90 }] }),
      insertPreparedImages: vi.fn(),
    };
    await insertWebImageBatch(editor, ["a", "b"], () => true);
    expect(editor.insertPreparedImages).toHaveBeenCalledTimes(1);
    expect(editor.insertPreparedImages.mock.calls[0][0].map(({ point }) => point)).toEqual([
      { x: 254, y: 104 }, { x: 478, y: 104 },
    ]);
  });
});
