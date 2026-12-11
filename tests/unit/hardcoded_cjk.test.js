import { describe, expect, it } from "vitest";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const traverse = traverseModule.default ?? traverseModule;
const CJK = /[\u4e00-\u9fff]/;
const NAMED = ["aria-label", "title", "placeholder", "alt"];

function hits(dir, rows = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { hits(path, rows); continue; }
    if (!/\.(jsx|js)$/.test(name)) continue;
    const code = readFileSync(path, "utf8");
    if (!CJK.test(code)) continue;
    let ast;
    try { ast = parse(code, { sourceType: "module", plugins: ["jsx"] }); } catch { continue; }
    traverse(ast, {
      JSXText(nodePath) {
        const text = nodePath.node.value.trim();
        if (text && CJK.test(text)) rows.push(`${name}:${nodePath.node.loc?.start.line} ${text.slice(0, 20)}`);
      },
      JSXAttribute(attributePath) {
        const attribute = attributePath.node.name?.name;
        const value = attributePath.node.value;
        if (NAMED.includes(attribute) && value?.type === "StringLiteral" && CJK.test(value.value)) {
          rows.push(`${name}:${attributePath.node.loc?.start.line} ${attribute}="${value.value.slice(0, 20)}"`);
        }
      },
    });
  }
  return rows;
}

describe("hardcoded CJK", () => {
  it("keeps Chinese out of the components (it belongs in the i18n dictionaries)", () => {
    expect(hits(resolve(__dirname, "../../src/canvas/components"))).toEqual([]);
  });
});
