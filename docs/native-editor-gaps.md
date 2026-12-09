# Native editor: known gaps

Priorities: P0 blocks using the native canvas as the product, P1 blocks parity for
common work, P2 is polish. Every item names how it is accepted.

Batch 1 (text + compositing consistency) is done: A3, A4, A5 and B1 are fixed
on main; the rows stay for their acceptance criteria.

Batch 3: B4 is fixed (inside rings stay on the node, centered/outside rings
are siblings of the clipping frame), B6 is fixed (the raster fallback is
keyed by a render content signature) and C4 is fixed (SVG masks import as
luminance/alpha mask containers; mask and clip on one element nest mask then
clip). Mask content that is text or images is still skipped.

Batch 6: D2 is partly fixed. Export: inner shadow, inner glow, gradient overlay
and satin as SVG filter primitives / clipped overlays. Live canvas: GPUI paints
inner effects as fading edge bands (geometric approximation, no blur) and the
macOS layer paints a hard-edged inverted-mask inner shadow/glow (blur not
applied). Texture is now approximated in the export with feTurbulence (seeded, stitched) tinted and clipped to the shape; it is not Photoshop-identical and is not drawn on the live canvases.

Batch 5: C3 is fixed (PSD groups restore their nesting) and C2 is partly
fixed: EngineData supplies font size, leading, tracking, justification and
paragraph spacing; font family and per-span colours still fall back.

Batch 4: C5 is fixed (group transforms bake into path geometry and text/image
nodes keep rotation, skew and mirror extras; skew is stored, not yet rendered).

Batch 2: A9 is fixed (case applies per run segment) and A7 is fixed (the
CoreText bitmap draws the selection and IME marked range with exact line
offsets, cached per range). A1 and A2 are blocked by GPUI's public API (no
glyph or text rotation); A6 stays a documented approximation.

## A. Text rendering consistency

| # | Gap | P | Acceptance |
| --- | --- | --- | --- |
| A1 | GPUI cannot rotate glyphs: vertical Latin is upright in the live canvas (export and CoreText rotate it) | P1 | GPUI rotates Latin in vertical text, or the limitation is surfaced in the UI |
| A2 | GPUI does not rotate text nodes at all | P1 | Text rotates with its node in the live canvas |
| A3 | Vertical text in GPUI ignores per-run styles and the emoji family | P1 | `textRuns` style and emoji fallback apply per glyph; unit test of the resolver |
| A4 | SVG text baseline uses `0.8 * fontSize` instead of real ascent/descent | P1 | Baseline comes from measured metrics; test asserts the y value |
| A5 | SVG export ignores paragraph spacing between lines | P2 | Line tops advance by paragraph spacing; test |
| A6 | GPUI text shadow has no blur; stroke is an 8-direction approximation | P2 | Documented approximation (GPUI has no blur/stroke glyph API) |
| A7 | Text selection/marked range is not painted in the CoreText path | P2 | Selection and marked range drawn in the layer bitmap |
| A8 | Text stroke position (inside/outside) has no meaning for text in any path | P2 | Documented; centered everywhere |
| A9 | Rich text case transform is skipped (run offsets are on the raw text) | P2 | Offsets mapped through the case transform |

## B. Compositing layer consistency

| # | Gap | P | Acceptance |
| --- | --- | --- | --- |
| B1 | Every blend mode maps to a Core Animation filter | P1 | Table test covers all `BLEND_MODES` |
| B2 | Gradient direction in the layer canvas is unverified | P1 | Desktop check against the SVG export |
| B3 | Latin rotation direction in vertical CoreText text is unverified | P1 | Desktop check |
| B4 | Clipping frames clip an outside stroke ring | P2 | Ring visible or documented |
| B5 | The layer compositing path is macOS only (raster fallback elsewhere) | P1 | Documented; Windows needs DirectComposition |
| B6 | Raster fallback re-renders the page on every document revision | P2 | Only wasteful revisions re-render (cached by revision) |

## C. Imports

| # | Gap | P | Acceptance |
| --- | --- | --- | --- |
| C1 | FIG parsing depends on Node (private format) | P1 | Documented pipeline; native parser would be a new project |
| C2 | PSD text styles are approximate (no EngineData parsing) | P2 | Documented fields: size, colour, family |
| C3 | PSD layer groups are flattened | P2 | Group hierarchy preserved |
| C4 | SVG `<mask>` is not imported (clip-path is) | P2 | Mask imported as a native mask |
| C5 | SVG import ignores rotation/shear on groups | P2 | Transform baked into nodes |

## D. Editor features

| # | Gap | P | Acceptance |
| --- | --- | --- | --- |
| D1 | Component properties UI, nested overrides, instance swap | P1 | Panels edit overrides per layer |
| D2 | Full effect set (inner shadow/glow, bevel, satin, texture, gradient overlay) | P1 | Painted or explicitly listed as unsupported |
| D3 | Windows compositing | P1 | DirectComposition or an equivalent documented |
| D3 | Collaboration | P1 | Server, protocol and conflict merge |
| D4 | Agent/MCP inside the native editor | P1 | Tool contracts wired |
| D5 | File associations, signed/notarized release, thumbnails | P2 | Owner credentials; documented flow |

## Verification debt

- No Windows/macOS pointer replay evidence yet.
- CALayer output cannot be tested headlessly; the matrix in
  `native-editor-migration.md` records which columns are verified.
