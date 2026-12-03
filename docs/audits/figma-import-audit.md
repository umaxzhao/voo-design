# Figma native-file import acceptance

## Desktop real-file audit — 2026-10-31

**Status: imported, with confirmed property losses and unacceptable interaction
stalls in the measured large-document context. Full fidelity is not verified.**

Scope: `documents.import-export`, `vectors.format-losses`, `text.typography`,
`text.font-loading`, layout/component semantics, `compositing.frame-clips`,
`compositing.masks` and canvas interaction performance. This audit changes no
application behavior. `native_studio` is excluded.

### Fixed source and method

- Application revision: `9c5a063e874aaa5346a1804171d414740463032a`.
- User-supplied local fixture: `test.fig`, 253,604,553 bytes; Kiwi 106,
  29,235 source records, five CANVAS records including one internal resource
  canvas, 478 image resources. No private fixture or design screenshot is
  committed to this repository.
- Actual production build, fresh isolated Chromium profile, 1440 × 1000,
  DPR 1; external requests and the user's loopback CLI services blocked.
- Actual top-bar picker import, IndexedDB counts, loading completion,
  long-task/heap instrumentation, shared camera operations, real wheel input,
  screenshots and CPU sampling. Original fixture stays read-only.
- Instance expansion and background leaves produce 56,431 output layers;
  this increase alone is not duplicate-ID evidence. No duplicate IDs,
  dangling parentId or dangling clipTo were found in the imported model.
- A GUID-tagged diagnostic copy has the same 56,431 layers and zero
  differences across 27 checked scalar/style fields versus the unmodified
  streaming import. Property checks compare native records with these
  matched outputs, not merely converter warnings.

### Attribute results

Counts below refer to original source records, excluding repeated instance
expansion. Denominators include only source nodes matched to an output;
this table is not a census of every visual combination.

| Attribute | Matched original records | Result |
| --- | ---: | --- |
| Hidden/visible | 474 | Correct for checked values |
| Non-default opacity | 1,469 | Correct for checked values |
| Text content and font size | 5,464 | Correct for matched text; nine other nonempty text records belong to flattened Boolean subtrees, not established missing glyphs |
| Locked state | 197 | Lost |
| Rotation field | 1,617 | Not retained; visual affine fidelity also needs checking |
| Auto Layout configuration | 1,286 | Lost |
| Non-default resize constraints | 13,209 | Lost |
| Independent corners / smoothing | 115 / 24 | Lost |
| Frames with clipping disabled | 3,145 | Imported with clipping enabled |
| Non-centered non-vector stroke / dash parameters | 604 / 56 | Not retained as source parameters |
| Text decoration / vertical alignment / styled ranges | 47 / 78 / 116 | Lost |
| Component instances | 985 | Expanded to ordinary containers; live component relationship lost |
| Variable collections / variables | 4 / 5 | Incorrectly mapped to rectangle layers |
| Image crop transforms | 223 | Not retained as editable image transforms |
| Multiple shadows of the same type | 94 | Complete shadow list not retained |
| Prototype interactions / export settings / layout grids | 194 / 1,105 / 8 | Not imported |
| FRAME records carrying resizeToFit | 3,591 | Still mapped to Frame; original Group semantics need native-type confirmation |

All 478 source image hashes match their archive keys; the browser stores
478 assets. This does not certify crop, fit, transforms, image decoding or
pixel parity for every layer. Thirty-two font family names are retained;
23 are outside the importer's bundled/Google availability catalog. That
catalog does not establish actual OS font availability. Network fonts were
blocked, so not every observed fallback is a product defect.

The importer reports 90 approximated Boolean objects and five approximated
polygons, plus four variable collections and five variables treated as
shapes. `mask-applied` is a processing note, not an error. The warnings do
not report every silent property loss in the table.

Gradients, multi-fill, blend modes, basic effects and masks have mapped
representations but are **partial/unverified for complete visual parity**.
Low-resolution source/import overview thumbnails are insufficient for a
restoration percentage: background pixels dominate and text is too small.
A same-name desktop Figma frame provided qualitative reference only; the
connector lacked access and the online file's exact snapshot was not certified.

### Performance evidence

These are measurements on the current shared development machine, not
portable performance guarantees or a signed Electron acceptance result.

| Context | Observed result |
| --- | --- |
| Fresh Node conversion processes, excluding UI/storage | 7.11 / 7.70 / 9.60 s; file reads separate |
| Production Chromium / SwiftShader, complete runs | Loading ended at 16.96 / 23.42 s |
| Production Chromium / Apple M4 Pro Metal | Engine ready at 7.50 s; loading ended at 30.93 s |
| Metal idle / pan / zoom rAF cadence | 60.0 / 1.26 / 0.52 callbacks per second |
| Metal longest pan / zoom sample gap | 1.25 / 4.28 s |
| Six real wheel inputs followed by two frames, Metal | 0.783–4.809 s per sample |
| Longest observed import main-thread task, Metal | 10.624 s |
| Post-import JS heap, Metal | About 368.5 MiB; not total or peak application memory |

Pan/zoom counts were only four/three frame intervals; their long stalls are
observed failures, not stable FPS estimates. CPU self-time points to mask
compositing (~21.6%) and ancestor frame clips (~8.6%), with substantial
Canvas2D state/draw/readback calls. No single root cause is claimed fixed.

The Metal run completed these measurements and then lost its browser target
during a focused-detail screenshot. Cause is unconfirmed; that run remains
**incomplete**, not passed. The second software-renderer run completed.
Different GPU/cache/run contexts must not be averaged into one FPS result.

### Evidence and remaining work

- Existing Figma units: 17 files / 135 assertions passed on the fixed source.
  These synthetic cases do not cover the real-file losses above.
- Local artifacts: `/tmp/voo-fig-audit/`; persistent private report bundle:
  `figma-import-audit/` in the current Codex visualization artifacts folder.
  It contains the file fingerprint, source/output checks, exact environments,
  profiler, scripts, screenshots, raw logs and evidence hashes.
- Failed/partial: large-document camera responsiveness, native property
  mapping, component/variable semantics and complete source style fidelity.
- Not executed: native Electron/installer acceptance, every font, all pages
  at full resolution, save/cold reopen, edit/undo/redo and every property mix.
- Next: fix clipping/affine/image/variable mapping and expensive mask repaint;
  preserve layout/component semantics; then complete stroke/text/effect
  fields and source-font high-resolution comparisons. No deployment is
  required for this audit-only documentation update.

## Native property and compositor remediation — 2026-10-31

Status: targeted native import regressions repaired; full source fidelity and
large-document responsiveness remain partial. This section supersedes only
the specific losses below, not the remaining acceptance gaps above.

### Implementation and verified scope

- Native `frameMaskDisabled`, lock state, axis constraints, independent corner
  values, stroke alignment/caps/joins/dashes, underline and Auto Layout intent
  are mapped. Parent affine matrices compose once into world coordinates.
  Native `FRAME + resizeToFit` becomes a non-clipping Group. Authored positions
  are retained on import; layout changes use the existing reflow operations.
- Four variable collections and five variables in the actual fixture retain
  typed per-mode values; their nine former rectangle layers disappear. The
  result has 56,422 layers, 478 streamed image assets with matching SHA-1 keys,
  no duplicate layer IDs and no dangling parent IDs.
- Image cover/contain/tile and active native manual-crop transforms use the
  shared image-paint renderer. The earlier 223-transform loss count included
  inactive transforms on FILL paints: these must not override FILL behavior.
  This distinction follows [Figma ImagePaint](https://developers.figma.com/docs/plugins/api/Paint/).
- Immutable render-pass documents and bounded multi-mask caches survive camera
  changes. Hidden previews, changed paint scope and newly decoded image paints
  invalidate cached mask results; videos bypass this static bitmap cache.
- New registered `figma-import-fidelity` imports a real generated Kiwi archive
  through the file picker and asserts crop/cover/rotation/overflow/mask pixels,
  independent multi-image fill transforms, unchanged second-pass bitmap reuse,
  constraint-aware frame resizing, undo,
  redo and binary save/cold reopening. No private document is a committed test.

Private source/output matching retains separate denominators for flattened
or structural records. Checked original outputs include 1,291 Auto Layout
containers, 13,223 non-default constraints, 188 locked artwork nodes (the nine
other locked records are variables), 3,145 disabled clips, 3,591 native Groups,
162 image-bearing nodes with active manual crops, 109 non-outlined corner
configurations, 604 stroke alignments and 15 non-outlined dash configurations. These checks establish mapped values,
not pixel parity for every real-file combination. Corner smoothing is metadata
only; outlined paths already bake their stroke/corner geometry into fills.

### Final sequential measurements, still below performance acceptance

Both complete production runs were serialized after this task's unit/browser
workers and metadata diagnostics finished: before `b20bb5b`, after
`3dfad79396e229cf9a0e888f52842f49b31c3e1a`. Chromium used Apple M4 Pro Metal,
1440 × 1000, DPR 1, fresh profiles, the identical read-only `test.fig`, external
network blocked and the same picker/camera/wheel script. The homepage was ready
before opening the file; import timing starts at file input change. The final
build includes the recorded upstream changes; results do not isolate each fix's
causal contribution. This remains one pair on a shared development machine,
not a portable performance guarantee. OS load averages are retained in receipts.

| Measurement | Before | After |
| --- | ---: | ---: |
| Loading ended | 20.28 s | 12.69 s |
| Pan rAF cadence | 1.95 callbacks/s | 5.54 callbacks/s |
| Zoom rAF cadence | 0.95 callbacks/s | 1.78 callbacks/s |
| Six wheel samples, median | 638 ms | 199 ms |
| Wheel sample range | 578–2,902 ms | 178–1,003 ms |
| Longest import main-thread task | 3.745 s | 1.882 s |

These are callback timings, not GPU FPS. Only seven/three before and seventeen/
six after pan/zoom intervals were recorded. Pauses remain failures: large-scene
navigation is not certified smooth. Both runs completed without page script
errors; each stored 478 assets. The original file's size and SHA-256 still match.
Earlier exploratory measurements overlapped a private diagnostic and remain
archived separately; they are not averaged into this comparison.

Evidence: private `/tmp/voo-fig-opt-before-controlled/`,
`/tmp/voo-fig-opt-after-controlled/`, `/tmp/voo-fig-controlled-comparison.json`,
`/tmp/voo-fig-opt-properties/`, baseline failing regression log
`/tmp/voo-fig-optimization-baseline.log` and independent multi-fill crop
red/green logs. The initial sandbox full-unit failures remain recorded.

Still unverified/incomplete: signed Electron, every page at readable scale,
source fonts, nonuniform text affine scaling, arbitrary reflection combinations,
rich text/strike-through/vertical alignment, complete shadow stacks, live
component links, variable bindings/aliases, prototype/export/grid metadata and
child grow/stretch sizing. Corner smoothing is metadata only.
`native_studio` remains excluded.

### Cold-start New regression discovered by the release gate

The `ea90962` gate passed 4,608 unit assertions (four skipped), then stopped
at 37/91 recorded steps after `continuous-creation` timed out creating its
first document. An isolated repeat passed, so the first failure was retained
as an intermittent startup failure, not discarded as a pass.

Holding the lazy welcome module before its listener subscribes deterministically
reproduces a lost New request. The title bar now retains one pending intent
until the existing dashboard creation handler subscribes. Desktop and overflow
entries share that request operation; the actual workspace creation path stays
shared with presets. Fresh workspace and recent-file names are checked before
writing, so an early request cannot replace an existing Design1.voo based on
an unloaded/filtered dashboard list. A registered title-bar browser scenario
seeds Design1.voo, clicks New while the dashboard is blocked, verifies exactly
one Design2.voo and compares the original bytes. Unit coverage retains latest
naming, one-time replay and listener cleanup. No extra default UI is added.

Behavior owner: `workspace.cold-start-new`. The final gate is rerun on the
committed combined source, including upstream i18n/vector/text fixes. The
initial aborted/incomplete reports remain separate evidence.

### Published verification — 2026-11-01

- Clean unchanged source `dd6936840b8cb5ee34062e81774ea528b959769a` passed all
  **91/91** release steps: module registration, production build, design lint,
  4,615 unit assertions (four skipped) and 87 core browser suites. Exact evidence:
  `/tmp/voo-fig-opt-release-combined.json` and its `.log`. This is a new complete
  execution after the recorded `ea90962` failure; earlier runs were not relabeled.
- `3dfad79` separately passed eight integration steps, including 19 bitmap/
  document-reference unit assertions and Figma import, image history, project
  round-trip and deterministic cold-New browser scenarios. Evidence:
  `/tmp/voo-fig-integrated-checks.json`. Its production build was deployed using
  `scripts/deploy-editor.sh`; the SSH backup and successful preflight are retained.
- A parallel Browser-dock release subsequently published `6d8cef7`, containing
  all this task's Figma/editor changes unchanged plus the right-dock/exclusion
  behavior. It was preserved. That feature's integration receipt belongs to
  `47471c9`: build/lint, 4,637 full-unit passes (four skipped) and three browser
  suites. `47471c9..6d8cef7` changes documentation only; neither integration
  inherits `dd69368`'s complete 91-step execution.
- Current canonical HTML and eight critical resources match the actual
  `6d8cef7` deployment byte-for-byte. Independent production Chromium imports
  the generated native archive and passes crop/cover/independent image fills,
  rotation, overflow, two-mask pixels, cached-pass equality, typed variables,
  constraint-aware resize and undo/redo, with no page script errors.
  Evidence: `/tmp/voo-fig-deployment-proof.json`,
  `/tmp/voo-fig-production-fidelity.json` and `.png`. This specifically tests
  the DOM input path after homepage/document readiness, not the native FSA or
  operating-system chooser.
- Production attempts before the final pass are retained: an unobserved file
  chooser, an early-engine pixel mismatch, and an HTML revision mismatch during
  parallel publication. The final run explicitly checks actual HTML, imported
  node identity and open-guard completion before the unchanged pixel assertions.
- Persistent private bundle: `figma-import-optimization/` in the current Codex
  visualization artifacts folder, including original receipts and SHA-256
  manifest. No private `.fig`, decoded design or commercial screenshot is
  committed. Twenty-one separately registered checks and native/paid-service
  contexts are not certified by this release; functional coverage stays partial.

### OpenPencil control and further rendering optimization — 2026-11-01

Owner: `compositing.clip-run-culling`, with `canvas.performance`. The original
253,604,553-byte `test.fig` stays read-only; no private fixture is committed.
OpenPencil is independently installed at
`/Volumes/TD/Projects/open-pencil-benchmark`, served at `http://127.0.0.1:5188/`.
Its official source is unmodified. Both v0.16.0 (`ffe2fc5`) and master
`e0defef2298957b7f36f19d6a7847a37f3e8ac44` build using the declared Bun 1.4.2.
An earlier build with system Bun 1.3.12 failed; that is runtime mismatch evidence,
not an upstream product defect. Local startup instructions are beside the clone.

Both OpenPencil builds produce nonfinite default fit camera coordinates on this
file. v0.16.0 additionally throws on a null gradient shader; its callback scores
are invalid and discarded. Official master already guards that shader. Its
control run manually restores finite camera coordinates without changing graph
data, waits for the official navigation settlement hook, and verifies changing
canvas screenshots with zero page script errors during camera/wheel sampling.
Blocked online fonts remain console errors and 31 font faces are unavailable.

Master preparation ends at 7.577 s in the settled run; its default viewport
is still invalid, so this is not normal usable-view readiness. It initially stores
24,025 nodes (20,992 descendants on the active page); other pages populate on
first visit, taking 3.246/1.116/3.136 s and reaching 58,504 nodes. VOO eagerly
imports all five pages, so initial readiness alone is not equal import work.
Both retain 478 images, four variable collections and five variables. Different
expanded node counts do not establish missing properties or visual parity.

The camera control uses production builds, fresh Chromium 156/Metal on M4 Pro,
1440x1000/DPR1, external network blocked, zoom 0.024, 10-second sinusoidal pan
and zoom plus six real wheel inputs. UI remains visible: OpenPencil's artwork
surface is 924x931 versus VOO's 1428x948. This is an observed application test,
not a pure engine ranking. OpenPencil master records 1.175 pan / 0.734 zoom
rAF callbacks/s, wheel median 667 ms; it is also visibly slow. These are callback
cadences, never GPU FPS, and the manual-camera qualification is essential.

VOO changes share equal ancestor Frame clips only for consecutive paints on
one context, clear them around isolated containers/mask chains, restore the
caller state on failures, and enable conservative offscreen culling for mixed
layer passes. The existing 240-world-pixel safety margin is retained. Static
vector empty-effect results are cached; image/text results retry for asynchronous
resources. Immutable isolated container paints retain identity across camera
passes and invalidate when their source node is replaced.

Red regressions retain 200 clip operations for 200 sibling paints, three image
fills including one beyond the safety margin, repeated empty-effect readback,
and changing isolated paint identity. Green assertions require two clip runs,
two nearby image fills, every visible RGBA byte unchanged, caller-clip cleanup,
empty-vector reuse, image/text retries and edit invalidation. Existing native
Figma crop/cover/rotation/overflow/mask/variables/undo/cold-reopen checks remain.
Private evidence is under `/tmp/voo-open-pencil-comparison/`; red/green logs use
`/tmp/voo-clip-*`, `/tmp/voo-container-paint-*` and `/tmp/voo-empty-effect-*`.
The sequential VOO comparison uses baseline application `b965942` (all later
`68c3790` changes are documentation) and the final performance patch. Initial
readiness changes from 12.249 to 11.003 s; pan cadence from 3.306 to 6.020 and
zoom from 0.960 to 1.776 callbacks/s. Three repeated full-pass diagnostics reduce
effect pixel reads from 97 (2,098,764 pixels) to two (84,535 pixels) each. The
intermediate clip-only trial (3.707/1.111 callbacks/s) is retained separately.
These are single sequential shared-machine samples, not universal speedups;
61/18 final pan/zoom intervals still show unacceptable stalls. Final fixed-
revision release and production proof are recorded after verification below;
no pending gate is counted as passed.

Still partial: readable-scale fidelity across every page/font/property, signed
Electron, other GPUs/input devices, all effect/mask combinations and sustained
smooth large-scene navigation. `native_studio` remains excluded.


The first clean combined revision `25bda7ab1c4f8f1f0e2e62af979fc4aac21e6a12`
passed 91/91 release steps, all 87 core browser suites and 4,663 unit assertions
(four skipped), with unchanged source. Evidence: `/tmp/voo-clip-release.json`
and `.log`. Subsequent remote overlay/readiness changes are preserved in the
integration commit and receive their own full gate; this receipt is not inherited.

After that gate, a frozen baseline build `b965942` and the clean `25bda7a` build
were measured sequentially without concurrent builds/tests. Baseline HTML SHA-256
matches its recorded release. Both samples have no page script errors.

| Measurement | Frozen baseline | Clean performance revision |
| --- | ---: | ---: |
| Loading ended / actual viewport ready | 11.167 s | 9.186 s |
| Pan rAF cadence | 3.769 callbacks/s (38 intervals) | 6.954 callbacks/s (70 intervals) |
| Zoom rAF cadence | 1.061 callbacks/s (11 intervals) | 2.046 callbacks/s (21 intervals) |
| Six wheel waits, median | 315 ms | 184.5 ms |
| Wheel range | 277-2,375 ms | 167-653 ms |

This repeats the improvement seen in the earlier patch trials, but remains a
single shared-machine pair with small samples, not a smoothness certification.
Evidence: `/tmp/voo-open-pencil-comparison/voo-final-before/` and
`voo-final-after/`. The unchanged source file SHA-256 was independently rechecked.


Final integration `0a3ba248c8d2da6ef1a2699403097b8fd39a8210` preserves the new
upstream global overlays/readiness and passes a fresh 91/91 release gate,
87 core browser suites and 4,680 unit assertions (four skipped). Evidence:
`/tmp/voo-clip-integrated-release.json` and `.log`; 21 additional suites and
native/paid-service contexts remain unverified. Renderer source is unchanged
from `25bda7a`; the direct-camera numbers above belong to that recorded revision.

Direct camera mutation bypasses each app's gesture state machine, so the
additional real-input control is reported separately. Twelve Space-drag steps
and six Ctrl-wheel inputs confirm actual viewport changes, with zero page
script errors. VOO uses live engine zoom and the screen artboard origin, not
the stale initial `window.__vooStore` snapshot. An earlier VOO pointer attempt
did not pan and is excluded; the final blank-canvas gesture preserves the exact
document object. OpenPencil still requires finite manual camera recovery.

| Real input wait, median | VOO integrated | OpenPencil master |
| --- | ---: | ---: |
| Twelve drag steps | 180 ms | 1,911.5 ms |
| Six Ctrl-wheel inputs | 918 ms | 559 ms |

These include automation plus two rAF waits, not hardware event latency or FPS.
The apps apply different zoom factors per wheel event; the small shared-machine
sample shows mixed results, not a universal ranking. VOO zoom remains slow.
First-page isolated 1000x800 artwork comparison (three stable draws, zoom .024)
finds 28 differing pixels / 800,000, maximum channel delta 36. This is unresolved,
not a pixel-identical or all-property fidelity pass. Generated-fixture exact
RGBA assertions are a separate, passing context. Evidence:
`voo-real-gestures-background/`, `open-pencil-real-gestures/` and
`isolated-artwork-pixel-comparison-final.json` in the private comparison folder.


Published integration `0a3ba24` is pushed to GitHub main and deployed by
`scripts/deploy-editor.sh` to https://voo.run/editor/. Canonical HTML and all
critical assets selected by the independent verifier match the verified build
byte-for-byte (HTTP 200). A separate production Chromium imports the generated
native archive and passes crop/cover/rotation/overflow/two-mask pixels, unchanged
mask reuse, offscreen-culling pixel equality, typed variables, constraints and
undo/redo without page script errors. Evidence: `/tmp/voo-clip-deploy.log`,
`/tmp/voo-clip-deployment-proof.json` and `/tmp/voo-clip-production-fidelity.json`.
This is the DOM file-input path, not an OS/FSA chooser or signed Electron pass.
The persistent private `open-pencil-comparison/` visualization bundle includes
raw reports, scripts, screenshots and a SHA-256 manifest; no private design is
published. Twenty-one additional checks, full readable-scale fidelity and
smooth large-scene zoom remain unverified or incomplete.


## Native file editing and save fidelity, 2026-12-03

The current writer uses the edited typeface, weight and italic flag, retaining the exact native face name while the face is unchanged. Rectangles and frames retain independent corners. Paths can retain a separate stroke, cap, join, alignment and dash pattern alongside fill geometry. Nested frames, groups, reflected paths and rotated shapes retain their affine placement in the coordinate system of the nearest exported frame.

A 100 × 80 fixture combined an asymmetrically rounded rectangle with a 90-degree frame, group and green rectangle. Chromium opened the file using the file chooser. The geometric reference matched all 7,948 non-edge pixels before editing and 7,911 after changing the lower-left radius. Saving as FIG and reopening preserved all 8,000 pixels, including the antialiased boundary. The edit used the editor's shared node operation. Binary regressions separately checked 20 transformed corners across five layers, three path anchors, parentage and editable properties. Local evidence is in `/tmp/voo-fidelity-vector-check/affine/browser-oracle.json` and `/tmp/voo-fidelity-affine-all-fig.log`.

FigCraft describes native FIG import as best effort. Its project status distinguishes its own example documents from validation against production Figma documents. [FigCraft's format and project status](https://github.com/storytold/figcraft#readme)


Two external OpenPencil benchmark FIG files were opened locally. The thumbnail stored in `gold-preview.fig` is 400 × 239. Across the matching viewport, 43,213 of 95,600 pixels differed beyond 2/255. VOO loaded 927 layers, including 178 text and eight image layers. Thumbnail downsampling can contribute to the difference. A separate native export from the benchmark removes that ambiguity for nested instance 293733:8. Its Figma size is 33.5 × 7 while the VOO instance measured 67 × 24. At the same origin and crop, 5,408 of 15,008 pixels differed in the 8× reference.

The native TEXT_PATH in `circle-text.fig` previously opened as a rectangle. VOO now imports its text, four cubic anchors, direction, offset and positioned glyph outlines. After changing “ArnoCoenen.art” to “Curved text 123” in the normal text editor, saving as VOO and reopening in a fresh browser session retained the text, anchors, direction and offset. The new text laid out 15 glyphs along the curve. FIG export still writes ordinary text and the save dialog identifies the loss.

The icon in the same file previously opened as one gray path. Its 81 ordered regions now retain 12 fills, including a linear gradient. The individual regions are ordinary editable paths. In a separate 607 × 607 Chromium 159 render, the icon alone retained all 81 regions after a FIG save and reopen. Of 368,449 pixels, 28 changed, one by more than 2/255. The complete page still changes on FIG resave, including the curved text. Region masks, effects and unsupported paint types retain the previous fallback. Across the original thumbnail, restoring curved text reduced mismatched pixels from 108,476 to 68,908, and restoring the colored regions reduced them to 16,893. Source hashes and measurements are recorded in `/tmp/voo-fig-oracle-final-regions-mask.log` and `/tmp/voo-fidelity-vector-check/circle-region-proof.json`. Source files stayed local.

The [FigCraft 0.19.0 release](https://github.com/storytold/figcraft/releases/tag/v0.19.0) also opened both of these same files offline. Its macOS CLI exported the named frames at 1× on transparent backgrounds. Both applications' exports were resampled to the same source thumbnail size. The counts below use the largest absolute RGBA-channel difference per pixel. The measured exports, dimensions and hashes are recorded in `/tmp/voo-figcraft-native-comparison.log`.

| Native FIG | Source thumbnail pixels | VOO pixels differing by more than 2/255 | FigCraft pixels differing by more than 2/255 |
| --- | ---: | ---: | ---: |
| `circle-text.fig` | 160,000 | 16,893 | 30,501 |
| `gold-preview.fig` | 95,600 | 43,213 | 12,706 |

The “Figma design system” title in `gold-preview.fig` rendered about two to three thumbnail pixels below the reference. Switching off the 200 px foreground blur on the frame containing two radial gradients changed zero thumbnail pixels in the VOO export. The remaining differences extend beyond these two areas. Local diagnostics are in `/tmp/voo-fig-gold-title-diag.log`.

## Measured FIG gaps

The December 3 follow-up uses baseline `b730806f` and application source tree `660c6dc801ffe5e7e9d4d3b6a5500bd7feb143d9`. File hashes and Chrome comparisons are in `/tmp/voo-gap-fig-oracle.log`. The two comparisons against embedded Figma thumbnails use the preceding viewport and per-channel threshold.

| Source or operation | Observed result |
| --- | --- |
| Open the 927-layer gold preview | 17,450 / 95,600 thumbnail pixels differ by more than 2/255, down from 43,213. Independent frame padding aligns the title with the reference. Rendering a group's foreground blur now blurs the completed subtree, including its gradient children. FigCraft's earlier count on this reference was 12,706. |
| Save the gold preview to FIG and open it in a fresh browser | The title stays at y=248. All 178 text layers retain their native glyph outlines. The isolated blur group matches its pre-save export at every one of 965,200 pixels. Across the **whole page**, 9,623 pixels differ by more than 2/255 between the two VOO exports. The reopened page differs from the source thumbnail at 16,860 / 95,600 pixels. |
| Nested instance 293733:8 | Correct root 33.5 × 7, child 13.5 × 7 and leaf 5 × 5. At 8×, the Figma PNG and VOO export match all 15,008 pixels, previously 5,408 mismatches. A second edited instance matches all 16,800 pixels of its independent reference. |
| Curve text in the circle sticker | Both the original 14-glyph label and a 15-glyph edit save as native TEXT_PATH. Each retains four anchors, direction and start offset. Each 800 × 800 isolated text export matches its own fresh reopen exactly. The **whole sticker** still differs from the embedded thumbnail at 16,893 / 160,000 pixels. FigCraft's earlier count was 30,501. |

Imported straight and curved glyph data is reused only while the editable text and typography match. Reusing a native curve also requires the same geometry. Other edits use the existing text layout. The measurements exercise the VOO browser editor, the FIG writer and VOO reopening the native file. Unsupported curve configurations, detached component relationships, mode-dependent variable aliases, broader third-party files and reopening in Figma Desktop require separate acceptance. Detailed exports are in `/tmp/voo-gold-final-save/gold-region-proof.json`, `/tmp/voo-nested-final-proof.log` and `/tmp/voo-b730-fig-curve-oracle.log`.
