/**
 * Single-slot GPU lease shared by every heavy local task (LLM chat, image,
 * video, 3D). FIFO: one owner at a time, the rest wait in order. Cancelling a
 * waiter never touches the running owner.
 */
export function createGpuLeaseScheduler({ log = () => {} } = {}) {
  let owner = null;
  const waiters = [];

  const snapshot = () => ({
    running: owner ? { kind: owner.kind, startedAt: owner.startedAt } : null,
    queued: waiters.map((waiter, index) => ({
      kind: waiter.kind,
      position: index + 1,
      enqueuedAt: waiter.enqueuedAt,
    })),
  });

  const makeRelease = () => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      grantNext();
    };
  };

  const grantNext = () => {
    const next = waiters.shift();
    if (!next) {
      owner = null;
      return;
    }
    next.cleanup?.();
    owner = { kind: next.kind, startedAt: Date.now() };
    log({ event: "gpu_started", kind: next.kind, waitedMs: Date.now() - next.enqueuedAt });
    next.resolve(makeRelease());
  };

  /**
   * Resolves with a release function once this caller owns the GPU slot.
   * Rejects with `gpuLeaseCancelled` if `signal` aborts while waiting.
   */
  const acquire = (kind, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(Object.assign(new Error("gpuLeaseCancelled"), { code: "gpuLeaseCancelled" }));
        return;
      }
      if (!owner && waiters.length === 0) {
        owner = { kind, startedAt: Date.now() };
        log({ event: "gpu_started", kind, waitedMs: 0 });
        resolve(makeRelease());
        return;
      }
      const waiter = { kind, enqueuedAt: Date.now(), resolve, reject, cleanup: null };
      const onAbort = () => {
        const index = waiters.indexOf(waiter);
        if (index < 0) return;
        waiters.splice(index, 1);
        log({ event: "gpu_lease_cancelled", kind, position: index + 1 });
        reject(Object.assign(new Error("gpuLeaseCancelled"), { code: "gpuLeaseCancelled" }));
      };
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      waiter.cleanup = () => signal?.removeEventListener("abort", onAbort);
      waiters.push(waiter);
      log({ event: "gpu_queued", kind, position: waiters.length });
    });

  return { acquire, snapshot };
}
