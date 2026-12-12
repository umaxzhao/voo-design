# Creative-constraint ablation (offline, isolated)

This runner compares the **current creative constraints** with **one relaxed
variable at a time**. It reuses the existing experiment catalog, creative
policy and prompt builder, then drives the real product prompt builders
(`createDirections` -> `pickDirection` -> `generateHtml`) with a scripted,
offline model. No model, network, browser, credential or paid request is used,
and no quality score is produced.

Owned area: `scripts/design-bench/experiment/creative-ablation/` only. Product
code, shared experiment files, `vite.config.js`, the baseline lock and Git
history are read-only.

## What is real and what is scripted

- **Real**: briefs, compositions, policy selection, prompt assembly
  (`prompts.mjs`), direction validation and selection, generation prompt
  assembly (`directions.js`, `generate_html.js`), the no-reasoning stripping
  (`stripFences`), and the structural layout metric (`repetition.mjs`).
- **Scripted**: the model replies (`scripted-model.mjs`). The direction JSON and
  the HTML placeholder are fixed strings, so the run measures prompt shape and
  structural guards, not design quality.
- **Never claimed**: a served model. `model.served` stays `null`.

## Commands

Run from the repository root:

```sh
# List the hard briefs and the ablation variants
node scripts/design-bench/experiment/creative-ablation/runner.mjs --list

# Full report: 4 hard briefs x 6 variants + structural calibration
node scripts/design-bench/experiment/creative-ablation/runner.mjs --json

# Same report, written to a file, non-zero exit on a guard failure
node scripts/design-bench/experiment/creative-ablation/runner.mjs --json --check \
  --out scripts/design-bench/experiment/creative-ablation/evidence/latest.json

# One brief, two variants
node scripts/design-bench/experiment/creative-ablation/runner.mjs \
  --brief ui-keyboard-store-cn --variant current --variant two-renders --json

# Structural diversity calibration only
node scripts/design-bench/experiment/creative-ablation/runner.mjs --calibrate-only --json
```

Live/model/credential/workspace flags (`--live`, `--model-endpoint`,
`--api-key`, `--credentials`, `--paid`, `--project`, `--workspace`, …) are
rejected.

## Hard briefs

`HARD_BRIEF_IDS` selects long, constrained or high-difficulty briefs from the
existing catalog: the 5-shot 15s coffee video, the bilingual Chinese keyboard
store, the 3-language mobile travel app, and the frozen 1920x1800 keyboard
control (`scripts/design-bench/tasks.mjs` prompt).

## Variants (one variable at a time)

| Id | Relaxed variable | Expected structural result |
| --- | --- | --- |
| `current` | none | 3 distinct directions, policy block present, 1 selected, 1 render, stable selection |
| `no-creative-policy` | creative composition policy on -> off | same preservation, no policy block |
| `single-direction` | 2–3 directions -> 1 | 1 direction, still 1 selected render |
| `user-choice` | automatic selection -> explicit user choice | the user's second direction wins |
| `two-renders` | render cap 1 -> 2 | the real prompt builder rejects it |
| `nondeterministic-selection` | fixed seed -> varying seed | a different composition is selected |

The model is always `gpt-6.3-astra`, and the user's language, frame and brief
choice are never rewritten.

## Guards per run

- **Brand**: every fixed palette value, typography, logo, tone and brand name
  stays in the prompt.
- **Constraints**: every brief constraint stays in the prompt.
- **Preferences**: the requested languages and frame size stay in the prompt;
  an explicit user direction choice is honored.
- **Engineering rules**: `ASTRA_DIRECTION` is in both real system prompts,
  `data-voo-id`, `ZERO <script>` and the frame width are in the generation
  prompt, and the user brief text is preserved.
- **No chain of thought**: no reasoning field in the validated directions, and
  a scripted ` thinking…</think>` block never reaches the returned HTML.
- **One selected render**: exactly one direction is picked and exactly one
  generation call happens.

## Structural calibration

`calibration.mjs` reuses `layoutSignature` / `layoutSimilarity` on known
fixtures: an exact duplicate, a near duplicate (same geometry, different copy,
one 2px width change inside the same bucket), an unrelated mobile layout, and a
missing document. The duplicate threshold (`edgeJaccard >= 0.8`,
`typeCosine >= 0.9`) must classify the two duplicates as `duplicate` and the
unrelated layout as `distinct`. This calibrates structure only; it is not a
visual-quality judgement.

## Files

- `runner.mjs` — variants, guards and CLI.
- `scripted-model.mjs` — deterministic offline `streamStep` recorder.
- `calibration.mjs` — known duplicate/unrelated layout calibration.
- `evidence/latest.json` — generated report from the last recorded run.

## Limitations

- Scripted replies: no design quality, preference or cost is measured.
- No render artifact exists, so repetition and visual metrics stay unavailable.
- The product prompt modules are imported read-only; nothing in the product is
  changed, and no UI is added.
