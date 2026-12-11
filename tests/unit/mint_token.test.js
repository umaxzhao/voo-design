import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(__dirname, "../..");
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(jsx|js|css)$/.test(name)) files.push(path);
  }
};
for (const dir of ["src", "design"]) walk(join(root, dir));
files.push(join(root, "tailwind.config.js"));

describe("mint token", () => {
  it("uses one mint value everywhere", () => {
    const offenders = [];
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      const count = (code.match(/#b2ffd6/gi) ?? []).length;
      if (count) offenders.push(`${file.replace(root + "/", "")}: ${count}`);
    }
    expect(offenders).toEqual([]);
  });
});
