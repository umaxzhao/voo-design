# Release consolidation 3 - report

Working branch: `release/consolidate-3`, started from `release/consolidate-2`
(`99879dab`). Every local worker branch dated 2026-12-11 or later was merged
with `--no-ff`, smallest first. `main`, `integration/editor-ui-fixes`,
`consolidate/*` and `test/linux-acceptance-fixes` (active in T3) were not
touched, and nothing was deployed.

## Branches

30 local branches were candidates (`git for-each-ref --sort=-committerdate`,
cutoff 2026-12-11, exclusions above). 25 had commits missing from the release
branch and were merged; 5 were already in its history and were skipped.

| # | Branch | Diff vs merge base | Result |
|---|---|---|---|
| 1 | `umaxzhao/voo-baseline-full-tests` | 4 files, +111/-10 | conflict: 2 unit tests |
| 2 | `umaxzhao/voo-welcome-type-row` | 5 files, +244/-5 | conflict: module catalog |
| 3 | `umaxzhao/voo-skipped-tests-audit` | 6 files, +235/-70 | clean |
| 4 | `umaxzhao/voo-welcome-nav-clarity` | 8 files, +258/-107 | clean |
| 5 | `umaxzhao/voo-group-gradient-fixes` | 15 files, +574/-23 | conflicts: group bounds, frame-selection test |
| 6 | `umaxzhao/feat-offline-app-shell` | 9 files, +641/-2 | conflict: module catalog |
| 7 | `umaxzhao/voo-product-manager` | 1 file, +1240 | clean |
| 8 | `umaxzhao/voo-modality-aware-context` | 4 files, +1274/-21 | clean |
| 9 | `umaxzhao/voo-desktop-ux-qa` | 68 files, +1863/-153 | conflict: fill paint row |
| 10 | `editor/fig-roundtrip` | 39 files, +2045/-189 | conflicts: module catalog, figma effects |
| 11 | `umaxzhao/voo-perf-baseline` | 42 files, +2153/-120 | 6 conflicted files |
| 12 | `umaxzhao/voo-dogfood-qa` | 26 files, +2746/-48 | 4 conflicted files |
| 13 | `umaxzhao/voo-image-trace-lines` | 25 files, +2854/-67 | clean |
| 14 | `umaxzhao/voo-bottom-ai-toolbar` | 28 files, +2606/-428 | taskbar conflict |
| 15 | `umaxzhao/voo-agent-orchestration-qa` | 67 files, +3079/-73 | clean |
| 16 | `umaxzhao/voo-design-tool-designer` | 1 file, +3325 | clean |
| 17 | `umaxzhao/voo-mobile-ux-qa` | 79 files, +3274/-213 | 9 conflicted files |
| 18 | `umaxzhao/voo-web-ai-collab-qa` | 73 files, +3260/-300 | 6 conflicted files |
| 19 | `umaxzhao/feat-line-selection-image` | 92 files, +3922/-130 | 7 conflicted files |
| 20 | `skills-unified-list` | 22 files, +4800/-121 | conflict: docs README |
| 21 | `review/cn-styles-v2` | 222 files, +4822/-129 | 11 conflicted files |
| 22 | `umaxzhao/voo-qwen-svg-integration` | 66 files, +5086/-77 | 4 conflicted files |
| 23 | `umaxzhao/voo-crash-recovery-qa` | 46 files, +5938/-101 | 4 conflicted files |
| 24 | `umaxzhao/voo-community-style-taxonomy-2` | 150 files, +6998/-2308 | 18 conflicted files |
| 25 | `umaxzhao/voo-design-quality-eval` | 57 files, +21195/-130 | 2 conflicted files |

Skipped, already in the base (0 commits ahead): `rc/model-failure-audit`,
`rc/upscale-error`, `rc/voo-bot-quality`, `umaxzhao/quality-push`,
`umaxzhao/voo-visual-regression-gate`.

## Conflict resolutions

The recurring rule was "keep both": HEAD's newer behaviour stays, and the
branch's independent addition is grafted on.

- **Module catalog** (`scripts/editor-module-catalog.mjs`, 7 merges): kept
  HEAD's superset list and added every suite/path the branch introduced
  (`welcome-type-row`, mobile a11y suites, `offline-app-shell`, ...).
- **Taskbar** (`editor_contextual_taskbar.jsx`, several merges): kept the
  context-driven `aiToolGroups` rewrite and the segmented roving-focus row
  from the newer implementation, then re-added the branch features HEAD
  carried separately: the Vectorize mode/threshold/detail row (also in the AI
  menu), batch vectorize for an all-image multi selection, progress text, the
  Qwen SVG entry and the Unlimited SVG command. `fill_paint_row.jsx` kept
  HEAD's editable mixed-opacity field.
- **Group bounds**: HEAD's `groupBounds()` already unions `nodeAABB` (rotation
  and stroke overhang) and filters degenerate boxes, so it won over the
  branch's equivalent union; both frame-selection tests were kept.
- **Perf baseline**: kept HEAD's already-optimised byte writer and shared
  float scratch, its clamp-aware baseline for the figma transform (merged with
  the branch's hoisted terms), HEAD's `themeBackgroundOf` cache, and the
  branch's rAF pinch batching alongside HEAD's pinch inertia. Adjustments were
  unified on `NEUTRAL_ADJUSTMENTS` (the branch's identity-aware record) and
  the duplicate `deepFreeze`/`NEUTRAL_ADJUSTMENTS` copies were removed.
- **Mobile UX**: pinch inertia and rAF batching both kept; the comments
  layout uses the 768px breakpoint for both the launcher and the panel; the
  hex field got the IME guard from the branch; the hidden attachment input
  keeps its label and `tabIndex={-1}`; the free canvas keeps the branch's
  `role="application"` surface while the context menu uses its helper plus
  HEAD's focus-return invoker.
- **Web AI / agent panel**: kept HEAD's stale-document notice, retry/resume
  queue, edit-last-prompt and cancel-turn props together; the branch's
  context threading (`requireEditor(context)`) was kept in the tools while
  HEAD's new tools (`setInstanceProperty`, `updateComponentLayers`, vectorize
  mode validation) stayed.
- **Mobile edit sheet / comments / discussions**: kept HEAD's focus trap and
  modal semantics, the branch's reply-delete confirmation and thread keyboard
  navigation, and the larger 44px touch targets.
- **SVG import**: kept HEAD's textPath and dominant-baseline mapping; the
  default (alphabetic) baseline now uses the same `estimatedBaselineOffset`
  the exporter writes, so save/reopen no longer drifts.
- **Crash recovery**: kept the branch's `adjustmentsOmitted` format and the
  multi-draft recovery list, and kept HEAD's docs; the decoder now restores
  omitted adjustments *before* a deduplicated page is re-pointed at the root
  node array, which is what makes page copies round-trip.
- **Community styles / taxonomy**: kept HEAD's RetryableImage and dialog focus
  handling, and the branch's kind/sort filters, URL state, roving card focus
  and grouped empty state. The gallery count assertions were updated to the
  merged catalog (651 styles, 351 design styles, 300 systems).
- **cn-styles**: kept the 22 extra Chinese styles and the branch's gallery
  interactions; kept HEAD's brand cover images and `BRAND_REFERENCE_SETS`
  module; kept both test suites in the shared test files.

Repairs made after merges (all committed):

- `afde439a` restored the compiled Kiwi definition encoder after the generic
  writer had been kept twice under the same name.
- `169122ed` fixed the welcome dashboard closing tag, the kiwi generic-writer
  name and stale count/a11y expectations.
- `5a2e7b0` restored the page-copy adjustment decode order, the layers header
  markup and the shared UI contracts (FlatSelect accessible names are kept).
- `d97da0d` reconciled hex-field IME commits, the tool no-effect receipt (only
  enforced when a document can be verified) and the canvas-root normalisation
  expectations.

## Tests

Environment: `npm ci` was re-run after all merges (the lockfile was unchanged
by the merges), `dist` was built with `npm run pretest`. Full run:

`npx vitest run` -> **25 failed / 7675 passed** (7700 tests, 11 failed files).
The base `release/consolidate-2` run had 5 failed / 6631 passed; the branches
add 1064 tests.

| Classification | Tests | Files |
|---|---|---|
| Pre-existing on the base | 5 | `editor-check-plans` (2), `integration-conflict-regressions`, `secondary_toolbars_removed`, `browser-wait-policy` |
| Environment-dependent | 1 | `adversarial_isolation_electron_safety` needs `VOO_LEAK_CHECK_PATH`; it passes 8/8 with `VOO_LEAK_CHECK_PATH=/Volumes/TD/Projects/voo_design` |
| Cross-branch SVG clip/mask round-trip | 9 | `format_roundtrip_qa` (graphic-*.svg: one clip group is exported once but referenced by both a mask and a clip-path, so reimport materialises its base rect twice and an alpha mask) |
| Cross-branch SVG text conventions | 6 | `svg_text_decoration_vertical_qa` (4), `svg_tspan_runs`, `svg_text_import` (underline import, multi-column tspan merge and the alphabetic baseline offset are not agreed between the text branches) |
| EditorTooltip coverage audit | 4 | `disabled_title_tooltip_coverage` (3), `enabled_title_tooltip_coverage` (1); the audit expects every icon-only `title` button to be wrapped, and 19 remain unwrapped after the merges |

Related tests after each group of five merges: 8 files / 157 tests (batch 1,
one needs `dist`), 30 files / 230 tests (batch 2), 40 files / 292 tests (batch
3), 26 files / 264 tests (batch 4), 35 + 13 files / 172 + 146 tests (the two
largest merges), all green except the known base failures.

## Remaining work

- Reconcile the SVG clip/mask export/import (dedupe a clip path referenced by
  both `mask` and `clip-path`) and the text branch conventions (imported
  underline, multi-column vertical tspan merging, baseline estimate).
- Finish the EditorTooltip wrapping audit (19 icon-only title buttons in 12
  component files).
- The four pre-existing base failures are untouched.

No branch was merged into `main`, and nothing was deployed.

## Round 3 - finishing the merge and the full Mac run

Started from `e25f57d1c` (the previous round's local HEAD, 27 commits ahead of
the pushed `a1a2bfeca`). `origin/release/consolidate-3` is an ancestor, so the
first push was a plain fast-forward (`a1a2bfeca..fadc3ff1d`), no force.

### Branches merged this round

| Branch | Diff vs HEAD | Result |
|---|---|---|
| `fix/visual-qa-a11y` | 4 files, +5/-5 | conflict in `info_hint.jsx`: kept HEAD's neutral-400 and the branch's 11px floor |
| `codex/voo-homepage-gallery` | 6 files, +96/-194 | conflict in `docs/quality-progress.md`: kept both appended sections |
| `fix/welcome-cover-retry` | 4 files, +63/-7 | conflict in the module catalog: kept HEAD's superset list and added `welcome-cover-retry` |
| `fix/tab-hide-panels` | 3 files, +102/-32 | resolved to HEAD: `7faea0511` deliberately lets Tab move focus and moved panel toggling to Cmd/Ctrl+backslash, so the branch's Tab capture is superseded |

Already contained (patch-equivalent, `git cherry` shows them applied):
`fix/agent-composer-model-left`, `fix/text-edit-shadow`, `work/fig-fidelity`.

Skipped:

- Branches checked out in other worktrees (`interaction/consolidate-3-fixes`,
  `editor/fig-roundtrip-3`, `skills-unified-list`, `ui5-consolidate`,
  `review/cn-styles-v2`, `review/cn-styles`, `codex/savant-contest-readme`,
  `codex/subq-cloud-editor`), per the task's worktree exclusion.
  `codex/voo-homepage-gallery` was also in a (stale, 2026-12-10) Codex
  worktree but both handoff notes asked for it to be finished, so it was
  merged.
- `rc/pptx-native-sync` and `tmp/pr161-merge`: their only new commits are
  main-side merges (they would bring `main` into the release branch).
- `/tmp/preserved-other-work` was not applied; it holds a saved index of the
  interrupted merge and the merged catalog now covers the same suites.

Related tests after these merges: 5 files / 26 tests green
(`load_project_cover`, `use_editor_shortcuts_tab`, `dark_surface_text_contrast`,
`icon_contrast`, `locale_theme_contrast`).

### Round 3 fixes and final full run

Also merged this round: `umaxzhao/voo-fig-image-mask-fidelity` (`cea7db551` on
top of the already-merged `e64f602eb`; conflicts in the FIG scene nodes/paints
kept both HEAD's neutral-adjustments sharing and the branch's image-stroke and
filter mapping), and origin's `9d863a1ec` (agent sign-in prompt) by a plain
merge so the push stays a fast-forward.

Fixes after the first round-3 full run (25 failed / 7713 passed):

- `a1ba405b1` offline-shell test aligned with the versioned worker (the test
  imported an older API that no longer exists), the welcome mobile breakpoint
  unified on the shared 768px cutoff, and the gradient-handle mock completed
  (`closePath`).
- `6e6cdc782` SVG clip/mask: a clipPath (with its mask region and element box)
  is now resolved once per import, so the shared clip base no longer
  reimports as a duplicate layer; mask regions are created stroke-free. This
  closes the 9 round-trip failures.
- `45472922d` SVG text: `text-decoration` underline is now imported, the text
  directly under `<text>` is no longer dropped when tspans follow, and
  vertical-rl columns (dx-stepped tspans) merge into one text block. This
  closes the 4 vertical round-trip failures. The exporter subtracts
  `VERTICAL_TEXT_RASTER_OFFSET` (0.5px) and writes the vertical inline start,
  so the imported y differs from the node y by that offset plus the baseline
  conversion; the QA expectation was updated to state this.
- `30fc6b94e` browser wait policy: the 7 async `waitForFunction` predicates
  from the merged e2e suites preload their module once and poll a synchronous
  condition.
- `74b37e431` pre-existing base failures: restored
  `tests/e2e/editor-grid-panels.e2e.mjs` (adapted to Cmd/Ctrl+backslash, since
  HEAD deliberately leaves Tab to focus navigation), classified the 20 orphan
  browser suites in the catalog, and updated the secondary-toolbars test to
  the current contract (alignment actions live in the properties panel).

`npm ci` was run this round (fresh worktree). Final full run on the merged
HEAD: `npm run pretest`, then `npx vitest run` -> **1 failed / 7743 passed**
(7744 tests). The single failure is
`adversarial_isolation_electron_safety`, which throws unless
`VOO_LEAK_CHECK_PATH` is set; rerun with
`VOO_LEAK_CHECK_PATH=/Volumes/TD/Projects/voo_design` passes 8/8. It is an
environment dependency, not a regression.

Skipped this round: branches checked out in other worktrees
(`interaction/consolidate-3-fixes`, `editor/fig-roundtrip-3`,
`skills-unified-list`, `ui5-consolidate`, `review/cn-styles-v2`,
`umaxzhao/voo-visual-regression-gate` whose new commits also merge `main`,
`codex/savant-contest-readme`, `codex/subq-cloud-editor`,
`rc/export-2026-12-09`), the local `release/consolidate-3` ref in the
consolidate-2 worktree (same release line, carries those worktree branches),
`rc/pptx-native-sync` and `tmp/pr161-merge` (their only new commits merge
`main`), and `review/cn-styles` (superseded by the already-merged v2).
`fix/agent-composer-model-left`, `fix/text-edit-shadow` and `work/fig-fidelity`
are patch-equivalent to commits already in HEAD (`git cherry`).

The other worktree's local `release/consolidate-3` (23 commits, including the
worktree branches above) will need a normal merge of origin once this push
lands; it was not merged here because those branches were excluded.
