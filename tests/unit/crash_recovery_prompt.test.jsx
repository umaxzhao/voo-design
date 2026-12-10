import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CrashRecoveryDialog, confirmDraftDiscard, draftEntryName, formatDraftSavedAt, resolveCrashRecovery } from "../../src/canvas/components/crash_recovery_prompt.jsx";
import { saveCrashDraft, loadCrashDraft, clearCrashDraft, listCrashDrafts, loadLatestCrashDraft } from "../../src/shared/crash_recovery.js";
import { useDesignStore } from "../../src/store/design_store.js";
import { loadLocale } from "../../src/shared/i18n.js";

const draft = { id: "recovery-test", label: "Recovered.voo", document: { width: 540, height: 360, nodes: [{ id: "restored-shape" }] } };
const EXTRA_IDS = ["older-test", "multi-a", "multi-b", "multi-c", "multi-r1", "multi-r2"];
afterEach(async () => { await clearCrashDraft(draft.id); for (const id of EXTRA_IDS) await clearCrashDraft(id); });

describe("crash recovery prompt", () => {
  it("stays hidden without a draft", () => {
    expect(renderToStaticMarkup(<CrashRecoveryDialog draft={null} />)).toBe("");
  });
  it.each([['en', 'Recover unsaved draft?', 'Restore draft', 'Discard'], ['zh', '恢复未保存的草稿？', '恢复草稿', '丢弃']])("renders the accessible prompt in %s", async (locale, title, restore, discard) => {
    await loadLocale(locale);
    const html = renderToStaticMarkup(<CrashRecoveryDialog draft={draft} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    for (const text of [title, restore, discard, draft.label]) expect(html).toContain(text);
  });
  it("returns no startup prompt when no draft exists", async () => {
    expect(await loadLatestCrashDraft()).toBeNull();
  });
  it("finds the latest draft regardless of the startup page ID", async () => {
    await saveCrashDraft("older-test", { width: 1 }, { savedAt: 1 });
    await saveCrashDraft(draft.id, draft.document, { savedAt: 2 });
    expect((await loadLatestCrashDraft()).id).toBe(draft.id);
  });
  it("restores the scene as the current unsaved document and clears the draft", async () => {
    await saveCrashDraft(draft.id, draft.document);
    const close = vi.fn();
    await resolveCrashRecovery(draft, true, useDesignStore.getState(), close);
    expect(close).toHaveBeenCalledOnce();
    const state = useDesignStore.getState();
    expect(state.welcomeOpen).toBe(false);
    expect(state.isDirty).toBe(true);
    expect(state.fileName).toBe(draft.label);
    expect(state.filePath).toBeNull();
    const restored = state.nodes.find(n => n.id === state.editingNodeId).data.editorDoc;
    expect(restored).toMatchObject({ width: 540, height: 360, isCanvasRoot: true });
    expect(restored.nodes).toHaveLength(2);
    expect(restored.nodes[1]).toEqual({ ...draft.document.nodes[0], parentId: restored.nodes[0].id });
    expect(draft.document.nodes[0]).toEqual({ id: "restored-shape" });
    expect(await loadCrashDraft(draft.id)).toBeNull();
  });
  it("discards without opening a document", async () => {
    const store = { restoreCrashDraft: vi.fn() };
    await saveCrashDraft(draft.id, draft.document);
    const close = vi.fn();
    await resolveCrashRecovery(draft, false, store, close);
    expect(close).toHaveBeenCalledOnce();
    expect(store.restoreCrashDraft).not.toHaveBeenCalled();
    expect(await loadCrashDraft(draft.id)).toBeNull();
  });
  it("lists several drafts newest first with names and saved times", async () => {
    await loadLocale("en");
    const items = [
      { id: "multi-a", label: "Project One/old-page.voo", savedAt: Date.parse("2026-01-01T10:00:00Z"), document: { nodes: [] } },
      { id: "multi-c", label: "Project Two/newest-page.voo", savedAt: Date.parse("2026-01-03T10:00:00Z"), document: { nodes: [] } },
      { id: "multi-b", label: "Project One/middle-page.voo", savedAt: Date.parse("2026-01-02T10:00:00Z"), document: { nodes: [] } },
    ];
    const html = renderToStaticMarkup(<CrashRecoveryDialog drafts={items} onRestore={() => {}} onDiscard={() => {}} />);

    expect(html.match(/data-draft-id=/g)).toHaveLength(3);
    expect(html.indexOf("newest-page.voo")).toBeLessThan(html.indexOf("middle-page.voo"));
    expect(html.indexOf("middle-page.voo")).toBeLessThan(html.indexOf("old-page.voo"));
    expect(html).toContain("2026-01-03 10:00:00 UTC");
    expect(html).toContain(formatDraftSavedAt(items[1].savedAt));
  });

  it("dismissing one draft keeps the others", async () => {
    const document = (id) => ({ version: 2, width: 100, height: 100, nodes: [{ id }] });
    await saveCrashDraft("multi-a", document("a"), { savedAt: 10, label: "A.voo" });
    await saveCrashDraft("multi-b", document("b"), { savedAt: 20, label: "B.voo" });
    await saveCrashDraft("multi-c", document("c"), { savedAt: 30, label: "C.voo" });
    const close = vi.fn();

    await resolveCrashRecovery({ id: "multi-b", savedAt: 20, document: document("b") }, false, useDesignStore.getState(), close);

    expect(close).toHaveBeenCalledOnce();
    expect(await loadCrashDraft("multi-b")).toBeNull();
    expect(await loadCrashDraft("multi-a")).not.toBeNull();
    expect(await loadCrashDraft("multi-c")).not.toBeNull();
    expect((await listCrashDrafts()).map((item) => item.id)).toEqual(["multi-c", "multi-a"]);
  });

  it("recovering one draft restores it and keeps the others", async () => {
    const document = (id) => ({ version: 2, width: 120, height: 90, nodes: [{ id }] });
    await saveCrashDraft("multi-r1", document("r1"), { savedAt: 10, label: "R1.voo" });
    await saveCrashDraft("multi-r2", document("r2"), { savedAt: 20, label: "R2.voo" });

    await resolveCrashRecovery({ id: "multi-r2", savedAt: 20, label: "R2.voo", document: document("r2") }, true, useDesignStore.getState());

    expect(await loadCrashDraft("multi-r2")).toBeNull();
    expect(await loadCrashDraft("multi-r1")).not.toBeNull();
    const state = useDesignStore.getState();
    const page = state.nodes.find((node) => node.id === state.editingNodeId);
    expect(page.data.editorDoc.nodes.some((node) => node.id === "r2")).toBe(true);
    expect(page.data.editorDoc.nodes.some((node) => node.id === "r1")).toBe(false);
  });

  it("disables both actions while resolving the draft", () => {
    const onRestore = vi.fn(), onDiscard = vi.fn();
    const tree = CrashRecoveryDialog;
    const html = renderToStaticMarkup(React.createElement(tree, { draft, onRestore, onDiscard, busy: true }));
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });

  it("is a labelled dialog with a named, timestamped group per entry", async () => {
    await loadLocale("en");
    const items = [
      { id: "multi-a", label: "Project One/old-page.voo", savedAt: Date.parse("2026-01-02T10:00:00Z"), document: { nodes: [] } },
      { id: "multi-c", label: "Project Two/newest-page.voo", savedAt: Date.parse("2026-01-03T10:00:00Z"), document: { nodes: [] } },
    ];
    const html = renderToStaticMarkup(<CrashRecoveryDialog drafts={items} />);
    const labelledBy = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(`id="${describedBy}"`);
    for (const item of items) {
      expect(html).toContain(`role="group"`);
      expect(html).toContain(
        `aria-label="${draftEntryName(item)}"`,
      );
      expect(html).toContain(`aria-label="Discard: ${draftEntryName(item)}"`);
      expect(html).toContain(`aria-label="Restore draft: ${draftEntryName(item)}"`);
    }
    expect(draftEntryName(items[1])).toBe(
      "Project Two/newest-page.voo, 2026-01-03 10:00:00 UTC",
    );
  });

  it("only discards a draft after the confirmation is accepted", () => {
    const target = { id: "multi-a", label: "A.voo" };
    const declined = vi.fn(() => false);
    const accepted = vi.fn(() => true);
    expect(confirmDraftDiscard(target, declined)).toBe(false);
    expect(declined).toHaveBeenCalledWith(expect.any(String));
    expect(confirmDraftDiscard(target, accepted)).toBe(true);
  });
});
