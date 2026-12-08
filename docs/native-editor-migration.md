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
