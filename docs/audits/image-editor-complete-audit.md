# Image editor acceptance matrix

This is the maintained coverage map, not a claim that every possible interaction
or platform is certified. Run the checks on the exact clean revision; reports
belong outside the repository. Video is excluded from this audit by request.

## Reproduction

`node scripts/verify-editor-release.mjs` builds the production application, runs
the design gate, every unit test and all registered offline browser suites.
The release report records the revision and rejects source changes during testing.

`node scripts/verify-image-editor.mjs` additionally runs the native Electron
filesystem and bundled-model checks, real network/model inference and the
pan/zoom/drag FPS gate, opening a real document from the workbench first. It records external blockers separately and exits
nonzero if any required check remains blocked. It never makes a paid API call.
Set `VOO_IMAGE_AUDIT_DIR` to an empty evidence directory outside the source tree.

The user's 2026-10-30 request replaces the API-key generation step with Codex
built-in image generation. For that explicitly scoped run, set
`VOO_IMAGE_GENERATION_MODE=codex-built-in`. External paid generation is recorded
as **excluded**, never passed. The default verifier still reports it blocked.
`tests/fixtures/image-editor/generated-product.png` is the actual generated
source; its adjacent Markdown records the prompt and generation mode. Release
checks reuse the saved image and do not generate or spend money themselves.

The isolated browser opens a new document through a private MCP relay. Native
tests set private user-data, Documents and workspace directories before starting
Electron. No test edits the user's current document, workspace or OS Trash.

## Top tools, 2026-12-06

The audit covers the floating Design toolbar in Chromium 156.0.8078.4 on
macOS 26.5.2, at 1440 × 1000 with mouse and keyboard. The toolbar exposed
12 primary controls and 8 dropdowns, representing 39 distinct operations.
The audit used an isolated worktree at
`4ae6f0f2c1edf9c5002715c687b14286937c551d` plus the captured local renderer
patch (SHA-256 `dca61c46f4949c4877b50c83942b6a8076a6428686478e56443817b3b7cc38f0`).
The clean commit's editor failed to load because its contextual taskbar
imports `detectHostedWebImageBridge` without a matching export. The captured
patch includes the existing workspace change that supplies that export.

| Toolbar controls | Observed result |
| --- | --- |
| Select, Distort, Perspective, Puppet | Pointer selects the intended layer. Warp handles and puppet pins alter exported pixels. One undo restores the input in each warp case. |
| Hand, Frame, Crop | Pointer pans the camera and draws Frames on the intended page. Crop Apply changes visible dimensions, Undo/Redo round-trip the result, and Escape preserves the original. |
| Rectangle and ellipse selection, wand, polygon and magnetic lasso | Actual pointer input creates contours on the selected image. |
| Freehand lasso | Pointer input creates a pending contour. Inspector Erase Inside changes the painted pixel count from 8,960 to 6,980. One undo restores the image. A separate probe exercises the mask command. |
| Text, 3 pens, 6 shapes | Text content and rendered glyphs are present after committing. Pen, Curvature Pen and Freeform Pen produce rendered paths. Rectangle, Ellipse, Line, Polygon, Star and Arrow produce painted artwork. |
| Paint, Smudge, Blur, Sharpen, Dodge, Burn, Sponge, Eraser | Actual strokes change pixels. Undo is unreliable when draft autosave flushes in the middle of a stroke. |
| Fill, Gradient, Spot, Patch, Clone | Pointer input changes exported pixels and one undo restores the input. Clone sets its source first, and Patch uses a contour and a source drag. |
| Remove Background, Object, AI Repair | Real downloaded weights execute in Chromium. Remove Background changes the painted pixel count from 49,152 to 40,091, Object creates a contour after the scribble, and AI Repair changes pixels. One undo restores the image after Remove Background and AI Repair. |

`images.retouch` and `documents.autosave` remain partial. A probe wrapped
the existing `flushPaints` method to record its call stack while the
pointer was held, then called through to the original method. Three
ordinary brush strokes each produced **two** history entries and left
the same partial stroke after a single UI undo. The input PNG pixel
hash was `421919775`, and the hash after one undo was `1705123354`.
Each trace includes `flushEditorPendingWrites` from the draft autosave
path. Retouch mode failures vary with the timing of that flush.

The responsive geometry suite stopped at a 28 × 28 px Home/Welcome button
at 320 px. A follow-up measurement found that the floating toolbar is
hidden at 320 and 390 px in the mobile layout. At 768 px the 12 primary
buttons measured 32 × 32 px for mouse input, below that suite's 48 px
expectation. The geometry checks did not exercise tool gestures in the
mobile editing surface.

Evidence is in `/private/tmp/voo-toolbar-4ae6f0f2/snapshot/`. The main
receipts are `toolbar.json`, `toolbar-pointer.json`, `toolbar-models.json`,
`toolbar-lasso-text.json`, and `paint-persistence-diagnostic.log`.
The Frame and hover suites passed. The menu suite failed on retouch undo,
and the adapted selection suite failed where it expected the freehand mask
lasso to produce a pixel selection. The separate lasso probe passed.
The browser probes
changed activation to toolbar clicks where the existing suite had used
the engine API. No product code was changed during this audit. Packaged
desktop hosts, physical touch and stylus, published Web, and full release
verification require separate evidence.

## macOS DeepSeek and local image generation

The web editor ran in headless Chromium on macOS 26.5.2, Apple M4 Pro with 24 GB unified memory. The source snapshot used HEAD `aced7839c6c89ed6594096292e2327668d7b536a` with the existing working-tree changes. [Source fingerprint](../../tmp/mac-local-generation-2026-12-06/source-revision.txt). DeepSeek Flash served real requests through a loopback relay with thinking disabled. The image tests used the Mac's local engine and downloaded model weights.

| Capability | Entry and result | Evidence |
| --- | --- | --- |
| `platform.streaming-authoring` | The Agent produced a landing page with 48 nodes, a mobile screen with 79, and a poster with 65. Each produced an editable Frame and text, supported a text edit with undo, and passed the VOO project binary decode round-trip. The landing page PNG clips the description after the first line. The source paragraph occupies 44 pixels at a 22-pixel line height. The source mobile navigation is at y=736 and the exported canvas puts it at the top, with its three labels at y=37.5. | [Landing page](../../tmp/mac-local-generation-2026-12-06/design.png), [mobile](../../tmp/mac-local-generation-2026-12-06/mobile.png), [poster](../../tmp/mac-local-generation-2026-12-06/poster-browser-report.json) |
| `platform.streaming-authoring` | The first dashboard response reached the relay's 8,500-token budget and included an explanatory prefix and a Markdown fence. The visible canvas rendered the prefix. Dashboard content began beyond x=1,100. A second run with a compact brief and a 16,000-token allowance produced 211 editable nodes and a visible dashboard. The orders heading moved from y=284 in the source HTML to y=696 in the 690-pixel-high canvas. The third KPI card was hidden behind the chart. | [First response](../../tmp/mac-local-generation-2026-12-06/dashboard-raw.html), [first PNG](../../tmp/mac-local-generation-2026-12-06/dashboard.png), [second PNG](../../tmp/mac-local-generation-2026-12-06/dashboard-second.png), [HTML measurements](../../tmp/mac-local-generation-2026-12-06/dashboard-replay-browser-report.json) |
| `platform.agent-contracts` | The Agent called `generate_vector`, created eight editable shapes and paths, and exported a valid SVG with no raster elements. Undo restored the baseline and redo restored all nodes. | [SVG](../../tmp/mac-local-generation-2026-12-06/aurora.svg), [assertions](../../tmp/mac-local-generation-2026-12-06/svg-browser-report.json) |
| `images.local-models` | FLUX.2 Klein 4B Q4 generated a 512 × 512 ceramic lamp through the local engine in 201.42 seconds. The editor's `generate_image` attempt timed out at 180.41 seconds and that backend job eventually returned `fetch failed`. The engine's FLUX download exited with `ERR_STREAM_DESTROYED`. A separate ranged transfer verified the weights against their source SHA-256 hashes. | [Inference](../../tmp/mac-local-generation-2026-12-06/flux2-klein-4b-q4-direct-report.json), [PNG](../../tmp/mac-local-generation-2026-12-06/flux2-klein-4b-q4-direct.png), [editor attempt](../../tmp/mac-local-generation-2026-12-06/flux2-klein-4b-q4-browser-report.json), [download failure](../../tmp/mac-local-generation-2026-12-06/engine.log) |
| `images.local-models` | Qwen Image 2.1 Q4 generated a 512 × 512 ceramic lamp in 258.01 seconds using the same prompt and seed as FLUX. FLUX finished 56.59 seconds sooner and had more distinct ceramic highlights, sharper edges, and a clearer cast shadow. Recommend FLUX.2 Klein 4B Q4 for local product photos on this Mac. One prompt provides no comparison for other styles or text rendering. | [Inference](../../tmp/mac-local-generation-2026-12-06/qwen-image-2.1-q4-direct-report.json), [Qwen PNG](../../tmp/mac-local-generation-2026-12-06/qwen-image-2.1-q4-direct.png), [weight checksums](../../tmp/mac-local-generation-2026-12-06/qwen-image-resume.log) |

Coverage was limited to the source web build, one prompt per design format, and one photographic prompt per image model. The VOO round-trip used the codec during the test. Native desktop, production deployment, UI provider selection, and Unlimited-SVG raster conversion remain outside this run.

## Unlimited-SVG image vectorization

**Capability** `images.unlimited-svg`. The command palette and explicit `vectorize_image` method send the selected raster layer, including its edits, to a configured vLLM service. The default tracer runs offline. One insertion adds a clipped frame containing editable artwork beside the original. Undo and redo reuse the same result.

| Official gallery SVG replayed in Chromium | Editable objects | Pixels differing from reference |
| --- | ---: | ---: |
| [City at night](https://unlimited-svg.github.io/case-gallery/assets/28b862fa92e58333cd00b64a.svg) | 449 | 13.51% |
| [Ranking by region](https://unlimited-svg.github.io/case-gallery/assets/75f5d06f54d3bb650389b70c.svg) | 103, including 50 text layers | 5.54% |
| [Calligraphy](https://unlimited-svg.github.io/case-gallery/assets/2691840b57ba6c4b5bbd7bbd.svg) | 69 | 24.36% |

Each replay submitted the published raster through the editor and streamed the corresponding published SVG back. The comparison uses a white background, a 320 px long edge and an absolute difference greater than 16 in any RGB channel. All three preserved the source and restored the document in one undo. Pattern fills were omitted in these samples. The chart also reported omitted filters. Results do not measure inference speed or model quality on new input.

`tests/unit/unlimited-svg-client.test.js` covers endpoint selection, credential binding, padding, streaming, malformed or incomplete output and cancellation. `tests/unit/unlimited-svg-layers.test.js` covers editable geometry, nesting, clipping and stale document or layer results. `tests/unit/canvas-preview.test.js` exercises the model-specific relay timeout. The registered `image-agent-complete` browser suite covers offline default tracing, the palette command and MCP rejection before mutation. Separate production checks exercise the settings form, file picker, palette conversion, undo and redo using an intercepted protocol response. Cancelling a held response aborts the request. Saving a VOO file and opening it in a fresh browser context retains the same editable child layers. The evidence directory and source revision are recorded in [quality progress](../quality-progress.md).

## Local document and artwork review, 2026-12-02

The macOS Chromium run started at `6f1568c315a8468107b97065ca0ebe1a8d8d443d`.
The following rows describe the targeted working-tree corrections.

| Capability | Failure reproduced | Verification scope |
| --- | --- | --- |
| `inspector.unified-fill` | Selection Colors omitted extra strokes, offered hidden primary colours and discarded embedded alpha on RGB edits. | `selection-colours.test.jsx` exercises explicit empty stacks, shorthand RGBA, extra strokes and hidden paints. A browser edit of two selected shapes changed both visible paints to `#ABCDEF88`, preserved their hidden `#1238` entries and round-tripped through one undo and redo. |
| `compositing.artwork-parity` | A red Frame layout grid tinted a white pixel in both the page and selection PNG to RGBA (255, 235, 235, 255). | `frame-clip-review.e2e.mjs` checks the tinted pixel in the combined and split stage passes, then reads white (255, 255, 255, 255) from both exports. |
| `images.adjustments` | On a bounded page, +60 brightness over a top-level `#444444` Frame picked up the white page instead of the Frame. | `frame-clip-review.e2e.mjs` checks the initial channel value 68 and adjusted value 221 on bounded and free canvases. |

These cases cover a column grid, two selected shapes, and one brightness adjustment.
Other grid/adjustment combinations, device inputs and operating systems require separate evidence.

## Functional coverage

| Surface | Acceptance evidence | Boundary |
| --- | --- | --- |
| Workbench, onboarding, Settings | `ui-home-settings`, `ui-global-interaction`, `welcome-covers`, `project-picker` | Real navigation, menus, modal focus, theme/language, cover recovery and document opening. |
| Assets and templates | `editor-resources`, `editor-resources-built` | Production build, persistent workspace Resources, image/SVG/.voo imports, components, template insertion and undo. |
| Selection and Frame hierarchy | `frame-child-pointer`, `frame-negative-space`, `frame-alt-duplicate`, `frame-reparent-contracts`, `frame-surface-camera` | Real selection/movement, negative world coordinates, complete subtree duplication, reparenting, clipping and undo. |
| Contextual toolbar anchoring | `root-contextual-toolbar` | Independent root artwork carries its toolbar during drag, pan and zoom. Nested artwork anchors tools below its outer Frame; moving the child leaves the anchor stable, while moving the Frame carries the toolbar. These scenarios explicitly separate loose artwork from automatic reparenting. |
| Tool menu choices | `image-toolbar-complete`, `drawing-retouch` | Every option in seven real tool-family menus. Brush/eraser/blur/sharpen/smudge/dodge/burn/sponge, spot/clone/patch, shapes and pen variants assert pixels or created artwork and undo. Selection-only menu checks are not counted as drawing checks. |
| Pixel selections and deformation | `image-selections-warp` | Rectangle/ellipse/lasso/polygon/magnetic, wand, inversion/clear, perspective/distort/puppet handles, eyedropper, grab-hand camera and crop cancellation. Model prompt focus and Escape do not claim inference. |
| Local AI tools | `image-network` | Real model download, foreground removal with alpha change and undo, a straight object-selection scribble, AI repair with changed pixels and undo, all three upscale choices with actual ONNX execution; network-offline reloading verifies persistent browser bytes and SHA-256. Interpolation fallback cannot pass an AI inference assertion. |
| AI repair responsiveness | `healing-responsiveness`, `ai-repair-*.test.js`, `image-network` AI case | The offline browser uses a deliberately CPU-bound Worker fixture, not neural weights: pointer strokes, heartbeat, running Cancel/Escape, source deletion and one-step undo. The opt-in network case separately runs actual LaMa INT8 weights, checks changed pixels/undo and a heartbeat gap below 250ms. GPU hardware inference remains separate evidence. |
| Tonal adjustments, filters and styles | `image-adjustments-complete` | All 43 adjustment kinds, 11 layer styles and 23 ordered live filters change real exported pixels; undo restores the original; scalar/style redo paints again. These are engine outcome tests, not every possible slider value. |
| Style alpha and text | `image-layer-alpha` | Seven inner styles preserve transparent holes and apply layer opacity once; text bevel renders glyph edges, responds to size, and undoes. |
| Inspector fields | `image-inspector-core`, `ui-inspector-interaction`, `inspector-controls` | Actual image/rectangle/Frame X/Y/W/H/rotation/shear/radius edits, flips, Enter/blur/Escape, mixed selection, color/text/variants, variables, filter ordering and export controls. |
| Consecutive edits and clipboard boundaries | `image-interaction-boundaries`, `transform-field-patches.test.js` | Trusted numeric input events compose before the next paint for images, rectangles and Frames. Page sizing, independent multi-selection dimensions, ratio/center anchors, selection-switch commits and debounce history are checked. Nested clipped Frame copies retain references and exact pixels; a real new document with a separate engine pastes the bitmap without foreign parents or clipping references. |
| Layout and masks | `layout-mask-audit`, `stretch-layout`, `frame-clip-review`, `container-opacity`, `frame-adjustment-space` | Layout reflow, nested constraints, stretch/wrap/hug, clipping, layer opacity, masks and frame-scoped adjustments. |
| Boolean/vector exports | `boolean-stroke-export`, `boolean-resize`, `svg-frame-clipping`, `image-svg-parity` | Real SVG decoding compared with rendered pixels, including crop, transforms, opacity, adjustments, styles, shadows, strokes, backdrop blur, glass and global adjustment layers. Backdrop readers use a flattened scene; selection copies include only selected artwork. Ordinary vectors stay vector elements. |
| Images and asynchronous imports | `image-assets-history`, `image-agent-complete`, `generated-output` | In-flight image decoding retains later edits; successful images in one stock batch undo once; partial download failures are returned; generated apply/discard and stale-result ownership. |
| Files, clipboard and menu reachability | `image-file-clipboard` | Actual PNG/JPEG/WebP/SVG picker input, clipboard PNG and copy/paste/cut history; mixed raster/vector batches undo once; a corrupt batch publishes no nodes; a narrow viewport keeps every context action reachable. |
| Built-in generated image workflow | `image-generated-workflow` | The retained generated photo passes actual picker import, inspector edits, pointer drag, flip, tonal pixel changes, exact-pixel PNG download and portable snapshot download. A fresh browser with empty storage reopens that archive through the ordinary input fallback and renders identical edited pixels. No external image API is certified. |
| Downloaded export formats | `image-export-formats` | Actual PNG/JPEG/WebP/SVG pixels, parsed layered PSD and PDF page units/embedded RGB, exported through the real dialog. Command recents retain unique rows and keyboard IDs. |
| Native storage | `image-electron`, `workspace-trash-recovery.test.js` | Real image-bearing .voo bytes, folder move/rename, in-app Trash listing/read/restore, collision refusal, rollback on metadata failure and no permanent-delete fallback. |
| Agent/MCP | `image-agent-complete` | A registry guard accounts for all 74 advertised tools. 69 local/document tools use the real relay and assert document results. Five provider/network-dependent tools have explicit external evidence requirements. A successful basic call does not certify every argument combination. |
| Touch and narrow layouts | `pages_dnd`, `ui-responsive-editor`, `ui-global-interaction` | Trusted touch input, long-press page ordering versus scrolling, pinch/cancel, keyboard menus, panel switching, safe-area geometry and contained floating controls. This is Chromium emulation, not physical iOS/Safari certification. |
| GPU and CPU rendering | `gl-spatial-parity`, `mesh-gradient`, `image-adjustments-complete` | Real GL pixel comparisons and Canvas2D/Skia/PNG/SVG paint checks; no assertion that every backend supports every effect natively. |
| Large layer trees | `image-layer-window` | Bounded DOM rows, end-of-list scrolling, pointer/arrow selection, offscreen focus mounting, scrolled pointer reordering with one undo, rename/undo and full-tree search. Variable-height rows are measured without retaining deleted node objects. |
| Performance | `canvas_fps` | Separate pan/zoom/drag measurements at 1k/5k/20k nodes with the existing 30 FPS gate. The fixture uses plain rectangles; results depend on the recorded device/backend. |

The dead `RETOUCH` enum entry was removed; the functioning sidebar Retouch action
is separate. `AI_SELECT` remains an object-selection alias, not an extra drawing
engine. The enumerated tool IDs and real menu submodes are different inventories.

## Defects repaired by this audit

- AI repair compiled and ran ONNX on the UI thread, with no running dialog for
  cached weights and no cancellation while busy. Inference now belongs to a
  bounded dedicated Worker, released on cancellation, timeout or idle. Source
  identity prevents late results from overwriting a newer edit or deleted image.
  GPU adapter/FP16 support is checked before choosing weights; an exposed API
  alone cannot select the GPU model. The runtime copy/package checks include
  ORT's asyncify assets. Model downloads accept AbortSignal and cache one
  canonical entry per storage tier while still reading legacy aliases.
  The actual hosted run then exposed a second boundary: nginx returned `.mjs`
  and `.wasm` as generic binary data. A scoped `/editor/ort/` location supplies
  JavaScript/WASM MIME types, returns 404 for missing modules and revalidates
  unversioned runtime assets. Deployment verifies all six HTTP responses and a
  missing-module 404 before publishing the new HTML entry point.
- Reactivating the healing toolbar reset the chosen mode to AI Repair; it now
  preserves the user's selected Spot/Patch/Clone/AI mode.

- Consecutive W/H/X/Y confirmations used the inspector's previous paint snapshot
  and could overwrite earlier edits. Geometry now reads the engine's current
  node; position changes send only the edited axis, and unlocked dimension
  changes preserve each selected object's unedited size. Pure field geometry
  is isolated from the React panel and covers rotated anchors and text sizing.

- Large development documents repeatedly validated the same panel model in every
  row and scanned rows quadratically. Scrolled drag slots retain their full root/sibling positions. Immutable successful contracts are shared,
  child presence is indexed and only visible layer rows are mounted. Validation
  errors and full-tree navigation remain active.
- Free canvas roots bypassed the GPU rectangle preview cache. Cached pictures now
  preserve signed/out-of-page bounds and omit sheet clipping. Dense hit regions
  retain exact unions and update only changed nodes; backend routing checks use
  immutable identities. Overlay-only frames build pointer indexes lazily.

- Image/text bevel previously returned without painting and ignored bevel size.
- Inner styles operated on the painted page instead of an isolated layer, losing
  transparent holes and applying partial opacity incorrectly.
- SVG exports silently dropped pixel adjustments and layer styles. Live exports
  now embed affected layers; Save/Export explains the editable-effect limitation.
- Object-selection scribbles were clipped as closed polygons; a straight stroke
  could never select its touched foreground object.
- The hand tool did not initiate shared-camera panning over artwork.
- First-use model dialogs lacked modal focus handling and keyboard cancellation.
- `lint_design` interpreted its execution context as the engine; stretch and
  nullable component overrides had schema/implementation mismatches.
- Imported bitmap IDs could not be vectorized or submitted for image editing;
  vector/icon expansion fragmented history and lacked partial-failure rollback.
- Image insertion captured an old document before decoding and could overwrite
  intervening edits. Decode/staging and synchronous commits now share one path.
- Native deletion could go to an OS Trash that the application could not restore,
  overwrite same-name trash entries, or permanently unlink on fallback failure.
- Upscale choices referenced missing weights. Two pinned, checksum-verified BSD
  models now supply three outputs; the 2x choice downsamples a real 4x inference.
- Recent commands duplicated ordinary palette rows and active-descendant IDs;
  each recent command now appears once. Public stock search falls back to
  Wikimedia Commons while retaining licenses, attribution and upstream warnings.

## Structure and model delivery

Asset tools are separated into shared validation, image, vector and stock/icon
modules behind the existing registration facade. The layer controller delegates
image insertion and SVG editing to focused modules. Duplicate image staging and
the obsolete bevel implementation were removed. New code modules stay below
400 lines; this does not mean all historical oversized application files have
already been refactored. No runtime dependency was added.

Client weights live in tracked `vendor/client-models`, with a pinned provenance manifest and
the upstream BSD notice. Git LFS must be installed and fetched (`git lfs pull`)
for source checkouts; release/deployment checkouts request LFS explicitly.
Desktop CI uses Electron build mode, while web CI publishes model assets before
the editor entry point. Electron builds include these small weights; native IPC
reads them locally. Web builds continue to omit weights from ordinary asset
copying; deployment publishes them independently for first-use browser caching.
Inference stays on the device. General 2x/4x share one weight rather than keeping
duplicate models. Background-removal and repair weights retain their existing
independent delivery and local-cache paths.

For `platform.desktop-release`, the desktop asset copier accepts an absent
target behind the optional local `public/models` link. The tracked upscale
weights still reach `dist/models`. The named missing-target regression in
`tests/unit/editor-public-assets.test.js` checks the copied bytes. An offline
build with no usable source weights must still fail. This check covers
packaging; model inference and signed installer checks have separate evidence.

## Explicit remaining evidence requirements

- The AI repair regression establishes worker isolation and actual Chromium
  INT8/WASM inference, not WebGPU inference on every GPU or native installer
  behavior. The separate ordinary Patch solver has a recorded ~867ms main-thread
  gap on a 2048px fixture; it is not the user's confirmed AI repair path and is
  not fixed or certified by this change. Large-image preprocessing/encoding and
  memory on low-end devices remain performance contexts to measure separately.
- Codex built-in generation and its local editing workflow are verified using
  the retained photo. VOO's external paid generation/edit/vector endpoints still
  require their actual configured service; the built-in result does not certify
  those endpoints. Never read a secret file or paste a key into a report.
- Public stock search is live-tested. Openverse returning zero results triggers
  a real Wikimedia Commons search and image download, with explicit source,
  licenses, attribution and warnings. If both sources fail, that remains blocked.
  The deterministic stock batch test verifies local insertion/history only.
- Browser-extension image generation requires its signed-in extension and is
  separate from the Codex built-in generation used for this acceptance run.
- Signed installer behavior, native OS file chooser interactions, physical mobile
  devices and cross-OS hardware are not certified by a development Electron run.
- Four legacy collaboration/workflow compatibility tests remain skipped in the
  full suite. They are not counted as passes or removed to improve the totals.
- SVG backdrop blur, glass and global adjustment layers are explicitly flattened
  and pixel-compared, including transparent selection copies. Unsupported SVG
  blend modes still fail explicitly; every possible blend/mask combination is
  not certified. Keep the .voo source for editable effects.
