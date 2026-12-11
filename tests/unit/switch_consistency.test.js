import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// There are three switch implementations (shared UI, the inline toggle used by
// the agent panel and the editor controls). Converging them into one component
// is a larger refactor; until then their states must at least look the same.
const implementations = ["ui/switch.jsx", "toggle.jsx", "editor_controls.jsx"];
const source = (file) => readFileSync(resolve(__dirname, "../../src/canvas/components", file), "utf8");

describe("switch consistency", () => {
  it("uses the same track colours in every implementation", () => {
    for (const file of implementations) {
      const text = source(file);
      expect(text, file).toContain("bg-white/40");
      expect(text, file).toContain("bg-white/80");
    }
  });

  it("keeps the knob dark on both tracks", () => {
    for (const file of implementations.filter((name) => name !== "ui/switch.jsx")) {
      expect(source(file), file).toContain("after:bg-neutral-900");
    }
  });

  it("uses one size everywhere", () => {
    const sizes = implementations.map((file) => source(file).match(/h-(\d+(?:\.\d+)?) w-(\d+(?:\.\d+)?)/)?.[0] ?? "none");
    expect(new Set(sizes).size, sizes.join(" | ")).toBe(1);
  });
});
