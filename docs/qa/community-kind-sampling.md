# Community kind sampling

Asset-based validation of `classifyCommunityStyle()` against what the gallery
shows. Catalog: 629 community styles, split into 329 `design-style` and 300
`design-system` entries.

## Method

- Sampled the first 10 entries of each kind after sorting by `id`.
- Read the entry metadata (`previews[].label`, `previews[].src`, `coverImage`)
  from `COMMUNITY_STYLE_PRESETS`; the gallery dialog is not opened here.
- Measured image dimensions from the asset headers:
  - `design-style`: the remote Stringers cover WebP (fetched from
    `stringers.io` during sampling).
  - `design-system`: the brand reference PNGs. The full-size references are in
    the `main` checkout (`public/community/brand-references/`); this worktree
    only tracks their WebP thumbnails, so dimensions were read there without
    changing any file.
- Mismatch rules checked: a phone-only style must not have a desktop image,
  and a design system must have a desktop image (plus its phone set).

## design-style sample (329 total)

These entries have no `previews` array at all; the only visual is the card
cover, a single portrait phone mockup.

| # | id | asset | dimensions | mismatch |
|---|---|---|---|---|
| 1 | acid-starburst | acid-starburst-cover.webp | 520x1130 | none |
| 2 | afterglow-ridges | afterglow-ridges-cover.webp | 520x1129 | none |
| 3 | airmail-perf | airmail-perf-cover.webp | 640x1391 | none |
| 4 | amber-datemark | amber-datemark-cover.webp | 520x1130 | none |
| 5 | amber-pendant | amber-pendant-cover.webp | 520x1130 | none |
| 6 | amber-roundel | amber-roundel-cover.webp | 520x1129 | none |
| 7 | apricot-orb | apricot-orb-cover.webp | 520x1130 | none |
| 8 | apricot-stencil | apricot-stencil-cover.webp | 520x1130 | none |
| 9 | aqua-parley | aqua-parley-cover.webp | 520x1130 | none |
| 10 | arbor-capsule | arbor-capsule-cover.webp | 520x1130 | none |

## design-system sample (300 total)

Every sampled entry declares `Desktop` and `Phones`; none of the first 10 has
a `Kit` (only 2 entries in the whole catalog do: Figma and Linear).

| # | id | Desktop | Phones | mismatch |
|---|---|---|---|---|
| 1 | brand-032c | 032c-desktop.png · 1536x864 | 032c-mobile.png · 1536x864 | none |
| 2 | brand-1password | 1password-desktop.png · 1536x864 | 1password-mobile.png · 1536x864 | none |
| 3 | brand-a24 | a24-desktop.png · 1536x864 | a24-mobile.png · 1536x864 | none |
| 4 | brand-ableton | ableton-desktop.png · 1536x864 | ableton-mobile.png · 1536x864 | none |
| 5 | brand-ace-hotel | ace-hotel-desktop.png · 1536x864 | ace-hotel-mobile.png · 1536x864 | none |
| 6 | brand-acne-studios | acne-studios-desktop.png · 1536x864 | acne-studios-mobile.png · 1536x864 | none |
| 7 | brand-adidas-originals | adidas-originals-desktop.png · 1536x864 | adidas-originals-mobile.png · 1536x864 | none |
| 8 | brand-aesop | aesop-desktop.png · 1536x864 | aesop-mobile.png · 1536x864 | none |
| 9 | brand-airbnb | airbnb-desktop.png · 1536x864 | airbnb-mobile.png · 1536x864 | none |
| 10 | brand-alfa-romeo | alfa-romeo-desktop.png · 1536x864 | alfa-romeo-mobile.png · 1536x864 | none |

## Findings

- **Sample mismatches: 0** for both kinds (0/10 phone-only styles with a
  desktop image, 0/10 design systems without one).
- Full-catalog metadata audit: 0/329 `design-style` entries have a
  desktop/kit preview, 300/300 `design-system` entries have `Desktop` and
  `Phones`, and 2 have a `Kit`.
- Full-catalog dimension audit of the 300 desktop previews: all are 1536x864
  landscape; the 2 kits are 1440x810 landscape. No portrait "desktop" asset.
- The `Phones` reference is also a 1536x864 landscape canvas (three phone
  screens composited on one image), so **dimensions alone cannot tell the two
  kinds apart**. The preview label/source name is the reliable discriminator,
  which is what the classifier uses; the sampled `design-style` covers are
  portrait (520x1130 etc.), consistent with a phone-only entry.
- Added the regression test `reports no entry that contradicts its preview
  assets` in `tests/unit/community_style_taxonomy.test.js` so a future entry
  with a contradictory preview set fails the suite.

## Limits

Remote Stringers covers were measured once over the network; the brand
reference dimensions come from the `main` checkout because the full-size
references are not tracked in this worktree. The dialog was not opened, so
this validates metadata and source images, not the rendered prompt content.
