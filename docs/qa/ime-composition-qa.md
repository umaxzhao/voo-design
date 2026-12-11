# IME composition in the text overlay

Date: 2026-12-10. Test: `tests/unit/ime_composition_overlay.test.js`.
Harness: `tests/fixtures/ime/` mounted through a temporary Vite server in
Playwright Chromium, driven with synthetic `CompositionEvent` / `InputEvent`
sequences (pinyin `ni` → `你`).

## Result

| Behaviour | Before | After |
| --- | --- | --- |
| composed text visible while composing | yes, the native textarea shows `ni` / `你` | unchanged |
| uncommitted pinyin pushed to the canvas node | yes: `onUpdate("ni")`, `onUpdate("你")` | suppressed until `compositionend` |
| commit after `compositionend` | could duplicate on the trailing input event | exactly one `onUpdate("你")` |
| placeholder replaced | yes, the textarea selects `占位` on mount | unchanged, final value is `你` |
| Escape cancels | keydown was ignored while composing | cancel flag restores the pre-composition value and a late `compositionend` cannot commit `ma` |
| candidate window near the caret | native browser/OS behaviour | unchanged; the test asserts the caret is at the composition end and its measured x is inside the textarea |
| undo after commit | native edit/undo works but was not covered | test inserts `X` natively, undoes it, and sees the value/React updates return to `你` |
| commit on blur | yes | unchanged, `onCommit("你")` once |

## Limits

- The OS candidate window itself is not observable from Playwright; the test
  checks the caret position it anchors to.
- A synthetic composition cannot create a real IME undo entry, so undo is
  exercised with a native edit after the composition commit.
- Real IME behaviour still depends on the OS and browser; this covers
  Chromium with synthetic events.

## Other text inputs

Harness: `tests/fixtures/ime/inputs.html` (rename, agent composer, find/replace,
hex field), test: `tests/unit/ime_inputs_composition.test.js`.

| Input | Uncommitted text leaking | Duplicate notify after compositionend | Escape during composition | Result |
| --- | --- | --- | --- | --- |
| Layer rename | no: uncontrolled input, no live onChange | no | guarded; the IME cancels first, a later Escape cancels the rename | already OK, now uses the shared guard |
| Agent composer | no: pinyin only updates the local prompt; no dispatch | no: one dispatch on a real Enter after typing | did not close | fixed: keyCode 229 guard + compositionend value sync |
| Find / replace search | was leaking: the editor selection followed pinyin matches | one match report after composition | was closing the search bar | fixed: Escape/Enter guard, selection effect suppressed while composing, compositionend sync |
| Property value field (hex) | no commit until blur | n/a | Enter was blurring/committing the pinyin; Escape did nothing | fixed: composition guard, Escape reverts and blurs |

Shared guard: `src/shared/ime.js` (`isComposingEvent`) treats
`nativeEvent.isComposing`, `event.isComposing` and keyCode 229 alike.

## Parameterised regression e2e

Test: `tests/unit/ime_regression_e2e.test.js` (`it.each`, six inputs).

| Input | No uncommitted text applied | One final effect | Escape during composition |
| --- | --- | --- | --- |
| Canvas overlay | yes | one `onUpdate("你")` | cancels the composition, no update |
| Layer rename | yes | one rename commit (cancelled) | keeps the input focused |
| Agent composer | yes | one dispatch after the real Enter | does not close |
| Find / replace search | yes | one match report | does not close |
| Property hex field | yes | one `#aabbcc` commit | does not blur or commit |
| Frame size field | yes | one size commit | does not blur or commit |
