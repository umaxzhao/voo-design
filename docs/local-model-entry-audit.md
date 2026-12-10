# Local model entry audit

Date: 2026-12-10. Scope: every entry in `VOO_ALL_CATALOG_MODELS` (22) plus the
experimental Qwen-SVG entry.

Method: start VOO Local Engine with an empty models root, read `/models`, then
feed that snapshot to the capability resolvers with a mocked `fetch`. Each
entry is also checked for a public source and an install plan. Tests live in
`tests/unit/local_models_audit.test.js`.

## Result

| Entry | Capability | Retry / download path | Weights unavailable | Verdict |
| --- | --- | --- | --- | --- |
| realesr-general-x4v3 | upscale | bundled ONNX | asset loader throws `modelAssetNotFound` / `modelAssetFetchFailed` | OK |
| realesr-animevideov3 | upscale | bundled ONNX | same | OK |
| u2netp | matting | bundled ONNX | same | OK |
| rmbg-1.4-fp16 | matting | bundled ONNX | same | OK |
| lama-512-int8 | repair | bundled ONNX | same | OK |
| lama-512-fp16 | repair | bundled ONNX | same | OK |
| rustorizer | vectorize | bundled WASM | worker rejects with a readable message | OK |
| shape-small | 3d | HF repo + files, download button | snapshot says not installed; 3D resolver returns no model | OK |
| shape-large | 3d | HF repo + files | same | OK |
| paint-small | 3d | HF repo, **no files** | install returns explicit `source_url_not_configured`; the UI now names the repo and the manual path; readiness expects a different layout | GAP (actionable) |
| paint-large | 3d | HF repo, **no files** | same | GAP (actionable) |
| ben3-fp16 | matting | HF source URL | download button | OK |
| flux2-klein-4b-q4 | image | HF source URL + repo | image resolver returns null; caller throws `noImageModel` or uses an explicitly configured cloud provider | OK |
| flux1-schnell-q4 | image | HF source URL + repo | same | OK |
| flux1-dev-q4 | image | HF source URL + repo | same | OK |
| qwen-image-2.1-q4 | image | HF source URL + repo | same | OK |
| qwen4-35b-a3b-iq4xs | llm | HF source URL + repo | chat resolver now throws `localModelUnavailable` when the snapshot says uninstalled | FIXED |
| qwen4-35b-a3b-q4km | llm | HF source URL + repo | same | FIXED |
| ltx-video-2b | video | HF source URL + repo | video model list is empty; job submit returns a backend error | OK |
| wan22-ti2v-5b-q2 | video | HF source URL + repo | same | OK |
| minimax-h3-pruned-q4 | video | HF repo + files | same | OK |
| unlimited-svg | vectorize | HF repo + files | resolver returns null; client shows the configure hint; auto vector no longer falls back after a ready engine fails | FIXED |
| Qwen-SVG (experimental) | vectorize | toggle + endpoint, weights unreleased | `qwenSvgModelNotAvailable` with readable text; menu is gated | OK |

Totals: 22 catalog entries + 1 experimental entry. 18 OK, 3 FIXED
(qwen4 x2, unlimited-svg), 2 GAP (paint x2).

## Fixes

- `resolveLocalEngineChatConfig` no longer hands back a chat config for a
  catalog model the engine reports as uninstalled. It throws
  `localModelUnavailable`, mapped to a readable settings hint.
- `generate_vector` in `auto` mode only falls back to LLM SVG when
  Unlimited-SVG was unavailable. If it was ready and failed, the error surfaces
  instead of silently switching engines.

## Known gaps

`paint-small` and `paint-large` declare a Hugging Face repo but no `files`, so
the install endpoint answers `source_url_not_configured`. Their upstream repos
are diffusers-style MLX layouts, while `hasPaintWeights` expects the older
Hunyuan3D layout (or a top-level `.safetensors`). This is an explicit error, not
a silent failure. The install notice now says the model is unavailable for
automatic download, names the Hugging Face repo and gives the exact directory
for manual placement. There is still no working automatic re-download path
until the expected layout is pinned.
