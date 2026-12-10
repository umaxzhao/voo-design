# Visual regression baselines

Committed PNG baselines for `scripts/visual-regression.mjs`, the visual gate
for the key editor surfaces (R8 phase 1).

## What is captured

One fixed fixture document (`tests/fixtures/visual-regression/document.json`)
at one fixed viewport (1440×900):

| Baseline | Surface |
| --- | --- |
| `editor-main.png` | Editor with the fixture document, nothing selected |
| `properties-panel.png` | Properties inspector with the fixture card selected |
| `export-dialog.png` | Export dialog opened from the title bar |
| `community-gallery.png` | Community gallery, Design Styles tab |

Third-party images are replaced with a local placeholder and every
non-editor network request is blocked, so the screenshots never depend on
the network or on remote artwork changing.

## Run it

```sh
npm run test:visual          # compare; exits 1 on a regression
npm run test:visual:update   # accept the current look and rewrite baselines
```

The gate prints the pixel difference rate and the windowed SSIM for every
screenshot. On failure it writes `<name>.actual.png`, `<name>.diff.png` and
`report.json` to `$VOO_VISUAL_OUTPUT_DIR` (default: a temp directory). CI
uploads that directory as an artifact when the PR smoke fails.

## Thresholds and cross-platform drift

A screenshot fails when either limit is exceeded:

- pixel difference above **0.5%** (YIQ comparison from
  `tests/e2e/canvas-pixel-comparison.mjs`, which already ignores per-pixel
  antialiasing), or
- windowed SSIM below **0.98**.

Both limits are deliberately looser than the 0.05% used by the per-platform
UI audit in `tests/e2e/ui-audit.e2e.mjs`. Text antialiasing and hinting differ
between macOS and Linux Chromium, and a strict byte-level baseline would go
red for a pure rendering difference. The gate also pins the UI font to the
bundled Inter file and hides platform scrollbars before capturing, which
removes the two largest sources of drift. A real layout regression moves or
resizes whole elements and is far above these limits.

If a legitimate rendering change pushes a screenshot over the threshold (for
example a Chromium update), regenerate the baselines on the machine that runs
the gate and commit them in the same PR that explains the change:

```sh
npm run test:visual:update
npm run test:visual   # must pass twice in a row before committing
```

The CI job in `.github/workflows/deploy-editor.yml` currently runs on
`macos-latest` because these baselines were captured on macOS. If you move the
job to another platform, regenerate the baselines there first.
