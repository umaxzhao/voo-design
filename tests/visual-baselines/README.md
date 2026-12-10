# Visual regression baselines

Committed PNG baselines for `scripts/visual-regression.mjs`, the visual gate
for the key editor surfaces (R8 phase 1).

## What is captured

One fixed fixture document (`tests/fixtures/visual-regression/document.json`)
at a fixed desktop viewport (1440×900), plus one 390×844 mobile page. Every
screen is captured in both editor themes (`dark` is the app default, `light`
is the chrome option), so the suite has 20 baselines:

| Surface | Baselines |
| --- | --- |
| Editor with the fixture document, nothing selected | `editor-main.{dark,light}.png` |
| Main toolbar with the Text tool hovered | `toolbar-button-hover.{dark,light}.png` |
| Layer row name focused from the keyboard | `layer-row-focus-visible.{dark,light}.png` |
| Properties inspector with the fixture card selected | `properties-panel.{dark,light}.png` |
| Contextual AI toolbar with the AI prompt expanded | `contextual-ai-toolbar.{dark,light}.png` |
| Settings drawer (guest avatar masked) | `settings-drawer.{dark,light}.png` |
| Export dialog opened from the title bar | `export-dialog.{dark,light}.png` |
| Export dialog with the primary button focused | `export-dialog-primary-focus.{dark,light}.png` |
| Community gallery, Design Styles tab | `community-gallery.{dark,light}.png` |
| Editor at a 390px-wide mobile viewport | `editor-mobile-390.{dark,light}.png` |

The mobile state runs in its own browser page at 390×844: changing the
viewport of a loaded page leaves the WebGL canvas surface stale, so a resize
would capture an empty canvas instead of the fixture.

Third-party images are replaced with a local placeholder and every
non-editor network request is blocked, so the screenshots never depend on
the network or on remote artwork changing.

## Run it

```sh
npm run test:visual          # compare; exits 1 on a regression
npm run test:visual:update   # accept the current look and rewrite baselines
```

The gate prints the pixel difference rate and the windowed SSIM for every
screenshot, then the total runtime (about 20–40 seconds locally). On failure it
writes `<name>.actual.png`, `<name>.diff.png` and `report.json` to
`$VOO_VISUAL_OUTPUT_DIR` (default: a temp directory), and a self-contained
`visual-report/index.html` with the baseline, actual and diff images side by
side plus the metrics for each failing screenshot. CI uploads both paths as
the `visual-regression-diffs` artifact.

## When and how to update

Update only for an intentional visual change:

1. Make the UI change and review it in the running editor.
2. `npm run test:visual` and confirm the failures are the screens you meant
   to change.
3. `npm run test:visual:update` to rewrite the affected baselines.
4. `npm run test:visual` twice in a row: both runs must pass.
5. Commit the baselines with the code change and mention them in the PR.

Never update a baseline just to make a red gate green: diff the image first
and decide whether the old or new look is correct.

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

The CI job in `.github/workflows/deploy-editor.yml` runs on `macos-latest`
because these baselines were captured on macOS. If you move the job to
another platform, regenerate the baselines there first.
