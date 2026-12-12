# Design-bench experiment (offline A/B/C and three-path studies)

This directory extends `scripts/design-bench/` with a deterministic, offline
experiment harness. It makes **no model calls, browser calls, network requests
or paid requests**, and it needs no credentials or new workspace. Every file
here is new; no production code or user data is changed.

## Studies (kept separate)

| Study | Briefs | Planned runs | Experiment ids |
| --- | --- | --- | --- |
| Model study A/B/C | 40 core (20 UI, 10 image, 10 video) | 120 (40 pairs × 3 arms) | `voo-design-bench-ab-c-v1` |
| Three-path study | 50 (40 core + 10 high-difficulty) | 150 (50 pairs × 3 paths) | `voo-design-bench-path-free-html-v1`, `...-voo-native-v1`, `...-voo-optimized-v1` |
| Frozen keyboard control | 1 (exact `keyboard-editorial` brief from `tasks.mjs`) | 3 (1 brief × 3 paths) | same three path ids |

- **A** = frozen baseline model (`gpt-6-astra`) with the existing prompt shape.
- **B** = exact target model (`gpt-6.3-astra`) with the same prompt as A.
- **C** = exact target model plus a creative policy that selects **one of three
  concise composition briefs**. It still plans exactly one render; engineering
  and brand constraints are preserved; the style kit is discretionary.
- The three paths use the **same exact target model**, brief, assets, fonts,
  viewport and budget. Only the frozen tool schema and path guidance differ.
- The keyboard control reuses the verbatim `tasks.mjs` prompt
  (`sha256 5ca864c5…`) across all three paths at 1920×1800.

Hashes for prompts, tool schemas and briefs are frozen in
`baseline.lock.json`. `--freeze` refuses to overwrite a differing lock without
`--force`.

## Commands

Run from the repository root:

```sh
# Validate both studies, the keyboard control and the offline smoke tests
node scripts/design-bench/experiment/run.mjs --smoke

# Freeze (or verify) the baseline lock
node scripts/design-bench/experiment/run.mjs --freeze

# Deterministic manifests
node scripts/design-bench/experiment/run.mjs --manifest model --json
node scripts/design-bench/experiment/run.mjs --manifest path --json
node scripts/design-bench/experiment/run.mjs --manifest keyboard --json

# Blinded evaluation packets (no arm, model, prompt or policy fields)
node scripts/design-bench/experiment/run.mjs --packet model --json
node scripts/design-bench/experiment/run.mjs --packet path --json

# Read-only classification of an existing pilot scores.json
node scripts/design-bench/experiment/run.mjs --pilot tmp/design-bench/keyboard-63-pilot/scores.json

# Ingest checkpoints offline: verify real artifact hashes and expectations
node scripts/design-bench/experiment/run.mjs --ingest scripts/design-bench/experiment/diagnostics/product-card.checkpoint.json --artifact-root . --json
node scripts/design-bench/experiment/run.mjs --ingest scripts/design-bench/experiment/diagnostics/keyboard-pilot.checkpoint.json --artifact-root . --json
```

Live/model/credential/workspace flags (`--live`, `--model-endpoint`,
`--api-key`, `--credentials`, `--paid`, `--project`, `--workspace`, …) are
rejected with a non-zero exit code.

## Sample output

```text
$ node scripts/design-bench/experiment/run.mjs --smoke
voo design-bench experiment voo-design-bench-ab-c-v1
briefs: 40 core + 10 extra = 50
planned runs: model 120, path 150
PASS brief-catalog: 40 core + 10 extra briefs; core 20 UI / 10 image / 10 video; ...
PASS multilingual: 32 core multilingual briefs; language codes en-US, fr-FR, ja-JP, zh-CN
PASS required-briefs: industrial synth, Chinese keyboard store, coffee campaign poster and 15s/5-shot coffee video present
PASS keyboard-control: exact tasks.mjs keyboard-editorial prompt (sha256 5ca864c5b3e8…), 1920x1800, reused identically across 3 distinct paths with one unavailable render each
PASS pilot-evidence: timeout classified as failed delivery; lint 100 kept as an unused diagnostic; model and transport stay unknown; no quality score assigned
PASS creative-policy: 3 alternatives per brief, one deterministic selection, one render, style kit discretionary, constraints preserved
PASS prompts-and-lock: frozen lock verified; 40 baseline prompt hashes and second-edit hashes match; A=B, C adds one selected composition
PASS model-manifest: 120 unique planned model runs, 40 paired briefs, A/B same prompt, C exact target with one policy render, equal budgets
PASS blinding: 40 pairs x 3 blinded items; no arm, model, prompt or policy fields in the evaluation packet
PASS path-manifest: 150 unique planned path runs, 50 paired briefs, 3 distinct experiment ids, identical inputs across paths, dedup only on identical inputs
PASS evidence: planned evidence stays unknown and separate; rejected missing model evidence, scores/costs without evidence, and hidden reasoning; ties accepted
PASS repetition-and-calibration: same-brand reuse excluded; plan signatures available; layout/visual/calibration stay null without real renders; ...
PASS checkpoints: checkpoint contract validates hashes and paths; identical merges are idempotent; conflicting or unknown-run checkpoints are rejected
PASS checkpoint-ingestion: artifact hashes verified against real files; 1440x1800 pilot rejected for viewport, source, status and model; no pilot counts as success; product-card render recorded as diagnostic only
PASS offline-boundary: CLI rejects live/model/credential/workspace flags; every import stays inside the experiment directory; no network or process execution calls
PASS no-external-inference: no planned run claims a render artifact or score; all offline records are not-run with unknown evidence
ok: true
```

The pilot classification for the existing keyboard run reports:

```json
{
  "delivery": { "status": "failed", "failure": { "stage": "delivery", "kind": "timeout", "message": "Error: cli.bridgeTimeout" }, "partial": true },
  "model": { "requested": "gpt-6.3-astra", "reported": "codex:gpt-6.3-astra", "confirmed": null, "counts": false },
  "cost": { "usd": null, "status": "unavailable", "reason": "scores.json contains no cost receipt" },
  "quality": { "score": null, "reason": "timeout is a failed delivery, not a quality score", "diagnostics": { "lintScore": 100, "usedAsQualityScore": false } }
}
```

A timeout with a partial reply is **failed delivery**. It is not a quality
score, and a reported model label or a lint number does not confirm the served
model.

## Evidence rules

- `confirmed` holds only values a provider/bridge actually returned. Everything
  else is listed under `unknown`; a plan never claims a served model or
  transport.
- Scores, costs, durations and preferences are `null` until their own evidence
  exists. `summarizeRecords` returns `null` means instead of inventing values.
- Costs require `costEvidence.source` and a receipt id. Scores require judge id,
  rubric version, artifact hash and source. Preference ties are recorded as ties.
- Hidden reasoning fields are rejected by validation.
- The current pilot has a timeout, so its duration is recorded but its cost and
  quality score remain unavailable.

## Repetition analysis

`repetition.mjs` keeps three levels apart:

1. **Plan-level structural signatures** can be computed offline from briefs
   (viewport, shot count, composition families, languages, asset kinds).
2. **Layout signatures and visual similarity** need real renders. Without
   render documents or perceptual hashes they return `status: "unavailable"`
   and `value: null`; no similarity is invented.
3. **Blinded human calibration** counts only completed calibration reviews with
   evidence, excluding same-brand pairs. The denominator is reported; accuracy is
   `null` when the denominator is zero.

Pairs sharing a brand are excluded from repetition analysis because required
brand reuse is intentional, not template repetition.

## Checkpoint handoff and ingestion

`checkpoint.mjs` defines `voo.design-bench.experiment.checkpoint.v1` for
coordination with the fidelity worker. A checkpoint carries a run id, stage,
status, viewport, source, model, hashed artifacts (safe relative path, 64-char
sha256, byte count), evidence and producer. Merging is idempotent for identical
checkpoints and **rejects** a different artifact for the same run/stage key or a
checkpoint for an unknown run.

`ingest.mjs` verifies a checkpoint offline against real files under
`--artifact-root`:

- every artifact sha256 and byte count must match the file;
- the viewport, source kind, status and requested/served model must match the
  expectation;
- a pilot source can never have `status: complete` or claim success, so a
  timeout is never counted as a benchmark result.

The recorded diagnostics are in `diagnostics/`:

| Request | Real artifacts | Result |
| --- | --- | --- |
| `product-card.checkpoint.json` | `tmp/design-bench/fidelity-stages/product-card.canvas.png` (640x720, sha256 `855377be…`) | verified; `countsAsSuccess: false`, `diagnosticOnly: true` |
| `keyboard-pilot.checkpoint.json` | `tmp/design-bench/reply-replay/` plus `keyboard-63-pilot/diagnosis.md` and `scores.json` (1440x1800 replay of the timed-out pilot) | rejected: `viewport mismatch: 1440x1800 != expected 1920x1800`, `source mismatch: pilot-replay != expected keyboard-control`, `status mismatch: failed != expected complete`, `model unconfirmed: served null != expected gpt-6.3-astra` |

The matching `*.ingest.json` files record the exact command, expected and actual
hashes, and the rejection reasons. The product-card render is a diagnostic of
ingestion only; it is not a model run or a benchmark score. The pilot is a
failed delivery, not a success.

## Limitations / explicit gaps

- No live inference has been run. Model and transport evidence remain unknown;
  no served model is confirmed.
- No real renders exist, so layout and visual repetition metrics and preference
  scores are unavailable. The offline plan records render artifacts as
  `unavailable`.
- No cost receipt exists; cost is `null`, not estimated.
- Calibration has no completed human reviews yet; accuracy is `null`.
- The pilot's partial reply and lint number are diagnostics only, not benchmark
  results. Its 1440x1800 replay is rejected for the 1920x1800 keyboard control.
- Checkpoint ingestion was verified against the existing fidelity and pilot
  artifacts offline; no live hand-off has happened.
- The three-path study is planned and validated but not executed; the keyboard
  control is planned only.
