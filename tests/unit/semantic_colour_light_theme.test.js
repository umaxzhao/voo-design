// Semantic state colours are consumed as `var(--voo-*)` by arbitrary values
// (`text-[color:var(--voo-error)]`), which the light theme's class-based remaps
// cannot reach. The dark-theme shades were therefore still painted on white,
// where rose-400 is 2.69:1, amber-300 is 1.44:1 and mint is 1.17:1.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { contrastRatio } = require("../../design/contrast.cjs");

const read = (path) => readFileSync(resolve(__dirname, "../..", path), "utf8");

const SEMANTIC = ["--voo-error", "--voo-success", "--voo-warning"];

/** `--voo-x: #hex` declarations in a sheet, last one wins (CSS cascade order). */
function declarations(css) {
  const out = {};
  for (const match of css.matchAll(/(--voo-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    out[match[1]] = match[2];
  }
  return out;
}

// Worst-case grounds the tokens actually render on: the panel in dark, and the
// light page surface (#f5f5f5) in light, which is darker than white and so the
// lower-contrast ground for dark text.
const DARK_GROUND = "#171717";
const LIGHT_GROUND = "#f5f5f5";
const AA = 4.5;

const dark = declarations(read("src/canvas/ui_tokens.css"));
const light = declarations(read("src/theme-light.css"));

describe("semantic state colours across themes", () => {
  it("keeps every state colour at AA on the surface of its theme", () => {
    for (const name of SEMANTIC) {
      expect(dark[name], `${name} is missing from ui_tokens.css`).toBeTruthy();
      expect(light[name], `${name} has no light-theme override`).toBeTruthy();
      expect(
        contrastRatio(dark[name], DARK_GROUND),
        `${name} ${dark[name]} on dark ${DARK_GROUND}`,
      ).toBeGreaterThanOrEqual(AA);
      expect(
        contrastRatio(light[name], LIGHT_GROUND),
        `${name} ${light[name]} on light ${LIGHT_GROUND}`,
      ).toBeGreaterThanOrEqual(AA);
    }
  });
});
