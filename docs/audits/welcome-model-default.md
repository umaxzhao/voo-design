# Welcome dashboard default model

Capability: `workspace.home-model-default` and `platform.codex-preferred-model-menu`.

## Acceptance row

| Field | Scope and evidence |
| --- | --- |
| Capability and operation | An unset or built-in default on the Welcome dashboard resolves to `codex:gpt-6.3-astra`. A hosted signed-out visitor keeps the VOO Cloud trial default. |
| Entry points | Welcome dashboard model picker and initial composer state. Other model selection entry points are outside this change. |
| Context | Empty model, built-in default, retired Cloud default, hosted guest, signed-in user, and explicit non-default selection are covered by `tests/unit/welcome_default_model.test.js`. |
| State assertions | Codex 6.3 appears in the model group and is selectable before or after live model discovery (`tests/unit/agent_model_catalog.test.js`, `tests/unit/astra_model_defaults.test.js`). Explicit non-default IDs remain unchanged. |
| Visible assertions | Baseline browser showed Opus 5.5. After restarting Vite, the welcome picker showed “选择模型” and the menu omitted Codex because this browser-only run has no native/local CLI service. This is a runtime limitation, not counted as a visible pass. |
| History | Not applicable; changing the welcome default does not modify a design document. |
| Persistence | Existing explicit non-default model selections continue through the existing persisted model setting. The welcome fallback itself is not written until the user changes the picker. |
| Failure/cancel | Not applicable to model selection. Live Codex/network availability is not exercised by these unit tests. |
| Platform/performance | Unit tests run on Windows Node/Vitest. Tauri desktop behavior and a real Codex generation request are not verified in this audit. |
| Evidence | `welcome_default_model.test.js` (9 assertions), `agent_model_catalog.test.js` (7), `astra_model_defaults.test.js` (18) passed. Registered `welcome-model-menu.e2e.mjs` was blocked: Vite dependency scan hits missing imports in `extension/canvas-panel.html` and `tmp/voo-head/website/assets/starter.html`, then times out waiting for its fixture trigger. |
| Status and remainder | Partial. Default mapping and selectable Codex catalog entry pass unit tests. Current browser-only runtime filters CLI groups when the local CLI service is absent; real provider execution, Tauri, hosted deployment and the registered browser suite remain unverified. |
