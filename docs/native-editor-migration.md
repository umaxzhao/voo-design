# Native GPUI editor migration

## Target

Replace the production editor with a native Rust + GPUI application on Windows and macOS. The existing `native/gpui-canvas` viewer is rendering evidence, not editor completion. Tauri and Electron may remain host/integration shells during migration, but supported editing must not depend on a WebView or the old JavaScript editor.

## Non-negotiable contracts

- Keep `.voo` read/write compatibility and the flat, bottom-first document node list.
- Preserve immutable document edits and undo/redo semantics.
- Use one cross-platform document, camera, hit-test and transaction implementation.
- Reuse the GPUI prototype's tile visibility, PNG decode, cache budgets, detail protocol and replay tooling where applicable.
- Compare native output with the existing authoritative renderer and exercise real pointer input. FPS alone is not acceptance evidence.
- Do not claim full editor parity while text, images, effects, masks, import/export or agent workflows still require the old editor.

## Phase 1 — native editable foundation

- Native document model and `.voo` open/save round trip.
- Rectangle and nested Frame nodes, flat parent ordering and stable IDs.
- Native vector/Frame painting, selection and hit testing.
- Create, select and move nodes; immutable transactions with undo/redo.
- Pointer-anchored zoom, pan and viewport culling.
- Unit tests plus Windows/macOS replay evidence.

## Phase 2 — daily design editing

- Ellipse, vector paths, text and raster images.
- Resize, rotate, multi-selection, grouping, alignment and snapping.
- Inspector fields, layer tree, copy/paste and deletion.
- PNG/SVG export and project thumbnails.

## Phase 3 — compatibility and advanced document features

- FIG/PSD/Pen/SVG import and the documented per-format loss behavior.
- Effects, masks, clips, opacity isolation and blend modes.
- Auto Layout, components/variants, comments and motion timeline.

## Phase 4 — product integration

- Workspace/recents, onboarding and file associations.
- Local AI features, design agent and MCP tool contracts.
- Collaboration, presentation and desktop release/signing.

Each phase ships only when its tests pass on both desktop families. Features not yet migrated remain explicitly listed as unavailable rather than silently falling back to the WebView editor.

## Current native status (2026-12-08)

Implemented in `native/gpui-editor`:

- `.voo` binary open/save (v1/v2), multi-page switching, validation and immutable history.
- Selection by click, shift-click and marquee; move, resize (single and multi), rotate, nudge, snapping with guides, layer drag reorder.
- Clipboard copy/cut/paste/duplicate and grouping.
- Auto Layout: direction, wrap, gap/crossGap, padding, justify/align/align-content, hug/fill sizing and min/max clamps.
- Text: shaping, wrapping, text case, weight, italic, underline/strikethrough, paragraph spacing and caret-aware editing.
- Inspector: position, size, rotation, opacity, fill, blend mode and text style fields.
- SVG import; SVG and PNG export, including the `--export-svg` / `--export-png` / `--render-svg` CLI modes.
- macOS compositing layer for blend modes, image masks and container clips, plus drop shadows and outer glows.

Not migrated yet:

- Components/variants/instances, boolean/video/3d/adjustment layers, the full effect set.
- FIG/PSD import; SVG text and bitmap import.
- Windows compositing: blend modes and masks fall back to GPUI painting there.
- IME input, mouse text selection and mixed-style text runs.
- Collaboration, agent/MCP workflows, recents/file associations and release signing.

## FIG import path

The native binary does not parse Figma's private `.fig` format. The existing
JavaScript importer converts it instead:

```
node scripts/fig-to-voo.mjs <input.fig> <output.voo>
```

The script reuses `figBytesToVooFileStreaming` and the binary `.voo` encoder, so
the Rust editor opens the result with its normal project reader. Verified with
the `layout-1.fig` / `layout-3.fig` fixtures: eight layers each, rendered to
PNG through the native exporter. Running the importer under Node has no text
measurement, so text layers arrive with a zero box until the shell (which has a
canvas) performs the conversion.

## Text rendering notes

- Inline `textRuns` (byte ranges with fill, family, weight, italic, size,
  underline/strikethrough) are painted by GPUI as per-segment shaped lines, by
  CoreText as attributed spans in the macOS layer canvas, and exported as one
  `<text>` per segment (resvg ignores tspan styles).
- Vertical text (`direction: "vertical"`) stacks lines as right-to-left columns.
  CJK stays upright and Latin rotates in the SVG export and the CoreText path;
  GPUI cannot rotate glyphs yet and draws them upright.
- The Latin rotation direction in the CoreText path is best-effort and has not
  been inspected on a display yet; verify it on a desktop before relying on it.
- Emoji need an emoji family first in the font list, otherwise usvg renders the
  whole line as .notdef boxes; the exporter does that automatically.

## Cross-renderer consistency

The same document is drawn by three renderers. This is what each supports
today; entries marked (approx) are known approximations.

| Feature | GPUI canvas | macOS CALayer | SVG/PNG export |
| --- | --- | --- | --- |
| Solid fill, opacity | yes (images via cached alpha) | yes | yes |
| Gradient fill | quads only | yes | yes |
| Corner radius | images (banded approx) | yes | yes |
| Stroke (node/PSD) | quads, paths, images | yes | yes (centered positions) |
| Drop shadow / glow | quads | yes | yes |
| Image crop | yes | contentsRect | yes |
| Blend modes | no | yes | yes |
| Image masks / clips | no | yes | yes |
| Text: plain | yes | yes | yes |
| Text: rich runs | yes (one size per line before segmentation) | yes | yes (estimated before real measurement) |
| Text: vertical | yes (Latin upright) | yes (rotation best-effort) | yes (Latin rotated) |
| Text: rotation | no | yes | yes |
| Shape rotation | quads | yes | yes |

The GPUI column is limited by GPUI's public primitives (no blend modes, no
glyph rotation, rectangular masks only). The raster compositing fallback
covers documents that need blend modes or masks on platforms without the
CALayer overlay.
