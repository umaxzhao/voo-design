# Online editor smoke acceptance

Date: 2026-12-09
Branch: `integration/editor-ui-fixes`
Source HEAD when written: `ea03e12a`
Live editor entry checked: `assets/index-KaQtg6KC.js` (https://voo.run/editor/)

## What is verified

| Area | Evidence | Result |
| --- | --- | --- |
| Workflow syntax | `actionlint v1.7.12` on `deploy-editor.yml` and `online-editor-smoke.yml` | pass, no findings |
| Deploy boundary | `tests/unit/deploy_workflow_boundary.test.js` | 3 passed |
| Full unit suite | `npm test` | 6235 passed / 7 failed, all in other sessions' in-progress work |
| Live smoke command | `VOO_SMOKE_URL=https://voo.run/editor/ npm run smoke:online` | 7 / 7 checks passed |

The deploy boundary test pins:

- `deploy` requires `deploy_enabled`, `refs/heads/main`, and a non-PR event.
- `online-smoke` requires `deploy` and has no bypassing `if`.
- `online-editor-smoke.yml` has only `workflow_dispatch`, no push/PR trigger and no deploy step.

The live smoke runs each check in a fresh browser context with hardcoded
documents; its Figma fixture is generated in an OS temp directory and removed
afterwards. It does not read a local project.

Checks: Frame child/surface selection, Space and middle pan, keydown listener
non-accumulation, undo, multi-Group reparent, four-corner handles, active-island
toggling, Figma import, community catalog (629 cards / 300 brands / 300 WebP
srcSet), Alt Group copy.

## What is NOT verified

The GitHub Actions run of `online-smoke` has not executed.

- `workflow_dispatch` for `online-editor-smoke.yml` returns HTTP 404 until that
  file exists on the default branch.
- The latest main runs of `deploy-editor` completed with `deploy` skipped, so no
  post-deploy smoke ran:
  - https://github.com/umaxzhao/voo-design/actions/runs/48262311828
  - https://github.com/umaxzhao/voo-design/actions/runs/48259779567

This report must not be read as "CI passed". Real GitHub execution requires the
owner to merge the workflow to `main`; after that the post-deploy job or a manual
dispatch can run it.

## Remaining unit failures (owned elsewhere)

- `component_property_apply.test.js` - untracked in-progress feature
- `voo_design_skill_migration.test.js` - untracked in-progress feature
- `windows_acceptance_verifier.test.js` - Windows acceptance wrapper

They are not implemented or skipped here.
