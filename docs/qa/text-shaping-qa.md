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
| CJK | 1 | 1 | same | same | 34.8 | 36 | 80.0 / 72.8 | same |
| Emoji | 1 | 1 | same | same | 34.8 | 36 | 123.2 / 121.6 | same |
| Combining | 1 | 1 | same | same | 34.8 | 36 | 70.4 / 44.0 | same |
| Arabic | 1 | 1 | same | same | 34.8 | 36 | 114.4 / 104.8 | same |
| Devanagari | 1 | 1 | same | same | 34.8 | 36 | 114.4 / 56.8 | same |

"Same" means the exported string and the painted string are identical
(logical code-point order); neither side reorders the text itself.

## Mismatches found

| # | Mismatch | Evidence | Severity | Status |
| --- | --- | --- | --- | --- |
| 1 | SVG baseline is `node.y + fontSize`; canvas uses the font-metric baseline | 34.8 vs 36 for every 16 px sample (1.2 px) | medium | known, `it.fails` |
| 2 | SVG export does not wrap a fixed-width box when no `measureCtx` is passed; canvas always wraps | 4 canvas lines vs 1 SVG line for a 90 px box | medium | known, `it.fails` |
| 3 | Fallback width counts emoji code points instead of grapheme clusters | `👋🏽` 17.6 vs shaped 16 | low | known, `it.fails` |
| 4 | Fallback width counts combining marks as Latin glyphs | `é` 17.6 vs shaped 8.8 | low | known, `it.fails` |
| 5 | Fallback width counts Devanagari code points, not clusters | `नमस्ते` 52.8 vs shaped 24 | medium | known, `it.fails` |
| 6 | Fallback width counts Arabic code points, not clusters | `مرحبا` 44 vs shaped 40 | low | known, `it.fails` |
| 7 | `isWideChar` does not classify emoji as wide | returns false for `👋` | low | known, `it.fails` |

`it.fails` marks a known mismatch: the test passes while the bug exists and
starts failing (as a reminder to remove the marker) once it is fixed.

## Matches

- Text ordering is identical in canvas and SVG for every sample (logical order
  preserved; no exporter reordering).
- Left anchor x is identical (`text-anchor="start"` at `node.x`).
- Wrapping matches when the SVG exporter receives the canvas measurement
  context (the real export path does).
- The explicit font fallback stack is preserved verbatim in both renderers.
- PDF export is raster-only: the test finds `/DCTDecode` and `/Im0` and no
  `/Font`. Character positions and ordering in a PDF are therefore exactly the
  canvas raster that was embedded; PDF adds no second shaping pass.

## Fixes

None. The only candidate was the baseline mismatch (#1), but a correct fix has
to change both the exporter (`node.y + fontSize`) and the importer
(`y - fontSize`), use real font metrics on the canvas side, and update the
existing round-trip expectations. That is a coordinated layout change, not a
trivial mapping bug. The remaining mismatches are in the heuristic fallback
measurement, which only runs when Canvas2D metrics are unavailable.

## Limitations

- The mock canvas models shaping; it is not a browser. Bidi visual order,
  Arabic joining forms, Devanagari reordering and emoji font fallback still
  need a manual browser/Electron check.
- PDF is a raster image, so it cannot be compared glyph by glyph; only its
  image-only nature and the source canvas raster are verifiable headlessly.
