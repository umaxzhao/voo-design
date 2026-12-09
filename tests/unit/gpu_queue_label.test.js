import { describe, expect, it } from "vitest";
import { gpuQueueLabel } from "../../src/canvas/components/agent-panel/use_gpu_queue.js";

const dict = {
  "agent.queue.running": "Generating",
  "agent.queue.waiting": "Waiting",
  "agent.queue.queued": "queued",
  "agent.queue.unknown": "Queue unavailable",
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
});
