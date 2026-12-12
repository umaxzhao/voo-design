import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../src/theme-light.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * Selector lists that repeat one of their own entries.
 *
 * The same selector may legitimately head two rules that set different
 * properties, so repetition across the file proves nothing. Repetition *inside
 * one list* is never intentional: it is dead weight from a rename that reached
 * one copy and not the other. That is exactly what the mint collapse left
 * behind (`a7ffd4` twice), and no other test can see it, because a duplicated
 * selector changes no computed style.
 */
function repeatedWithinList() {
  const found = [];
  for (const match of css.matchAll(/([^{}]+)\{/g)) {
    const list = match[1].trim();
    if (list.startsWith("@")) continue; // at-rule prelude, not a selector
    const line = css.slice(0, match.index).split("\n").length;
    const seen = new Set();
    for (const part of list.split(",")) {
      const selector = part.replace(/\s+/g, " ").trim();
      if (!selector) continue;
      if (seen.has(selector)) found.push(`${selector} — listed twice at line ${line}`);
      seen.add(selector);
    }
  }
  return found;
}

describe("theme-light.css selector hygiene", () => {
  it("never lists the same selector twice in one rule", () => {
    expect(repeatedWithinList()).toEqual([]);
  });
});
