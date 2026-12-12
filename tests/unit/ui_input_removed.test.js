import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const COMPONENTS = resolve(__dirname, "../../src/canvas/components");

describe("dead ui/input", () => {
  it("is gone and nothing imports it", () => {
    expect(existsSync(join(COMPONENTS, "ui/input.jsx"))).toBe(false);
    const walk = (dir, rows = []) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, name.name);
        if (name.isDirectory()) walk(path, rows);
        else if (/\.(jsx|js)$/.test(name.name)) rows.push(path);
      }
      return rows;
    };
    for (const file of walk(COMPONENTS)) {
      expect(readFileSync(file, "utf8"), file).not.toContain("ui/input.jsx");
    }
  });
});
