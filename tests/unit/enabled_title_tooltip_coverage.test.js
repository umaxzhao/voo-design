import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "@babel/parser";
import { componentFiles, scanFile } from "./helpers/icon_only_scan.js";

const FILE = "src/canvas/components/browser_drawer/browser-drawer-view.jsx";
const source = readFileSync(new URL(`../../${FILE}`, import.meta.url), "utf8");
const jsxName = (node) =>
  node?.type === "JSXIdentifier" ? node.name : node?.type === "JSXMemberExpression" ? `${jsxName(node.object)}.${jsxName(node.property)}` : "";

function titleButtonsOutsideTooltip(ast) {
  const found = [];
  const walk = (node, parents) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, parents));
      return;
    }
    if (node.type === "JSXElement") {
      const opening = node.openingElement;
      const attrs = opening.attributes
        .filter((attr) => attr.type === "JSXAttribute")
        .map((attr) => attr.name.name);
      const insideTooltip = parents.some(
        (parent) =>
          parent.type === "JSXElement" &&
          jsxName(parent.openingElement.name) === "EditorTooltip",
      );
      if (jsxName(opening.name) === "button" && attrs.includes("title") && !insideTooltip) {
        found.push(opening.loc.start.line);
      }
    }
    for (const key of Object.keys(node)) {
      if (["loc", "start", "end", "extra"].includes(key)) continue;
      walk(node[key], [...parents, node]);
    }
  };
  walk(ast, []);
  return found;
}

describe("enabled title tooltip coverage", () => {
  it("has no icon-only title button outside EditorTooltip anywhere", () => {
    expect(componentFiles().flatMap(scanFile)).toEqual([]);
  });

  it("browser drawer has no native title button outside EditorTooltip", () => {
    const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
    expect(titleButtonsOutsideTooltip(ast)).toEqual([]);
    // One pre-existing disabled-control wrapper plus the 8 enabled ones.
    expect(source.match(/<EditorTooltip\b/g)?.length ?? 0).toBe(9);
  });
});
