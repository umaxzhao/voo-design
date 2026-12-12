import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";

const linter = new Linter();
const parseConfig = {
  parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
};

function visitNodes(node, visit) {
  if (!node || typeof node !== "object") return;
  if (typeof node.type === "string") visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (["parent", "tokens", "comments"].includes(key)) continue;
    if (Array.isArray(value)) value.forEach((child) => visitNodes(child, visit));
    else if (value && typeof value === "object" && value.type) visitNodes(value, visit);
  }
}

function staticString(node) {
  if (typeof node?.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

function moduleReferences(source, fileName) {
  const messages = linter.verify(source, parseConfig, { allowInlineConfig: false });
  const fatal = messages.filter((message) => message.fatal);
  if (fatal.length) throw new Error(`${fileName}: ${fatal.map((message) => message.message).join("; ")}`);
  const references = [];
  visitNodes(linter.getSourceCode().ast, (node) => {
    if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "ImportExpression"].includes(node.type)) {
      const value = staticString(node.source);
      if (value?.startsWith(".")) references.push(value);
    }
  });
  return references;
}

function resolvesFrom(fileName, specifier) {
  // Vite resource queries select a loader; they are not part of the filename.
  const target = resolve(dirname(fileName), specifier.split(/[?#]/)[0]);
  const candidates = [
    target,
    ...[".js", ".jsx", ".mjs", ".cjs", ".json"].map((extension) => target + extension),
    ...["index.js", "index.jsx"].map((name) => join(target, name)),
  ];
  return candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

function sourceModules(root) {
  // Preserve Git exclusions in checkouts. Linux acceptance snapshots omit .git.
  const files = existsSync(join(root, ".git"))
    ? execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "src"],
      { cwd: root, encoding: "utf8" }).split("\0")
    : readdirSync(join(root, "src"), { recursive: true }).map((name) => `src/${name.split(sep).join("/")}`);
  return files.filter((name) => /\.(?:[cm]?js|jsx)$/.test(name) && statSync(join(root, name), { throwIfNoEntry: false })?.isFile());
}

describe("source module integrity", () => {
  it("includes nested modules in a Linux source snapshot without Git metadata", () => {
    const root = mkdtempSync(join(tmpdir(), "module-snapshot-"));
    try {
      mkdirSync(join(root, "src", "nested"), { recursive: true });
      const modules = ["src/app.jsx", "src/nested/a.js", "src/nested/b.cjs", "src/nested/c.mjs"];
      for (const file of [...modules, "src/style.css", "outside.js"]) writeFileSync(join(root, file), "");
      expect(sourceModules(root).sort()).toEqual(modules);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds literal static/dynamic imports and re-exports without mistaking text or computed paths for imports", () => {
    const source = [
      'import "./style.css";',
      'export { value } from "./value.js";',
      'export * from "./all.js";',
      'await import("./lazy.js");',
      'await import(`./resource.svg?raw`);',
      'await import("./" + variable);',
      '// import "./comment.js";',
      'const example = "import \\\"./example.js\\\"";',
    ].join("\n");
    expect(moduleReferences(source, "example.js")).toEqual([
      "./style.css", "./value.js", "./all.js", "./lazy.js", "./resource.svg?raw",
    ]);
    expect(resolvesFrom("src/App.jsx", "./missing-source-file.js")).toBe(false);
    expect(resolvesFrom("src/App.jsx", "./App.jsx?raw")).toBe(true);
  });

  it("resolves every relative import and re-export in tracked and new source modules", () => {
    const files = sourceModules(process.cwd());
    const missing = [];
    for (const fileName of files) {
      for (const specifier of moduleReferences(readFileSync(fileName, "utf8"), fileName)) {
        if (!resolvesFrom(fileName, specifier)) missing.push(`${fileName} -> ${specifier}`);
      }
    }
    expect(files.length).toBeGreaterThan(1000);
    expect(missing).toEqual([]);
  }, 10000);
});
