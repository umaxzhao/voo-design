import { describe, expect, it } from "vitest";
import { createGpuLeaseScheduler } from "../../electron/gpu_lease.js";

describe("GPU lease scheduler", () => {
  it("serializes FIFO and grants the next on release", async () => {
    const logs = [];
    const scheduler = createGpuLeaseScheduler({ log: (entry) => logs.push(entry) });
    const release1 = await scheduler.acquire("chat");
    const order = [];
    const second = scheduler.acquire("image").then((release) => {
      order.push("image");
      return release;
    });
    const third = scheduler.acquire("video").then((release) => {
      order.push("video");
      return release;
    });
    expect(scheduler.snapshot().queued.map((item) => item.kind)).toEqual(["image", "video"]);
    release1();
    const release2 = await second;
    expect(order).toEqual(["image"]);
    release2();
    const release3 = await third;
    expect(order).toEqual(["image", "video"]);
    release3();
    expect(scheduler.snapshot()).toEqual({ running: null, queued: [] });
    expect(logs.some((entry) => entry.event === "gpu_queued")).toBe(true);
  });

  it("cancels a queued waiter without touching the running owner", async () => {
    const scheduler = createGpuLeaseScheduler();
    const ownerRelease = await scheduler.acquire("chat");
    const controller = new AbortController();
    const queued = scheduler.acquire("image", controller.signal);
    controller.abort();
    await expect(queued).rejects.toMatchObject({ code: "gpuLeaseCancelled" });
    expect(scheduler.snapshot().running.kind).toBe("chat");
    expect(scheduler.snapshot().queued).toEqual([]);
    ownerRelease();
    expect(scheduler.snapshot().running).toBe(null);
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const scheduler = createGpuLeaseScheduler();
    const controller = new AbortController();
    controller.abort();
    await expect(scheduler.acquire("chat", controller.signal)).rejects.toMatchObject({
      code: "gpuLeaseCancelled",
    });
    expect(scheduler.snapshot().running).toBe(null);
  });
});
