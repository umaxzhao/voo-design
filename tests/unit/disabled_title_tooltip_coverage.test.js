import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import { describe, expect, it } from "vitest";

const COMPONENTS = fileURLToPath(new URL("../../src/canvas/components", import.meta.url));

/**
 * Disabled controls that only had a native title are now wrapped in the
 * shared EditorTooltip, which gives them a focusable group and description.
 */
const MIGRATED = [
  ["src/canvas/components/storyboard_review.jsx", 8],
  ["src/canvas/components/presentation/presentation_viewer.jsx", 2],
  ["src/canvas/components/presentation/presentation_export_dialog.jsx", 1],
];

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

function jsxFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return jsxFiles(path);
    return entry.name.endsWith(".jsx") ? [path] : [];
  });
}

function walk(node, parents, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, parents, visit));
    return;
  }
  if (node.type) visit(node, parents);
  for (const key of Object.keys(node)) {
    if (["loc", "start", "end", "extra", "leadingComments", "trailingComments", "innerComments"].includes(key)) continue;
    walk(node[key], [...parents, node], visit);
  }
}

const jsxName = (node) =>
  node?.type === "JSXIdentifier" ? node.name : node?.type === "JSXMemberExpression" ? `${jsxName(node.object)}.${jsxName(node.property)}` : "";

describe("disabled title tooltip coverage", () => {
  for (const [file, expected] of MIGRATED) {
    it(`${file.split("/").pop()} wraps ${expected} disabled title controls`, () => {
      const text = source(file);
      expect(text.match(/<EditorTooltip\b/g)?.length ?? 0).toBe(expected);
    });
  }

  it("has no disabled title button outside EditorTooltip", () => {
    const offenders = [];
    for (const file of jsxFiles(COMPONENTS)) {
      const text = readFileSync(file, "utf8");
      const ast = parse(text, { sourceType: "module", plugins: ["jsx"] });
      walk(ast, [], (node, parents) => {
        if (node.type !== "JSXElement" || jsxName(node.openingElement.name) !== "button") return;
        const attrs = node.openingElement.attributes
          .filter((attr) => attr.type === "JSXAttribute")
          .map((attr) => attr.name.name);
        if (!attrs.includes("disabled") || !attrs.includes("title")) return;
        const inTooltip = parents.some(
          (parent) => parent.type === "JSXElement" && jsxName(parent.openingElement.name) === "EditorTooltip",
        );
        if (!inTooltip) offenders.push(`${relative(COMPONENTS, file)}:${node.loc.start.line}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
