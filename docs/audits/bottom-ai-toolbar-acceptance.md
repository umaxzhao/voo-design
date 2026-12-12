# Bottom AI Toolbar Acceptance

Source spec: `docs/design/editor-ia-review.md` section 5.14 (commit `d68efcb6`).
Worktree: `umaxzhao/voo-bottom-ai-toolbar`.

## Checklist

| # | Section 5.14 item | State | Evidence |
| --- | --- | --- | --- |
| 1 | One BAT instance in the DOM at any time | Done (legacy testid) | `image_editor.jsx` mounts one `EditorContextualTaskBarSlot`; pages no longer mount it (`bottom_ai_toolbar_single_dock.test.jsx`). The element keeps `data-testid="editor-contextual-taskbar"`; the new `editor-bottom-ai-toolbar` alias is not adopted yet. |
| 2 | Docked above the zoom bar, no overlap and no viewport escape at 320x640 | Done | Docked style `bottom: 3.25rem`; narrow CSS clears the zoom/panel stack. `taskbar-mobile-reachability.e2e.mjs` checks the dock box inside 390x844 and 320x640 and no page overflow. |
| 3 | Zoom bar More renamed View options | Remaining | The zoom bar still uses `editor.taskbar.more`. |
| 4 | S0-S16 state matrix snapshot tests; `canvasInstance` is Instance, not Shape | Done (matrix assertions) | `bottom_ai_toolbar_state_matrix.test.jsx` covers 16 states (none, shape, path, text, image, group, multi, mask, frame, video, 3D, pixel, canvasInstance, adjustment, section, mixed); instance and adjustment now have their own contexts and no shape-only actions. The matrix asserts exact contexts and action sets rather than rendered snapshots. |
| 5 | The same AI action never appears in both AI menu and More | Done | The image AI group was removed from More; `selection_quickbar.test.jsx` asserts AI actions render in the AI menu and not in More. |
| 6 | Web AI ChatGPT/Gemini are not in the main action row | Done | Both now live in the AI menu's Web AI group. |
| 7 | Every disabled button has a title or tooltip explaining why | Partial | Busy/unsupported items with a known reason carry a title; several disabled AI actions still only have their label. |
| 8 | Action row is `role=toolbar` with roving tabindex and Left/Right/Home/End/Down/Esc | Done | One face action is tabbable; Left/Right wrap and Home/End jump, Down opens a menu trigger, and the menus own Esc/return-to-trigger (`bottom_ai_toolbar_roving_actions.test.jsx`, 390px e2e). |
| 9 | Menu Up/Down/Home/End/Esc, focus returns to the trigger | Done | Both the AI menu and More implement Up/Down/Home/End/Esc, and Esc returns focus to the owning trigger (`bottom_ai_toolbar_more_menu_keys.test.jsx`, 390px e2e). |
| 10 | Selection changes do not steal focus; a disappearing focused button has a fallback | Done | A removed focused action falls back to its segment, then More, then the first action; clicks elsewhere clear the record (`bottom_ai_toolbar_focus_fallback.test.jsx`, 390px e2e). |
| 11 | No horizontal scrolling; overflow goes to a menu | Done | The action row is `overflow-hidden`; a width-aware limit moves AI quick actions into the AI menu. Non-AI extras stay in More. |
| 12 | Colours, type scale, radius, focus ring pass `npm run lint:design` | Done | `node scripts/check-design.mjs` is clean on the changed source. |
| 13 | No transitions under `prefers-reduced-motion` | Remaining | The toolbar still uses its transition classes unconditionally. |

## Remaining Work

1. Rename the zoom bar's More trigger to View options and give it a distinct icon.
3. Give every disabled action a reason tooltip.
4. Honour `prefers-reduced-motion`.
5. Migrate the testid to `editor-bottom-ai-toolbar` with the legacy alias during the transition.

## Render Cost

Harness: `tests/unit/bottom_ai_toolbar_render_cost.test.jsx` renders the toolbar for 11
selection states (text, image, shape, path, frame, group, multi, video, 3D, masked
text, empty selection with a selection tool) and cycles them to 100 selection
changes, three batches, median reported.

| Measure | Before More dedupe | After More dedupe |
| --- | --- | --- |
| 100 selection changes | 36.8 ms | 38.3 ms |
| Per selection change | 0.37 ms | 0.38 ms |
| Toolbar renders | 100 | 100 |
| AI action elements per change | 5.2 | 5.2 |
| Duplicate AI items in the image More menu | 6 | 0 |

The timing difference is noise: the closed More menu was never in the measured
render path. The redundant group was the six AI actions rendered a second time
inside More whenever it opened; they now have a single home in the AI menu. The
toolbar has no memoized group boundaries, so every selection change renders the
single toolbar component once; no further group-level re-render skip was
measurable in the server renderer.
