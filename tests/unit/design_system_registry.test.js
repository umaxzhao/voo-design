import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import {
  CATALOG_DESIGN_SYSTEMS,
  GETDESIGN_MD_DESIGN_SYSTEMS,
  STRINGERS_DESIGN_SYSTEMS,
  SCREENBENCH_DESIGN_SYSTEMS,
} from "../../src/canvas/design_systems.js";
import { GETDESIGN_MD_CATEGORIES } from "../../src/canvas/getdesign_md_index.js";
import { STRINGERS_APP_TYPES } from "../../src/canvas/stringers_styles_index.js";
import { clearStringersCardCache, loadStringersCardMd } from "../../src/canvas/editor/stringers_card_loader.js";
import {
  CUSTOM_DESIGN_SYSTEMS_SETTING,
  applyDesignSystemToDocument,
  deleteDesignSystem,
  duplicateDesignSystem,
  listDesignSystems,
  loadCustomDesignSystems,
  renameDesignSystem,
  saveCustomDesignSystems,
  saveDesignSystemEdits,
} from "../../src/canvas/editor/design_system_registry.js";
import {
  BUILT_IN_DESIGN_SYSTEMS,
  COMMUNITY_STYLE_PRESETS,
} from "../../src/canvas/editor/design_system_presets.js";
import { buildDocumentDesignContext, designSystemFields, validateDesignTokens } from "../../src/canvas/editor/design_tokens.js";
import { serialiseDocument, deserialiseDocument } from "../../src/canvas/editor/scene_model_serialization.js";
import { createDocument } from "../../src/canvas/editor/scene_doc_factory.js";

/** Minimal editor honouring the setDesignSystem contract; one call is one undo step. */
function fakeEditor(doc = {}) {
  const history = [];
  const editor = {
    doc,
    history,
    getDocument: () => editor.doc,
    setDesignSystem: vi.fn(({ designTokens, designMd, designSystemId }) => {
      validateDesignTokens(designTokens);
      history.push(editor.doc);
      editor.doc = { ...editor.doc, designTokens: structuredClone(designTokens), designMd, designSystemId };
    }),
  };
  return editor;
}

beforeEach(() => setSetting(CUSTOM_DESIGN_SYSTEMS_SETTING, null));

describe("design system registry", () => {
  it("lists getdesign.md DESIGN.md presets in Settings while preserving the Community Template catalog", () => {
    const presets = listDesignSystems().filter((system) => system.builtIn);
    expect(presets.map((system) => system.id)).toEqual(Object.keys(GETDESIGN_MD_DESIGN_SYSTEMS));
    expect(presets.length).toBeGreaterThanOrEqual(20);
    expect(GETDESIGN_MD_CATEGORIES).toHaveLength(6);
    expect(Object.keys(STRINGERS_DESIGN_SYSTEMS)).toHaveLength(301);
    expect(Object.keys(SCREENBENCH_DESIGN_SYSTEMS)).toHaveLength(28);
    // 301 Stringers styles + 28 ScreenBench styles + 300 Stringers brands.
    expect(COMMUNITY_STYLE_PRESETS).toHaveLength(629);
    expect(COMMUNITY_STYLE_PRESETS.some((style) => String(style.id).startsWith("brand-"))).toBe(true);
    expect(COMMUNITY_STYLE_PRESETS.map((system) => system.id)).toEqual(Object.keys(CATALOG_DESIGN_SYSTEMS));
    expect(STRINGERS_APP_TYPES).toHaveLength(6);
    for (const preset of presets) {
      expect(() => validateDesignTokens(preset.designTokens)).not.toThrow();
      expect(preset.designMd).toContain(preset.id);
      expect(Object.isFrozen(preset)).toBe(true);
    }
    expect(presets[0]).toMatchObject({
      id: "gd-anthropic",
      name: "Anthropic",
      sourceName: "getdesign.md",
      sourceUrl: "https://getdesign.md/anthropic/design-md",
      cardUrl: "https://raw.githubusercontent.com/VoltAgent/awesome-design-md/main/design-md/anthropic/DESIGN.md",
    });
    expect(presets[0].designTokens.colors.action).toBe(
      GETDESIGN_MD_DESIGN_SYSTEMS["gd-anthropic"].tokens.primitive.colors.brand,
    );
    expect(presets[0].designTokens.components.button.paddingX).toBe(24);
  });

  it("lazily fetches and caches full Stringers cards/<slug>.md documents", async () => {
    clearStringersCardCache();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "# Native Full DESIGN.md\n",
    });
    const first = BUILT_IN_DESIGN_SYSTEMS[0];
    const md1 = await loadStringersCardMd(first, { fetchImpl });
    const md2 = await loadStringersCardMd(first, { fetchImpl });
    expect(md1).toBe("# Native Full DESIGN.md");
    expect(md2).toBe("# Native Full DESIGN.md");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(first.cardUrl, undefined);
  });

  it("rejects renaming or deleting a built-in preset", () => {
    const firstId = BUILT_IN_DESIGN_SYSTEMS[0].id;
    expect(() => renameDesignSystem([], firstId, "Mine")).toThrow(/read-only/);
    expect(() => deleteDesignSystem([], firstId)).toThrow(/read-only/);
    expect(() => deleteDesignSystem([], "custom-missing")).toThrow(/not-found/);
  });

  it("selecting a preset writes its tokens, markdown and id in one undoable step", () => {
    const editor = fakeEditor({ designTokens: { old: true } });
    const preset = BUILT_IN_DESIGN_SYSTEMS[1];
    applyDesignSystemToDocument(editor, preset);
    expect(editor.setDesignSystem).toHaveBeenCalledTimes(1);
    expect(editor.history).toHaveLength(1);
    expect(editor.doc.designTokens).toEqual(preset.designTokens);
    expect(editor.doc.designTokens).not.toBe(preset.designTokens);
    expect(editor.doc.designMd).toBe(preset.designMd);
    expect(editor.doc.designSystemId).toBe(preset.id);
    expect(() => applyDesignSystemToDocument({ getDocument: () => null }, preset)).toThrow(/no-document/);
  });

  it("editing a preset creates a named copy and leaves the preset unchanged", () => {
    const preset = BUILT_IN_DESIGN_SYSTEMS[0];
    const before = structuredClone(preset);
    const tokens = structuredClone(preset.designTokens);
    tokens.colors.action = "#ff0000";
    const { list, system } = saveDesignSystemEdits([], preset, { designTokens: tokens, designMd: "# mine" }, "Native copy");
    expect(system).toMatchObject({ name: "Native copy", builtIn: false, designMd: "# mine" });
    expect(system.id).not.toBe(preset.id);
    expect(system.designTokens.colors.action).toBe("#ff0000");
    expect(list).toEqual([system]);
    expect(preset).toEqual(before);
    expect(listDesignSystems(list).find((entry) => entry.id === preset.id).designTokens.colors.action).toBe(before.designTokens.colors.action);
  });

  it("persists custom systems and their edits through the settings store", async () => {
    const preset = BUILT_IN_DESIGN_SYSTEMS[0];
    const { list, system } = duplicateDesignSystem([], preset, "Brand");
    await saveCustomDesignSystems(list);
    expect(getSetting(CUSTOM_DESIGN_SYSTEMS_SETTING)).toHaveLength(1);
    expect(loadCustomDesignSystems()).toEqual(list);

    const tokens = structuredClone(system.designTokens);
    tokens.radius.card = 99;
    const edited = saveDesignSystemEdits(list, system, { designTokens: tokens, designMd: "# v2" }, "unused");
    expect(edited.list).toHaveLength(1);
    expect(edited.system.id).toBe(system.id);
    await saveCustomDesignSystems(edited.list);
    expect(loadCustomDesignSystems()[0].designTokens.radius.card).toBe(99);
    expect(loadCustomDesignSystems()[0].designMd).toBe("# v2");

    const renamed = renameDesignSystem(edited.list, system.id, "  Renamed ");
    expect(renamed.system.name).toBe("Renamed");
    expect(() => renameDesignSystem(edited.list, system.id, "   ")).toThrow(/invalid-name/);
    expect(deleteDesignSystem(renamed.list, system.id)).toEqual([]);
  });

  it("drops persisted entries that fail the token contract", () => {
    setSetting(CUSTOM_DESIGN_SYSTEMS_SETTING, [
      { id: "custom-bad", name: "Bad", designTokens: { colors: {} }, designMd: "" },
      { id: "custom-ok", name: "Ok", designTokens: structuredClone(BUILT_IN_DESIGN_SYSTEMS[0].designTokens), designMd: "x" },
    ]);
    expect(loadCustomDesignSystems().map((system) => system.id)).toEqual(["custom-ok"]);
  });

  it("keeps the applied copy and id self-contained in the saved document, and feeds only the copy to the agent", () => {
    const preset = BUILT_IN_DESIGN_SYSTEMS[0];
    const doc = { ...createDocument(800, 600), designTokens: preset.designTokens, designMd: preset.designMd, designSystemId: preset.id };
    const restored = deserialiseDocument(JSON.parse(JSON.stringify(serialiseDocument(doc))));
    expect(restored.designSystemId).toBe(preset.id);
    expect(restored.designTokens).toEqual(preset.designTokens);
    const context = buildDocumentDesignContext(restored);
    expect(context).toContain(JSON.stringify(preset.designTokens));
    expect(context).not.toContain("designSystemId");
    expect(designSystemFields({ designSystemId: 3 })).toEqual({});
  });

  it("engine setDesignSystem stores the id with a single setDoc call", () => {
    const source = readFileSync("src/canvas/editor/editor_engine.js", "utf8");
    const body = source.slice(source.indexOf("setDesignSystem({"), source.indexOf("getZoom:"));
    expect(body.match(/setDoc\(/g)).toHaveLength(1);
    expect(body).toContain("next.designSystemId = designSystemId");
    expect(body).toContain("delete next.designSystemId");
  });
});
