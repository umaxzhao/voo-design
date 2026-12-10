# Visual regression gate

`scripts/visual-regression.mjs` (npm: `test:visual`, `test:visual:update`)
drives the real editor through the shared Playwright fixture and compares
screenshots with the committed PNG baselines in `tests/visual-baselines/`.
It is the pixel-level counterpart to the feature assertions and the generic
layout scan in `tests/e2e/ui-audit.e2e.mjs`.

## When it runs

- **CI:** the `visual-regression` job in
  `.github/workflows/deploy-editor.yml`, only on pull requests to `main`
  (`if: github.event_name == 'pull_request'`). It is a PR smoke, not part of
  the full unit/release gate.
- **Locally:** `npm run test:visual` before pushing UI changes.

The job runs on `macos-latest` because the baselines were captured on macOS;
pixel output depends on the platform's font rasterisation and canvas
backend. If the job moves to another platform, regenerate the baselines
there first.

**Execution status:** the job is wired but has not executed yet. The first
draft PR (#168) is conflicting with `main`, so GitHub never created the
pull-request merge ref and no workflow run started (`statusCheckRollup` is
empty). The branch will be consolidated into `integration/editor-ui-fixes`,
where the conflicts are resolved once and the job will be validated on the
consolidated PR.

## What it covers

One fixed fixture document (`tests/fixtures/visual-regression/document.json`)
at 1440×900, plus a 390×844 mobile page. Each state is captured in the dark
and light editor themes, 20 screenshots in total:

| State | Kind |
| --- | --- |
| `editor-main` | Full editor, nothing selected |
| `toolbar-button-hover` | Main toolbar with the Text tool hovered |
| `layer-row-focus-visible` | Layer row name focused from the keyboard |
| `properties-panel` | Inspector with the fixture card selected |
| `contextual-ai-toolbar` | AI toolbar with the prompt expanded |
| `settings-drawer` | Settings drawer (guest avatar masked) |
| `export-dialog` | Export dialog opened from the title bar |
| `export-dialog-primary-focus` | Export dialog with the primary button focused |
| `community-gallery` | Community gallery, Design Styles tab |
| `editor-mobile-390` | Editor at a 390px-wide viewport |

Third-party images are replaced with a local placeholder and all non-editor
network requests are blocked, so a run does not depend on the network.

## What a red result means

A baseline fails when either limit is exceeded:

- **pixel difference above 0.5%** (YIQ comparison from
  `tests/e2e/canvas-pixel-comparison.mjs`, which already ignores per-pixel
  antialiasing), or
- **windowed SSIM below 0.98**.

Both limits leave room for cross-platform antialiasing drift; a real layout
regression (moved bar, resized panel, missing control, changed hover/focus
state) is far above them. A missing baseline is also red: the gate never
creates a baseline silently outside `--update`.

On failure the gate writes `<name>.actual.png`, `<name>.diff.png` and
`report.json` to `$VOO_VISUAL_OUTPUT_DIR` (default: a temp directory), plus a
self-contained HTML report at `visual-report/index.html` with the baseline,
actual and diff images side by side and the pixel/SSIM numbers for every
failing screenshot. CI uploads both paths as the `visual-regression-diffs`
artifact. Open the report or the diff before deciding anything:

- unexpected difference → fix the UI, do not touch the baseline;
- intentional difference → update the baseline in the same PR and say why.

## Updating baselines

```sh
npm run test:visual:update   # rewrite every baseline from the current build
npm run test:visual          # must pass twice in a row
```

Update only after reviewing the change in the running editor. Commit the
baseline PNGs together with the code change that explains them. The full
baseline notes, including the update checklist, live in
[tests/visual-baselines/README.md](../../tests/visual-baselines/README.md).

A run takes roughly 20–40 seconds locally (two browser sessions, 20
screenshots); the gate prints its total runtime and stores it in
`report.json`.
