# Online editor smoke acceptance

Date: 2026-12-09
Branch: `integration/editor-ui-fixes`
Source HEAD when written: `f3af35e0`
Live editor entry checked: `assets/index-B3IGe7Xn.js` (https://voo.run/editor/)

## What is verified

| Area | Evidence | Result |
| --- | --- | --- |
| Workflow syntax | `actionlint v1.7.12` on `deploy-editor.yml` and `online-editor-smoke.yml` | pass, no findings |
| Deploy boundary | `tests/unit/deploy_workflow_boundary.test.js` | 3 passed |
| CI build | https://github.com/umaxzhao/voo-design/actions/runs/48276913762 | success on `f3af35e0` |
| CI unit log | same run | `image_edge_crop` 7, `selection_handle_visibility` 7, `selection_handle_metrics` 3 passed |
| Full unit suite | `npm test` | 6279 passed / 6 failed, all in other sessions' in-progress work |
| Live smoke | 10 checks against https://voo.run/editor/ | 10 / 10 passed |

The deploy boundary test pins:

- `deploy` requires `deploy_enabled`, `refs/heads/main`, and a non-PR event.
- `online-smoke` requires `deploy` and has no bypassing `if`.
- `online-editor-smoke.yml` has only `workflow_dispatch`, no push/PR trigger and no deploy step.

The live smoke runs each check in a fresh browser context with hardcoded
documents; its Figma fixture is generated in an OS temp directory and removed
afterwards. It does not read a local project.

Live checks (10): Frame child/surface selection, Space and middle pan, keydown
listener non-accumulation, undo, multi-Group reparent, four-corner handles,
two-finger touch pan, the 36px handle boundary, accessibility (tooltip
role/`aria-describedby`, shortcut focus, 62 focusable AX nodes with 0 unnamed),
active-island toggling, Figma import, community catalog (629 cards / 300 brands /
300 WebP srcSet), Alt Group copy.

### 36px handle boundary

Paint and hit testing share `selection_handle_metrics.js`:

- 35 and 35.9px: the invisible corner does not resize.
- 36 and 40px: the corner resizes normally.
- Unmeasurable (NaN) spans are non-blocking so image-edge crop keeps working.

`canvas-handle-boundary.e2e.mjs` covers 35/35.9/36/40 in a real browser and the
online smoke re-checks 35/35.9/36.

## What is NOT verified

The GitHub Actions `online-smoke` job has not executed.

- In run `48276913762`, `deploy` and `online-smoke` are **skipped**: the run was
  a `workflow_dispatch` on `integration/editor-ui-fixes`, and the deploy job
  requires `refs/heads/main`.
- Skipping deploy is correct for a non-production ref, but it is **not**
  production acceptance.
- `workflow_dispatch` for `online-editor-smoke.yml` still returns HTTP 404 until
  that workflow exists on the default branch.

The 10/10 live smoke above was run manually against the deployed site, not by
GitHub CI. This report must not be read as "CI passed the online smoke". Real
GitHub execution requires the owner to merge the workflow to `main`; after that
the post-deploy job or a manual dispatch can run it.

## Remaining unit failures (owned elsewhere)

- `component_property_apply.test.js` - untracked in-progress feature (3)
- `voo_design_skill_migration.test.js` - untracked in-progress feature (3)

They are not implemented or skipped here. No failure remains in this scope.
