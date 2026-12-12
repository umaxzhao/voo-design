# Qwen-SVG integration (experimental)

## 1. Upstream research

Source: <https://github.com/QwenLM/Qwen-SVG> (cloned at commit `1ea5ea7`, the only
commit on `main` at the time of writing).

| Question | Finding |
| --- | --- |
| What ships in the repo | `README.md`, `README.zh-CN.md`, `Qwen-SVG-tech-report.pdf`. There is no inference code, tokenizer, config, requirements file, or example file. |
| Weights / HF id | None published. The README links no Hugging Face repo. `https://huggingface.co/api/models?author=Qwen&search=svg` returns `[]`; `Qwen/Qwen-SVG` answers 401, which Hugging Face also returns for a repo that does not exist (or is private). No HF id can be confirmed. |
| Model size | Not disclosed in the README or the 23-page technical report. There is no `config.json` to inspect, so parameter count and context length are unknown. |
| Runtime requirements | Unknown. The output is long SVG source (the README examples are 15-205 KB of SVG; one audio example is 107 lines for 73,168 samples), so the model is a code-generating LLM with a long context. No GGUF/MLX/vLLM build exists. |
| License | Unknown. The GitHub repo has no `LICENSE` file, no model card exists, and the technical report states no license. This is not Apache-2.0 by default; do not assume Qwen's usual license. |
| Representation | One SVG code document for all modalities: `<path>` + `<linearGradient>` for images, `<animateTransform>` / CSS keyframes for video, `<text>` for language, `<cosine>` / `<band>` for audio. |

## 2. Feasibility on this machine

Measured host: Mac mini `Mac16,11`, Apple M4 Pro, 12 CPU cores, **24 GB** unified
memory, macOS 26.5.2 (`sysctl hw.model hw.memsize hw.ncpu`, `sw_vers`).

**Conclusion: Qwen-SVG inference cannot be run here today.** There is nothing to
run: no weights, no inference code, no tokenizer, and no runtime entry. This is
not a memory limitation that quantization could fix yet.

If Qwen later publishes weights:

- A dense 7-8B model at Q4 (~4-5 GB) plus KV cache would fit comfortably in 24 GB
  on Metal/MLX or llama.cpp.
- A 30B+ MoE at Q4 (~18 GB+) would be tight with macOS and VOO running, and long
  SVG contexts would make KV cache the deciding factor.
- Until a parameter count and license exist, no stronger claim is honest.

The VOO-side import path is fully runnable and is tested with an official
Qwen-SVG example SVG (see §4).

## 3. VOO integration design

The model returns SVG text, and VOO already has an SVG document importer, so the
pipeline is:

```
prompt -> Qwen-SVG (OpenAI-compatible local endpoint)
       -> SVG text
       -> svgBytesToVooFile()            (existing importer)
       -> editable VOO layers: <path>, gradient fills, <text>, groups
       -> editor.insertPreparedSvg()      (one undo entry)
       -> source SVG kept in the result for re-import/export
```

Components:

- **Model registry entry** - `QWEN_SVG_MODEL_ENTRY` in `src/shared/qwen_svg_local.js`:
  id `qwen-svg`, capability `vectorize`, tier `experimental`, `enabledByDefault:
  false`, `weights: { status: "unreleased", hfRepo: null, license: null }`.
- **Switch** - `voo.vector.qwenSvg.enabled`, default off, read/written through
  `isQwenSvgEnabled()` / `setQwenSvgEnabled()` and the shared settings cache.
- **Endpoint** - `voo.local.qwen-svg` in the local credential area, same pattern
  as Unlimited-SVG: loopback URL, optional API key, `/models` probe.
- **Call entry** - `requestQwenSvg()` in `src/canvas/agent/qwen_svg.js`; supports
  streamed SSE and a single JSON completion, and extracts one complete SVG.
- **Canvas import** - `importQwenSvgToCanvas()` reuses `svgBytesToVooFile`, then
  inserts through the editor's normal SVG insertion action.
- **Tool route** - `generate_vector` accepts `method: "qwen-svg"` and returns the
  imported layer ids plus `sourceSvg`.

### Enabling the experimental model

Qwen-SVG is off by default. Turn on **Settings → Assistant → Qwen-SVG
experimental vector model** (the `voo.vector.qwenSvg.enabled` key), and
optionally store a loopback endpoint under `voo.local.qwen-svg` (`baseUrl`,
`model`, `apiKey`) with the URL field next to the switch. Only loopback URLs are
accepted; an invalid URL is rejected and the previously saved endpoint stays in
place.

It also **needs weights**: upstream has not released any, so with no endpoint
serving the model a `qwen-svg` call fails with `qwenSvgModelNotAvailable` and an
explicit "model is not available" message. It never crashes and never silently
falls back to another vector engine.

When the toggle is on, the selected image's AI tools menu shows **Generate
vector with Qwen-SVG**. The prompt runs through the normal AI input, and both
success and failure are surfaced through the editor hint (the weight error is
`editor.qwenSvg.modelUnavailable`, not a console-only failure).

### SVG sanitization rules

`extractQwenSvg()` treats model output as untrusted text and keeps only the
first complete `<svg ...>...</svg>` document (prose and markdown fences are
discarded).

Stripped from the returned source:

- comments and `<![CDATA[...]]>` blocks;
- `<script>` elements (inline and self-closing) - scripts are never executed;
- `<style>` elements - VOO renders no CSS animation, and CSS can carry
  `@import` / external `url(...)`;
- `<foreignObject>` subtrees, including embedded HTML;
- `on*` event-handler attributes;
- external `href` / `xlink:href` / `src` values (`http(s):`, `//`, `ftp:`,
  `file:`, `data:`, `blob:`, `javascript:`) - internal `#id` references stay;
- external `url(...)` paint/filter references, replaced with `none`.

Rejected with `qwenSvgInvalid`:

- any real `<!ENTITY ...>` declaration, whether before the root or inside it
  (the prolog is checked before it is discarded, so an XXE payload cannot be
  smuggled in);
- leftover `<script>` / `<foreignObject>` markup, or text that is not a
  complete SVG-shaped document.

Kept: `<path>`, shapes, `<defs>` gradients, `<text>`, groups and internal
references. Animation and audio elements (`<animateTransform>`, `<cosine>`,
`<band>`) are left in the source but ignored by the static importer. The scan
uses regular expressions rather than recursive descent, so deeply nested SVG
does not overflow the stack.

Why: the importer never executes SVG, but the source SVG is retained and may be
opened by other consumers. Sanitizing at the boundary is defense in depth and
keeps the editable layers unchanged. The differential test imports all 1,005
repo SVGs with both the plain and sanitized text and finds zero differences in
layer counts, kinds or geometry.

## 4. Implementation and tests

Files added:

- `src/shared/qwen_svg_local.js` - registry entry, switch, endpoint config/probe.
- `src/canvas/agent/qwen_svg.js` - request, extraction, prompt, import, generation.
- `tests/unit/qwen_svg.test.js` - includes sanitization cases for real entity
  declarations, script/style/event stripping, external references,
  `<foreignObject>` HTML, and 4,000-level nesting.
- `tests/unit/qwen_svg_endpoint_e2e.test.js` - a mock OpenAI-compatible HTTP
  server serving the doraemon example, exercised through the UI command hook.
- `tests/unit/qwen_svg_sanitizer_diff.test.js` - differential import of every
  `.svg` in the repo (1,005 files) before and after sanitization; layer counts,
  kinds and geometry must match.
- `tests/fixtures/qwen-svg/doraemon.svg` - the official README example
  (CodeImage + CodeLanguage + CodeAudio), kept verbatim with attribution.
- `tests/fixtures/qwen-svg/animated-audio.svg` - a small fixture with
  `<animateTransform>`, CSS `@keyframes`, `<cosine>`, `<band>`, `<foreignObject>`
  and `<script>`.

The `doraemon.svg` fixture imports as **126 layers**: 92 `path`, 17 `ellipse`,
2 `text`, 15 `group`; 6 layers carry `linear-gradient` fills. The tests assert
layer count, kinds, gradient/text/path counts, `sourceSvg` retention, and that
insertion produces one undo commit. Other tests drive the opt-in generation
entry with an injected SVG response, the `generate_vector` `qwen-svg` route, and
the animation/audio/script fixture: that one imports only its static `path`
(gradient) and `text` layers, with no crash and no script execution. The
end-to-end test saves the mock server URL as `voo.local.qwen-svg`, runs the
command, and checks both the imported layers and the success notice; a second
case returns HTTP 500 and checks the readable failure notice.

Run:

```
npx vitest run tests/unit/qwen_svg.test.js
```

## 5. Limitations

- No Qwen-SVG weights or inference code exist yet, so no real model output has
  been exercised.
- The technical-report features beyond static SVG (video animation, audio,
  calligraphy) are imported as ordinary SVG where the existing importer supports
  them; `<animateTransform>`, `<cosine>` and `<band>` are intentionally ignored.
- The switch and endpoint have no settings-panel UI yet; they are storage keys
  and shared helpers, matching how the experimental Unlimited-SVG endpoint is
  currently configured.
