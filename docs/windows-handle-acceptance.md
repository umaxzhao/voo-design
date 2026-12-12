# Windows four-corner handle acceptance

Run this on a Windows 10/11 machine against the revision under test. The macOS
session that wrote this could not execute Windows steps, so Windows remains
unverified until this checklist is recorded.

## Automated browser check

Prerequisites: Node 24, `npm ci`, and Playwright Chromium.

```powershell
npx playwright install chromium
node tests/e2e/four-corner-handles.e2e.mjs
```

Expected: `PASS four corner handles only on every object type and multi-selection`.

## Manual matrix

Open the editor and create one object of each type. For every row, select it and
check the four expectations.

| Object | How to create |
| --- | --- |
| Rectangle | Shape menu |
| Ellipse | Shape menu |
| Text (Chinese) | Text tool, type 中文标题 |
| Path | Pen tool, draw an open path |
| Frame | Frame tool |
| 3D model | Insert a GLB |
| Video | Import a short video |
| Canvas instance | Insert a canvas instance |

Expectations for every object:

- Exactly four white square handles, one at each corner.
- No square at any edge midpoint (top, right, bottom, left).
- No vertical stem or dot above the top edge.
- Dragging a corner resizes; hovering the outer corner ring rotates.
- Below a 36px on-screen span the resize handles hide; zooming in restores them.
  Corner rotation may remain available.

## Additional paths

1. Multi-select two or more objects: the combined box also has only four corners.
2. Select a Frame, then a child inside it: same four corners in local space.
3. Select a 3D model: same four corners; material/camera controls unchanged.
4. Pixel selection then transform: the transform box has four corners only, with
   no top rotation grip.
5. Touch device or DevTools touch emulation: tap/drag each corner; no edge
   midpoint targets appear.
6. Resize the window and test at 100%, 150%, and 200% Windows display scaling.

## Recording

Attach the revision, Windows version, display scale, device/touch input, the
automated command output, and screenshots of a normal object, multi-selection,
3D model, and touch emulation. Any failed row stays failed; do not mark a
different platform or an unexecuted path as passed.
