# Centerline trace fixtures

Grayscale PGM fixtures used by `tests/unit/image_centerline_trace.test.js` and
the fill-vs-line comparison.

| file | size | content |
| :--- | :--- | :--- |
| `text.pgm` | 480 × 160 | "Trace" rendered in Arial Bold |
| `icon.pgm` | 256 × 256 | stroke-only camera icon (6 px strokes) |
| `lineart.pgm` | 480 × 480 | mixed curve, circle, triangle and rectangle line art |

## Quality metrics (detail = 5)

Strokes are rasterized at 0.75 px, the ink is reconstructed as disks whose
radius is the local ink half-width, and IoU compares that reconstruction with
the source mask. `recall@2` is the share of ink pixels within 2 px of a stroke,
`mean` is the mean ink-to-stroke distance in pixels, and `dangling` counts open
stroke ends with no other stroke within 3 px.

| fixture | IoU before → after | recall@2 before → after | mean before → after | dangling before → after |
| :--- | :--- | :--- | :--- | :--- |
| text | 0.894 → 0.894 | 0.345 → 0.350 | 3.622 → 3.574 | 16 → 14 |
| icon | 0.731 → 0.743 | 0.870 → 0.888 | 1.392 → 1.317 | 10 → 6 |
| lineart | 0.716 → 0.721 | 0.874 → 0.878 | 1.751 → 1.750 | 12 → 10 |

The quality pass restores geometric corners at merged junctions, widens gap
bridging adaptively with image size (10–20 px), and closes a stroke onto itself
when its two ends continue each other across at least 10 px. Straight-line
inputs keep their previous output byte for byte.

## Quality metrics, pass 2 (per-path stroke width)

`strokeWidth` is now estimated per path from the ink distance transform, and a
path splits where that radius changes abruptly. Thin stems therefore keep a
thin stroke while a fat body keeps its own width. The fixed-width metrics below
rasterize every stroke at 1 px; the last two columns rasterize each path at its
emitted `strokeWidth`, which is what the canvas draws.

| fixture | IoU before → after | recall@2 before → after | mean before → after | dangling before → after | rendered recall before → after | rendered IoU before → after |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| text | 0.894 → 0.894 | 0.350 → 0.350 | 3.574 → 3.574 | 14 → 14 | 0.068 → 0.889 | 0.068 → 0.836 |
| icon | 0.743 → 0.755 | 0.888 → 0.925 | 1.317 → 1.344 | 6 → 6 | 0.192 → 0.946 | 0.192 → 0.901 |
| lineart | 0.721 → 0.739 | 0.878 → 0.891 | 1.750 → 1.733 | 10 → 11 | 0.236 → 0.733 | 0.236 → 0.711 |

The fixed-width recall for text is bounded by ink thickness rather than by the
trace: the distance transform implies a ceiling near 0.61 for a single medial
axis, and the raw thinned skeleton already scores only 0.334. The width-aware
columns show where the estimated stroke width pays off for thick glyphs.

## Quality metrics, pass 3 (residual coverage strokes)

After the centreline and width pass, the strokes are rasterized at their
estimated width and subtracted from the ink. The largest residual contours are
traced as thin closed outlines and appended as ordinary editable stroke paths
(marked `coverage`, at most 8). Single-stroke inputs such as a straight line or
a plain rectangle skip this pass, so their output stays byte-identical.

| fixture | IoU before → after | recall@2 before → after | mean before → after | dangling before → after | rendered IoU before → after | paths before → after |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| text | 0.894 → 0.859 | 0.350 → 0.497 | 3.574 → 2.697 | 14 → 14 | 0.836 → 0.852 | 9 → 17 |
| icon | 0.755 → 0.744 | 0.925 → 0.956 | 1.344 → 1.061 | 6 → 3 | 0.901 → 0.902 | 5 → 13 |
| lineart | 0.739 → 0.691 | 0.891 → 0.984 | 1.733 → 0.612 | 11 → 8 | 0.711 → 0.745 | 7 → 15 |

The disk-reconstruction IoU dips because coverage outlines sit at the ink edge,
where the local half-width is large; the rendered IoU (strokes drawn at their
emitted width) improves or holds, and recall/mean distance improve strongly.

## Quality metrics, pass 4 (coverage width from residual depth)

Coverage outlines now take their stroke width from the distance transform of
the residual band (twice the median depth of the residual pixels each contour
encloses) instead of a fixed 1px. Geometry is untouched, so the fixed-width
columns are identical to pass 3; only the rendered (width-aware) columns move.

| fixture | IoU | recall@2 | mean | dangling | rendered IoU before → after |
| :--- | :--- | :--- | :--- | :--- | :--- |
| text | 0.859 | 0.497 | 2.697 | 14 | 0.852 → 0.852 |
| icon | 0.744 | 0.956 | 1.061 | 3 | 0.902 → 0.897 |
| lineart | 0.691 | 0.984 | 0.612 | 8 | 0.745 → 0.749 |

The disk-reconstruction IoU is width-agnostic by construction, so the requested
table cannot move from a stroke-width change; the rendered IoU is the column
that reflects it. Residual bands are mostly one pixel deep, so most coverage
strokes settle at 2px with a few at 2.83px.

## Line-mode default sweep

Swept threshold ∈ {96, 128, 160, 192, 224} and detail ∈ {2, 4, 5, 6, 7, 8, 9, 10}
over the three fixtures plus three real icons (`icon48`, `icon128`,
`plugin-icon`, flattened on white). Each cell is the average over the six
images; time is the mean trace time.

| threshold | detail | IoU | recall@2 | mean | nodes | time |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 192 | 9 | 0.727 | 0.733 | 2.913 | 148 | 9.3 ms |
| 192 | 10 | 0.727 | 0.732 | 2.923 | 228 | 9.1 ms |
| 192 | 7 | 0.713 | 0.729 | 2.911 | 98 | 9.0 ms |
| 192 | 8 | 0.713 | 0.729 | 2.889 | 108 | 9.3 ms |
| **192** | **6** | **0.712** | **0.729** | **2.912** | **91** | **9.2 ms** |
| 192 | 5 | 0.711 | 0.725 | 2.920 | 86 | 9.1 ms |
| 192 | 4 | 0.709 | 0.724 | 2.938 | 83 | 9.2 ms |
| 160 | 5 | 0.709 | 0.720 | 2.925 | 89 | 9.6 ms |
| 192 | 2 | 0.705 | 0.724 | 2.945 | 83 | 11.0 ms |
| 160 | 8 | 0.721 | 0.707 | 2.985 | 107 | 9.8 ms |

The previous default was 128/5: IoU 0.684, recall@2 0.703, mean 3.183, 86
nodes. **192/6 is the chosen default**: it is the knee of the curve (+0.028
IoU and +0.026 recall for only five more nodes than 128/5), while 192/9 costs
57 more nodes for +0.019 combined score. Per image at 192/6:

| image | IoU | recall@2 | mean | nodes |
| :--- | :--- | :--- | :--- | :--- |
| text | 0.862 | 0.460 | 2.864 | 105 |
| icon | 0.700 | 0.959 | 1.045 | 100 |
| lineart | 0.697 | 0.977 | 0.627 | 142 |
| icon48 | 0.618 | 1.000 | 0.456 | 55 |
| icon128 | 0.775 | 0.750 | 1.447 | 62 |
| plugin-icon | 0.621 | 0.226 | 11.030 | 80 |
