import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@babel/parser";

import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../src/canvas/components", import.meta.url));
const jsxName = (n) => n?.type === "JSXIdentifier" ? n.name : n?.type === "JSXMemberExpression" ? `${jsxName(n.object)}.${jsxName(n.property)}` : "";

export function iconNamesOf(ast) {
  const names = new Set();
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === "ImportDeclaration" && /icons|lucide/i.test(node.source.value)) {
      for (const spec of node.specifiers) if (spec.local?.name) names.add(spec.local.name);
    }
    for (const key of Object.keys(node)) { if (["loc","start","end","extra"].includes(key)) continue; walk(node[key]); }
  };
  walk(ast);
  return names;
}

function classText(node) {
  if (!node) return "";
  if (node.type === "StringLiteral") return node.value;
  if (node.type === "TemplateLiteral") return node.quasis.map(q => q.value.raw).join(" ");
  if (node.type === "ConditionalExpression") return classText(node.consequent) + " " + classText(node.alternate);
  if (node.type === "LogicalExpression") return classText(node.right);
  return "";
}
const classNameOf = (opening) => {
  const attr = opening.attributes.find(a => a.type === "JSXAttribute" && a.name.name === "className");
  if (!attr) return "";
  return attr.value?.type === "StringLiteral" ? attr.value.value : attr.value?.type === "JSXExpressionContainer" ? classText(attr.value.expression) : "";
};

export function makeClassifier(iconNames) {
  const merge = (a, b) => a === "text" || b === "text" ? "text" : "icon";
  const exprKind = (e) => {
    if (!e) return "icon";
    switch (e.type) {
      case "JSXEmptyExpression": return "icon";
      case "StringLiteral": return e.value.trim() ? "text" : "icon";
      case "NumericLiteral": return "text";
      case "TemplateLiteral": return e.quasis.some(q => q.value.raw.trim()) || e.expressions.length ? "text" : "icon";
      case "JSXElement": return elementKind(e);
      case "JSXFragment": return childrenKind(e.children);
      case "ConditionalExpression": return merge(exprKind(e.consequent), exprKind(e.alternate));
      case "LogicalExpression": return merge(exprKind(e.left), exprKind(e.right));
      case "CallExpression": case "Identifier": case "MemberExpression": case "BinaryExpression": case "ArrayExpression":
        return "text";
      default: return "text";
    }
  };
  const childKind = (node) => {
    if (!node) return "icon";
    if (node.type === "JSXText") return node.value.trim() ? "text" : "icon";
    if (node.type === "JSXExpressionContainer") return exprKind(node.expression);
    if (node.type === "JSXElement") return elementKind(node);
    if (node.type === "JSXFragment") return childrenKind(node.children);
    return "icon";
  };
  const childrenKind = (children) => (children ?? []).some(c => childKind(c) === "text") ? "text" : "icon";
  const elementKind = (node) => {
    const opening = node.openingElement;
    const tag = jsxName(opening.name);
    if (/\\bsr-only\\b/.test(classNameOf(opening))) return "icon";
    const children = node.children ?? [];
    if (!children.length) {
      if (tag && tag[0] === tag[0].toUpperCase() && tag[0] !== tag[0].toLowerCase()) {
        return iconNames.has(tag) ? "icon" : "text";
      }
      return "icon";
    }
    return childrenKind(children);
  };
  return { childKind, elementKind };
}

export function scanFile(file) {
  const source = readFileSync(file, "utf8");
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  const icons = iconNamesOf(ast);
  const { elementKind } = makeClassifier(icons);
  const found = [];
  const walk = (node, parents) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(n => walk(n, parents)); return; }
    if (node.type === "JSXElement") {
      const opening = node.openingElement;
      const attrs = opening.attributes.filter(a => a.type === "JSXAttribute").map(a => a.name.name);
      const inTooltip = parents.some(p => p.type === "JSXElement" && jsxName(p.openingElement.name) === "EditorTooltip");
      if (jsxName(opening.name) === "button" && attrs.includes("title") && !inTooltip && elementKind(node) === "icon") {
        found.push({ file, line: opening.loc.start.line });
      }
    }
    for (const key of Object.keys(node)) { if (["loc","start","end","extra"].includes(key)) continue; walk(node[key], [...parents, node]); }
  };
  walk(ast, []);
  return found;
}


/** Every component file the audit scans. */
export function componentFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".jsx")) files.push(path);
    }
  };
  walk(ROOT);
  return files;
}
