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
| Latin | 1 | 1 | same | same | 34.8 | 36 | 79.2 / 79.2 | same |
| CJK | 1 | 1 | same | same | 34.8 | 36 | 80.0 / 80.0 | same |
| Emoji | 1 | 1 | same | same | 34.8 | 36 | 121.6 / 121.6 | same |
| Combining | 1 | 1 | same | same | 34.8 | 36 | 44.0 / 44.0 | same |
| Arabic | 1 | 1 | same | same | 34.8 | 36 | 104.8 / 104.8 | same |
| Devanagari | 1 | 1 | same | same | 34.8 | 36 | 56.8 / 56.8 | same |

"Same" means the exported string and the painted string are identical
(logical code-point order); neither side reorders the text itself.

## Mismatches found

| # | Mismatch | Evidence before | After | Status |
| --- | --- | --- | --- | --- |
| 1 | SVG baseline is `node.y + fontSize`; canvas uses the font-metric baseline | 34.8 vs 36 for every 16 px sample (1.2 px) | unchanged | known, `it.fails` |
| 2 | SVG export does not wrap a fixed-width box when no `measureCtx` is passed | 4 canvas lines vs 1 SVG line for a 90 px box | same lines | fixed |
| 3 | Fallback width counts emoji code points instead of grapheme clusters | `👋🏽` 17.6 | 16 | fixed |
| 4 | Fallback width counts combining marks as Latin glyphs | `é` 17.6 | 8.8 | fixed |
| 5 | Fallback width counts Devanagari code points, not clusters | `नमस्ते` 52.8 | 24 | fixed |
| 6 | Fallback width counts Arabic code points, not clusters | `مرحبا` 44 | 40 | fixed |
| 7 | `isWideChar` does not classify emoji as wide | false for `👋` | true | fixed |

`it.fails` marks a known mismatch: the test passes while the bug exists and
starts failing (as a reminder to remove the marker) once it is fixed.

## Matches

- Text ordering is identical in canvas and SVG for every sample (logical order
  preserved; no exporter reordering).
- Left anchor x is identical (`text-anchor="start"` at `node.x`).
- Wrapping matches with the canvas measurement context (the real export path)
  and without it: the exporter now falls back to the same heuristic.
- Heuristic fallback widths match the shaping baseline for all six samples.
- The explicit font fallback stack is preserved verbatim in both renderers.
- PDF export is raster-only: the test finds `/DCTDecode` and `/Im0` and no
  `/Font`. Character positions and ordering in a PDF are therefore exactly the
  canvas raster that was embedded; PDF adds no second shaping pass.

## Fixes

- `isWideChar` now recognises emoji presentation and regional indicators, and
  `estimateTextSize` measures grapheme clusters with `Intl.Segmenter`: marks and
  joiner/modifier-only clusters advance zero, complex scripts (Arabic,
  Devanagari, other Indic, Thai, Hebrew) use 0.5 em, wide clusters 1 em, and the
  rest 0.55 em.
- `svgTextLines` now wraps a fixed-width box even without a `measureCtx`, using
  the same `layoutTextLines` code as the canvas with a heuristic measurement
  context.

The baseline mismatch (#1) is deliberately left. A correct fix has to change
both the exporter (`node.y + fontSize`) and the importer (`y - fontSize`), use
real font metrics on the canvas side, and update the existing round-trip
expectations. That is a coordinated layout change, not a trivial mapping bug.
PDF remains image-only and is not a shaping pass at all.

## Limitations

- The mock canvas models shaping; it is not a browser. Bidi visual order,
  Arabic joining forms, Devanagari reordering and emoji font fallback still
  need a manual browser/Electron check.
- PDF is a raster image, so it cannot be compared glyph by glyph; only its
  image-only nature and the source canvas raster are verifiable headlessly.
