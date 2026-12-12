import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLocalEngineServer } from "../../electron/local_engine_server.js";

const cleanups = [];

function makeTempDir(prefix = "voo-chat-sched-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(async () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Mutable nvidia-smi reading the test can change between phases. */
function controllableGpuMemory(initial) {
  let reading = initial;
  return {
    monitor: {
      supported: true,
      read: async () => reading,
      invalidate() {},
    },
    set(next) {
      reading = next;
    },
  };
}

function okReading(freeMiB = 24 * 1024, reserveMiB = 1536) {
  return { available: true, pressure: "ok", freeMiB, usedMiB: 0, totalMiB: 24576, reserveMiB, lowMiB: 3072 };
}

function criticalReading(freeMiB = 512, reserveMiB = 1536) {
  return {
    available: true,
    pressure: "critical",
    freeMiB,
    usedMiB: 24576 - freeMiB,
    totalMiB: 24576,
    reserveMiB,
    lowMiB: 3072,
  };
}

/**
 * Fake llama-server: listens on the --port it was spawned with, answers
 * /health and /v1/chat/completions, and records the spawn args. No GPU and no
 * real model are involved.
 */
function fakeLlamaRuntime({ onSpawn, chatGate = null, healthDelayMs = 0 } = {}) {
  const spawnCalls = [];
  const chatOrder = [];
  const servers = [];
  let chatCount = 0;

  const spawnImpl = (bin, args) => {
    const portIndex = args.indexOf("--port");
    const port = Number(args[portIndex + 1]);
    const child = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    const record = { bin, args, child, server: null };
    spawnCalls.push(record);

    const server = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        const reply = () => {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ status: "ok" }));
        };
        if (healthDelayMs > 0) setTimeout(reply, healthDelayMs);
        else reply();
        return;
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", async () => {
          chatCount += 1;
          const index = chatCount;
          chatOrder.push(index);
          if (chatGate && index === 1) await chatGate;
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              choices: [{ index: 0, message: { role: "assistant", content: "PONG" }, finish_reason: "stop" }],
              usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
            }),
          );
        });
        return;
      }
      res.statusCode = 404;
      res.end("not found");
    });
    servers.push(server);
    record.server = server;
    server.listen(port, "127.0.0.1");
    child.kill = () => {
      if (child.killed) return;
      child.killed = true;
      child.exitCode = 0;
      server.close();
      setImmediate(() => child.emit("exit", 0, null));
    };
    onSpawn?.(record);
    return child;
  };

  return { spawnImpl, spawnCalls, chatOrder, servers };
}

async function startEngine({ modelsRoot, stateDir, spawnImpl, gpuMemoryMonitor }) {
  const server = createLocalEngineServer({
    port: 0,
    stateDir,
    modelsRoot,
    spawnImpl,
    gpuMemoryMonitor,
  });
  const started = await server.start();
  cleanups.push(() => server.stop());
  return { server, started };
}

function seedLlamaModel(modelsRoot) {
  const binDir = path.join(modelsRoot, "bin", "llama");
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "stub");
  const modelDir = path.join(modelsRoot, "llama-server", "qwen4-35b-a3b-iq4xs");
  fs.mkdirSync(modelDir, { recursive: true });
  fs.writeFileSync(
    path.join(modelDir, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"),
    Buffer.alloc(4096, 1),
  );
  fs.writeFileSync(path.join(modelDir, "mmproj-F16.gguf"), Buffer.alloc(64, 1));
}

function chatRequest(started, { signal } = {}) {
  return fetch(`${started.endpoint}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${started.token}`,
    },
    body: JSON.stringify({
      model: "qwen4-35b-a3b-iq4xs",
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 4,
      stream: false,
    }),
    signal,
  });
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    await fn();
  }
});

describe("local engine chat GPU scheduling", () => {
  it("bounds llama-server offload to the reserve plus inference headroom and serves chat", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading());
    const llama = fakeLlamaRuntime();
    const { server, started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    const res = await chatRequest(started);
    expect(res.status).toBe(200);
    expect((await res.json()).choices[0].message.content).toBe("PONG");

    const args = llama.spawnCalls[0].args;
    expect(args[args.indexOf("--fit") + 1]).toBe("on");
    // Reserve plus the measured overhead (KV cache, mmproj, compute buffers).
    expect(args[args.indexOf("--fit-target") + 1]).toBe(String(1536 + 4096));
    expect(args[args.indexOf("--parallel") + 1]).toBe("1");
    expect(server.getLoadedModelsCount()).toBe(1);
  });

  it("uses the monitor's reserve for the fit target", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading(24 * 1024, 4096));
    const llama = fakeLlamaRuntime();
    const { started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });
    expect((await chatRequest(started)).status).toBe(200);
    const args = llama.spawnCalls[0].args;
    expect(args[args.indexOf("--fit-target") + 1]).toBe(String(4096 + 4096));
  });

  it("returns 503 instead of self-blocking when the loaded model leaves less than the reserve", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading());
    let spawnedChild = null;
    const llama = fakeLlamaRuntime({
      onSpawn: (record) => {
        spawnedChild = record.child;
        // The load consumed the room: the post-load reading is critical.
        gpu.set(criticalReading(800));
      },
    });
    const { server, started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    const res = await chatRequest(started);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("localEngine.gpuInsufficient");
    expect(spawnedChild.killed).toBe(true);
    expect(server.getLoadedModelsCount()).toBe(0);
  });

  it("releases the lease after a 503 so the next request can load again", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading());
    let loadCount = 0;
    const llama = fakeLlamaRuntime({
      onSpawn: () => {
        loadCount += 1;
        if (loadCount === 1) gpu.set(criticalReading(700));
      },
    });
    const { started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    expect((await chatRequest(started)).status).toBe(503);
    gpu.set(okReading());
    const second = await chatRequest(started);
    expect(second.status).toBe(200);
    expect((await second.json()).choices[0].message.content).toBe("PONG");
    expect(llama.spawnCalls.length).toBe(2);
  });

  it("cancels while waiting for GPU memory without starting llama-server", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(criticalReading(256));
    const llama = fakeLlamaRuntime();
    const { started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    const controller = new AbortController();
    const pending = chatRequest(started, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toBeTruthy();
    expect(llama.spawnCalls.length).toBe(0);

    // The aborted waiter must not keep the lease: a normal request succeeds.
    gpu.set(okReading());
    expect((await chatRequest(started)).status).toBe(200);
    expect(llama.spawnCalls.length).toBe(1);
  });

  it("releases the lease when the client aborts during the llama-server load", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading());
    const llama = fakeLlamaRuntime({ healthDelayMs: 250 });
    const { started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    const controller = new AbortController();
    const pending = chatRequest(started, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toBeTruthy();

    // The in-flight load answers 499 and must release the lease when it ends.
    gpu.set(okReading());
    expect((await chatRequest(started)).status).toBe(200);
  });

  it("serializes concurrent chat requests through the single GPU lease", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    seedLlamaModel(modelsRoot);
    const gpu = controllableGpuMemory(okReading());
    let openGate;
    const gate = new Promise((resolve) => {
      openGate = resolve;
    });
    const llama = fakeLlamaRuntime({ chatGate: gate });
    const { started } = await startEngine({
      modelsRoot,
      stateDir,
      spawnImpl: llama.spawnImpl,
      gpuMemoryMonitor: gpu.monitor,
    });

    const first = chatRequest(started);
    const second = chatRequest(started);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(llama.chatOrder).toEqual([1]);

    openGate();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect(llama.chatOrder).toEqual([1, 2]);
  });
});
