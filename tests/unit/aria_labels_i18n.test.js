import { describe, expect, it } from "vitest";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const traverse = traverseModule.default ?? traverseModule;

// `designMd` is the technical name of the design.md token field, not a label.
const ALLOWED = ["designMd"];

function scan(dir, rows = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { scan(path, rows); continue; }
    if (!/\.(jsx|js)$/.test(name)) continue;
    const code = readFileSync(path, "utf8");
    if (!/aria-label=|aria-description=|title=/.test(code)) continue;
    let ast;
    try { ast = parse(code, { sourceType: "module", plugins: ["jsx"] }); } catch { continue; }
    traverse(ast, {
      JSXAttribute(attributePath) {
        const attribute = attributePath.node.name?.name;
        if (!["aria-label", "aria-description", "title"].includes(attribute)) return;
        const value = attributePath.node.value;
        if (value?.type !== "StringLiteral" || !/[A-Za-z]{3,}/.test(value.value)) return;
        rows.push(value.value);
      },
    });
  }
  return rows;
}

describe("aria label i18n", () => {
  it("keeps every aria label translated except the documented allowlist", () => {
    const rows = scan(resolve(__dirname, "../../src/canvas/components"));
    expect(rows.filter((label) => !ALLOWED.includes(label))).toEqual([]);
  });
});
