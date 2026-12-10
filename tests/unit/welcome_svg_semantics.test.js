import { describe, expect, it } from "vitest";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const traverse = traverseModule.default ?? traverseModule;
const dir = resolve(__dirname, "../../src/canvas/components/welcome_dashboard");

describe("welcome svg semantics", () => {
  it("hides every decorative svg from assistive technology", () => {
    const offenders = [];
    for (const name of readdirSync(dir).filter((file) => file.endsWith(".jsx"))) {
      const code = readFileSync(join(dir, name), "utf8");
      if (!code.includes("<svg")) continue;
      const ast = parse(code, { sourceType: "module", plugins: ["jsx"] });
      traverse(ast, {
        JSXOpeningElement(path) {
          if (path.node.name?.name !== "svg") return;
          const attributes = path.node.attributes.map((attribute) => attribute.name?.name);
          const hidden = attributes.includes("aria-hidden");
          const named = attributes.includes("aria-label") || attributes.includes("role");
          if (!hidden && !named) offenders.push(`${name}:${path.node.loc?.start.line}`);
        },
      });
    }
    expect(offenders).toEqual([]);
  });
});
