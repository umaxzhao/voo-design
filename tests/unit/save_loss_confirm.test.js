import { describe, expect, it, vi } from "vitest";
import { confirmSaveLosses } from "../../src/canvas/store/save_loss_confirm.js";

const losses = [{ key: "save.loss.effects", params: {} }, { key: "save.loss.masks" }];
const translate = (key) => `T:${key}`;

describe("confirmSaveLosses", () => {
  it("returns false when the user declines and passes the full loss list", async () => {
    const confirm = vi.fn(async () => false);
    await expect(confirmSaveLosses(losses, { confirm, translate })).resolves.toBe(false);
    const options = confirm.mock.calls[0][0];
    expect(options.testId).toBe("confirm-save-loss");
    expect(options.body).toContain("T:save.loss.intro");
    expect(options.body).toContain("• T:save.loss.effects");
    expect(options.body).toContain("• T:save.loss.masks");
  });

  it("returns true only when the user accepts", async () => {
    await expect(confirmSaveLosses(losses, { confirm: async () => true, translate })).resolves.toBe(true);
  });
});
