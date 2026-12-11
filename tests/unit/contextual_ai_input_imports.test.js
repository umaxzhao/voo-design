// The contextual AI composer must import isComposingEvent exactly once.
// Two successive IME fixes each added the import, so the merged file declared
// the binding twice and the production build failed with
// "The symbol isComposingEvent has already been declared" (esbuild).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const sourcePath = fileURLToPath(new URL("../../src/canvas/components/editor_contextual_ai_input.jsx", import.meta.url));

function importedNames(source) {
  const names = [];
  for (const match of source.matchAll(/^import\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s+from\s+["'][^"']+["'];?$/gm)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop();
      if (name) names.push(name);
    }
  }
  return names;
}

describe("contextual AI composer imports", () => {
  it("declares no import binding twice", () => {
    const names = importedNames(readFileSync(sourcePath, "utf8"));
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
    expect(duplicates, `duplicate import bindings: ${duplicates.join(", ")}`).toEqual([]);
  });

  it("imports the shared IME guard once", () => {
    const names = importedNames(readFileSync(sourcePath, "utf8"));
    expect(names.filter((name) => name === "isComposingEvent")).toHaveLength(1);
  });
});
