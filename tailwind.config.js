import tokens from "./design/tokens.cjs";

// Design.md §2 names the accents by role (`mint`, `purple`) and the UI writes
// them that way (`text-mint`, `ring-mint`, `outline-mint`, `bg-mint/20`). The
// theme used to expose them only under `accent.*`, so those 23 classes compiled
// to nothing and the elements silently kept their inherited colour. Both names
// read this one literal so they cannot drift.
const MINT = "#a7ffd4";

/** @type {import('tailwindcss').Config} */
export default {
  // Code generators contain template strings, not runtime UI class names.
  content: ["./index.html", "./src/**/*.{js,jsx,html}", "!./src/canvas/codegen/**"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-ui)"],
        mono: ["var(--font-mono)"],
      },
      colors: {
        mint: MINT,
        surface: {
          canvas: tokens.SURFACE.stage,
          card: tokens.SURFACE.card,
          panel: tokens.SURFACE.panel,
          raised: tokens.SURFACE.raised,
          hover: tokens.SURFACE.hover,
        },
        line: {
          DEFAULT: tokens.LINE.default,
          strong: tokens.LINE.strong,
        },
        accent: {
          purple: "#E5B2FF",
          purpleText: "#eed0ff",
          mint: MINT,
        },
      },
      boxShadow: {
        pop: tokens.SHADOW.pop,
        menu: tokens.SHADOW.menu,
        panel: tokens.SHADOW.panel,
      },
      borderRadius: {
        md: "6px",
        lg: "8px",
        xl: "12px",
        "2xl": "16px",
        "3xl": "24px",
      },
    },
  },
  plugins: [],
};
