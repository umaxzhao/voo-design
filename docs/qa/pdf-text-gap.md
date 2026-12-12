# PDF text gap (vector / extractable text)

Date: 2026-12-10. Worktree: `umaxzhao/voo-qwen-svg-integration`.

## Finding

**This worktree does not have vector PDF text.** `Export as PDF` is the
image-only fallback: the page is rasterised, then embedded as one image XObject.
There is no font resource, no text-showing operator and no `ToUnicode` map, so a
PDF viewer cannot select or copy the text.

## Evidence

Current `src/canvas/components/editor_hooks/export_editor_pdf.js` only contains:

- `jpegPageToPdf({ dataUrl, width, height })` - passes a JPEG through as
  `/DCTDecode`, or decodes a PNG and writes raw RGB(A);
- `rgbaPageToPdf(...)` - one `/Subtype /Image` XObject plus a `q ... /Im0 Do Q`
  content stream.

`export_editor_image.js` for `format === "pdf"` calls `engine.exportImage(...)`
and then `jpegPageToPdf(...)`; it never walks `editorDocument.nodes` text
layers. The QA PDF test asserts `/DCTDecode`, `/Im0`, and the absence of
`/Font`, `/ToUnicode`, `Tj` and `TJ`.

The vector implementation exists on other branches, not here. Commit
`ddc18a26` ("feat(export): vector PDF ...") is contained in
`consolidate/all-branches` and `rc/export-2026-12-09` and adds:

- `src/canvas/presentation/pdf-font.js` - TrueType table/cmap reader;
- `src/canvas/presentation/pdf-subset.js` - TrueType subsetter;
- `src/canvas/presentation/pdf-png.js` - PNG decoder;
- `src/canvas/presentation/pdf-image-source.js`;
- `src/canvas/presentation/pdf-shadow-bitmap.js`;
- `src/canvas/presentation/presentation-pdf-vector.js` - real PDF operators
  for shapes, text, clipping, opacity, rotation and gradients;
- export-dialog wiring for a `pdf-vector` format.

Later commits on those lines add `pdf-export-fonts.js` and font preflight
(`8b48aa74`, `1de3c2f2`).

## Exactly what is missing here

1. The PDF font pipeline: TrueType parsing, subsetting, `/FontFile2`,
   `/ToUnicode`, `/W` widths and per-glyph encoding.
2. The vector PDF writer and its content-stream text operators (`Tf`, `Tj`/`TJ`,
   text matrices) for text nodes.
3. The export-hook branch that walks the document instead of rasterising it,
   plus the `pdf-vector` export-dialog entry.
4. Font sources/configuration and bundled TTF assets used by that path.
5. Tests asserting extractable text and embedded fonts.

## Decision

Not ported. Bringing `ddc18a26` in would be a ~4,700-line cross-branch feature
spanning PDF, PPTX, export-dialog, trial-proxy and font-asset changes, not a
small wiring change, and the task forbids merging. The image-only path stays as
the documented fallback.

Test: `tests/unit/text_shaping_export_qa.test.js`, case
"packages the canvas raster as the image-only PDF fallback (no extractable
text)".
