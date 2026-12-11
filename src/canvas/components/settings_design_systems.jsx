import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useDesignStore } from "../../store/design_store.js";
import { useI18n } from "../use_i18n.js";
import {
  AUTO_DESIGN_SYSTEM_ID,
  applyDesignSystemToDocument,
  deleteDesignSystem,
  designSystemName,
  duplicateDesignSystem,
  listDesignSystems,
  loadDefaultDesignSystemId,
  renameDesignSystem,
  saveDefaultDesignSystemId,
  saveDesignSystemEdits,
} from "../editor/design_system_registry.js";
import { GETDESIGN_MD_CATEGORIES } from "../getdesign_md_index.js";
import { loadStringersCardMd } from "../editor/stringers_card_loader.js";
import { updateTokenPath } from "./design_token_controls.js";
import { ChevronDown } from "lucide-react";
import DesignSystemActions, { ACTION_CLASS } from "./design_system_actions.jsx";
import DesignSystemBoard, { AutoDesignBoard } from "./design_system_board.jsx";
import DesignSystemCards, {
  COLLAPSED_COUNT,
  DESIGN_SYSTEM_TAB_PREFIX,
  DesignSystemExpandButton,
} from "./design_system_cards.jsx";
import { SettingsTabPanel, tabDomId } from "./settings_tab_strip.jsx";
import DesignTokenFields from "./design_token_fields.jsx";
import { editorReducer, initialEditorState } from "./design_system_editor_state.js";
import { useCustomDesignSystems } from "./use_custom_design_systems.js";
import { EDITOR_ENGINE_CHANGE_EVENT, isEditorEngineReady } from "../editor-engine-events.js";

const CHIP_BASE =
  "rounded-lg px-2.5 py-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";
const CHIP_ACTIVE = `${CHIP_BASE} bg-white text-black`;
const CHIP_IDLE = `${CHIP_BASE} bg-white/[0.06] text-neutral-300 hover:bg-white/[0.1] hover:text-white`;
const SEARCH_CLASS =
  "min-w-0 flex-1 rounded-xl bg-neutral-800 px-3 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

/** Registry errors carry a code; anything else (token validation) already has a message. */
function errorText(error, t) {
  return error.code ? t(`designSystems.error.${error.code}`) : error.message;
}

export const AUTO_DESIGN_SYSTEM = Object.freeze({
  id: AUTO_DESIGN_SYSTEM_ID,
  nameKey: "designSystems.auto.name",
  builtIn: true,
  isAuto: true,
  mode: "auto",
  tagline: "Crafted to fit your brief",
  taglineZh: "根据需求制造",
});

/** Filters built-in and custom systems by category, color mode, and search query. */
export function filterDesignSystems(systems, { category = "all", mode = "all", query = "", t = (k) => k } = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  return systems.filter((system) => {
    if (system.isAuto) {
      if (category !== "all" || mode !== "all") return false;
      if (!needle) return true;
      return [system.id, designSystemName(system, t), system.tagline, system.taglineZh, "auto", "自动"]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    }
    if (category === "custom") {
      if (system.builtIn) return false;
    } else if (category !== "all") {
      if (!system.appTypes?.includes(category)) return false;
    }
    if (mode !== "all" && system.mode && system.mode !== mode) return false;
    if (!needle) return true;
    const haystack = [
      system.id,
      designSystemName(system, t),
      system.nameZh,
      system.tagline,
      system.taglineZh,
      system.fits,
      system.sourceName,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export default function SettingsDesignSystems() {
  const { t, locale } = useI18n();
  const pageId = useDesignStore((s) => s.editingNodeId);
  const [custom, commit] = useCustomDesignSystems();
  const concreteSystems = useMemo(() => listDesignSystems(custom), [custom]);
  const systems = useMemo(() => [AUTO_DESIGN_SYSTEM, ...concreteSystems], [concreteSystems]);
  const [category, setCategory] = useState("all");
  const [mode, setMode] = useState("all");
  const [query, setQuery] = useState("");
  const [defaultId, setDefaultId] = useState(() => loadDefaultDesignSystemId());
  const [appliedId, setAppliedId] = useState(null);
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState("");
  const [state, dispatch] = useReducer(
    editorReducer,
    undefined,
    () => initialEditorState(systems.find((system) => system.id === defaultId) ?? AUTO_DESIGN_SYSTEM),
  );
  const selected = systems.find((system) => system.id === state.selectedId) ?? AUTO_DESIGN_SYSTEM;
  const selectedName = designSystemName(selected, t);
  const activeId = appliedId || defaultId || AUTO_DESIGN_SYSTEM_ID;
  const pageEditorRef = useRef(null);
  const syncedPageRef = useRef(null);

  const filteredSystems = useMemo(
    () => filterDesignSystems(systems, { category, mode, query, t }),
    [systems, category, mode, query, t],
  );
  const selectedFilteredIndex = filteredSystems.findIndex((system) => system.id === selected.id);
  const [cardsExpanded, setCardsExpanded] = useState(selectedFilteredIndex >= COLLAPSED_COUNT);

  useEffect(() => {
    if (selectedFilteredIndex >= COLLAPSED_COUNT) setCardsExpanded(true);
  }, [selectedFilteredIndex]);

  // Engines may finish opening after the page changes. Follow their ready
  // notification, but only reset the draft when its actual page/engine changes.
  useEffect(() => {
    const sync = (event) => {
      if (event?.detail?.nodeId && event.detail.nodeId !== pageId) return;
      const candidate = window.__vooEditors?.[pageId];
      const editor = isEditorEngineReady(candidate) ? candidate : null;
      pageEditorRef.current = editor;
      const doc = editor?.getDocument?.();
      setAvailable(Boolean(doc && editor?.setDesignSystem));
      const id = doc?.designSystemId ?? null;
      setAppliedId(id);
      const previous = syncedPageRef.current;
      if (previous?.pageId === pageId && previous.editor === editor) return;
      syncedPageRef.current = { pageId, editor };
      setStatus("");
      const current = systems.find((system) => system.id === id);
      if (current) dispatch({ type: "select", system: current });
    };
    sync();
    window.addEventListener(EDITOR_ENGINE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(EDITOR_ENGINE_CHANGE_EVENT, sync);
  }, [pageId, systems]);

  // The selected custom system was removed elsewhere: fall back to the first preset.
  useEffect(() => {
    if (selected.id !== state.selectedId) dispatch({ type: "select", system: selected });
  }, [selected, state.selectedId]);

  // A pristine built-in draft carries a locale-specific brief: refresh it on locale change.
  useEffect(() => {
    if (selected.builtIn && !state.dirty) dispatch({ type: "select", system: selected });
  }, [locale, selected, state.dirty]);

  // Lazily load the full Stringers `cards/<slug>.md` document when a style is selected.
  useEffect(() => {
    if (!selected?.cardUrl || state.dirty) return undefined;
    const controller = new AbortController();
    let active = true;
    loadStringersCardMd(selected, { signal: controller.signal }).then((fullMd) => {
      if (active && fullMd) {
        dispatch({ type: "hydrateMarkdown", id: selected.id, designMd: fullMd });
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selected, state.dirty]);

  async function run(action) {
    try {
      await action();
    } catch (error) {
      setStatus(errorText(error, t));
    }
  }

  const select = (id) => {
    dispatch({ type: "select", system: systems.find((system) => system.id === id) });
    setStatus("");
  };

  const save = () => run(async () => {
    const copyName = t("designSystems.copyName", { name: selectedName });
    const { list, system } = saveDesignSystemEdits(custom, selected, { designTokens: state.tokens, designMd: state.designMd }, copyName);
    await commit(list);
    dispatch({ type: "saved", system });
    const stale = !selected.builtIn && appliedId === selected.id;
    setStatus(selected.builtIn ? t("designSystems.savedCopy", { name: system.name }) : t(stale ? "designSystems.savedNotApplied" : "designSystems.saved"));
  });

  const duplicate = () => run(async () => {
    const { list, system } = duplicateDesignSystem(custom, { ...selected, designMd: state.designMd }, t("designSystems.copyName", { name: selectedName }));
    await commit(list);
    dispatch({ type: "select", system });
    setStatus(t("designSystems.duplicated", { name: system.name }));
  });

  const rename = (name) => run(async () => {
    const { list } = renameDesignSystem(custom, selected.id, name);
    await commit(list);
    dispatch({ type: "rename", value: false });
    setStatus(t("designSystems.renamed"));
    focusRename();
  });

  // The rename row replaces the actions row (a different element tree), so the
  // Rename trigger remounts: hand focus back to it once React committed.
  const focusRename = () => {
    requestAnimationFrame(() => document.querySelector('[data-testid="design-system-rename"]')?.focus());
  };
  const toggleRename = (value) => {
    dispatch({ type: "rename", value });
    if (!value) focusRename();
  };

  const remove = () => run(async () => {
    await commit(deleteDesignSystem(custom, selected.id));
    dispatch({ type: "select", system: systems[0] });
    setStatus(t("designSystems.deleted"));
    // The confirm row unmounts with the deleted system: keep focus in the panel
    // on the tab of the system that is now selected.
    document.getElementById(tabDomId(DESIGN_SYSTEM_TAB_PREFIX, systems[0].id))?.focus();
  });

  const use = () => run(async () => {
    if (selected.isAuto) {
      await saveDefaultDesignSystemId(AUTO_DESIGN_SYSTEM_ID);
      setDefaultId(AUTO_DESIGN_SYSTEM_ID);
      setAppliedId(null);
      setStatus(t("designSystems.auto.applied"));
      return;
    }
    await saveDefaultDesignSystemId(selected.id);
    setDefaultId(selected.id);
    if (available && pageEditorRef.current) {
      const fullMd = selected.cardUrl ? await loadStringersCardMd(selected) : null;
      applyDesignSystemToDocument(pageEditorRef.current, selected, { designMd: fullMd || state.designMd });
      setAppliedId(selected.id);
    } else {
      setAppliedId(selected.id);
    }
    setStatus(t("designSystems.applied", { name: selectedName }));
  });

  const missingApplied = appliedId && !systems.some((system) => system.id === appliedId);
  const modeOptions = [
    { id: "all", label: t("designSystems.modeAll") },
    { id: "light", label: t("designSystems.modeLight") },
    { id: "dark", label: t("designSystems.modeDark") },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2" data-testid="design-system-filters">
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("designSystems.searchPlaceholder")}
            aria-label={t("designSystems.searchPlaceholder")}
            data-testid="design-system-search"
            className={SEARCH_CLASS}
          />
          <div className="flex shrink-0 items-center gap-1 rounded-xl bg-white/[0.04] p-0.5" role="group" aria-label={t("designSystems.modeAll")}>
            {modeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                data-testid={`design-system-mode-${opt.id}`}
                onClick={() => setMode(opt.id)}
                className={mode === opt.id ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-pressed={category === "all"}
              data-testid="design-system-cat-all"
              onClick={() => setCategory("all")}
              className={category === "all" ? CHIP_ACTIVE : CHIP_IDLE}
            >
              {t("designSystems.filterAll")}
            </button>
            {GETDESIGN_MD_CATEGORIES.map((type) => (
              <button
                key={type.slug}
                type="button"
                aria-pressed={category === type.slug}
                data-testid={`design-system-cat-${type.slug}`}
                onClick={() => setCategory(type.slug)}
                className={category === type.slug ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {locale === "zh" ? type.zh : type.en}
              </button>
            ))}
            {custom.length > 0 && (
              <button
                type="button"
                aria-pressed={category === "custom"}
                data-testid="design-system-cat-custom"
                onClick={() => setCategory("custom")}
                className={category === "custom" ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {t("designSystems.custom")}
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-[11px] font-mono text-neutral-400" data-testid="design-system-count">
              {t("designSystems.count", { shown: filteredSystems.length, total: systems.length })}
            </span>
            {filteredSystems.length > COLLAPSED_COUNT && (
              <DesignSystemExpandButton
                expanded={cardsExpanded}
                hiddenCount={filteredSystems.length - COLLAPSED_COUNT}
                onToggle={() => setCardsExpanded((open) => !open)}
              />
            )}
          </div>
        </div>
      </div>

      {filteredSystems.length > 0 ? (
        <DesignSystemCards
          systems={filteredSystems}
          selectedId={selected.id}
          appliedId={activeId}
          onSelect={select}
          expanded={cardsExpanded}
          onToggleExpanded={() => setCardsExpanded((open) => !open)}
        />
      ) : (
        <p className="rounded-xl bg-white/[0.04] px-3 py-4 text-center text-xs text-neutral-400" data-testid="design-system-empty">
          {t("designSystems.noMatch")}
        </p>
      )}
      {missingApplied && <p className="text-xs text-neutral-400">{t("designSystems.appliedMissing")}</p>}
      {/* Only the selected system's content renders under the tab row. */}
      <SettingsTabPanel idPrefix={DESIGN_SYSTEM_TAB_PREFIX} selectedId={selected.id} testId="design-system-panel">
        {selected.isAuto ? (
          <AutoDesignBoard
            active={activeId === AUTO_DESIGN_SYSTEM_ID}
            onUse={use}
            activeLabel={t("designSystems.auto.active")}
            useLabel={t("designSystems.auto.use")}
          />
        ) : (
          <>
            {state.renaming && (
              <DesignSystemActions
                system={selected}
                name={selectedName}
                canUse={!state.dirty}
                renaming={state.renaming}
                confirmingDelete={state.confirmingDelete}
                onUse={use}
                onDuplicate={duplicate}
                onRenameToggle={toggleRename}
                onRename={rename}
                onDeleteToggle={(value) => dispatch({ type: "confirmDelete", value })}
                onDelete={remove}
              />
            )}
            <DesignSystemBoard
              name={selectedName}
              tagline={selected.tagline || selected.taglineZh || ""}
              mode={selected.mode || ""}
              tokens={state.tokens}
              renderActions={state.renaming ? null : (boardColors) => (
                <DesignSystemActions
                  system={selected}
                  name={selectedName}
                  canUse={!state.dirty}
                  renaming={false}
                  confirmingDelete={state.confirmingDelete}
                  onUse={use}
                  onDuplicate={duplicate}
                  onRenameToggle={toggleRename}
                  onRename={rename}
                  onDeleteToggle={(value) => dispatch({ type: "confirmDelete", value })}
                  onDelete={remove}
                  boardColors={boardColors}
                />
              )}
            />
            {selected.sourceUrl && (
              <p className="text-xs text-neutral-400">
                <a
                  href={selected.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-white/20 underline-offset-2 hover:text-neutral-200"
                >
                  {t("designSystems.reference", { source: selected.sourceName })}
                </a>
              </p>
            )}
            {state.dirty && <p className="text-xs text-neutral-400">{t("designSystems.saveFirst")}</p>}
            <details
              open={state.dirty || undefined}
              className="group overflow-hidden rounded-2xl bg-white/[0.04]"
            >
              <summary
                data-testid="design-system-toggle-editor"
                className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-neutral-200 transition-colors hover:bg-white/[0.04]"
              >
                <span>{`${t("designSystems.editorTitle")} · ${selectedName}`}</span>
                <ChevronDown
                  size={14}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="shrink-0 text-neutral-400 transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="flex flex-col gap-3 border-t border-white/[0.06] px-4 py-3.5">
                {selected.builtIn && <p className="text-xs text-neutral-400">{t("designSystems.builtInNotice")}</p>}
                <DesignTokenFields
                  tokens={state.tokens}
                  designMd={state.designMd}
                  onTokenChange={(path, value) => {
                    dispatch({ type: "tokens", tokens: updateTokenPath(state.tokens, path, value) });
                    setStatus(t("designSystems.unsaved"));
                  }}
                  onMarkdownChange={(designMd) => {
                    dispatch({ type: "markdown", designMd });
                    setStatus(t("designSystems.unsaved"));
                  }}
                />
                <button type="button" disabled={!state.dirty} onClick={save} className={ACTION_CLASS}>
                  {selected.builtIn ? t("designSystems.saveAsCopy") : t("designSystems.save")}
                </button>
                <p role="status" className="text-xs text-neutral-400">{status}</p>
              </div>
            </details>
          </>
        )}
      </SettingsTabPanel>
    </div>
  );
}
