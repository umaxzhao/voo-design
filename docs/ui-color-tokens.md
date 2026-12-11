# UI colour tokens: assessment

The UI chrome uses Tailwind arbitrary values instead of named tokens. A scan of
`src/canvas/components` finds:

| Colour | Uses | Meaning |
|---|---|---|
| `#A7FFD4` | 357 | primary accent (focus rings, active states) |
| `#FFFFFF` | 111 | pure white |
| `#E5B2FF` | 54 | secondary purple |
| `#222222` | 49 | deep neutral surface |
| `#9CA3AF` | 34 | neutral-400 |
| `#B2FFD6` | 28 | required product green frame |
| `#6B7280` | 25 | neutral-500 (legacy labels) |
| `#2A2A2A` | 20 | raised surface |

204 files contain at least one literal colour.

## What is already consistent

- The accent is one value, `#A7FFD4`; there are no near-miss variants of it.
- `#B2FFD6` is reserved for the required frame.
- Contrast of the common text pairs was measured: neutral-400 on `#171717`
  is 7.11:1, white on `#171717` 17.93:1, and the accent ring on `#0A0A0A`
  16.87:1.

## Pilot (done)

`FOCUS_RING` in `src/canvas/components/community_styles_gallery.jsx` is one
constant shared by the search field, clear button, preview switcher and retry
button. It removes the duplicate `ring-2` strings and keeps one opacity.

## Why no global refactor

Tailwind only generates classes it can see as literal strings, so a JavaScript
token cannot be interpolated into `ring-[...]` without a safelist or CSS
variables. A real tokenisation means CSS custom properties plus a safelist, and
touching 204 files - too risky for the benefit. Recommended next step: define
the accent and surface colours as CSS variables in one stylesheet, migrate one
component at a time, and keep the literal fallbacks.
