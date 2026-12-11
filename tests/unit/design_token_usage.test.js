import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(__dirname, "../../src/canvas/components");
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(jsx|js)$/.test(name)) files.push(path);
  }
};
walk(root);

// The 4px spacing ladder and the type scale are the design system's, and the
// ARIA helpers must not depend on a colour. New usages must use the ladder.
const ALLOWED_SPACING = new Set([2, 12, 18]);
const offLadder = [];

for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const match of code.matchAll(/(?:^|[\s"'])(?:p|px|py|pt|pb|m|mt|mb|ml|mr|gap)-\[([0-9.]+)px\]/g)) {
    const px = Number(match[1]);
    if (px % 4 !== 0 && !ALLOWED_SPACING.has(px)) offLadder.push(`${file.replace(root + "/", "")}: ${px}px`);
  }
}

describe("spacing tokens", () => {
  it("keeps component padding and gaps on the 4px ladder (or the allowed exceptions)", () => {
    expect(offLadder).toEqual([]);
  });
});
