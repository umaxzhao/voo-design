# Cross-platform known boundaries

Differences that are expected between platforms and must not be re-reported as
defects. Each entry records what differs, the measured evidence, and how to
tell a boundary from a real regression.

## Font metrics and text rasterization (macOS vs Linux)

**Boundary.** `system-ui` resolves to a different font on each platform
(macOS: SF via `-apple-system`; Linux: the installed fallback, e.g.
DejaVu/Liberation). Text measurement and glyph rasterization therefore differ
even for the same document, but document structure does not.

**Evidence** (2026-12-10, working tree `eff589f2`; headless Chromium served by
the repo's Vite dev server; deterministic 600x400 deck, 3 slides, each with a
32 px text node and a rectangle; `.voo` encoded/decoded with the production
`voo_binary` codec, imported through `loadVooProject`, exported through the
real PPTX dialog and the editor PNG export):

| Record | macOS arm64 | Linux x64 (WSL2) |
| --- | --- | --- |
| `.voo` bytes / SHA-256 | 21237 / `cfc848a1…` | 21237 / `cfc848a1…` (identical) |
| `.voo` page structure | owner + 3 slides | identical |
| measured text width | 164 px | 197 px |
| PPTX slides / notes / media | 3 / 6 / 0 | 3 / 6 / 0 |
| PPTX per-slide native structure | (0 pics, 1 group, 1 text) x3 | identical |
| PPTX zip entries with equal hash | 25 of 26 | only `slide1.xml` differs |
| PPTX text box width | 3332397 EMU | 4002940 EMU |
| PPTX text still editable | yes | yes |
| PNG size | 600x400 | 600x400 |
| PNG pixel SHA-256 | `c64ec3b9…` | `2251cd6c…` |
| PNG non-white pixels | 25603 | 25620 |

**Why this is not a defect.** The `.voo` container is byte-identical, page and
slide structure, media count, notes and text editability match, and the only
differing values are derived from text measurement. Exports are deterministic
within one platform (two runs give identical hashes).

**How to classify a future difference.**

- Boundary: structure, page count, PPTX entry set, text editability and `.voo`
  bytes agree; differences are limited to text extents and rasterized pixels.
- Defect: a page is rasterized instead of exported as editable objects, a node
  disappears, media/notes counts change, or `.voo` bytes differ for the same
  deterministic input.

**Out of scope.** FPS numbers under software rendering (SwiftShader) are an
environment boundary of their own and are recorded separately under
`docs/performance/`.
