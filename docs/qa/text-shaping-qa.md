# Text shaping QA: canvas vs SVG vs PDF

Date: 2026-12-10. Test: `tests/unit/text_shaping_export_qa.test.js`.

## Method

Six scripts were measured at 16 px with a shaping-aware mock Canvas2D
(`Intl.Segmenter` graphemes, 1 em for CJK/emoji, 0.5 em for Arabic/Devanagari,
0.55 em for Latin, zero advance for lone combining marks):

| Sample | Text |
| --- | --- |
| Latin | `Hello VOO` |
| CJK | `你好，世界` |
| Emoji | `Hello 👋🏽 world` |
| Combining marks | `é ä ñ` (base + U+0301/U+0308/U+0303) |
| Arabic RTL | `مرحبا بالعالم` |
| Devanagari | `नमस्ते दुनिया` |

The canvas side records what `drawTextNode` actually paints (`fillText` text,
x, y, font). The SVG side parses the `documentToSvg` text output (`<text>`
attributes plus each `<tspan>`). PDF is checked separately because it has no
text objects: `jpegPageToPdf` embeds one image XObject.

## Script comparison

| Sample | Canvas lines | SVG lines | Ordering | Left anchor x | Canvas baseline y | SVG y | Fallback width vs shaped | Font stack |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: | --- |
| Latin | 1 | 1 | same | same | 34.8 | 34.8 | 79.2 / 79.2 | same |
| CJK | 1 | 1 | same | same | 34.8 | 34.8 | 80.0 / 80.0 | same |
| Emoji | 1 | 1 | same | same | 34.8 | 34.8 | 121.6 / 121.6 | same |
| Combining | 1 | 1 | same | same | 34.8 | 34.8 | 44.0 / 44.0 | same |
| Arabic | 1 | 1 | same | same | 34.8 | 34.8 | 104.8 / 104.8 | same |
| Devanagari | 1 | 1 | same | same | 34.8 | 34.8 | 56.8 / 56.8 | same |

"Same" means the exported string and the painted string are identical
(logical code-point order); neither side reorders the text itself.

## Mismatches found

| # | Mismatch | Evidence before | After | Status |
| --- | --- | --- | --- | --- |
| 1 | SVG baseline is `node.y + fontSize`; canvas uses the font-metric baseline | 34.8 vs 36 at 16 px (1.2 px) | 34.8 = 34.8 | fixed |
| 2 | SVG export does not wrap a fixed-width box when no `measureCtx` is passed | 4 canvas lines vs 1 SVG line for a 90 px box | same lines | fixed |
| 3 | Fallback width counts emoji code points instead of grapheme clusters | `👋🏽` 17.6 | 16 | fixed |
| 4 | Fallback width counts combining marks as Latin glyphs | `é` 17.6 | 8.8 | fixed |
| 5 | Fallback width counts Devanagari code points, not clusters | `नमस्ते` 52.8 | 24 | fixed |
| 6 | Fallback width counts Arabic code points, not clusters | `مرحبا` 44 | 40 | fixed |
| 7 | `isWideChar` does not classify emoji as wide | false for `👋` | true | fixed |

Baseline delta before the fix (canvas baseline is authoritative):

| Font size | Old SVG y | Canvas baseline | Delta |
| ---: | ---: | ---: | ---: |
| 12 | 12 | 11.1 | +0.9 |
| 16 | 16 | 14.8 | +1.2 |
| 24 | 24 | 22.2 | +1.8 |
| 48 | 48 | 44.4 | +3.6 |

## Matches

- Text ordering is identical in canvas and SVG for every sample (logical order
  preserved; no exporter reordering).
- Left anchor x is identical (`text-anchor="start"` at `node.x`).
- Wrapping matches with the canvas measurement context (the real export path)
  and without it: the exporter now falls back to the same heuristic.
- Heuristic fallback widths match the shaping baseline for all six samples.
- The explicit font fallback stack is preserved verbatim in both renderers.
- Canvas and SVG baselines match at 12, 16, 24 and 48 px.
- PDF export is raster-only: the test finds `/DCTDecode` and `/Im0` and no
  `/Font`. Character positions and ordering in a PDF are therefore exactly the
  canvas raster that was embedded; PDF adds no second shaping pass.

## Text decoration and vertical writing (CJK)

Test: `tests/unit/svg_text_decoration_vertical_qa.test.js`.

| Aspect | Canvas | SVG export before | SVG export now | SVG re-import before | SVG re-import now |
| --- | --- | --- | --- | --- | --- |
| underline | painted as a rect under each horizontal line | `text-decoration="underline"` | same | lost | kept as `underline: true` |
| strikethrough | no node field, never painted | not exported | not exported | not representable | not representable |
| 直排 CJK, one column | upright characters, top to bottom | `writing-mode="tb"` | `writing-mode="vertical-rl"` + `text-orientation="upright"` | lost: imported as horizontal | one vertical column, x/y restored |
| 直排 CJK, several columns | columns advance right to left | first column at `node.x`, continuation `dx=-lineHeight` | first column at `node.x + (columns-1)*lineHeight`, continuation `dx=-lineHeight` | lost: `<tspan>` became a separate horizontal node; head column disappeared | all columns rebuilt into one vertical node, x/y/width/height restored |
| underline in 直排 | now painted as a vertical rule left of each column | exported | exported | lost | kept on the node |
| Latin in 直排, `text-orientation: mixed` | now rotated 90° clockwise; CJK stays upright | `upright` hard-coded | `text-orientation="mixed"` | orientation lost | `textOrientation: "mixed"` kept |
| Latin in 直排, `text-orientation: upright` or unset | upright (historical default) | `upright` hard-coded | `text-orientation="upright"` | orientation lost | `textOrientation: "upright"` kept |

Fixed mapping gaps: the modern `vertical-rl` value, upright orientation, the
first-column x offset that matches the canvas `colX` calculation, and the
importer's reconstruction of all vertical columns plus `text-decoration:
underline`.

Known losses left in place: strikethrough has no scene-model field, and
`text-orientation` is only honoured for Latin/Number glyphs (mixed rotates them;
CJK stays upright). The canvas underline in 直排 is drawn on the left side of
each column, matching the block-end side after rotating a horizontal underline.

## Bidirectional text (Arabic/Hebrew + Latin + digits)

Test: `tests/unit/bidi_text_qa.test.js`, paragraph
`שלום Hello 123 مرحبا world 456 עולם`.

| Aspect | Before | After |
| --- | --- | --- |
| paragraph base direction | neither canvas nor SVG set it (LTR default) | first strong character decides: canvas `ctx.direction`, SVG `direction="rtl"` |
| SVG anchor for RTL | `left` always mapped to `start`, which flips to the right edge | physical edge kept: RTL left uses `end` at `node.x`, RTL right uses `start` at `node.x + width` |
| Latin words / digit runs | whole whenever the box can hold them | unchanged |
| hard-break units | code points, so a line could start with a combining mark (`letterSpacing > 0`) | grapheme clusters; no line starts with a mark |
| canvas vs SVG lines (same `measureCtx`) | identical layout function | identical |

Visual parity is checked in a real browser by
`tests/unit/bidi_visual_qa.test.js`: Playwright Chromium draws the captured
canvas calls on one canvas, rasterizes the exported SVG on another, and compares
RGBA pixels at 320x200 with 20 px text. Tolerance: 2% of pixels and mean error
2.0.

| Case | Differing pixels | Diff ratio | Mean error | Verdict |
| --- | ---: | ---: | ---: | --- |
| RTL mixed Arabic/Hebrew/Latin/digits | 0 | 0 | 0 | pass |
| Devanagari complex shaping | 0 | 0 | 0 | pass |
| vertical CJK, short column (`春眠`) | 153 | 0.0024 | 0.17 | pass |
| vertical mixed orientation (`AB 12`, rotated Latin/digits) | 577 | 0.0090 | 1.64 | pass |
| horizontal Latin (`Hello VOO 123`) | 0 | 0 | 0 | pass |
| Thai wrapping, no spaces | 0 | 0 | 0 | pass |
| Hindi wrapping | 0 | 0 | 0 | pass |
| Tamil wrapping | 0 | 0 | 0 | pass |
| Khmer wrapping | 0 | 0 | 0 | pass |
| emoji ZWJ sequence (`👩🏽‍💻`, family) | 0 | 0 | 0 | pass |
| vertical CJK, long 3-column paragraph | 1,217 | 0.0190 | 1.27 | pass |

The canvas painter centers each glyph in its column and the vertical SVG y
uses the line-box top, matching SVG's inline-start geometry. The per-column
diagnosis found the same systematic error in every column: SVG ink was one
device pixel right and below canvas ink, while the column advance matched
(25 px). A half-pixel vertical raster offset in the SVG export (inverted on
import) removes that shift and brings the vertical cases inside tolerance. The
offset is applied only in the vertical branch, and the horizontal Latin, RTL,
Devanagari, Thai and emoji ZWJ pixel cases remain at exactly 0 differing pixels. For mixed
orientation, rotated Latin/digit glyphs also centre on the column's middle
baseline. This covers Chromium with the system `sans-serif` fallback; other
browsers and font stacks are not asserted.

## Script support matrix

"Pixel-verified" means the Playwright Chromium canvas-vs-SVG comparison in
`tests/unit/bidi_visual_qa.test.js`. "Wraps correctly" means the line-breaking
tests below (kinsoku, grapheme boundaries, script word units where asserted).

| Script | Pixel-verified? | Wraps correctly? | Known limits |
| --- | --- | --- | --- |
| Latin | yes (horizontal, vertical mixed) | yes, words stay whole | vertical long mixed CJK+Latin remains marginal |
| CJK (Han) | yes (horizontal, vertical short and long) | yes, kinsoku + column round-trip | Hiragana/Katakana not separately pixel-checked |
| Emoji | yes (ZWJ sequences) | n/a, single line | colour emoji depends on the platform font |
| Combining marks | yes (Latin base + marks) | yes, no mark-leading line | fallback width uses grapheme clusters |
| Arabic (RTL) | yes (mixed paragraph) | yes | base direction inferred; visual bidi only asserted in Chromium |
| Hebrew (RTL) | yes (mixed paragraph) | yes | same |
| Devanagari / Hindi | yes | yes, no mark-leading line | Indic word segmentation not asserted |
| Thai | yes | yes, dictionary words stay whole | quality depends on `Intl.Segmenter`'s Thai dictionary |
| Tamil | yes | yes, no mark-leading line | Indic word segmentation not asserted |
| Khmer | yes | yes, no mark-leading line | Indic word segmentation not asserted |
| Vertical CJK | yes | yes, export/import round-trip | `text-orientation` mixed only rotates Latin/Number |
| Bidi Latin/Arabic/Hebrew/digits | yes | yes | no non-Chromium bidi visual assertion |

## Text rendering performance (500 layers)

Benchmark: `node scripts/text-render-bench.mjs` (optional
`LAYERS`/`RUNS`). It builds 500 text layers across the scripts above with mixed
font sizes, alignment, box widths, letter spacing and paragraph spacing, then
measures layout + paint against a shaping-aware mock Canvas2D. Five runs after
JIT warmup; cold clears the layout cache each run, warm repeats on the same
page.

| Run | Cold median | Cold / layer | Warm median | Warm / layer | Checksum |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 8.63 ms | 0.0173 ms | 1.83 ms | 0.0037 ms | `bd94dc68` |
| 2 | 8.21 ms | 0.0164 ms | 2.04 ms | 0.0041 ms | `bd94dc68` |

The V8 profile is flat: `getTextLayout` is the largest JS entry, but most of
its work is a cache hit, and the warm run is ~4x faster than the cold one.
A candidate micro-optimisation (cheaper cache byte accounting) measured within
noise, so it was reverted; no production code changed. This measures layout and
cache work, not GPU rasterisation.

## Thai line breaking

Test: `tests/unit/thai_line_breaking_qa.test.js`,
`ภาษาไทยทดสอบการตัดบรรทัดโดยไม่ใช้ช่องว่าง`.

| Rule | Before | After |
| --- | --- | --- |
| Thai dictionary words stay whole once they fit the box | hard-break split them at graphemes (`ไทย` became `ไท` / `ย`) | `breakUnits` uses `Intl.Segmenter` for every script, so Thai words stay whole |
| a word wider than the box | still hard-broken | still hard-broken, on graphemes |
| line starts with a combining mark | avoided by grapheme splitting | unchanged |
| canvas vs SVG export lines | same layout function | identical |

## Indic and Khmer line breaking

Test: `tests/unit/indic_line_breaking_qa.test.js`.

| Script | Sample | Lines at 16/24/32/48 px | Text preserved | Mark-leading lines | Canvas/SVG |
| --- | --- | --- | --- | ---: | --- |
| Hindi | `हिन्दीपाठपरीक्षण` | 4/3/2/2 | yes | 0 | identical |
| Tamil | `தமிழ்மொழிபரிசோதனை` | 5/4/3/2 | yes | 0 | identical |
| Khmer | `សួស្តីពិភពលោក` | 4/3/3/2 | yes | 0 | identical |

## CJK line breaking with mixed Latin

Test: `tests/unit/cjk_line_breaking_qa.test.js`, mixed paragraph
`这是一个 mixed 中文与 English 混排的句子，包含（括号）和标点。Hello world!`,
box widths 20-200 px.

| Rule | Before | After |
| --- | --- | --- |
| closing punctuation may not start a line (`，。、）」』！？：；`) | held by the glue rule | unchanged |
| opening punctuation may not end a line (`（「『`) | violated when the opening mark was the only unit: a line contained just `（` | the mark is carried onto the next chunk |
| Latin words stay whole when the box can hold them | already held (split only when the word itself overflows) | unchanged |
| canvas vs SVG export with the same `measureCtx` | same `layoutTextLines` | identical lines |

## Fixes

- `isWideChar` now recognises emoji presentation and regional indicators, and
  `estimateTextSize` measures grapheme clusters with `Intl.Segmenter`: marks and
  joiner/modifier-only clusters advance zero, complex scripts (Arabic,
  Devanagari, other Indic, Thai, Hebrew) use 0.5 em, wide clusters 1 em, and the
  rest 0.55 em.
- `svgTextLines` now wraps a fixed-width box even without a `measureCtx`, using
  the same `layoutTextLines` code as the canvas with a heuristic measurement
  context.

The baseline is now computed by `src/canvas/editor/text_baseline.js`, shared by
the canvas layout, SVG export, and both SVG importers. The exporter uses real
font metrics when a measurement context is present and the same 0.8em/0.2em
estimate otherwise; the importers invert that estimate, so save/reopen keeps
the text top at 12/16/24/48 px. PDF remains image-only and is not a shaping
pass at all.

## Limitations

- The mock canvas models shaping; it is not a browser. Bidi visual order,
  Arabic joining forms, Devanagari reordering and emoji font fallback still
  need a manual browser/Electron check.
- PDF is a raster image, so it cannot be compared glyph by glyph; only its
  image-only nature and the source canvas raster are verifiable headlessly.
