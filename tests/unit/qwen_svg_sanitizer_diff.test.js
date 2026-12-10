import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { svgBytesToVooFile } from "../../src/canvas/store/svg_document_io.js";
import { extractQwenSvg } from "../../src/canvas/agent/qwen_svg.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "coverage", ".cache"]);

function collectSvgFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectSvgFiles(join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".svg")) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

const round = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) / 100 : value);
const kindCounts = (doc) =>
  doc.nodes.reduce((counts, node) => {
    counts[node.kind] = (counts[node.kind] ?? 0) + 1;
    return counts;
  }, {});
const kindSequence = (doc) => doc.nodes.map((node) => node.kind).join(">");
const geometry = (doc) =>
  doc.nodes
    .map((node) => [node.kind, round(node.x), round(node.y), round(node.width), round(node.height)].join(":"))
    .join("|");

/**
 * Differential guard: sanitizing must only remove markup the importer already
 * ignores (script/style/foreignObject/external refs), never editable layers.
 */
describe("extractQwenSvg differential import", () => {
  const root = process.cwd();
  const files = collectSvgFiles(root);

  it("keeps layer counts, kinds and geometry for every repo SVG", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((file) => file.endsWith("doraemon.svg"))).toBe(true);
    const differences = [];
    const skipped = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      let plain;
      try {
        plain = svgBytesToVooFile(new TextEncoder().encode(text)).document;
      } catch (error) {
        skipped.push({ file: relative(root, file), reason: error?.message ?? String(error) });
        continue;
      }
      let sanitized;
      try {
        sanitized = svgBytesToVooFile(new TextEncoder().encode(extractQwenSvg(text))).document;
      } catch (error) {
        differences.push({ file: relative(root, file), error: error?.code ?? error?.message ?? String(error) });
        continue;
      }
      if (
        JSON.stringify(kindCounts(plain)) !== JSON.stringify(kindCounts(sanitized)) ||
        kindSequence(plain) !== kindSequence(sanitized) ||
        geometry(plain) !== geometry(sanitized)
      ) {
        differences.push({
          file: relative(root, file),
          plain: kindCounts(plain),
          sanitized: kindCounts(sanitized),
        });
      }
    }
    // `skipped` is diagnostic only: a file the plain importer cannot open has
    // no baseline to compare against.
    expect(differences, JSON.stringify({ differences, skipped }, null, 2)).toEqual([]);
  }, 30_000);
});
