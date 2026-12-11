# Release consolidation 2 - report

Branch: `release/consolidate-2`, started from `origin/integration/editor-ui-fixes`
(`75d6d399`) and pushed to `origin`. Final head after the report commit is the
tip of that branch; the last code commit is `92a70bf8`.

## Branches merged (small first)

| # | Branch | Diff vs base | Result |
|---|---|---|---|
| 1 | `umaxzhao/video-seek-determinism` | 1 file, +19/-3 | clean |
| 2 | `umaxzhao/video-contention-yield` | 2 files, +120/-1 | conflict: `storyboard_assembly.js` |
| 3 | `umaxzhao/video-frame-yield` | 4 files, +95/-5 | conflict: `scene-video-export.js` |
| 4 | `umaxzhao/hevc-ui-guard` | 5 files, +32/-5 | clean |
| 5 | `umaxzhao/video-seek-fallback` | 6 files, +50/-3 | conflicts: taskbar, 2 i18n files |
| 6 | `umaxzhao/tauri-contention` | 6 files, +215/-6 | clean |
| 7 | `work/fig-fidelity-pr` | 14 files, +479/-21 | conflicts: quality-progress, module catalog |
| 8 | `work/native-gpui-tiles` | 9 files, +2106/-99 | conflict: quality-progress |
| 9 | `umaxzhao/r7-storyboard-evidence` | 20 files, +883/-57 | clean |
| 10 | `umaxzhao/video-determinism-evidence` | 14 files, +2557 | clean |
| 11 | `umaxzhao/contention-runner` | 39 files, +3337/-16 | conflicts: scene-video-export, storyboard_assembly |
| 12 | `umaxzhao/voo-visual-regression-gate` | 157 files, +7524/-307 | 19 conflicted files |

Skipped: `work/native-gpui-editor` - already merged into the base (0 commits ahead).
`main` and `integration/editor-ui-fixes` were not touched.

## Conflict resolutions

- **#2 `storyboard_assembly.js`**: kept both - `waitWhilePaused` pause point and the
  branch's `waitUntilVisible` hidden-tab wait, called in sequence.
- **#3 `scene-video-export.js`**: kept integration's `EXPORT_VIDEO_CHANGED` document
  guard together with the branch's yield/progress instrumentation.
- **#5 `editor_contextual_taskbar.jsx`**: kept the branch's
  `SEEK_PRESENT_FALLBACK_MS` presentation fallback and integration's richer error-key
  mapping (incl. `unsupportedVideo`). **i18n en/zh**: kept integration's
  `storyboard.error.unsupportedVideo` strings.
- **#7 `docs/quality-progress.md`**: kept both sections. **`editor-module-catalog.mjs`**:
  union of suites - integration list plus `figma-fidelity-visual`.
- **#8 `docs/quality-progress.md`**: kept both sections.
- **#11 `scene-video-export.js`**: kept the document guard. **`storyboard_assembly.js`**:
  kept both parameter sets (`quality`, `videoCodec`, `audioCodec`) and the
  quality-aware bitrate.
- **#12 `voo-visual-regression-gate`**:
  - Code files kept integration's side where it was a superset: `agent_skills_settings.jsx`
    (a11y attrs + `onChange`), `editor_contextual_taskbar.jsx` (seek fallback),
    `editor_layers.jsx` (pointer enter/leave), `scene-video-export.js` (document guard),
    `error_text.js` (matting/upscale keys), `storyboard_assembly.js` (quality/audio params),
    `src-tauri/src/main.rs` (tests and native editor launcher/menu).
  - `docs/quality-progress.md`: kept integration sections plus the branch's
    "minimal viable plan" note. `docs/audits/figma-feel-matrix.md` and
    `scripts/editor-module-catalog.mjs`: kept integration's superset.
  - `deliverables/windows-storyboard-acceptance/*` (7 files): kept integration's newer
    acceptance run; `MANIFEST.sha256` verifies with 0 mismatches.
  - `tests/e2e/presentation-export-{full-,}matrix.e2e.mjs`: kept integration's versions
    (CDP external-memory measurement, updated fallback expectations).
  - **Merge bug found**: `src/canvas/editor/editor_engine_render.js` auto-merged with a
    duplicate `spatialIndex` parameter (both sides added it at different positions).
    This broke 6 test suites plus `module-import-integrity`. Fixed in `92a70bf8`.

## Tests

- After the first 5 merges: 5 related unit files, 28 tests passed.
- After merges 6-10: 5 related unit files, 32 tests passed.
- Full `npx vitest run` after all merges: 11 failed / 6571 passed, plus 6 suites that
  could not load. After the duplicate-parameter fix and building `dist`
  (`npm run pretest`): **5 failed / 6631 passed**.
- Remaining failures, all reproduced unchanged on `origin/integration/editor-ui-fixes`
  in a separate worktree (so none is caused by this consolidation):
  - `tests/unit/browser-wait-policy.test.js` (1) - upstream
    `tests/e2e/close-unsaved-prompt.e2e.mjs:33` polls with an async predicate.
    Classification: upstream test-quality bug.
  - `tests/unit/editor-check-plans.test.js` (2) and
    `tests/unit/integration-conflict-regressions.test.jsx` (1) - the module catalog
    references browser suite `editor-grid-panels`, which does not exist on the base
    either. Classification: upstream missing file.
  - `tests/unit/secondary_toolbars_removed.test.jsx` (1) - the properties panel still
    renders alignment buttons. Classification: pre-existing upstream regression.
- Environment notes: `node_modules` was missing (`npm ci`, 586 packages).
  `adversarial_isolation_electron_safety` needs a built `dist`; it passes after
  `npm run pretest`.

## Conclusion

The release branch is publishable as a consolidation of the 12 worker branches:
every failure left in the full suite predates this consolidation on the integration
branch. The only merge-induced breakage (duplicate parameter) was fixed and verified.
