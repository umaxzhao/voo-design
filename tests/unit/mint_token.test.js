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
// The spec is part of the invariant: Design.md declares design/tokens.cjs as
// its source of truth, so a palette value may not survive there after the
// token it describes is gone. It drifted once already (frame still #b2ffd6
// after the mints were collapsed).
files.push(join(root, "Design.md"));

describe("mint token", () => {
  it("uses one mint value everywhere, including the spec", () => {
    const offenders = [];
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      const count = (code.match(/#b2ffd6/gi) ?? []).length;
      if (count) offenders.push(`${file.replace(root + "/", "")}: ${count}`);
    }
    expect(offenders).toEqual([]);
  });
});
