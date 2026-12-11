import { describe, expect, it, vi } from "vitest";
import { writeExportWithCleanup } from "../../src/canvas/media_export.js";

describe("writeExportWithCleanup", () => {
  it("cleans a partial file and does not retry a full disk", async () => {
    const write = vi.fn(async () => { throw Object.assign(new Error("no space"), { code: "ENOSPC" }); });
    const cleanup = vi.fn(async () => {});
    await expect(writeExportWithCleanup({ path: "/out/a.png", payload: "x", write, cleanup }))
      .rejects.toMatchObject({ code: "EXPORT_WRITE_FAILED" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledWith("/out/a.png");
  });

  it("retries a transient failure once after cleanup", async () => {
    const write = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { code: "EBUSY" }))
      .mockResolvedValueOnce();
    const cleanup = vi.fn(async () => {});
    await expect(writeExportWithCleanup({ path: "/out/b.png", payload: "x", write, cleanup }))
      .resolves.toEqual({ ok: true, attempts: 2 });
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not clean up a successful write", async () => {
    const write = vi.fn(async () => {});
    const cleanup = vi.fn(async () => {});
    await expect(writeExportWithCleanup({ path: "/out/c.png", payload: "x", write, cleanup }))
      .resolves.toEqual({ ok: true, attempts: 1 });
    expect(cleanup).not.toHaveBeenCalled();
  });
});
