# Image processing audit: adjustments, filters, masks, brush/eraser, repair/inpaint, background removal

Audit of the Affinity-style image processing features under `src/canvas/editor/`.

Legend for **Fixed?**: `yes` = patched; `partial` = API/CPU only; `no` = documented only.

## Fixes (this branch + prior audit)

| File | Problem | Fix | Fixed? |
| --- | --- | --- | --- |
| `scene_model_adjustments.js` | `preserveLuminosity: false` overwritten by `??` | Fall back only when `=== undefined` | yes |
| `pixel_filter.js` (`applyEmboss`) | Transparent pixels rewritten to mid-grey | Skip `a===0` like other filters | yes |
| `matte_defringe.js` + `cpu_adjustments_matte.js` | Cutout fringe on new backgrounds | Affinity-style colour defringe on cache miss | yes |
| `spatial_filter.js` + tone/CPU path | Missing Affinity high-pass / clarity / motion blur | `applyHighPass` / `applyClarity` / `applyMotionBlur` wired through `tone_lut_build` + `cpu_adjustments_kernels` | yes (CPU) |
| `live_filter_stack.js` | No non-destructive live filter stack | Ordered, toggleable, opacity-blendable stack API (`applyLiveFilterStack`) | partial (not in hot render / props UI) |
| `local_inpaint.js` / `repair_tools_healing.js` | Clone stamp missing flow; OOB wrap risk | `flow` param; skip OOB source samples (no wrap) | yes |
| `blend_math.js` | Custom modes untested | Unit coverage for linear-burn/dodge, pin-light, hard-mix, subtract, divide, dissolve | yes (tests) |

## What works

**Adjustment layers / tone pipeline**
- Full vocabulary through `buildToneLut` (CPU + GL colour path); `cpuOnly` for spatial/pixel/colour ops without GLSL.
- Curves, levels, HSL scalars, selective color, channel mixer, color balance, B&W, photo filter, vibrance, gradient map, invert, threshold.
- **New on this branch (CPU):** high pass, clarity (−100..100), motion blur (+ angle).

**Live filters**
- Pure stack: blur, sharpen, noise, highPass, clarity, motionBlur, sepia, pixelate — normalize / create / apply with per-entry opacity.
- Not yet persisted on nodes or drawn in the properties panel (intentionally avoided; PR #4 owns that UI).

**Masks / brush / repair / matting**
- Mask brush, feather, invert, refine, selection coverage; paint/eraser with pressure; spot heal, LaMa AI repair, patch blend, clone stamp (hardness/opacity/flow/coverage).
- BiRefNet/RMBG matting + refine/feather + **defringe** on composite.

## Affinity Photo essentials matrix

| Affinity feature | Status | Notes |
| --- | --- | --- |
| Curves | done | Monotone cubic LUT; CPU+GL |
| Levels | done | Black/white/gamma/output |
| HSL / HSL shift | done | Global + per-band |
| Selective color | done | CMYK ink zones; CPU |
| Channel mixer | done | CPU |
| Color balance | done | Shadows/midtones/highlights |
| Black & white | done | Band mix + tint |
| Photo filter | done | Density + preserve luminosity |
| Vibrance | done | CPU |
| Brightness/contrast/exposure | done | Tone LUT |
| Temperature / tint | done | Tone LUT |
| Highlights / shadows | done | Tone LUT |
| Invert / threshold | done | |
| Gradient map | done | CPU |
| Blur (live/gaussian-ish) | done | Box×3 ≈ gaussian; CPU+GL |
| Sharpen (unsharp) | done | CPU+GL |
| Noise / pixelate / posterize / sepia / emboss / clouds / solarize / halftone | done | CPU (`cpuOnly`) |
| High pass | done (CPU) | No GL shader yet |
| Clarity | done (CPU) | Midtone-weighted local contrast |
| Motion blur | done (CPU) | Angle param; no GL yet |
| Live filter stack (non-destructive) | partial | API + tests; not hot-rendered / no props UI |
| Layer blend modes (Affinity set) | mostly | Custom: linear-burn/dodge, vivid/linear/pin-light, hard-mix, subtract, divide, dissolve |
| Masks (paint / refine / feather) | done | |
| Mask refinement (decontaminate) | done | Defringe on matte composite |
| Brush / eraser | done | Softness, pressure, flow |
| Clone stamp | done | Hardness, opacity, flow, coverage; OOB skip |
| Healing / inpaint | done | Spot (Telea-like) + LaMa AI |
| Patch tool | done | Poisson-style blend |
| Background removal | done | ONNX BiRefNet/RMBG + refine/feather/defringe |
| Frequency separation | missing | |
| Liquify | missing | |
| Perspective / mesh warp | missing / partial | Outside this PR’s scope |
| RAW develop persona | missing | |
| GL parity for new spatial filters | missing | highPass/clarity/motionBlur CPU-only |

## Remaining gaps

| Area | Gap | Notes |
| --- | --- | --- |
| GL shaders | highPass / clarity / motionBlur have no GLSL twin | Falls back to CPU when those are active (`cpuOnly`-style via signature) |
| Live filters UI / persist | Stack not stored on nodes; properties panel untouched | Follow-up once PR #4 settles |
| Frequency separation / Liquify | Not implemented | High effort; Affinity Photo persona features |
| PSD adjustment import | See the December 3 acceptance below for RGB brightness/contrast and invert. Other adjustment families and clipping remain partial. | |
| GL unit tests | Need WebGL2; not runnable under vitest node | Visual parity only |

## Tests (this branch)

- `tests/unit/image_filters.test.js` — +highPass / clarity / motionBlur
- `tests/unit/live_filter_stack.test.js` — create / normalize / apply / opacity / undersize guard
- `tests/unit/clone_stamp.test.js` — flow, OOB skip, pixel copy
- `tests/unit/blend_math.test.js` — custom blend modes
- `tests/unit/matte_defringe.test.js` — (prior commit on branch)

## Verification

- `npm test`: 145 files, 1813 passed | 5 skipped
- `npm run build`: green


## PSD import and editing fidelity, 2026-12-03

The comparison uses the composite stored in each public PSD. Chromium opens the layered file with the editor's normal project opener and exports the page at document resolution. For 32-bit RGB, the reference uses the decoder's 8-bit display conversion. The counts compare visible RGBA on black and white backgrounds, so RGB under fully transparent pixels does not inflate the differences. The sample set covers eleven files and provides no estimate for arbitrary PSDs. [Source fixtures at the pinned psd-tools revision](https://github.com/psd-tools/psd-tools/tree/0008c80f2c663599358814b2f3a984a7f7681c76/tests/psd_files)

| PSD sample | Pixels | Baseline pixels differing | Candidate pixels differing | Candidate pixels differing by more than 2/255 |
| --- | ---: | ---: | ---: | ---: |
| `0layers.psd` | 1,920,000 | 1,920,000 | 0 | 0 |
| `1layer.psd` | 5,555 | 0 | 0 | 0 |
| `2layers.psd` | 5,555 | 1,181 | 812 | 0 |
| `adjustment-mask.psd` | 262,144 | 0 | 0 | 0 |
| `clip-adjustment.psd` | 1,024 | 41 | 41 | 41 |
| `group.psd` | 20,000 | 2,288 | 0 | 0 |
| `mask-disabled.psd` | 15,000 | 15,000 | 0 | 0 |
| `mask.psd` | 15,000 | 6,437 | 0 | 0 |
| `semi-transparent-layers.psd` | 10,000 | 6,888 | 0 | 0 |
| `text.psd` | 160,000 | 713 | 0 | 0 |
| `vector-mask.psd` | 15,000 | Failed to open | 529 | 409 |

The zero-layer file previously opened without artwork. It now opens as a document-sized bitmap. Reversing the decoded layer stack had also put opaque backgrounds above artwork. Import and export now preserve sibling paint order, including hidden folders. The editor can display 16-bit and floating-point RGB in its 8-bit working space.

Root RGB brightness/contrast and invert layers use the existing editable adjustment controls and document-space mask. The clipped hue adjustment in `clip-adjustment.psd` is still missing. Native brightness/contrast transfer curves outside the tested neutral sample remain approximate.

A real Chromium export and reopen preserved original image alpha 255 and mask alpha 128 and 0 at two points of an offset bitmap. Simple closed solid RGB shapes can import as editable Bézier paths, including when their rendered paths exactly reproduce the supplied 8-bit raster caches. A supported bitmap vector mask becomes an editable alpha matte. A mismatch in a single visible channel preserves the source raster and its edge coverage. Feathered or compound vector masks, smart objects, color profiles, and high-bit editing remain partial.

Uniform horizontal point type can stay editable when the editor can reproduce the cached pixels, or when the file only supplies its native type descriptor. A Chrome save/reopen preserved an edited title, color and fractional position. The public `text.psd` retains its appearance as a bitmap. Mixed-style, warped and missing-font documents still need independent native application checks.

All eleven VOO exports were also reopened in separate browser sessions. The visible pixels before and after VOO's own PSD save were identical in all eleven cases. Raster layers now render onto the document pixel grid, preserving antialiasing on fractional edges. In the 32-bit sample, moving a native path anchor by (+2, −1) and saving to PSD preserved both editable paths with seven and four anchors. The largest coordinate error among the anchors and handles was 0.000008 px. VOO's PSD output is 8-bit. The automatic page Frame also reopened as an extra enclosing group, so layer hierarchy and bit depth can change despite identical visible pixels. Evidence is in `/tmp/voo-fidelity-cold-psd-final.json` and `/tmp/voo-psd-pen-real.log`.

PhotoCraft reports matching its own rendering after PSD resave for 307 of 309 psd-tools files. That measurement has a different baseline and corpus from the source-composite comparisons above. [PhotoCraft's corpus and composite methodology](https://github.com/storytold/photocraft#psd-without-compromise)

We also ran the installed [PhotoCraft 0.23.1 production CLI](https://github.com/storytold/photocraft/tree/45066c482) offline on the same eleven original PSDs. It opened, saved and reopened all eleven. Its visible PNG pixels before and after that save were identical in all eleven cases. Against the source composites, both editors matched eight files exactly and nine within 2/255. Differences occur in different files. On `clip-adjustment.psd`, VOO differed beyond 2/255 at 41 pixels and PhotoCraft at zero. On `text.psd`, VOO's bitmap fallback matched the composite, while PhotoCraft retained native type and differed beyond 2/255 at 561 pixels. On `vector-mask.psd`, VOO differed beyond 2/255 at 409 pixels and PhotoCraft at 130. PhotoCraft retained the source 32-bit depth, two vector fills and three vector masks when resaving this PSD. Full counts, output structure and commands are in `/tmp/voo-photocraft-0231-oracle/`.

Reproduction logs and original input SHA-256 values are in `/tmp/voo-fidelity-baseline-eleven-pristine.json`, `/tmp/voo-fidelity-source-composite-final.json`, `/tmp/voo-text-browser.log` and `/tmp/voo-mask-external-chromium.log`. Reference decoding uses a separate buffer so the editor receives the unmodified PSD bytes. Registered regressions cover the importer, mask export, editable type, vector shapes and layer ordering. Photoshop itself and its native editing UI were not executed.
