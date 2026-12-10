import { describe, expect, it, vi } from "vitest";
import { confirmImageGeneration } from "../../src/canvas/agent/image_confirm.js";

function deferredConfirm() {
  let settle;
  const confirm = vi.fn(() => new Promise((resolve) => { settle = resolve; }));
  return { confirm, settle: (value) => settle(value) };
}

describe("confirmImageGeneration", () => {
  it("rejects with the cancelled code when the confirmation is declined", async () => {
    const { confirm, settle } = deferredConfirm();
    const pending = confirmImageGeneration({ prompt: "a mint lamp", confirm, cancelledCode: "cancelled" });
    settle(false);
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ body: 'Generate image: "a mint lamp"?' }));
  });

  it("resolves only after the confirmation is accepted", async () => {
    const { confirm, settle } = deferredConfirm();
    const pending = confirmImageGeneration({ prompt: "a mint lamp", confirm });
    settle(true);
    await expect(pending).resolves.toBe(true);
  });
});
