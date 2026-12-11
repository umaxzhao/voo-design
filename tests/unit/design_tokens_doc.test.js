import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tokens from "../../design/tokens.cjs";
import config from "../../tailwind.config.js";

const DOC = readFileSync(resolve(__dirname, "../../Design.md"), "utf8");
const frontmatter = DOC.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";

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
});
