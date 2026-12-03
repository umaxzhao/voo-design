/**
 * Minimal WASI preview1 host shim for running `rustorizer.wasm` in a Web Worker
 * or directly in Node/browser environments.
 */

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function executeRustorizerModule(module, imageBytes, config = {}) {
  let memory;
  let stderr = "";
  const view = () => new DataView(memory.buffer);
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      clock_time_get: (_clock, _precision, out) => {
        const nowNs = BigInt(Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) * 1e6));
        view().setBigUint64(out, nowNs, true);
        return 0;
      },
      random_get: (ptr, len) => {
        const target = new Uint8Array(memory.buffer, ptr, len);
        if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
          crypto.getRandomValues(target);
        }
        return 0;
      },
      environ_sizes_get: (count, size) => {
        view().setUint32(count, 0, true);
        view().setUint32(size, 0, true);
        return 0;
      },
      environ_get: () => 0,
      fd_write: (_fd, iovs, iovsLen, written) => {
        let total = 0;
        for (let i = 0; i < iovsLen; i += 1) {
          const ptr = view().getUint32(iovs + i * 8, true);
          const len = view().getUint32(iovs + i * 8 + 4, true);
          stderr += decoder.decode(new Uint8Array(memory.buffer, ptr, len));
          total += len;
        }
        view().setUint32(written, total, true);
        return 0;
      },
      sched_yield: () => 0,
      proc_exit: (code) => {
        throw new Error(`rustorizer WASI exit ${code}`);
      },
    },
  });

  memory = instance.exports.memory;
  const put = (bytes) => {
    const ptr = instance.exports.alloc(bytes.length);
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    return ptr;
  };
  const payload = config && Object.keys(config).length ? encoder.encode(JSON.stringify(config)) : new Uint8Array(0);
  const imgPtr = put(imageBytes);
  const cfgPtr = payload.length ? put(payload) : 0;

  let code;
  try {
    code = instance.exports.vectorize(imgPtr, imageBytes.length, cfgPtr, payload.length);
  } catch (err) {
    throw new Error(stderr.trim() || (err instanceof Error ? err.message : String(err)));
  }

  const text = decoder.decode(
    new Uint8Array(memory.buffer, instance.exports.result_ptr(), instance.exports.result_len()),
  );
  if (code !== 0) {
    throw new Error(text || "Rustorizer WASM execution failed");
  }
  return JSON.parse(text);
}
