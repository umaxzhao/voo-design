# Figma professional feel matrix

Date: 2026-12-09
Branch: `integration/editor-ui-fixes`

Every row is measured in a real Chromium editor session through the e2e
fixture; unit-only evidence is marked as such.

| Behaviour | Evidence | Status |
| --- | --- | --- |
| Four-corner scale and corner rotation | `four-corner-handles.e2e.mjs` | PASS |
| 6px handle / 2px ring | `selection_handle_visibility.test.js`, `container_selection_chrome.test.js` | PASS |
| Below 36px handles hidden and not hittable | `selection_handle_metrics.test.js`, `canvas-handle-boundary.e2e.mjs` (35 / 35.9 / 36 / 40) | PASS |
| No edge-midpoint or separate rotation handle | `four-corner-handles.e2e.mjs`, selection chrome tests | PASS |
| Smart alignment and equal-spacing snapping | `editor-snapping.e2e.mjs`, `smart_spacing_snapping.test.js` | PASS |
| Alt distance measurement | `alt_distance_guides.test.js` (unit); no direct browser assertion yet | PARTIAL |
| Object/layer bidirectional hover | `toolbar-hover-menu.e2e.mjs`; layer <-> canvas hover not directly asserted | PARTIAL |
| Double-click into group and deep selection | `canvas-double-click.e2e.mjs` | FAIL: title textarea never became visible |
| Frame / Section / instance selection semantics | `nested-placement`, `frame-*`, `cross-frame-first-click`, `frame-label-selection` | PASS |
| Numeric field drag and expressions | `inspector-controls.e2e.mjs`, `parameter-sliders.e2e.mjs`, `bounded_number_input_focus.test.jsx` | FAIL: Opacity spinbutton/slider contracts |
| Trackpad / touch / keyboard | `canvas-pan-modes.e2e.mjs`, `canvas-touch-pan.e2e.mjs`, `editor-shortcut-lifecycle.e2e.mjs` | PASS |

## Open gaps

1. `canvas-double-click`: after the gesture, `textarea[aria-label="title"]` is
   not visible within 30s.
2. `inspector-controls`: `#inspector-audit-host` has no Opacity spinbutton.
3. `parameter-sliders`: the Appearance section has no Opacity range slider. A
   first attempt added one, but a slider drag still created undo steps that did
   not return to the pre-drag value, so the change was reverted rather than
   shipped half-correct.
4. Alt distance measurement and layer/canvas hover need direct browser
   assertions.

No product behaviour was changed for the failing rows.

## Open product question

Should the inspector show disabled placeholder actions (mask, fill, stroke) when
nothing is selected? The current contract hides them; `selection-gated-controls.e2e.mjs`
pins that behaviour, so adding placeholders is a deliberate design decision, not a
regression fix.
