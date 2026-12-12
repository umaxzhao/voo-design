# Visual-feedback prototype

An isolated design-bench prototype that closes the loop **render → inspect →
critique → bounded edit → re-render → verify → undo** against the real editor
in Chromium. It does not add UI, call a model, or touch user data.

## Run

```bash
# from the repo root
node scripts/design-bench/visual-feedback/run.mjs
# reuse an already running dev server
node scripts/design-bench/visual-feedback/run.mjs --base-url=http://127.0.0.1:5399
# write evidence elsewhere
node scripts/design-bench/visual-feedback/run.mjs --out=evidence/local
```

The runner starts its own Vite server (dedicated port/cache so concurrent
design-bench runs are not disturbed), unless `--base-url` or
`VOO_VF_BASE_URL` is given. Evidence lands in `evidence/latest/`
(`evidence.json`, `report.md`, before/after/undo renders, layer crops and page
screenshots).

## Bounded live-model run

```bash
# from the repo root; needs the installed Windows Codex 0.177.1 and its existing login
node scripts/design-bench/visual-feedback/run-live.mjs --seed=20261212
```

One live turn of `gpt-6.3-astra` through VOO's existing Codex adapter
(`createCodexConnection` + `createCodexAgentSession`), receiving only a
synthetic whole-canvas overview and one 3x high-resolution crop, plus the
stable-ID layer tree. The randomized fixture's ground truth stays local and is
never put in the prompt. The reply is validated by `lib/live_policy.js` +
`lib/critique_adapter.js` (bounded schema, stale revision, unknown IDs, brand,
locked layers, intentional overlaps, media tools, shell/URL/code requests),
then at most one edit is applied through the real canvas tool, the render diff
is checked inside vs. outside the edited region, node-ID mapping is compared,
and the edit is undone in one step. Evidence lands in `evidence/live-latest/`.

No tools are offered to the model; it returns text only. Unsafe-request
rejection is exercised with harness-only proposals that never reach the canvas.

## Tests

```bash
node scripts/design-bench/visual-feedback/test/run.mjs
```

Covers the critique adapter, geometry checks, the product linter wrapper and
the pixel helpers without a browser.

## Files

- `run.mjs` – browser run, measurements, evidence and report.
- `lib/browser_ops.js` – self-contained functions executed inside the editor page.
- `lib/critique_adapter.js` – bounded, text-only critique request/response adapter.
- `lib/issues.js` – overflow/overlap/text checks plus the product linter wrapper.
- `lib/pixels.js` – PNG decoding, crop/canvas comparison, pixel→node mapping, render diffs.
- `lib/evidence.js` – hashing, redaction checks and evidence output.
- `run-live.mjs` – one bounded live model turn over synthetic images, with policy validation, edit, render verification and undo.
- `lib/randomized_fixture.js` – seeded randomization of the synthetic page; returns `{ spec, truth }` and the truth stays local.
- `lib/live_policy.js` – rejects shell/code, external URLs/assets, media generation and credential/user-data requests, then delegates to the bounded adapter.
- `fixtures/design.zh-CN.json` – synthetic Chinese product page.
- `fixtures/critiques/` – offline model responses (valid and rejected cases).
- `vite.config.mjs` – dedicated dev server (port 5399, own cache dir, no HMR).
