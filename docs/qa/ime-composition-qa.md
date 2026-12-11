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
