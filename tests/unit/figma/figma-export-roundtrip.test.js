// @vitest-environment node
import { it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { figBytesToVooFileStreaming } from "../../../src/canvas/figma/figma-to-voo.js";
import { buildFigContainer } from "../../../src/canvas/figma/voo-to-fig.js";
import { createFigmaExportTemplate } from "../../../src/canvas/figma/figma-schema.js";
import { serializeFigFile } from "../../../src/canvas/figma/fig-file.js";

const summary = (doc) => (doc.nodes ?? []).map((n) => `${n.name}:${n.kind}:${n.blendMode ?? "source-over"}`).sort();

it("round-trips layout-1.fig", async () => {
  const fixture = join(process.cwd(), "tests/fixtures/roundtrip/layout-1.fig");
  const first = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(fixture)))).vooFile;
  const container = buildFigContainer(first.document, await createFigmaExportTemplate());
  const second = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(summary(second.document)).toEqual(summary(first.document));
});

it("round-trips layout-2.fig", async () => {
  const fixture = join(process.cwd(), "tests/fixtures/roundtrip/layout-2.fig");
  const first = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(fixture)))).vooFile;
  const container = buildFigContainer(first.document, await createFigmaExportTemplate());
  const second = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  expect(summary(second.document)).toEqual(summary(first.document));
});

it("round-trips layout-3.fig", async () => {
  const f = join(process.cwd(), "tests/fixtures/roundtrip", "layout-3.fig");
  const a = (await figBytesToVooFileStreaming(new Uint8Array(await readFile(f)))).vooFile;
  const b = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(buildFigContainer(a.document, await createFigmaExportTemplate()))))).vooFile;
  expect(summary(b.document)).toEqual(summary(a.document));
});

it("keeps blend modes through export", async () => {
  const doc = { backgroundColor: "#ffffff", nodes: [
    { id: "a", name: "Card", kind: "group", x: 0, y: 0, width: 320, height: 200, isFrame: true },
    { id: "b", name: "Accent", kind: "rect", parentId: "a", x: 10, y: 10, width: 80, height: 40, fill: "#3478ed", blendMode: "multiply" },
    { id: "c", name: "Badge", kind: "ellipse", parentId: "a", x: 120, y: 20, width: 40, height: 40, fill: "#e59bd9", blendMode: "screen" },
  ] };
  const container = buildFigContainer(doc, await createFigmaExportTemplate());
  const changed = container.message.nodeChanges.filter((n) => ["Accent", "Badge"].includes(n.name));
  expect(changed.map((n) => [n.name, n.blendMode])).toEqual([["Accent", "MULTIPLY"], ["Badge", "SCREEN"]]);
  const back = (await figBytesToVooFileStreaming(new Uint8Array(await serializeFigFile(container)))).vooFile;
  const blends = (back.document.nodes ?? []).filter((n) => ["Accent", "Badge"].includes(n.name)).map((n) => [n.name, n.blendMode]);
  expect(blends).toEqual([["Accent", "multiply"], ["Badge", "screen"]]);
});
