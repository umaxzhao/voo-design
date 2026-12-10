import { describe, expect, it } from "vitest";
import { specRadius, specTypeScale } from "../../scripts/lib/spec_tokens.mjs";

// The same frontmatter shape the cn, Stringers and getdesign specs use.
const figure = `---
name: native
colors:
  canvas: "#111111"
radius: { chip: 999, card: 20, button: 999, panel: 24 }
type:
  hero: "Inter · 30pt · 700"
  body: "Inter · 15pt · 400"
  hand: "手写体或系统斜体 · 短句"
---`;

describe("spec token parsers", () => {
  it("reads radius from a spec frontmatter", () => {
    expect(specRadius(figure)).toEqual({ chip: 999, card: 20, button: 999, panel: 24 });
  });

  it("reads type roles in px and skips roles without a size", () => {
    expect(specTypeScale(figure)).toEqual({ hero: 40, body: 20 });
  });

  it("returns null when the spec declares neither", () => {
    expect(specRadius("---\nname: x\n---")).toBeNull();
    expect(specTypeScale("---\nname: x\n---")).toBeNull();
  });
});
