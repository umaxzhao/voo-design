import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// One switch implementation (ui/switch.jsx) behind three entry points.
// The wrappers stay because call sites differ in props (label, hint, title).
const wrappers = ["toggle.jsx", "editor_controls.jsx"];
const source = (file) => readFileSync(resolve(__dirname, "../../src/canvas/components", file), "utf8");
const canonical = source("ui/switch.jsx");

describe("switch consistency", () => {
  it("defines the track and knob colours once, in the shared Switch", () => {
    expect(canonical).toContain("bg-white/40");
    expect(canonical).toContain("bg-white/80");
    expect(canonical).toContain("bg-neutral-900");
    expect(canonical).toContain("h-4 w-7");
  });

  it("routes every wrapper through the shared Switch", () => {
    for (const file of wrappers) {
      const text = source(file);
      expect(text, file).toContain('from "./ui/switch.jsx"');
      expect(text, file).not.toContain("peer-checked");
      expect(text, file).not.toContain('type="checkbox"');
    }
  });

  it("gives the wrappers no colours of their own", () => {
    for (const file of wrappers) {
      const text = source(file);
      expect(text, file).not.toContain("bg-white/40");
      expect(text, file).not.toContain("bg-white/80");
    }
  });
});
