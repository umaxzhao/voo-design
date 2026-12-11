# Figma alignment matrix

> Generated 2026-12-11T19:10:44.276Z by `node scripts/canvas-perf/parity.mjs` on darwin/arm64, Node v24.22.3.
>
> Status is the result of the cited real-browser suite on the running editor, not a structural inspection. A failing row is a measured gap.

| Action | Figma expectation | VOO evidence | VOO status |
| --- | --- | --- | --- |
| Selection and hit testing, including overlapping layers | Click selects the topmost visible, unlocked layer under the pointer; Shift toggles; a marquee selects everything it touches. | `tests/e2e/marquee-zoom-pan.e2e.mjs` (9s) | matches |
| Double-click into a group / frame | Double-click enters the container and selects the child under the pointer; Escape exits one level. | `tests/e2e/group-enter-edit.e2e.mjs` (67s) | gap (suite fails) |
| Double-click a text layer | Double-click edits the text in place; empty space inside a frame creates a new text layer. | `tests/e2e/canvas-double-click.e2e.mjs` (39s) | gap (suite fails) |
| Multi-selection transform | A selection of N layers moves, resizes and rotates as one box, preserving relative offsets. | `tests/e2e/duplicate-selection-offset.e2e.mjs` (10s) | matches |
| Alignment snapping and smart guides | While dragging, edges and centres snap to peers and show red guides; Alt shows distance measurements. | `tests/e2e/editor-snapping.e2e.mjs` (8s) | matches |
| Alt-drag duplicate | Option/Alt-drag leaves the original in place and drags a copy; one undo removes the copy. | `tests/e2e/alt-drag-duplicate-undo.e2e.mjs` (9s) | matches |
| Arrow-key nudge | Arrows move 1px, Shift+Arrows 10px; a burst of presses is one undo step. | `tests/e2e/nudge-undo-step.e2e.mjs` (8s) | matches |
| Group / ungroup | Cmd/Ctrl+G groups, Cmd/Ctrl+Shift+G ungroups; both are single undo steps. | `tests/e2e/group-undo.e2e.mjs` (8s) | matches |
| Bring forward / send backward | Cmd/Ctrl+] and [ reorder inside the parent; the layer tree follows instantly. | `tests/e2e/shortcut-audit-reorder.e2e.mjs` (9s) | matches |
| Lock and hide | The eye hides, the lock (Cmd/Ctrl+Shift+L) locks; a locked layer cannot be selected or dragged on the canvas. | `tests/e2e/lock-batch-undo.e2e.mjs` (8s) | matches |
| Layer tree and canvas stay in sync | Hover and selection travel both ways, and the tree keeps its scroll position without re-rendering on hover. | `tests/e2e/layer-canvas-hover.e2e.mjs` (9s) | matches |
| Canvas right-click menu | Right-click on the canvas opens a context menu with paste, arrange, group and frame actions. | `tests/e2e/editor-context.e2e.mjs` (9s) | matches |
| Pan and zoom | Space+drag, middle-drag and trackpad pan; wheel zooms around the pointer; empty-canvas left drag marquees. | `tests/e2e/canvas-pan-modes.e2e.mjs` (8s) | matches |

## Measured gaps

### Double-click into a group / frame

Status: fail (`group-enter-edit`)

```
  log: [
    "  - waiting for getByRole('button', { name: 'New', exact: true })"
  ],
  name: 'TimeoutError'
}
Node.js v24.22.3
```

### Double-click a text layer

Status: fail (`canvas-double-click`)

```
  log: [
    `  - waiting for locator('textarea[aria-label="title"]') to be visible`
  ],
  name: 'TimeoutError'
}
Node.js v24.22.3
```

