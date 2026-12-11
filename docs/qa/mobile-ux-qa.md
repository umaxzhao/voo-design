# Mobile UX QA - hosted editor (voo.run/editor)

- **Date:** 2026-12-10 (UTC)
- **Target:** live web editor at https://voo.run/editor/ (asset revision `assets/index-DSMhAfRC.js`)
- **Devices:** iPhone 13 emulation (390x844, DPR 2, touch) as the primary profile; Pixel 7 emulation (412x915) for a spot check
- **Tooling:** Playwright 1.65.2 with headless Chrome; touch gestures driven through CDP `Input.dispatchTouchEvent` (same technique as `tests/e2e/canvas-touch-pan.e2e.mjs`)
- **Session:** anonymous guest project ("Design 1"). No login was needed, so no Chrome profile was copied and no credentials were read or recorded.
- **Evidence:** `docs/qa-evidence/mobile-ux-qa/` (screenshots plus `results-iphone-13.json` and `results-pixel-7.json`)

## Result summary

| Suite | Checks | PASS | FAIL | Partial |
| --- | ---: | ---: | ---: | ---: |
| iPhone 13, 390x844 (full) | 41 | 32 | 8 | 1 |
| Pixel 7, 412x915 (spot: overflow, tools, pinch, settings) | 5 | 5 | 0 | 0 |
| **Total** | **46** | **37** | **8** | **1** |

There is **no horizontal document overflow** in any state tested at either width (`document.documentElement.scrollWidth === innerWidth` for welcome, editor, tools sheet, settings and export states). The failures below are interaction, hit-area and accessibility issues, not layout breakage.

## Most severe issues

1. **Tab is swallowed in the editor and even inside the settings drawer.** A `keydown` for Tab is `defaultPrevented`, focus stays on `<body>` for 12 consecutive presses, and the same happens inside the settings drawer (0/6). With an external keyboard there is no way to reach any control or visible focus indicator (see `iphone-13-K1-fail.png`, `iphone-13-K5-fail.png`).

2. **The primary mobile editing surface is far below the 44px target size.** All 32 audited controls in the mobile edit sheet are under 44x44: tool buttons and undo/redo are 32x32, layer rows are 28px tall, eye/lock buttons are 20x20, X/Y/W/H inputs are 28px tall and color swatches are 20x20. The titlebar has 4/5 controls under 44 and the welcome screen 3/18 (see `iphone-13-P3-fail.png`, target table below).

3. **There is no long-press context menu on the canvas.** Holding one finger on a shape for 900ms opens no menu and does not change selection. The source only implements `onContextMenu` on layer rows, so there is no touch equivalent of right-click on the canvas (see `iphone-13-T7-fail.png`).

4. **The save indicator never reaches "Saved" in the browser build.** After any edit the status stays "Unsaved" for 30s and longer even though the document is persisted as a crash-recovery draft and restored after reload (`voo-crash-recovery` IndexedDB, node kinds `["rect","text","image"]` before and after reload). The indicator is misleading; users cannot tell that their work is (or is not) durable.

5. **Several overlays still expose sub-44px controls.** The export dialog has 8/17 buttons under 44px wide (format chips 36-43x44), the design-bot menu has 7/14 (pin buttons 28x28), and after collapsing the agent panel the FAB is covered by the tools sheet, so it cannot be reached until the sheet is closed (`iphone-13-P9-fail.png`).

## 1. First-screen layout

| ID | Check | Result | Evidence |
| --- | --- | --- | --- |
| W1 | Welcome screen has no horizontal overflow (390px) | PASS | `innerWidth=390, scrollWidth=390, scrollX=0`; `iphone-13-welcome.png` |
| W2 | Welcome primary actions are present (prompt, create, project switcher, settings, 8 category chips) | PASS | `{prompt:1, create:1, switcher:1, settings:1, categories:8}` |
| W3 | Welcome controls meet 44px target size | FAIL | 3/18 below 44: Back to canvas 100x28, project switcher 127x28, More actions 36x36 |
| W4 | Prompt accepts text and category chips select | PASS | typed value read back; Poster chip `aria-checked=true` |
| E1 | Editor has no horizontal overflow | PASS | `innerWidth=390, scrollWidth=390`; `iphone-13-editor-initial.png` |
| E2 | Canvas is visible and usable with the agent sheet open | PASS | canvas 386x433 at y=44; agent sheet 265px tall at y=573 |
| E3 | Editor chrome exposes project switcher, tools, comments, more, settings | PASS | all five present |
| E4 | Editor titlebar controls meet 44px target size | FAIL | 4/5 below 44: Home 100x28, switcher 93x28, More actions 36x36, Settings 36x36 (comments is 48x48) |

The mobile layout is a bottom-sheet model: titlebar at the top, canvas in the middle, agent panel or tools sheet at the bottom. It adapts cleanly to 390px and 412px.

## 2. Touch interactions

| ID | Check | Result | Notes |
| --- | --- | --- | --- |
| T1 | One-finger drag moves a shape | PASS | screen delta exactly (50, 40) at zoom 1 |
| T2 | Two-finger pinch zooms the canvas | PASS | `zoom 0.5510 -> 1.6530` (x3.00) |
| T3 | Two-finger pan moves the viewport | PASS | artboards-layer transform moved +40/+30; the per-page engine `getViewport()` intentionally stays local in multi-page mode (see correction below) |
| T4 | One-finger drag on empty canvas starts a marquee with Select tool | PASS | marquee selected `rect-1` |
| T5 | Hand tool one-finger drag pans the canvas | PASS | artboards-layer transform moved +40/+30 with tool `hand` |
| T6 | Double-tap on a text layer enters text editing | PASS | a textarea appears and the text layer is in edit mode |
| T7 | Long-press on a shape opens a canvas context menu | FAIL | no visible `[role=menu]` after 900ms; selection unchanged |
| T8 | Long-press on a layer row opens the layer menu | PARTIAL | no menu in headless CDP; the row only implements `onContextMenu`, which touch long-press did not synthesize here, so it cannot be confirmed either way |
| T9 | Two-finger tap performs undo | PASS | shape moved from (525,85) to (564,104), then back to (525,85) |
| T10 | Canvas gestures do not scroll or zoom the page itself | PASS | `scrollX=0, scrollY=0, visualViewport.scale=1` |

Correction (2026-12-10, follow-up): the first pass measured `window.__vooEditor.getViewport()` and reported T3/T5 as failures. In multi-page mode the shared camera is applied as a CSS transform on `[data-testid="editor-artboards-layer"]` while the per-page engine viewport stays local, so that was the wrong assertion target. Re-measured against the layer transform (hosted build and local e2e), both gestures move the canvas by the finger delta. Regression coverage for hand-tool pan and pinch-then-pan was added to `tests/e2e/canvas-touch-pan.e2e.mjs`.

Minimal repro for T7: select a shape on the canvas, hold one finger on it for ~1s: no menu appears.

## 3. Panels

| ID | Check | Result | Notes |
| --- | --- | --- | --- |
| P1 | Tools sheet opens with tool row, undo/redo, layers and properties | PASS | 12 tools + both panels; `iphone-13-tools-sheet-empty.png` |
| P2 | Tool row scrolls so every tool is reachable | PASS | row `scrollWidth=406 > clientWidth=283`, `overflow-x: auto`; eyedropper moved from x=390 to x=267 after scrolling |
| P3 | Mobile edit-sheet controls meet 44px target size | FAIL | 32/32 below 44 (see target table); `iphone-13-tools-sheet-selection.png` |
| P4 | Layers list shows nodes and a row tap selects | PASS | tapping "Ellipse 1" selected `ellipse-1` |
| P5 | Properties X field edits the selected node | PASS | typing 150 set node x=150 |
| P6 | Layer visibility toggle hides the node | PASS | `visible=false` after tapping the eye |
| P7 | Split handle touch-drag resizes the canvas/agent split | PASS | agent sheet 265px -> 377px; handle itself is only 18px tall |
| P8 | Collapse panel hides the agent sheet and exposes the FAB | PASS | panel 1 -> 0, FAB present |
| P9 | Bot FAB reopens the agent panel | FAIL (minor) | After collapsing, the tools sheet covers the FAB, so it is not reachable until the sheet is closed; a clean-flow retest reopened the panel successfully. `iphone-13-P9-fail.png` |

Layers and properties are shown side by side (5/12 and 7/12 columns) and stay readable at 390px. The tool row intentionally overflows horizontally and scrolls.

## 4. File import/export, save, AI panel, settings

| ID | Check | Result | Notes |
| --- | --- | --- | --- |
| F1 | PNG export downloads a file | PASS | `Design 1.png`; sample kept as `iphone-13-export-sample.png` |
| F2 | Export dialog fits the viewport and exposes all formats | PASS | dialog 256x673 at x=67 (right edge 323 < 390); all 10 formats + 1x/2x/3x present; 8/17 buttons are under 44px wide (text chips such as SVG 36x44, 1x 38x44); `iphone-13-export-dialog.png` |
| F3 | Import a PNG through the More menu and place it | PASS | node count 2 -> 3, new `image` node. The native `showOpenFilePicker` path cannot be automated headless, so the input fallback was exercised |
| F4 | Edits persist across reload (crash draft / project reopen) | PASS | `["rect","text","image"]` restored after reload; save status stayed "Unsaved" |
| F5 | AI composer accepts input and send state toggles | PASS | typed text read back, Send enabled once non-empty |
| F6 | Bot menu opens and Escape closes it | PASS | 7/14 menu controls under 44 (pin buttons 28x28) |
| F7 | Model pill opens the model menu | PASS | menu visible, Escape closes |
| F8 | Settings drawer opens, fits and closes | PASS | 366x760 at x=12; 0/22 controls under 44; `iphone-13-settings-drawer.png` |
| F9 | Settings tabs switch content and Escape closes | PASS | content changes on the AI Bot tab; Escape closes |

Save behavior detail: the status text stays "Unsaved" in the web build, but the document is written to the crash-recovery store and restored on reload (also re-opening the last project automatically). The visible indicator never communicates that.

## 5. Keyboard (external keyboard)

| ID | Check | Result | Notes |
| --- | --- | --- | --- |
| K1 | Tab moves focus through the editor UI | FAIL | 0/12 presses moved focus; Tab `keydown` is `defaultPrevented`; active element stays BODY |
| K2 | Focused controls show a visible focus indicator | FAIL | only 0/10 controls could be focused at all because Tab is swallowed |
| K3 | Escape closes the settings drawer | PASS | drawer 1 -> 0 |
| K4 | Escape closes the tools sheet | PASS | sheet 1 -> 0 |
| K5 | Tab works inside the settings drawer | FAIL | 0/6 presses moved focus inside the drawer |

On the welcome screen Tab works normally (VOO Create -> Open projects -> More actions -> Settings -> navigation toggle -> category chips -> prompt). The editor intercepts Tab globally.

## Target-size audit

Measured with `getBoundingClientRect()` on every visible interactive element; "below 44" means width or height < 44 CSS px.

| Surface | Below 44 / total | Worst offenders |
| --- | ---: | --- |
| Welcome titlebar/actions | 3/18 | Back to canvas 100x28, project switcher 127x28, More actions 36x36 |
| Editor titlebar | 4/5 | Home 100x28, switcher 93x28, More actions 36x36, Settings 36x36 |
| Mobile edit sheet (tools + layers + properties) | 32/32 | tools 32x32, undo/redo 32x32, layer row 28 high, eye/lock 20x20, X/Y/W/H 28 high, swatches 20x20 |
| Export dialog | 8/17 | SVG/MP4 36x44, JPEG/WebP/WebM 43x44, 1x/2x/3x 38x44 |
| Design bot menu | 7/14 | all pin buttons 28x28 |
| Settings drawer | 0/22 | - |

## Android-size spot check (Pixel 7, 412x915)

| ID | Check | Result | Notes |
| --- | --- | --- | --- |
| A1 | Welcome: no horizontal overflow | PASS | `scrollWidth=412 = innerWidth` |
| A2 | Editor: no horizontal overflow | PASS | `scrollWidth=412 = innerWidth` |
| A3 | Tools sheet fits and tool row scrolls | PASS | sheet x=8, w=396; row 406/305; eyedropper reachable at x=289 |
| A4 | Pinch zoom works | PASS | `zoom 0.9735 -> 2.3754` |
| A5 | Settings drawer fits | PASS | x=12, w=388, right=400 |

## Follow-up fixes on this branch

| Commit | Change | Before -> after evidence |
| --- | --- | --- |
| `9b140dff` | Regression coverage for touch pan (two-finger, hand tool, pinch-then-pan) | `tests/e2e/canvas-touch-pan.e2e.mjs` green twice; the shared-camera transform moves by the finger delta |
| `7faea051` | Tab is no longer claimed by the editor shortcut layer; the invisible media input is removed from the Tab order | `tests/e2e/editor_keyboard_focus.e2e.mjs`: before the fix 0/10 Tab presses moved focus; after, 10/10 reached visible controls, Shift+Tab reverses, the settings drawer receives 6 focus stops and Escape still closes it. `tests/unit/use_editor_shortcuts_tab.test.js` updated and green twice |
| `0dce5f60` | Mobile edit-sheet tools, undo/redo, layer rows and eye/lock raised to 44px | `tests/e2e/mobile_touch_targets.e2e.mjs`: before, `mobile-tool-select is 32x32`; after, tools 44x44, undo/redo 44x44, layer row 44 tall, eye/lock 44x44, no horizontal overflow; green twice |
| `f8952ae8` | Panel hide/show rebound to Cmd/Ctrl+\ (Tab stays focus navigation); cheatsheet and i18n updated | `tests/unit/use_editor_shortcuts_tab.test.js`: Cmd+\ toggles once, Shift+Cmd+\ keeps foreground fill, text entry keeps the key; catalog asserts `⌘\` and `⇧⌘\`; green twice |
| `ccddeba7` | Touch long-press opens the canvas context menu | `tests/e2e/canvas_long_press_menu.e2e.mjs`: before, `long-press did not open the canvas context menu`; after, a 500ms hold opens it, a moving finger or short tap does not, and the shape under the finger gets selected; green twice |
| `e02fec24` | Titlebar actions, export chips and bot-menu pins raised to 44px | `tests/e2e/mobile_touch_targets.e2e.mjs`: before, `titlebar VOO Create is 100x28`; after, titlebar buttons 44 tall and unclipped, 17 export buttons and 7 pin buttons at 44x44; green twice |
| (blocked) | Unsaved indicator should reflect autosave state | No `[data-testid="editor-save-status"]` source exists in this worktree (the hosted build is newer), so the indicator cannot be changed or tested here |

## Limitations

- Headless Chrome with CDP touch events, not a physical phone. Long-press `contextmenu` synthesis and the native file picker cannot be fully reproduced in this environment; the import test used the documented input fallback after removing `showOpenFilePicker`.
- The live build may differ from the current repository revision. The tested asset revision is `assets/index-DSMhAfRC.js`.
- Only the guest session was exercised, so account-bound features (cloud sync, version history, sign-in) were not tested.
- The virtual keyboard was not emulated; only an external keyboard was tested.
- No screen-reader pass was performed.

## Evidence index

Committed under `docs/qa-evidence/mobile-ux-qa/`:

- `results-iphone-13.json`, `results-pixel-7.json` - full check results with DOM evidence
- `iphone-13-welcome.png`, `iphone-13-editor-initial.png`, `iphone-13-tools-sheet-empty.png`, `iphone-13-tools-sheet-selection.png`, `iphone-13-settings-drawer.png`, `iphone-13-export-dialog.png`, `iphone-13-export-sample.png`, `iphone-13-after-import.png`, `iphone-13-collapsed.png`, `iphone-13-double-tap-text.png`
- Failure screenshots: `iphone-13-W3-fail.png`, `iphone-13-E4-fail.png`, `iphone-13-P3-fail.png`, `iphone-13-P9-fail.png`, `iphone-13-T7-fail.png`, `iphone-13-T8-partial.png`, `iphone-13-K1-fail.png`, `iphone-13-K2-fail.png`, `iphone-13-K5-fail.png`
- Android spot check: `pixel-7-A1.png` ... `pixel-7-A5.png`

## Responsive a11y re-runs (320px, landscape, notch)

Re-run of `tests/e2e/mobile_a11y.e2e.mjs` and `tests/e2e/mobile_touch_targets.e2e.mjs`
in the dark theme (asserted in every run), with notch insets applied through CDP
`Emulation.setSafeAreaInsetsOverride`. Axe covers the long-press canvas menu, the
mobile edit sheet, the settings drawer and the export dialog.

| Scenario | Layout | Axe violations | Panel overflow | Touch targets |
| --- | --- | ---: | --- | --- |
| 390x844 portrait | mobile | 0 | 8/8 panels fit | pass (44px, unclipped) |
| 320x844 portrait | mobile | 0 | 8/8 panels fit | pass (44px, unclipped) |
| 844x390 landscape | desktop (breakpoint is 768px) | 0 | 5 mounted panels fit; edit sheet and bot menu are not mounted | titlebar and export chips pass; bot pins and edit sheet skipped |
| 390x844 portrait, top 47 / bottom 34 notch | mobile | 0 | 8/8 panels fit | pass; panels stay inside the safe area |
| 844x390 landscape, left 47 / right 47 / bottom 21 notch | desktop | 0 | mounted panels fit inside the insets | titlebar and export chips pass; export dialog 541..797 |

Observations: at 844px wide the app deliberately switches to the desktop layout,
so the mobile edit sheet and bot menu do not exist there; the landscape audit covers
the long-press menu, settings drawer, export dialog, titlebar and panel overflow
instead. The portalled overlays now repeat the insets through
`editor-settings-overlay` / `editor-export-overlay`: with the landscape notch the
settings drawer spans 47..797 and the export dialog 541..797 against a 797px right
safe edge (before the fix they reached 820 and 828). The titlebar already respected
the insets, and the mobile chrome handles top/bottom insets. Both axes are asserted
now: the drawer is clamped to the padded overlay (24..366) and the export dialog to
64..369 against a 369px bottom safe edge.

## Tablet sizes (768 and 1024)

Added 768x1024 portrait and 1024x768 landscape to both browser audits, still in
the dark theme.

| Scenario | Layout chosen | Axe violations | Panel overflow | Touch targets |
| --- | --- | ---: | --- | --- |
| 768x1024 portrait | mobile (`max-width: 768px` is inclusive) | 0 | 8/8 panels fit | pass, including the edit sheet |
| 1024x768 landscape | desktop | 0 | mounted panels fit; edit sheet and bot menu not mounted | titlebar and export chips pass |

At exactly 768px the JS breakpoint selects the mobile layout, but the CSS
mobile-split block starts at 640px, so the workspace stays a row: the agent
panel is a 376px column and the canvas keeps the rest. The tools sheet aside
was `w-full`, which squeezed the canvas shell to 4px and pushed the sheet 4px
past the right edge; it now uses the same 376px column as the agent panel
(canvas 392, sheet 376, no overflow). Both audits are green twice across all
seven scenarios.

## Breakpoint boundary (640/641/767/768)

The mobile cutoff is now one 768px source of truth: `MOBILE_LAYOUT_MAX_WIDTH` in
`src/shared/viewport_breakpoints.js` feeds `App.jsx` and `use_is_narrow.js`, and
`editor_mobile_layout.css` uses the same number (a unit test keeps them in
sync). `max-width` is inclusive, so 768 is mobile and 769 would be the first
desktop width.

| Width x height | Layout | Axe violations | Panel overflow | Touch targets |
| --- | --- | ---: | --- | --- |
| 640x1024 | mobile | 0 | none | pass |
| 641x1024 | mobile | 0 | none | pass |
| 767x1024 | mobile | 0 | none | pass |
| 768x1024 | mobile (inclusive) | 0 | none | pass |
| 1024x768 | desktop | 0 | none | pass |

Before the alignment, 641-768 was a hybrid: JS used the mobile split while the
CSS mobile-split block stopped at 640, leaving a row layout where the tools
sheet could squeeze the canvas. Both boundary audits are green twice, and the
layer row grows from 191px at 640 to 255px at 768.

## Remaining 640px CSS moved to the shared cutoff

Everything that still hardcoded the old 640px phone width now uses the 768px
cutoff: the welcome dashboard (CSS plus `use_welcome_sidebar_state` and the
prompt composer), the comments panel and launcher, the contextual quickbar
portal, the mobile titlebar/navigation/inspector, touch and control targets,
the browser drawer, layers resize and the editor frame/input rules. The
complementary `min-width: 641px` pair moved to 769px, and the JS checks read
`MOBILE_LAYOUT_MAX_WIDTH` / `MOBILE_LAYOUT_QUERY` from
`src/shared/viewport_breakpoints.js`. A unit assertion now fails if any
`src/**/*.css` file contains `640px` again. (`sm: 640` in the generated-HTML
pipeline is Tailwind's own breakpoint for exported documents, not editor
chrome, and stays.)

Surface check at the boundary (`tests/e2e/mobile_breakpoint_surfaces.e2e.mjs`):

| Width | Quickbar in zoom overlay | Comments panel | Welcome mobile layout | Document overflow |
| --- | --- | --- | --- | --- |
| 640 | yes | modal dialog | yes (radius 0, sidebar toggle) | none |
| 641 | yes | modal dialog | yes | none |
| 767 | yes | modal dialog | yes | none |
| 768 | yes | modal dialog | yes | none |

Both browser audits are green twice across all ten scenarios after the move.

## Desktop regression check (1024 and 1440)

Added 1440x900 to both audits next to the existing 1024x768, then compared the
same layout probe on f09005a6 (before the 768 move) and 7b99caa5 (after):
**0 differing measurements at either size**.

| Measurement | 1024x768 (before = after) | 1440x900 (before = after) |
| --- | --- | --- |
| Workspace direction | row | row |
| Top bar | 1024x40 | 1440x40 |
| Toolbar | 408x42 at x=308 | 408x42 at x=516 |
| Canvas (`editor-pages`) | 1020x724 | 1436x856 |
| Artboard page | 304x203 | 600x400 |
| Layers panel | 256 wide | 256 wide |
| Properties panel | 288 wide | 288 wide |
| Settings drawer | 976x691 | 1040x760 |
| Export dialog | 256x589 | 256x589 |
| Document scrollWidth | 1024 (= innerWidth) | 1440 (= innerWidth) |

Axe reports 0 violations on the long-press menu, settings drawer and export
dialog at both sizes, every mounted panel fits without internal overflow, and
the titlebar/export touch targets stay 44px and unclipped.

## Keyboard focus order at 390 (external keyboard)

Recorded by tabbing from a clean start until the cycle wraps, then asserted in
`tests/e2e/editor_keyboard_focus.e2e.mjs` (green twice). Shift+Tab from the
canvas returns to Settings, and the tools sheet and settings drawer keep their
own focus contracts.

| # | Control | Region |
| ---: | --- | --- |
| 1 | Home / Welcome | title bar |
| 2 | Open projects | title bar |
| 3 | Show/hide comments | title bar |
| 4 | More actions | title bar |
| 5 | Settings | title bar |
| 6 | Canvas (`role=application`, "Canvas") | canvas |
| 7 | Tools | floating |
| 8 | Bot perch | floating |
| 9 | Split handle | floating |
| 10 | Design bot trigger | agent panel |
| 11-13 | Conversations, New conversation, Collapse panel | agent panel |
| 14-16 | Three suggestion chips | agent panel |
| 17 | Composer textarea | agent panel |
| 18 | Model pill | agent panel |
| 19 | Add reference image or project file | agent panel |
| - | wrap through the document, then repeat at 1 | - |

Gaps fixed: the canvas had no Tab stop at all (now `tabindex=0` with an
accessible name), the `sr-only` reference-image file input was a second
invisible stop next to its visible button (now `tabindex=-1`), and the tools
sheet declared itself a panel without moving or trapping focus (it is now a
`role=dialog` using `useDialogA11y`: focus enters, Tab stays inside, Escape
closes and returns to the Tools toggle). The bot perch now precedes the
split handle in both DOM and visual order (537 vs 555), asserted by the focus
test instead of flagged.

## Touch FPS at 390 with 500 layers

`scripts/bench-mobile-touch-fps.mjs` in the dark theme at 390x844 over a
500-rectangle document (hand-tool pan, two-finger pinch). Two runs after the
change, one before.

| Metric | Before | After (run 1 / run 2) |
| --- | ---: | ---: |
| Pan FPS | 60.00 | 59.51 / 60.00 |
| Pan p95 / worst frame | 16.7 / 16.8 ms | 16.8 / 33.3, 16.7 / 16.8 ms |
| Pinch FPS | 56.72 | 55.31 / 56.19 |
| Pinch p95 frame | 16.8 ms | 16.8 / 16.7 ms |
| React render in a 4s pinch | 666.18 ms | 428.38 / 447.10 ms |
| Camera after the fixed pinch | zoom 0.734246, pan 0/0 | identical |
| Canvas screenshot md5 | `2842ff57…` | `2842ff57…` |

Hot spot: the pinch CPU profile is dominated by React's synchronous render
(`flushSyncCallbacks` -> `performSyncWorkOnRoot`), because each finger's
pointermove published a camera update. `applyMobilePinch` now composes the
camera locally with the same `zoomCameraAt` calls and publishes one store
update per animation frame. The composed camera and the painted canvas are
identical (screenshot md5 matches before, after-1 and after-2), while render
time drops by roughly a third. Both gestures already sit at the 60 FPS cap, so
the gain is main-thread headroom rather than a higher FPS number; the worst
frame in every run is the profiler-start frame (~270-300 ms), not the gesture.

## Interaction latency at 390

`scripts/bench-mobile-interaction-latency.mjs` in the dark theme at 390x844:
long-press menu cold/warm, edit-sheet open/close, and the same run with
`VOO_LATENCY_LAYERS=500`.

| Metric | Before | After |
| --- | ---: | ---: |
| Long-press cold open (gesture to menu frame) | 543.6 / 549.1 ms | 511.3 / 524.3 ms |
| Long-press cold open, controlled A/B | 609.6 ms | 519.2 ms |
| Long-press warm open | 513.7 / 514.2 ms | 512.9 / 513.7 ms |
| Edit sheet open, first frame (500 layers) | 3.8-48 ms, 1-2 dropped | same |
| Edit sheet open, worst frame (500 layers) | 66.7-99.9 ms | 50-100 ms |
| Edit sheet close | 1.4-12.8 ms, 0 dropped | 2-10.3 ms, 0 dropped |

Hot spot: the first long-press paid for loading the lazy context-menu chunk on
top of the intentional 500ms hold. Warming that module right after the
editor's first paint removes the penalty (cold equals warm). The edit sheet's
first mount with 500 rows still costs one 50-100ms frame; `content-visibility`
on the rows and a scroll-state render guard were measured and did not beat
run-to-run noise, so both were reverted. The 500ms hold threshold dominates the
long-press number by design.

## Context-menu preload placement and the 5000-layer sheet

Two bench runs per preload placement (390x844, dark, cold then warm
long-press):

| Placement | Cold open | Median | Warm |
| --- | ---: | ---: | ---: |
| No preload | 549.1, 543.6 ms | 546.4 ms | 514.0 ms |
| After first paint | 523.1, 524.3 ms | 523.7 ms | 513.3 ms |
| At editor boot | 517.3, 507.0 ms | 512.1 ms | 513.0 ms |

Preloading at boot puts the cold open on the warm floor (34 ms below no
preload). The boot-vs-after-paint difference is 11 ms - inside one frame - but
boot is the only placement with no residual cold penalty, so it is the one
kept.

Edit sheet with 5000 layers (`VOO_LATENCY_LAYERS=5000`):

| Open | First frame | Worst frame | Dropped frames | p95 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 915.7 ms | 916.6 ms | 3 | 216.7 ms |
| 2 | 0.6 ms | 666.6 ms | 2 | 233.3 ms |

Closing stays at 33-50 ms worst with one dropped frame, and the long-press
menu is unaffected (539.4 ms cold / 513.5 ms warm). Mounting 5000 layer rows
is a clear remaining hot spot - windowing the layer list is the next step, not
done here.

## Windowed layer rows (5000 layers)

The edit sheet rendered every layer row on mount. It now windows the list like
the desktop layers tree: a fixed 46px stride (44px row + 2px gap), measured
viewport, 8-row overscan and exact top/bottom spacers, so the scroll height is
unchanged (230006px = 5000 x 46 - 2 + 8px padding) and only ~20 rows are in the
DOM (12 at the very bottom).

| Edit sheet | Before | After (two runs) |
| --- | ---: | ---: |
| Open 1, first frame | 915.7 ms | 0.3 / 7.4 ms |
| Open 1, worst frame / dropped | 916.6 ms / 3 | 16.8-33.2 ms / 0-1 |
| Open 2, worst frame / dropped | 666.6 ms / 2 | 16.7-16.8 ms / 0 |
| Close, worst frame / dropped | 33.4-49.9 ms / 1 | 16.7-16.8 ms / 0 |

Visible rows are unchanged: the sheet screenshot hash at 5000 layers is
`be44d4c4…` before and after (twice each).

## Windowed list: scroll FPS and selection at 5000 layers

The layers list now exposes `data-layer-id` on each row button, and the latency
bench scrolls the windowed list for 2s, then scrolls to the middle and taps the
row that moved under a fixed screen offset.

| Metric | Run 1 | Run 2 |
| --- | ---: | ---: |
| Scroll FPS | 60.00 | 60.00 |
| Scroll p95 / worst frame | 16.8 / 16.8 ms | 16.8 / 16.8 ms |
| Dropped frames | 0 | 0 |
| Row under the old offset changed | yes | yes |
| Tapped row's layer is the selected one | yes | yes |

No fix was needed: after the scroll the row at the same screen position is a
different layer, and tapping it selects exactly that layer id (not the one
that was there before the scroll).
