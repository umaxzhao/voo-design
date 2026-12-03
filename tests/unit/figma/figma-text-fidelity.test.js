import { describe, expect, it, vi } from "vitest";
import { figmaMessageToPages } from "../../../src/canvas/figma/figma-to-voo.js";
import { textStyleOf } from "../../../src/canvas/figma/figma-text.js";
import { measureText } from "../../../src/canvas/editor/text_metrics.js";
import { createDocument, serialiseDocument, deserialiseDocument } from "../../../src/canvas/editor/scene_model.js";
import { mixedNativeText, nativePathText } from "./testing/native-text.js";
import { textElement } from "../../../src/canvas/editor/editor_svg_text.js";
import { requiresCanvas2dMediaFallback } from "../../../src/canvas/editor/skia_scene_adapter.js";
import { expandInstances } from "../../../src/canvas/figma/figma-instances.js";
import { paintImportedText } from "../../../src/canvas/editor/render-imported-text.js";
import { normalizeStyles } from "../../../src/canvas/editor/scene_styles.js";

import { buildFigContainer, figSaveLosses } from "../../../src/canvas/figma/voo-to-fig.js";
import { createFigmaExportTemplate } from "../../../src/canvas/figma/figma-schema.js";
import { parseFigFile, serializeFigFile } from "../../../src/canvas/figma/fig-file.js";

const node = () => figmaMessageToPages(mixedNativeText()).pages[0].nodes[0];
const context = () => ({ save() {}, restore() {}, measureText: vi.fn(() => ({ width: 999 })) });

describe("native Figma typography fidelity", () => {
  it("imports editable native path text with its marked baseline and rotated glyphs", () => {
    const message = nativePathText();
    const text = figmaMessageToPages(message).pages[0].nodes[0];
    expect(text.kind).toBe("text");
    expect(text.textPath).toMatchObject({ closed: false, reverse: true, startOffset: 50 });
    expect(text.textPath.points.map(p => [p.x, p.y])).toEqual([[0, 0], [100, 0]]);
    expect(text.figmaText.path).toContain("M0 36");
    const ctx = context();
    expect(measureText(ctx, text)).toEqual({ width: 100, height: 20 });
    expect(textElement(text)).toContain("<title>");
    expect(textElement({ ...text, text: "B", x: 30 })).toContain("<textPath");
    const edited = { ...text, textPath: { ...text.textPath, startOffset: 15 } };
    expect(textElement(edited)).toContain("<textPath");
    const restored = deserialiseDocument(serialiseDocument({ ...createDocument(100, 100), nodes: [text] }));
    expect(textElement(restored.nodes[0])).toContain("<title>");
  });

  it("keeps native curved text, its glyph blobs and changed baseline start through binary FIG save and reopen", async () => {
    const source = nativePathText();
    const original = figmaMessageToPages(source).pages[0].nodes[0];
    // A VOO save must retain native glyph bytes and their document-local references.
    const imported = deserialiseDocument(JSON.parse(JSON.stringify(serialiseDocument({
      ...createDocument(200, 150), nodes: [original],
    })))).nodes[0];
    const template = await createFigmaExportTemplate();
    for (const edit of [false, true]) {
      const text = edit ? { ...imported, text: "Edit", textPath: { ...imported.textPath, startOffset: 15 } } : imported;
      const doc = { ...createDocument(200, 150), nodes: [text] };
      const reopened = await parseFigFile(await serializeFigFile(buildFigContainer(doc, template)));
      const record = reopened.message.nodeChanges.find(n => n.type === "TEXT_PATH");
      expect(record).toBeDefined();
      expect(figSaveLosses(doc)).toEqual([]);
      expect(record.textData.characters).toBe(text.text);
      expect(record.textPathStart.forward).toBe(false);
      const layer = figmaMessageToPages(reopened.message).pages[0].nodes[0];
      expect(layer.textPath.startOffset).toBeCloseTo(text.textPath.startOffset, 4);
      expect(layer.textPath.points).toEqual(text.textPath.points);
      if (edit) {
        expect(record.derivedTextData).toBeUndefined();
        expect(layer.figmaText).toBeUndefined();
      } else {
        expect(layer.figmaText.path).toBe(imported.figmaText.path);
        expect(record.textData.characterStyleIDs).toEqual([5, 5, 0]);
        expect(record.derivedTextData.glyphs.map(g => g.rotation)).toEqual([Math.fround(Math.PI / 2), 0]);
      }
    }
    const unsupported = { ...imported, textPath: { ...imported.textPath, side: "bottom" } };
    expect(figSaveLosses({ nodes: [unsupported] })).toContainEqual({ key: "fig.save.lossTextPath", params: { count: 1 } });
  });

  it("writes a nonfirst start segment for editor-created document-space curves and selects a capable schema", async () => {
    const original = figmaMessageToPages(nativePathText()).pages[0].nodes[0];
    const doc = { ...createDocument(200, 150), nodes: [{ ...original, figmaText: undefined, x: 20, y: 30,
      textPath: { points: [{ x: 20, y: 30 }, { x: 60, y: 30 }, { x: 110, y: 30 }], startOffset: 70 } }] };
    const oldSchema = { version: 100, schema: { definitions: [] } };
    expect(await createFigmaExportTemplate(oldSchema, { nodes: [] })).toBe(oldSchema);
    const template = await createFigmaExportTemplate(oldSchema, doc);
    const saved = await parseFigFile(await serializeFigFile(buildFigContainer(doc, template)));
    const layer = figmaMessageToPages(saved.message).pages[0].nodes[0];
    expect(layer.textPath.points.map(({ x, y }) => [x, y])).toEqual([[0, 0], [40, 0], [90, 0]]);
    expect(layer.textPath.startOffset).toBeCloseTo(70, 4);
    const legacy = { ...original, figmaText: { ...original.figmaText, nativePath: undefined } };
    expect(figSaveLosses({ nodes: [legacy] })).toEqual([{ key: "fig.save.lossPathGlyphs", params: { count: 1 } }]);
  });

  it("treats RAW line height as an em ratio rather than pixels", () => {
    expect(textStyleOf({ lineHeight: { units: "RAW", value: 1.2 } }, 64).lineHeight).toBe(1.2);
  });

  it("retains editable mixed-size text and its native glyph appearance", () => {
    const text = node();
    expect(text.kind).toBe("text");
    expect(text.text).toBe("A\nB");
    expect(text.fontSize).toBe(64);
    expect(text.figmaText?.path).toBe("M0 36 L18 0 L36 36 Z M0 112 L32 48 L64 112 Z");
    expect(text.figmaText?.textData.styleOverrideTable).toEqual([{ styleID: 5, fontSize: 36 }]);
  });

  it("round-trips straight mixed-size glyphs and drops their layout when the text changes", async () => {
    const original = node();
    const template = await createFigmaExportTemplate();
    for (const text of [original, { ...original, text: "Edited" }]) {
      const doc = { ...createDocument(400, 200), nodes: [text] };
      const saved = await parseFigFile(await serializeFigFile(buildFigContainer(doc, template)));
      const record = saved.message.nodeChanges.find(n => n.type === "TEXT");
      const reopened = figmaMessageToPages(saved.message).pages[0].nodes[0];
      expect(reopened.text).toBe(text.text);
      if (text === original) {
        expect(reopened.figmaText?.path).toBe(original.figmaText.path);
        expect(record.textData.characterStyleIDs).toEqual([5, 5, 0]);
        expect(record.size).toEqual({ x: 258, y: 126 });
      } else {
        expect(record.derivedTextData).toBeUndefined();
        expect(record.textData.characterStyleIDs).toBeUndefined();
      }
    }
  });

  it("uses the original layout without any replacement-font measurement", () => {
    const ctx = context();
    expect(measureText(ctx, node())).toEqual({ width: 258, height: 126 });
    expect(ctx.measureText).not.toHaveBeenCalled();
  });

  it("falls back to editable layout after content or typography changes", () => {
    const text = node();
    for (const patch of [{ text: "Changed" }, { fontSize: 24 }, { fontFamily: "Arial" }, { boxWidth: 100 }]) {
      const ctx = context();
      measureText(ctx, { ...text, ...patch });
      expect(ctx.measureText).toHaveBeenCalled();
    }
  });

  it("retains the original appearance through portable document serialization", () => {
    const text = node();
    const restored = deserialiseDocument(serialiseDocument({ ...createDocument(400, 200), nodes: [text] }));
    expect(restored.nodes[0].figmaText).toEqual(text.figmaText);
    expect(restored.nodes[0].lineHeight).toBe(0.75);
    const ctx = context();
    expect(measureText(ctx, restored.nodes[0])).toEqual({ width: 258, height: 126 });
    expect(ctx.measureText).not.toHaveBeenCalled();
  });

  it("preserves condensed font leading in named text styles", () => {
    const styles = normalizeStyles({ text: [{ id: "knockout", name: "Condensed", value: { lineHeight: 0.75 } }] });
    expect(styles.text[0].value.lineHeight).toBe(0.75);
    const text = { ...node(), styleIds: { textId: "knockout" } };
    const restored = deserialiseDocument(serialiseDocument({ ...createDocument(400, 200), styles, nodes: [text] }));
    expect(restored.nodes[0].lineHeight).toBe(0.75);
    const ctx = context();
    expect(measureText(ctx, restored.nodes[0])).toEqual({ width: 258, height: 126 });
    expect(ctx.measureText).not.toHaveBeenCalled();
  });

  it("rejects incomplete glyph data instead of caching partial text", () => {
    const message = mixedNativeText();
    message.nodeChanges[1].derivedTextData.glyphs[1].commandsBlob = 99;
    const text = figmaMessageToPages(message).pages[0].nodes[0];
    expect(text.figmaText).toBeUndefined();
    expect(text.kind).toBe("text");
  });

  it("keeps unsupported native decorations on editable rendering", () => {
    const message = mixedNativeText();
    message.nodeChanges[1].textDecoration = "UNDERLINE";
    const text = figmaMessageToPages(message).pages[0].nodes[0];
    expect(text.figmaText).toBeUndefined();
    expect(text.underline).toBe(true);
  });

  it("uses the same outlines in SVG and routes unsupported Skia text through Canvas2D", () => {
    const text = node();
    expect(textElement(text)).toContain(`<path d="${text.figmaText.path}"`);
    expect(textElement(text)).toContain("<title>A\nB</title>");
    expect(textElement({ ...text, stroke: "#000000", strokeWidth: 2, strokeOpacity: 0.25 }))
      .toContain('stroke-opacity="0.25"');
    expect(requiresCanvas2dMediaFallback({ nodes: [text] })).toBe(true);
    expect(requiresCanvas2dMediaFallback({ nodes: [{ ...text, text: "Changed" }] })).toBe(false);
  });

  it("parses one reusable path across repaint, movement and recoloring", () => {
    const construct = vi.fn();
    vi.stubGlobal("Path2D", class { constructor(path) { construct(path); } });
    try {
      const text = node();
      const ctx = { save() {}, restore() {}, translate() {}, scale() {}, fill: vi.fn() };
      expect(paintImportedText(ctx, text)).toBe(true);
      expect(paintImportedText(ctx, { ...text, x: 100, fill: "#00ff00" })).toBe(true);
      expect(construct).toHaveBeenCalledTimes(1);
      expect(ctx.fill.mock.calls[0][0]).toBe(ctx.fill.mock.calls[1][0]);
      expect(paintImportedText(ctx, { ...text, text: "Changed" })).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it("does not reuse master glyphs for changed instance text", () => {
    const message = mixedNativeText();
    const text = message.nodeChanges[1];
    const masterId = { sessionID: 0, localID: 9 };
    text.parentIndex.guid = masterId;
    const instance = { guid: { sessionID: 0, localID: 10 }, type: "INSTANCE",
      symbolData: { symbolID: masterId, symbolOverrides: [{ guidPath: { guids: [text.guid] }, textData: { characters: "Changed" } }] } };
    const changes = [...message.nodeChanges, { guid: masterId, type: "SYMBOL" }, instance];
    const clone = expandInstances(changes).find(n => n.type === "TEXT" && n.guid.sessionID !== 0);
    expect(clone.textData.characters).toBe("Changed");
    expect(clone.derivedTextData).toBeUndefined();
    instance.derivedSymbolData = [{ guidPath: { guids: [text.guid] }, derivedTextData: text.derivedTextData, size: { x: 300, y: 150 } }];
    const replaced = expandInstances(changes).find(n => n.type === "TEXT" && n.guid.sessionID !== 0);
    expect(replaced.derivedTextData).toBe(text.derivedTextData);
    expect(replaced.size).toEqual({ x: 300, y: 150 });
  });
});
