import { describe, expect, it } from "vitest";
import { gpuQueueLabel } from "../../src/canvas/components/agent-panel/use_gpu_queue.js";

const dict = {
  "agent.queue.running": "Generating",
  "agent.queue.waiting": "Waiting",
  "agent.queue.queued": "queued",
  "agent.queue.unknown": "Queue unavailable",
  "agent.queue.vramLow": "low VRAM",
  "agent.queue.vramCritical": "VRAM full",
};
const t = (key) => dict[key] ?? key;

describe("gpuQueueLabel", () => {
  it("shows unknown while the engine is unreachable", () => {
    expect(gpuQueueLabel({ known: false }, t)).toBe("Queue unavailable");
  });

  it("shows the running task and the queued count", () => {
    expect(gpuQueueLabel({ known: true, running: { kind: "chat" }, queued: [] }, t)).toBe("Generating");
    expect(gpuQueueLabel({ known: true, running: { kind: "chat" }, queued: [{}, {}] }, t)).toBe(
      "Generating (queued 2)",
    );
  });

  it("shows waiting when nothing is running yet", () => {
    expect(gpuQueueLabel({ known: true, running: null, queued: [{}] }, t)).toBe("Waiting (queued 1)");
  });

  it("appends the VRAM pressure hint", () => {
    const memory = { available: true, pressure: "critical", freeMiB: 800, totalMiB: 24576 };
    expect(gpuQueueLabel({ known: true, running: { kind: "chat" }, queued: [], memory }, t)).toBe(
      "Generating · VRAM full",
    );
    expect(gpuQueueLabel({ known: true, running: null, queued: [{}], memory: { ...memory, pressure: "low" } }, t)).toBe(
      "Waiting (queued 1) · low VRAM",
    );
  });

  it("stays quiet when memory is healthy or unavailable", () => {
    const base = { known: true, running: { kind: "chat" }, queued: [] };
    expect(gpuQueueLabel({ ...base, memory: { available: true, pressure: "ok" } }, t)).toBe("Generating");
    expect(gpuQueueLabel({ ...base, memory: { available: false, pressure: "unknown" } }, t)).toBe("Generating");
    expect(gpuQueueLabel({ ...base, memory: null }, t)).toBe("Generating");
  });
});
