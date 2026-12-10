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
