# Choosing between fill and line vectorization

`vectorize_image` has two local modes. **Fill** walks the boundary of each colour
region and returns closed filled paths (one layer per palette colour, the
default Rustorizer/outline path). **Line** skeletonizes the ink, estimates a
stroke width per path and returns editable stroked pen paths, with a bounded
coverage pass for residual ink.

## Measurements

Photos were scaled to at most 768 px on the long side. Fill used
`maxColors: 6, minArea: 24`; line used the current defaults
`threshold: 192, detail: 6`. Nodes are `M`/`L` vertices. Times are two runs on a
shared machine and vary with load; node counts are deterministic. Fill paths
for the photos hit the tracer's default `maxPaths: 200` cap.

| Image | Type | Size | Fill: layers / paths / nodes / time | Line: paths / nodes / time | Visual verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `photo-855.jpg` (person by a yellow wall) | photo / portrait | 768 × 512 | 6 / 200 / 10 067 / 118–173 ms | 409 / 1 743 / 797–1 113 ms | Fill gives flat poster-like colour blocks; line turns the wall and figure into black blobs. Unusable for photos. |
| `desk-lamp.fallback-render.png` | photo / product | 768 × 384 | 6 / 35 / 699 / 10 ms | 49 / 207 / 397–467 ms | Fill keeps the lamp, shade and soft shadow; line collapses the dark backdrop and loses the object. |
| `photo-702.jpg` (mountains and beach) | photo / landscape | 768 × 512 | 6 / 200 / 38 450 / 313–330 ms | 434 / 1 959 / 4 238–4 505 ms | Fill gives painterly colour regions; line is one heavy silhouette and is also the slowest case. |
| `text.pgm` ("Trace") | line art / text | 480 × 160 | 5 / 11 / 213 / 3 ms | 21 / 105 / 7–9 ms | Both readable. Line gives single-stroke lettering; fill keeps the glyph weight and counters. |
| `icon.pgm` (camera) | line art / icon | 256 × 256 | 6 / 18 / 214 / 2–3 ms | 14 / 100 / 7–8 ms | Fill is clean. Line is editable but has gaps and double strokes around the circles. |
| `lineart.pgm` (mixed sketch) | line art | 480 × 480 | 2 / 9 / 247 / 7 ms | 17 / 142 / 15–20 ms | Both good. Fill is the most faithful; line is close and easier to re-edit as strokes. |

## Guidance

| Mode | Recommend when | Avoid when | Output |
| :--- | :--- | :--- | :--- |
| **Fill** (default) | Flat logos, solid icons, posters, colour-separated artwork, photos where you want stylised colour regions, and any case where the exact filled shape matters. | You need a single-stroke centreline for engraving, pen editing or stroke-width changes. | Closed filled paths, grouped by palette colour. |
| **Line** | Single-stroke text, signatures, pen sketches, technical/CAD-like line art, thin outline icons and cases where you want editable strokes with estimated widths. | Photographs, soft gradients, halftones, or thick solid icons with fine details (expect artifacts and far more paths). | Open/closed stroked pen paths with per-path width plus bounded residual coverage outlines. |

For photographs, both local modes are stylisations rather than a faithful
vector portrait; fill is the one that keeps recognisable shapes. Use an
AI/SVG vector model when a photo needs to become clean artwork.
