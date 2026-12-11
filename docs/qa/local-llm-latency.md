# Local LLM latency: cold vs warm

Date: 2026-12-11 · Machine: Apple M4 Pro, 24 GB unified memory · Engine: VOO Local Engine
(worktree build) · Model: `qwen3-4b-q4` (Qwen 4 35B is auto-substituted because it does not
fit) · llama-server `--ctx-size 32768`, q8_0 K/V cache · Measured from the engine HTTP API
(`/v1/chat/completions`, `stream: true`), TTFT = first non-empty content delta.

## Keep-alive behaviour

The model **stays loaded between requests**: all warm requests reused the same
`llama-server` PID and `/health` kept reporting `loadedModels: [{ modelId: "qwen3-4b-q4",
capability: "llm" }]`.

The idle unload is already implemented and configurable:

- Default idle timeout: 5 minutes (`DEFAULT_IDLE_UNLOAD_MS`).
- Override: `VOO_LOCAL_ENGINE_IDLE_UNLOAD_MS` environment variable (or the
  `idleUnloadMs` option of `createLocalEngineServer`).
- Idle sweep interval: 30 seconds (`DEFAULT_IDLE_CHECK_MS`).

So no warm keep-alive had to be added; the measurements below document the existing
behaviour instead.

## Latency table

### Run 1 (engine cold, no page cache for the model)

| Phase | TTFT | Total | llama-server PID | Loaded LLM |
|-------|------|-------|-------------------|------------|
| Cold (first request) | 9,648 ms | 10,136 ms | none → 31188 | qwen3-4b-q4 |
| Warm (immediate second) | 114 ms | 599 ms | 31188 → 31188 | qwen3-4b-q4 |
| Warm (after 3 s) | 29 ms | 498 ms | 31188 → 31188 | qwen3-4b-q4 |

### Run 2 (engine restarted; OS page cache still warm)

| Phase | TTFT | Total | llama-server PID | Loaded LLM |
|-------|------|-------|-------------------|------------|
| Cold (first request) | 2,191 ms | 2,667 ms | none → 31565 | qwen3-4b-q4 |
| Warm (immediate second) | 22 ms | 407 ms | 31565 → 31565 | qwen3-4b-q4 |
| Warm (after 3 s) | 61 ms | 513 ms | 31565 → 31565 | qwen3-4b-q4 |

Cold TTFT varies with disk/page cache (9.6 s vs 2.2 s); warm TTFT is consistently
22–114 ms, roughly **40–300× lower** than a cold start.

### Idle unload (VOO_LOCAL_ENGINE_IDLE_UNLOAD_MS=5000)

| Step | Result |
|------|--------|
| First request (cold) | TTFT 1,936 ms, total 2,430 ms |
| Warm request | TTFT 19 ms, total 518 ms |
| After 40 s idle | `/health` `loadedModels: []`, no llama-server process; `idleUnloadMs: 5000` |
| Next request | TTFT 1,638 ms, total 2,133 ms (cold reload) |

## Conclusion

The local LLM is kept warm between requests and only unloads after the configurable idle
timeout; a second request is tens of milliseconds to first token instead of seconds.
No code change was needed for this task.
