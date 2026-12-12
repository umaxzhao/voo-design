# Storyboard on the canvas (v2 link)

Status: link, scene and controller landed and mounted in the Web/Electron editor; no GPUI support.

## Support boundary

| Surface | Frames / layers | Storyboard v2 board | Canvas <-> board link |
| --- | --- | --- | --- |
| Web / Electron (React canvas) | Supported (`kind: "group"` with `isFrame`/`frame`/`containerType: "frame"`) | Supported (`src/canvas/storyboard/*`, document key `storyboard`) | Supported: pure link + scene + controller, mounted by `use_storyboard_canvas_link` |
| GPUI native editor (`native/gpui-editor`) | Basic document/view support | Not implemented (no storyboard code in the native tree) | Not implemented |

The GPUI tree has no Storyboard board, shot model or Storyboard Frames, so the
link contract currently applies to the Web/Electron canvas only.

## Identity

- **Board**: `board.id` (`voo.storyboard.board`, version 2).
- **Shot**: `shot.id`, stable across reorder, copy, split and undo. Indexes are
  display order only and are never identity.
- **Shot Frame**: deterministic node id `sb-<boardId>-<shotId>`
  (`shotFrameNodeId`). If an unrelated node already owns that id, the planner
  appends a numeric suffix deterministically.
- **Film Frame**: `sb-<boardId>-output` (`outputFrameNodeId`), one assembled
  film next to the shot Frames.

Frame metadata is stored on the node, so a `.voo` keeps the mapping with the
layers:

| Field | Meaning |
| --- | --- |
| `storyboardBoardId` | Board the Frame belongs to |
| `storyboardShotId` | Stable shot id (shot Frames only) |
| `storyboardRole` | `shot` \| `output` \| `source` |
| `storyboardIndex` | Display order, never identity |
| `storyboardState` | Shot state shown in the Frame name |
| `storyboardVersionHash` | Board version the Frame metadata reflects |
| `storyboardStart` / `storyboardEnd` | Timeline window in seconds |
| `storyboardPreview` | Thumbnail/asset hash currently previewed |
| `storyboardEdit` / `storyboardSyncedEdit` | One-shot canvas edit signal |

The Frame name shows number, time window, camera move and state (for example
`01 · 00:00–00:02 · pushes in slowly · ready`). Frames already render their name
above the output rect, so metadata stays outside the rendered picture without a
new control.

## Sync rules

`planStoryboardCanvasSync({ board, nodes, placeMissing })` returns a plan;
`applyStoryboardCanvasPlan(nodes, plan)` applies it purely.

- **Explicit placement only**: `placeMissing` defaults to `false`; missing shots
  are reported and nothing is created. `planExplicitStoryboardPlacement` is the
  user action that places the board.
- **One Frame per shot**: duplicates are reported, never merged or deleted, and
  a second sync after applying inserts nothing.
- **Board -> canvas**: metadata/index/time/preview changes become targeted
  patches. Geometry is never patched, so a dragged Frame keeps its position.
- **Canvas -> board**: editing a shot Frame calls `markShotFrameEdited`; the
  next plan reports `canvasEdits`, and `consumeCanvasEdits` applies the implied
  board patch (`patchForShot`, e.g. a new preview) and clears the signal in one
  pass. `markShotFrameSynced` is the explicit clear. This is the loop guard.
- **Delete**: a Frame whose shot disappeared becomes an orphan and stays on the
  canvas. Old footage is never destroyed by an edit.
- **Reorder / copy / undo / redo**: keys are shot ids, so a reorder only updates
  indexes, a copy gets a new shot id and a new Frame, and history snapshots
  reconcile without duplicates.

## Runtime integration

`src/canvas/components/editor_hooks/use_storyboard_canvas_link.js` is mounted
once per focused page (`editor_page.jsx`) and only binds the controller to
React, the store board (`storyboardBoard` / `setStoryboardBoard`) and the page
engine:

- A board created in this session (`isFreshStoryboardBoard`) places its Frames
  once. A board restored from an old project is never placed on open; it waits
  for the explicit action.
- Every committed document change reconciles once. The content hash stored on
the Frame makes the second pass a no-op, so there is no update loop.
- All writes go through `engine.setDoc(nextDoc, { name })`, so placing, syncing
  and setting the result movie are single undoable history entries and are
  persisted by the normal `.voo` save path.
- `window.__vooStoryboardCanvas = { place, sync, setMovie, summary }` is the
  imperative contract for the toolbar owner and the E2E driver. The visible
  entry point stays in the existing bottom bar.
- The result movie lives in the separate output Frame. Setting it refreshes
  only that Frame; shot Frames keep their originals, and reopening a project
  never resumes a movie by itself.

## Content and revision safety

`storyboard_canvas_scene.js` owns the Frame children: exactly one 16:9
preview image (fallback placeholder when the shot has no still) filling the
Frame, and nothing else. The output Frame holds a playable video layer when a
movie URL exists, otherwise the poster. Children are ordinary editable nodes.
Shot number and duration live in the Frame name (`01 · 00:02`), outside the
output rect, so labels are never part of the exported picture; the result Frame
is named `Poster · 00:15` until a movie makes it `Film · 00:15`. Child layers
inherit the shot id for selection resolution but are never indexed as Frames:
`storyboardFrameRole` requires a real Frame container. The Frame fingerprint
covers children only, so dragging a Frame is not a content edit.

An edit is only authoritative for the board version it was drawn against. When
the board changed first, the plan reports the Frame in `staleEdits`, retires the
signal (`SYNCED_EDIT = EDIT`) and refreshes the Frame layers from the board
instead of applying the old canvas content over the newer shot.

## Board semantics reused

The link does not reimplement generation authority. The board owner uses
`boardReducer` (`src/canvas/storyboard/storyboard_state.js`):

- Editing a shot keeps `videoAsset`, moves its approval to history and marks
  the shot `outdated`.
- An async result for an older version settles as `stale` and cannot overwrite
  the edit.
- Nothing is submitted automatically, and an approval alone never dispatches.

## Acceptance

NOIR five-shot example (2 + 4 + 3 + 3 + 3 = 15 s, 16:9) from
`tests/fixtures/storyboard_planning_noir.js` is used in
`tests/unit/storyboard_canvas_link.test.js`:

```sh
# Windows: the user-level ESBUILD_BINARY_PATH points at an old esbuild
unset ESBUILD_BINARY_PATH
./node_modules/.bin/vitest run tests/unit/storyboard_canvas_link.test.js tests/unit/storyboard_canvas_scene.test.js tests/unit/storyboard_canvas_controller.test.js
# 18 + 10 + 8 passed
```

Covered: explicit placement (5 + 1 Frames), no implicit placement on open,
idempotent second sync, child-layer -> shot resolution, drag without timing
change, reorder, delete (orphan kept), copy, undo/redo, stale async result and
approval invalidation, one-shot canvas edit signal and its board-side
consumption, `.voo` JSON cold reopen
(mapping + child layer kept, pending generation failed, no resumed permission),
collision/duplicate protection, timecode and taskbar summary. The scene suite
adds deterministic child ids, placeholder fallback, separate result video vs
poster, user-layer preservation, fingerprint scope and bounded history. The
controller suite drives a fake engine through place/sync/setMovie, undo/redo,
revision conflicts and a cold reopen without writes.

## Not covered here

- UI entry point in `editor_contextual_taskbar.jsx` (owned by the bottom-bar
  context) and any new visible control.
- Browser E2E of the real canvas (owned by the E2E context); these modules are
  covered by unit tests only.
- GPUI native replay or editing of Storyboard Frames.
- Real provider generation and paid video output: no paid or network calls were
  made. `videoAsset` handling is tested with synthetic assets.
- Binary `.voo` encoding: the test round-trips the document JSON that
  `serializeBoardForDocument` / `deserializeBoardFromDocument` and the node list
  produce; it does not drive the desktop save dialog.
