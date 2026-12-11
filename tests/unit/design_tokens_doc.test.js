import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import resolveConfig from "tailwindcss/resolveConfig.js";
import tokens from "../../design/tokens.cjs";
import config from "../../tailwind.config.js";

const DOC = readFileSync(resolve(__dirname, "../../Design.md"), "utf8");
const frontmatter = DOC.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
const ROOT = resolve(__dirname, "../..");

/** Values under a top-level YAML block, e.g. `accents:` → { frame: "#b2ffd6" }. */
function block(name) {
  const body = frontmatter.match(new RegExp(`^${name}:\\n((?:  .*\\n?)*)`, "m"))?.[1] ?? "";
  const out = {};
  for (const line of body.split("\n")) {
    const match = line.match(/^\s+([\w-]+):\s*(?:"([^"]*)"|([^#\n]*?))\s*(?:#.*)?$/);
    if (match) out[match[1]] = (match[2] ?? match[3]).trim();
  }
  return out;
}

/**
 * Every colour family Tailwind can actually compile, resolved the way the
 * build resolves it (`mint` → nothing, `accent-mint` → the mint accent).
 */
const COLOURS = resolveConfig(config).theme.colors;
const FAMILIES = new Set();
(function walk(theme, prefix) {
  for (const [key, value] of Object.entries(theme)) {
    const name = prefix ? `${prefix}-${key}` : key;
    if (value && typeof value === "object") walk(value, name);
    else FAMILIES.add(name);
  }
})(COLOURS, "");

/**
 * The colour family a utility names, longest match first: `text-accent-mint`
 * is `accent-mint`, `ring-mint` is `mint` (and undefined until the theme
 * defines it). Mirrors how Tailwind resolves a class name.
 */
function familyOf(token) {
  const bare = token.slice(token.lastIndexOf(":") + 1).replace(/^!/, "");
  const utility = bare
    .replace(/^(bg|text|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|caret|decoration)-/, "")
    .replace(/\/(?:\d+|\[[^\]]+\])$/, "");
  const words = utility.split("-");
  for (let n = words.length; n > 0; n -= 1) {
    const candidate = words.slice(0, n).join("-");
    if (FAMILIES.has(candidate)) return candidate;
  }
  return null;
}

describe("design token source of truth", () => {
  it("registers every Design.md surface and accent colour in design/tokens.cjs", () => {
    const surfaces = new Set(Object.values(tokens.SURFACE));
    for (const [role, value] of Object.entries(block("surfaces"))) {
      expect(surfaces, `surfaces.${role} ${value}`).toContain(value);
    }
    for (const [role, value] of Object.entries(block("accents"))) {
      expect(tokens.ACCENTS[value], `accents.${role} ${value}`).toBeDefined();
    }
  });

  it("shares the sanctioned hairlines between Design.md, tokens.cjs and Tailwind", () => {
    // Design.md §4 makes border-line / border-line-strong the only sanctioned
    // hairlines, but their values lived in tailwind.config.js alone: tokens.cjs
    // is the gate's source of truth and could not see them, so editing one
    // copy silently left the other two stale.
    const doc = block("lines");
    expect(tokens.LINE).toEqual({ default: doc.default, strong: doc.strong });
    expect(config.theme.extend.colors.line).toEqual({
      DEFAULT: tokens.LINE.default,
      strong: tokens.LINE.strong,
    });
  });

  it("compiles every mint/purple accent utility the UI writes", () => {
    // Design.md §2 names the accents `mint` / `purple`, and 23 class sites
    // write the mint one that way (`text-mint`, `ring-mint`, `outline-mint`,
    // `bg-mint/20`). The Tailwind theme only defined them under `accent.*`, so
    // those classes compiled to NOTHING: the element silently kept whatever
    // colour it inherited, and no gate saw it because the token is spelled
    // correctly and the palette rule only rejects hues outside the palette.
    // So this does not test a spelling, it tests resolvability: each utility
    // is matched against the theme the build actually resolves.
    const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" })
      .trim()
      .split("\n")
      .filter((file) => file.endsWith(".jsx"));
    const ACCENT_UTILITY =
      /(?<![\w-])(?:[a-z0-9-]+\[[^\]]*\]:)*!?(?:bg|text|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|caret|decoration)-[a-zA-Z]+(?:-\d{2,3})?(?![-\w])/g;
    const unresolved = [];
    for (const file of files) {
      for (const match of readFileSync(resolve(ROOT, file), "utf8").matchAll(ACCENT_UTILITY)) {
        if (!/mint|purple/i.test(match[0])) continue;
        if (!familyOf(match[0])) unresolved.push(`${file}: ${match[0]}`);
      }
    }
    expect(unresolved, unresolved.join("\n")).toEqual([]);
  });

  it("gives the bare mint role the same value as accent-mint", () => {
    // Two names for one colour is how a palette drifts: `text-mint` and
    // `text-accent-mint` must mean the same mint, read from one token.
    expect(COLOURS.mint).toBe(COLOURS.accent.mint);
    expect(COLOURS.mint).toBe(block("accents").mint);
  });
});
