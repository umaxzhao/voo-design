import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Accessibility,
  BarChart3,
  BookOpen,
  Check,
  Compass,
  ExternalLink,
  FileText,
  Gem,
  Grid2x2,
  Layers,
  LayoutGrid,
  MonitorSmartphone,
  Palette,
  Plus,
  Presentation,
  ScanEye,
  ShieldBan,
  SlidersHorizontal,
  Sparkle,
  Type,
  Wand2,
  Wind,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { getSetting, setSetting } from "../../shared/settings.js";
import {
  AGENT_SKILLS_KEY,
  DESIGN_SKILL_PRESETS,
  EXTERNAL_SKILL_PACKS_KEY,
  UNDO_REMOVE_MS,
  beginSkillRemoval,
  classifyAgentSkills,
  createSkillWriteQueue,
  exportSkillFileName,
  filterSkillsList,
  formatSkillMarkdown,
  groupHeaderEdgeKey,
  groupHeaderLabel,
  highlightMatches,
  installSkill,
  isDefaultGroupOrder,
  isSkillGroupExpanded,
  matchExternalSkillPack,
  moveGroup,
  namedAction,
  announcementText,
  normalizeStoredSkills,
  parseSkillMarkdown,
  planSkillFileImport,
  packRefreshNotice,
  packUpdateInfo,
  planSkillImport,
  persistSkillSetting,
  prepareSkillPreview,
  reconcileExternalSkillPacks,
  recordFailedWrite,
  removeConfirmLabel,
  resultCountLabel,
  resolveCollapsedGroups,
  resolveGroupOrder,
  resolveSearchHistory,
  SKILL_GROUP_IDS,
  removeConfirmKeyAction,
  resolveAgentSkills,
  uninstallSkill,
  undoSkillRemoval,
  updateSkill,
  validateSkillFields,
  resolveExternalSkillPacks,
  saveExternalSkillPackVersion,
  setExternalSkillPackStatus,
  settleFailedWrite,
  skillGroupCounts,
  SKILL_SOURCE_COLORS,
  shouldAnnounceEmptySearch,
  pushSearchHistory,
  shouldApplySearchChange,
  shouldClearSearchOnEscape,
  shouldSubmitOnEnter,
  skillRowLabel,
  nextAnnouncement,
  nextCustomLimit,
  pagingKeyAction,
  sliceSkillsForRender,
  skillErrorMessage,
  skillWriteResult,
  skillPreviewMeta,
  validateAgentSkills,
} from "../../shared/agent_skills.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { resolveTheSvgUrl, TheSvgIcon } from "./thesvg_icon.jsx";
import { Switch } from "./ui/switch.jsx";
import { selectTextContent } from "./select_text_content.js";


const PRESET_SKILL_ICONS = {
  anthropic: Sparkle,
  emil: Compass,
  motion: Wind,
  shield: ShieldBan,
  taste: Gem,
  stage: Presentation,
  betterui: LayoutGrid,
  review: ScanEye,
  adapt: MonitorSmartphone,
  library: BookOpen,
  shadows: Layers,
  grid: Grid2x2,
  ui: SlidersHorizontal,
  type: Type,
  palette: Palette,
  charts: BarChart3,
  a11y: Accessibility,
  doc: FileText,
  wand: Wand2,
};

function SkillBrandGlyph({ icon, name = "" }) {
  const Icon = PRESET_SKILL_ICONS[icon] ?? Sparkle;
  const brand = resolveTheSvgUrl(icon) ? icon : name || icon;

  return (
    <TheSvgIcon
      brand={brand}
      size={15}
      fallback={<Icon size={14} strokeWidth={1.7} aria-hidden="true" />}
    />
  );
}

function SkillPresetIcon({ preset }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [preset.iconUrl]);

  if (preset.iconUrl && !failed) {
    return (
      <img
        src={preset.iconUrl}
        alt=""
        width={32}
        height={32}
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    );
  }

  return <SkillBrandGlyph icon={preset.icon} name={preset.name} />;
}

function SkillSourceBadge({ source }) {
  const { t } = useI18n();
  const label =
    source === "builtin"
      ? t("agent.skills.source.builtin")
      : source === "installed"
        ? t("agent.skills.source.installed")
        : source === "external"
          ? t("agent.skills.source.external")
          : t("agent.skills.source.installable");
  const color = SKILL_SOURCE_COLORS[source] ?? SKILL_SOURCE_COLORS.installable;
  return (
    <span
      data-testid={`agent-skill-source-${source}`}
      style={{ color, backgroundColor: `${color}1a` }}
      className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
    >
      {label}
    </span>
  );
}

function SkillRemoveButton({ id, label, onRemove, onAnnounce }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const removeRef = useRef(null);
  const confirmRef = useRef(null);
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (!confirming) return undefined;
    const timer = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [confirming]);
  // Move focus into the confirmation and back to the trigger on cancel. The
  // cancel action takes focus: it is the safe choice for a destructive step.
  const cancelRef = useRef(null);
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (wasConfirming.current) removeRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);
  if (!confirming) {
    return (
      <button
        ref={removeRef}
        type="button"
        data-testid={`agent-skill-remove-${id}`}
        aria-label={`${t("agent.mcp.remove")} ${label}`}
        className={LINK_BUTTON_CLASS}
        onClick={() => setConfirming(true)}
      >
        {t("agent.mcp.remove")}
      </button>
    );
  }
  return (
    <span
      role="group"
      aria-label={removeConfirmLabel(label, t)}
      className="inline-flex items-center gap-1"
      onKeyDown={(event) => {
        if (removeConfirmKeyAction(event.key) === "cancel") {
          event.preventDefault();
          event.stopPropagation();
          setConfirming(false);
          onAnnounce?.("agent.skills.removeCancelled");
        }
      }}
    >
      <button
        ref={confirmRef}
        type="button"
        data-testid={`agent-skill-remove-confirm-${id}`}
        className="rounded-md bg-rose-500/15 px-1 py-1 text-xs text-rose-300 outline-none hover:bg-rose-500/25 focus-visible:ring-1 focus-visible:ring-rose-300/40"
        onClick={() => {
          setConfirming(false);
          onRemove();
          onAnnounce?.("agent.skills.removed");
        }}
      >
        {t("agent.skills.confirmRemove")}
      </button>
      <button
        ref={cancelRef}
        type="button"
        data-testid={`agent-skill-remove-cancel-${id}`}
        className={LINK_BUTTON_CLASS}
        onClick={() => {
          setConfirming(false);
          onAnnounce?.("agent.skills.removeCancelled");
        }}
      >
        {t("agent.skills.cancelRemove")}
      </button>
    </span>
  );
}

function HighlightedText({ text, query }) {
  const segments = highlightMatches(text, query);
  return segments.map((segment, index) =>
    segment.match ? (
      <mark key={index} className="bg-transparent font-semibold text-[#a7ffd4]">
        {segment.text}
      </mark>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  );
}

function SkillGroupHeader({ id, title, count, expanded, onToggle, onMove, canMoveUp, canMoveDown }) {
  const { t } = useI18n();
  const moveClass =
    "rounded-md px-1.5 py-1 text-[11px] text-neutral-500 outline-none hover:text-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:opacity-30";
  return (
    <div className="sticky top-0 z-10 -mx-1 flex w-full items-center gap-1 rounded-lg bg-[#161616] px-1 py-1">
      <button
        type="button"
        data-testid={`agent-skills-group-${id}`}
        aria-expanded={expanded}
        aria-controls={`agent-skills-group-body-${id}`}
        aria-label={groupHeaderLabel(title, count)}
        onClick={onToggle}
        onKeyDown={(event) => {
          const edge = groupHeaderEdgeKey(event.key);
          if (!edge) return;
          event.preventDefault();
          const container = event.currentTarget.closest('[data-testid="agent-skills-unified"]');
          const headers = [...(container?.querySelectorAll('button[data-testid^="agent-skills-group-"]') ?? [])];
          (edge === "first" ? headers[0] : headers.at(-1))?.focus();
        }}
        className="flex min-w-0 flex-1 items-center justify-between rounded-lg px-1 py-1 text-[11px] font-medium uppercase tracking-wide text-neutral-400 outline-none hover:text-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      >
        <span className="flex items-center gap-1.5">
          {title}
          <span
            aria-hidden="true"
            data-testid={`agent-skills-group-count-${id}`}
            className="rounded-full bg-white/10 px-1.5 text-[10px] tabular-nums text-neutral-300"
          >
            {count}
          </span>
        </span>
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      <button
        type="button"
        data-testid={`agent-skills-move-up-${id}`}
        aria-label={`${t("agent.skills.moveGroupUp")} ${title}`}
        disabled={!canMoveUp}
        onClick={() => onMove(-1)}
        className={moveClass}
      >
        ↑
      </button>
      <button
        type="button"
        data-testid={`agent-skills-move-down-${id}`}
        aria-label={`${t("agent.skills.moveGroupDown")} ${title}`}
        disabled={!canMoveDown}
        onClick={() => onMove(1)}
        className={moveClass}
      >
        ↓
      </button>
    </div>
  );
}

function SkillDetailsButton({ id, name, onClick }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      data-testid={`agent-skill-details-${id}`}
      aria-label={namedAction(t("agent.skills.details"), name)}
      className={LINK_BUTTON_CLASS}
      onClick={onClick}
    >
      {t("agent.skills.details")}
    </button>
  );
}

function SkillPreview({ entry, onClose }) {
  const { t } = useI18n();
  const { blocks, truncated } = prepareSkillPreview(entry);
  const meta = skillPreviewMeta(entry);
  const closeRef = useRef(null);
  const triggerRef = useRef(null);
  useEffect(() => {
    triggerRef.current = document.activeElement;
    closeRef.current?.focus();
    return () => triggerRef.current?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      // Close only the preview, not the settings drawer underneath it.
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={entry.title}
      data-testid="agent-skill-preview"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusable = [
          ...event.currentTarget.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])'),
        ].filter((element) => !element.disabled);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-2xl bg-neutral-900 p-4 shadow-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-medium text-neutral-100">{meta.title || t("agent.skills.untitled")}</span>
              {meta.sources.map((source) => (
                <SkillSourceBadge key={source} source={source} />
              ))}
            </div>
            {meta.description && (
              <div
                data-testid="agent-skill-preview-description"
                title={meta.description}
                className="mt-0.5 line-clamp-2 break-words text-[11px] text-neutral-400"
              >
                {meta.description}
              </div>
            )}
            <div className="mt-1 space-y-0.5 text-[10px] text-neutral-500">
              <div data-testid="agent-skill-preview-version">{t("agent.skills.previewVersion")}: {meta.version ?? "—"}</div>
              <div data-testid="agent-skill-preview-location">{t("agent.skills.previewLocation")}: {meta.location}</div>
              <div data-testid="agent-skill-preview-permissions">{t("agent.skills.previewPermissions")}</div>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            data-testid="agent-skill-preview-close"
            aria-label={t("agent.skills.previewClose")}
            className={LINK_BUTTON_CLASS}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div
          data-testid="agent-skill-preview-body"
          className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/25 p-3 text-xs leading-relaxed text-neutral-300"
        >
          {blocks.map((block, index) =>
            block.type === "code" ? (
              <pre
                key={index}
                data-testid="agent-skill-preview-code"
                className="mt-2 overflow-x-auto rounded-lg bg-black/50 p-2 font-mono text-[11px] text-neutral-200"
              >
                <code>{block.text}</code>
              </pre>
            ) : (
              <p key={index} className="whitespace-pre-wrap break-words">
                {block.segments.map((segment, segmentIndex) =>
                  segment.type === "link" ? (
                    <a
                      key={segmentIndex}
                      href={segment.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#a7ffd4] underline underline-offset-2"
                    >
                      {segment.label}
                    </a>
                  ) : (
                    <span key={segmentIndex}>{segment.text}</span>
                  ),
                )}
              </p>
            ),
          )}
          {truncated && (
            <div data-testid="agent-skill-preview-truncated" className="mt-2 text-[11px] text-neutral-500">
              …
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const LINK_BUTTON_CLASS =
  "self-start rounded-md px-1 py-1 text-xs text-neutral-200 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";
const SECONDARY_BTN_CLASS =
  "min-h-8 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

function makeSkillId(name) {
  const slug = String(name || "skill")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `${slug || "skill"}-${Date.now().toString(36)}`;
}

export default function AgentSkillsSettings() {
  const { t } = useI18n();
  const formId = useId();
  const fileInputRef = useRef(null);
  const [skills, setSkills] = useState(() => resolveAgentSkills(getSetting(AGENT_SKILLS_KEY)));
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const nameInputRef = useRef(null);
  // Opening the form (add or edit) puts the keyboard on its first field.
  useEffect(() => {
    if (formOpen) nameInputRef.current?.focus();
  }, [formOpen]);
  const [pendingImport, setPendingImport] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const [exportedName, setExportedName] = useState(null);
  const [packNotice, setPackNotice] = useState(null);
  const [upgradedNotice, setUpgradedNotice] = useState(false);
  const [versionNotice, setVersionNotice] = useState(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const [externalPacks, setExternalPacks] = useState(
    () => reconcileExternalSkillPacks(skills, getSetting(EXTERNAL_SKILL_PACKS_KEY)).packs,
  );
  const [copiedPack, setCopiedPack] = useState(null);
  const [copyingPack, setCopyingPack] = useState(null);
  const [copyErrorPack, setCopyErrorPack] = useState(null);
  const [query, setQuery] = useState("");
  const [searchHistory, setSearchHistory] = useState(() =>
    resolveSearchHistory(getSetting("agent.skillSearchHistory")),
  );
  const searchHistoryRef = useRef(searchHistory);
  const [customLimit, setCustomLimit] = useState(100);
  const [collapsedGroups, setCollapsedGroups] = useState(() =>
    resolveCollapsedGroups(getSetting("agent.skillGroupCollapsed")),
  );
  const [groupOrder, setGroupOrder] = useState(() => resolveGroupOrder(getSetting("agent.skillGroupOrder")));
  const groupExpanded = (id) => isSkillGroupExpanded(collapsedGroups, id, query);
  // A new search or a different group/source starts from the first page again.
  useEffect(() => {
    setCustomLimit(100);
  }, [query, collapsedGroups]);

  const commandRefs = useRef(new Map());
  const clearSearchHistory = () => {
    const previous = searchHistoryRef.current;
    searchHistoryRef.current = [];
    setSearchHistory([]);
    persist("agent.skillSearchHistory", [], previous, setSearchHistory);
  };

  const searchRef = useRef(null);
  const resultCountId = useId();
  const composingRef = useRef(false);
  const formComposingRef = useRef(false);

  // Select the command after the error state has rendered, so a React re-render
  // cannot clear the selection.
  useEffect(() => {
    if (!copyErrorPack) return;
    selectTextContent(commandRefs.current.get(copyErrorPack));
  }, [copyErrorPack]);

  // Old-format entries are repaired on load; tell the user once.
  useEffect(() => {
    if (normalizeStoredSkills(getSetting(AGENT_SKILLS_KEY)).upgraded) setUpgradedNotice(true);
  }, []);
  useEffect(() => {
    if (!upgradedNotice) return undefined;
    const timer = setTimeout(() => setUpgradedNotice(false), 4000);
    return () => clearTimeout(timer);
  }, [upgradedNotice]);

  // A file from an unknown/future format is imported but called out.
  useEffect(() => {
    if (!versionNotice) return undefined;
    const timer = setTimeout(() => setVersionNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [versionNotice]);

  useEffect(() => {
    if (!packNotice) return undefined;
    const timer = setTimeout(() => setPackNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [packNotice]);

  // The export confirmation is transient.
  useEffect(() => {
    if (!exportedName) return undefined;
    const timer = setTimeout(() => setExportedName(null), 2000);
    return () => clearTimeout(timer);
  }, [exportedName]);

  // The imported row is scrolled into view and highlighted briefly.
  useEffect(() => {
    if (!highlightId) return undefined;
    document.querySelector(`[data-testid="agent-skill-item-${highlightId}"]`)?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setHighlightId(null), 2000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // Cmd/Ctrl+F jumps to the search field while this panel is visible.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.repeat || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return;
      if (composingRef.current) return;
      const input = searchRef.current;
      if (!input || !input.getClientRects().length) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // The copy confirmation is transient.
  useEffect(() => {
    if (!copiedPack) return undefined;
    const timer = setTimeout(() => setCopiedPack(null), 2000);
    return () => clearTimeout(timer);
  }, [copiedPack]);

  // Rapid toggles in one task would all read the same render's `skills`, so the
  // updater runs against the latest value kept in the ref; a rollback syncs the
  // ref too, or the next save would resurrect the failed value.
  const skillsRef = useRef(skills);
  const externalPacksRef = useRef(externalPacks);
  const applySkills = (next) => {
    skillsRef.current = next;
    setSkills(next);
  };
  const applyExternalPacks = (next) => {
    externalPacksRef.current = next;
    setExternalPacks(next);
  };

  // setSetting is async: a failed write rejects instead of throwing, so the
  // optimistic state is kept and the error is surfaced from the rejection.
  // Writes are tracked per key: an older result never rolls back a newer one,
  // and a failure on one key stays retryable next to a failure on another.
  const writeQueue = useRef(createSkillWriteQueue());
  const [failedWrites, setFailedWrites] = useState({});
  const failedWritesRef = useRef({});
  const settleFailed = (next) => {
    failedWritesRef.current = next;
    setFailedWrites(next);
  };
  const persist = (key, value, previous, apply, onDone) => {
    const sequence = writeQueue.current.begin(key);
    persistSkillSetting(setSetting, key, value).then((ok) => {
      // A newer write for this key owns the state now; never roll it back
      // from an old result, but let writes on other keys settle on their own.
      if (!writeQueue.current.isLatest(key, sequence)) return;
      const result = skillWriteResult(ok, { previous, next: value });
      if (!ok) {
        // Roll the optimistic UI state back so it matches what was stored.
        apply?.(result.value);
        settleFailed(recordFailedWrite(failedWritesRef.current, key, { key, value, previous, apply }));
        setError(result.errorKey);
      } else {
        const remaining = settleFailedWrite(failedWritesRef.current, key, true);
        settleFailed(remaining);
        // Another key may still be failed; never report success over it.
        if (!Object.keys(remaining).length) setError(null);
      }
      onDone?.(ok);
    });
  };
  const retryPersist = () => {
    for (const entry of Object.values(failedWritesRef.current)) {
      entry.apply?.(entry.value);
      persist(entry.key, entry.value, entry.previous, entry.apply);
    }
  };
  const moveGroupBy = (id, direction) => {
    const next = moveGroup(groupOrder, id, direction);
    if (next.join() === groupOrder.join()) return;
    setGroupOrder(next);
    persist("agent.skillGroupOrder", next);
    announce("agent.skills.groupOrderChanged");
  };
  const resetGroupOrder = () => {
    const next = [...SKILL_GROUP_IDS];
    setGroupOrder(next);
    persist("agent.skillGroupOrder", next);
    announce("agent.skills.groupOrderReset");
  };
  const toggleGroup = (id) => {
    const next = collapsedGroups.includes(id)
      ? collapsedGroups.filter((item) => item !== id)
      : [...collapsedGroups, id];
    setCollapsedGroups(next);
    persist("agent.skillGroupCollapsed", next);
  };
  const revealInstalledGroup = () => {
    if (!collapsedGroups.includes("installed")) return;
    const next = collapsedGroups.filter((item) => item !== "installed");
    setCollapsedGroups(next);
    persist("agent.skillGroupCollapsed", next);
  };
  const allGroupsCollapsed = SKILL_GROUP_IDS.every((id) => collapsedGroups.includes(id));
  const toggleAllGroups = () => {
    const next = allGroupsCollapsed ? [] : [...SKILL_GROUP_IDS];
    setCollapsedGroups(next);
    persist("agent.skillGroupCollapsed", next);
  };

  const saveExternalPacks = (next) => {
    const previous = externalPacksRef.current;
    if (next === previous) return;
    applyExternalPacks(next);
    persist(EXTERNAL_SKILL_PACKS_KEY, next, previous, applyExternalPacks);
  };

  // The external install stays manual; refreshing records the version the
  // user has just installed and reports the outcome.
  const handleRefreshPack = async (pack) => {
    const info = packUpdateInfo(pack, externalPacks);
    if (info.state !== "outdated") {
      setPackNotice({ id: pack.id, key: "agent.skills.packCurrent" });
      return;
    }
    const previous = externalPacksRef.current;
    const { ok } = await saveExternalSkillPackVersion(
      (next) =>
        new Promise((resolve) => {
          applyExternalPacks(next);
          persist(EXTERNAL_SKILL_PACKS_KEY, next, previous, applyExternalPacks, resolve);
        }),
      externalPacksRef.current,
      pack.id,
      pack.version,
    );
    setPackNotice({ id: pack.id, key: packRefreshNotice(info, ok) });
  };

  // Reconcile a stale pending entry when the installed list changes, for
  // example after a restart or a manual install.
  useEffect(() => {
    const reconciled = reconcileExternalSkillPacks(skills, getSetting(EXTERNAL_SKILL_PACKS_KEY));
    if (!reconciled.changed) return;
    const previous = externalPacksRef.current;
    applyExternalPacks(reconciled.packs);
    persist(EXTERNAL_SKILL_PACKS_KEY, reconciled.packs, previous, applyExternalPacks);
  }, [skills]);

  const handleInstallPack = (pack) => {
    if (externalPacksRef.current[pack.id]?.status === "pending") return;
    saveExternalPacks(setExternalSkillPackStatus(externalPacksRef.current, pack.id, "pending"));
    setError(null);
    // The install button unmounts; keep the keyboard on the command actions.
    pendingFocusRef.current = `[data-testid="agent-skill-copy-${pack.id}"]`;
  };

  const handleCancelPack = (pack) => {
    saveExternalPacks(setExternalSkillPackStatus(externalPacksRef.current, pack.id, "installable"));
    setError(null);
    pendingFocusRef.current = `[data-testid="agent-skill-install-${pack.id}"]`;
  };

  const handleCopyCommand = async (pack) => {
    setCopyErrorPack(null);
    setCopyingPack(pack.id);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(pack.installCommand);
      setCopiedPack(pack.id);
    } catch {
      setCopiedPack(null);
      // The selection itself runs in the effect above, after this render.
      setCopyErrorPack(pack.id);
    } finally {
      setCopyingPack(null);
    }
  };

  const save = (updater) => {
    const next = typeof updater === "function" ? updater(skillsRef.current) : updater;
    const validated = validateAgentSkills(next);
    const previous = skillsRef.current;
    applySkills(validated);
    persist(AGENT_SKILLS_KEY, validated, previous, applySkills);
  };

  const handleExport = (skill) => {
    const fileName = exportSkillFileName(skill, skillsRef.current);
    const blob = new Blob([formatSkillMarkdown(skill)], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setExportedName(fileName);
  };

  const startEdit = (skill) => {
    setEditingId(skill.id);
    setName(skill.name);
    setDescription(skill.description ?? "");
    setContent(skill.content ?? "");
    setFormOpen(true);
    setError(null);
  };

  const toggleForm = () => {
    if (formOpen) {
      setEditingId(null);
      setName("");
      setDescription("");
      setContent("");
    }
    setFormOpen(!formOpen);
  };

  const handleAdd = (event) => {
    event.preventDefault();
    try {
      const trimmedName = name.trim();
      const fieldError = validateSkillFields(
        { name: trimmedName, description, content },
        { skills: skillsRef.current, editingId },
      );
      if (fieldError) throw new Error(fieldError);
      if (editingId) {
        save((current) =>
          updateSkill(current, editingId, {
            name: trimmedName,
            description: description.trim(),
            content: content.trim(),
          }),
        );
        setEditingId(null);
        setName("");
        setDescription("");
        setContent("");
        setError(null);
        setFormOpen(false);
        return;
      }
      const existing = planSkillImport(skillsRef.current, { name: trimmedName }).skill;
      save((current) =>
        existing
          ? current.map((item) =>
              item.id === existing.id
                ? { ...item, name: trimmedName, description: description.trim(), content: content.trim() }
                : item,
            )
          : [
              ...current,
              {
                id: makeSkillId(name),
                name: trimmedName,
                description: description.trim(),
                content: content.trim(),
                enabled: true,
              },
            ],
      );
      setName("");
      setDescription("");
      setContent("");
      setError(null);
      setNotice(existing ? existing.name : null);
      setFormOpen(false);
      setCustomLimit((limit) => nextCustomLimit({ limit, total: skillsRef.current.length }));
      // A new entry must be visible even if the installed group was collapsed.
      revealInstalledGroup();
    } catch (err) {
      setError(skillErrorMessage(err));
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const result = planSkillFileImport(skillsRef.current, text, file.name);
      if (!result.ok) {
        setError(result.errorKey);
        return;
      }
      const { parsed, versionNotice: nextVersionNotice, plan } = result;
      setVersionNotice(nextVersionNotice);
      if (plan.action === "duplicate") {
        setPendingImport({ parsed, existingId: plan.existingId });
        setError(null);
        return;
      }
      const newId = makeSkillId(parsed.name);
      save((current) => [...current, { id: newId, ...parsed, enabled: true }]);
      setError(null);
      setNotice(null);
      setHighlightId(newId);
      setCustomLimit((limit) => nextCustomLimit({ limit, total: skillsRef.current.length }));
      revealInstalledGroup();
    } catch (err) {
      setError(err?.message === "agent.skills.migrateFailed" ? err.message : "agent.skills.importInvalid");
    }
  };

  const confirmImportOverwrite = () => {
    if (!pendingImport) return;
    const { parsed, existingId } = pendingImport;
    save((current) => current.map((item) => (item.id === existingId ? { ...item, ...parsed } : item)));
    setNotice(parsed.name);
    setHighlightId(existingId);
    setPendingImport(null);
    setError(null);
    revealInstalledGroup();
  };

  const skipImport = () => {
    setPendingImport(null);
    setError(null);
  };

  const handleToggle = (id, enabled) => {
    try {
      save((current) => current.map((item) => (item.id === id ? { ...item, enabled } : item)));
      setError(null);
    } catch (err) {
      setError(skillErrorMessage(err));
    }
  };

  const [confirmingId, setConfirmingId] = useState(null);
  const [announcement, setAnnouncement] = useState({ message: "", revision: 0 });
  const [undoRemoval, setUndoRemoval] = useState(null);
  const announce = (message) => setAnnouncement((prev) => nextAnnouncement(prev, message));

  // The undo offer is temporary: after the window the stashed entry is gone.
  useEffect(() => {
    if (!undoRemoval) return undefined;
    const timer = setTimeout(() => setUndoRemoval(null), UNDO_REMOVE_MS);
    return () => clearTimeout(timer);
  }, [undoRemoval]);

  const pendingFocusRef = useRef(null);
  useEffect(() => {
    const selector = pendingFocusRef.current;
    if (!selector) return;
    pendingFocusRef.current = null;
    const target = document.querySelector(selector) ?? document.querySelector('[data-testid="agent-skills-unified"]');
    target?.focus({ preventScroll: true });
  }, [confirmingId, skills, customLimit, externalPacks]);

  const handleCancelRemove = (id) => {
    pendingFocusRef.current = `[data-testid="agent-skill-remove-${id}"]`;
    setConfirmingId(null);
    announce("agent.skills.removeCancelled");
  };

  const handleRemove = (id) => {
    const index = skills.findIndex((item) => item.id === id);
    const next = skills[index + 1] ?? skills[index - 1] ?? null;
    pendingFocusRef.current = next ? `[data-testid="agent-skill-details-${next.id}"]` : '[data-testid="agent-skills-list"]';
    const removal = beginSkillRemoval(skillsRef.current, id, externalPacksRef.current);
    try {
      save(removal.skills);
      // A plain skill leaves the pack setting untouched.
      if (removal.externalPacks !== externalPacksRef.current) saveExternalPacks(removal.externalPacks);
      setConfirmingId(null);
      setUndoRemoval(removal.undo);
    } catch (err) {
      setError(skillErrorMessage(err));
    }
  };

  const handleUndoRemove = () => {
    if (!undoRemoval) return;
    const restored = undoSkillRemoval(skillsRef.current, undoRemoval, externalPacksRef.current);
    try {
      save(restored.skills);
      if (restored.externalPacks !== undefined) saveExternalPacks(restored.externalPacks);
      pendingFocusRef.current = `[data-testid="agent-skill-details-${undoRemoval.skill.id}"]`;
      setUndoRemoval(null);
      setError(null);
      announce("agent.skills.removeUndone");
    } catch (err) {
      setError(skillErrorMessage(err));
    }
  };

  const presetIds = useMemo(() => new Set(DESIGN_SKILL_PRESETS.map((preset) => preset.id)), []);
  const enabledPresetIds = new Set(
    skills
      .filter((item) => presetIds.has(item.id) && item.enabled !== false)
      .map((item) => item.id),
  );
  // These derivations run on every keystroke; memoise them so 100+ skills do
  // not re-filter and re-classify on unrelated renders.
  const customSkills = useMemo(
    () => skills.filter((item) => !presetIds.has(item.id) && !matchExternalSkillPack(item)),
    [skills, presetIds],
  );
  const classifiedById = useMemo(
    () => new Map(classifyAgentSkills(skills, externalPacks).map((entry) => [entry.id, entry])),
    [skills, externalPacks],
  );
  const {
    visiblePresets,
    visibleCustomSkills,
    visiblePacks,
    empty: skillsListEmpty,
  } = useMemo(() => filterSkillsList({ query, customSkills, translate: t }), [query, customSkills]);
  const groupCounts = skillGroupCounts({ visiblePresets, visibleCustomSkills, visiblePacks });
  // Record a settled search so it can be re-run from the recent list.
  useEffect(() => {
    // Only remember searches that actually matched something.
    if (!query.trim() || skillsListEmpty) return undefined;
    const timer = setTimeout(() => {
      const next = pushSearchHistory(searchHistoryRef.current, query);
      if (next.join("\u0000") === searchHistoryRef.current.join("\u0000")) return;
      const previous = searchHistoryRef.current;
      searchHistoryRef.current = next;
      setSearchHistory(next);
      persist("agent.skillSearchHistory", next, previous, setSearchHistory);
    }, 600);
    return () => clearTimeout(timer);
  }, [query]);
  // A search that hides everything is announced once, not on every keystroke.
  const wasEmptyRef = useRef(false);
  useEffect(() => {
    if (shouldAnnounceEmptySearch({ empty: skillsListEmpty, query, previouslyEmpty: wasEmptyRef.current })) {
      announce("agent.skills.searchEmpty");
    }
    wasEmptyRef.current = skillsListEmpty;
  }, [skillsListEmpty, query]);
  // Every row costs render time; 1000 stored skills would render the whole list
  // on each keystroke. Show the first page and let the user expand it.
  const { rendered: renderedCustomSkills, hidden: hiddenCustomSkills } = sliceSkillsForRender(visibleCustomSkills, {
    limit: customLimit,
  });


  const togglePreset = (preset) => {
    if (preset.alwaysOn) return;
    const existing = skills.find((item) => item.id === preset.id);
    if (existing) {
      save((current) => uninstallSkill(current, preset.id));
      return;
    }
    try {
      save((current) =>
        installSkill(current, {
          id: preset.id,
          name: preset.name,
          description: t(preset.descriptionKey),
          content: preset.content,
          enabled: true,
        }),
      );
      setError(null);
    } catch (err) {
      setError(skillErrorMessage(err));
    }
  };

  const groupBlocks = {
    builtin: (
      visiblePresets.length > 0 && (
        <>
          <SkillGroupHeader id="builtin" title={t("agent.skills.group.builtin")} count={groupCounts.builtin} expanded={groupExpanded("builtin")} onToggle={() => toggleGroup("builtin")} onMove={(direction) => moveGroupBy("builtin", direction)} canMoveUp={groupOrder.indexOf("builtin") > 0} canMoveDown={groupOrder.indexOf("builtin") < groupOrder.length - 1} />
          {groupExpanded("builtin") && (
      <div
        id="agent-skills-group-body-builtin"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        data-testid="agent-skills-presets"
      >
        {visiblePresets.map((preset) => {
          const active = enabledPresetIds.has(preset.id);
          return (
            <div
              key={preset.id}
              data-testid={`agent-skill-preset-${preset.id}`}
              className={`flex items-start justify-between gap-2.5 rounded-2xl px-3.5 py-3 transition-colors ${
                active ? "bg-white/[0.08]" : "bg-white/[0.04]"
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black text-white"
                >
                  <SkillPresetIcon preset={preset} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span title={preset.name} className="truncate text-xs font-medium text-neutral-100">
                      <HighlightedText text={preset.name} query={query} />
                    </span>
                    <SkillSourceBadge source={classifiedById.get(preset.id)?.source ?? "builtin"} />
                    {preset.sourceUrl ? (
                      <a
                        href={preset.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={preset.author || preset.name}
                        aria-label={`${preset.name} (${preset.author || "source"})`}
                        data-testid={`agent-skill-preset-link-${preset.id}`}
                        className="-my-3 -ml-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-neutral-500 outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 hover:text-neutral-200"
                      >
                        <ExternalLink size={11} strokeWidth={1.7} aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <div title={t(preset.descriptionKey)} className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-neutral-400">
                    <HighlightedText text={t(preset.descriptionKey)} query={query} />
                  </div>
                </div>
              </div>
              <div className="mt-0.5 flex shrink-0 items-center gap-1">
              <SkillDetailsButton
                id={preset.id}
                name={preset.name}
                onClick={() =>
                  setPreview({ title: preset.name, source: "builtin", description: t(preset.descriptionKey), content: preset.content })
                }
              />
              <button
                type="button"
                data-testid={`agent-skill-preset-toggle-${preset.id}`}
                aria-pressed={active}
                disabled={preset.alwaysOn === true}
                onClick={() => togglePreset(preset)}
                className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/30 disabled:cursor-default ${
                  active
                    ? "bg-neutral-800 text-white hover:bg-neutral-700"
                    : "bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12] hover:text-white"
                }`}
              >
                {active ? (
                  <Check size={12} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Plus size={12} strokeWidth={2} aria-hidden="true" />
                )}
                <span>
                  {t(active ? "agent.skills.enabled" : "agent.skills.enable")}
                </span>
              </button>
              </div>
            </div>
          );
        })}
      </div>
          )}
        </>
      )

    ),
    installed: (
      visibleCustomSkills.length > 0 && (
        <>
          <SkillGroupHeader id="installed" title={t("agent.skills.group.installed")} count={groupCounts.installed} expanded={groupExpanded("installed")} onToggle={() => toggleGroup("installed")} onMove={(direction) => moveGroupBy("installed", direction)} canMoveUp={groupOrder.indexOf("installed") > 0} canMoveDown={groupOrder.indexOf("installed") < groupOrder.length - 1} />
          {groupExpanded("installed") && (
        <div
          id="agent-skills-group-body-installed"
          className="flex flex-col gap-2"
          data-testid="agent-skills-list"
          tabIndex={-1}
          onKeyDown={(event) => {
            const action = pagingKeyAction(event.key, { limit: customLimit, total: visibleCustomSkills.length });
            if (!action) return;
            event.preventDefault();
            setCustomLimit(action.limit);
            if (action.type === "more" || action.type === "less") return;
            // Home/End target the first/last entry of the whole list, not just
            // the rendered page: focus now if the row exists, else after the
            // page has grown (the pending-focus effect runs on customLimit).
            const targetSkill = action.type === "first" ? visibleCustomSkills[0] : visibleCustomSkills.at(-1);
            const selector = targetSkill
              ? `[data-testid="agent-skill-details-${targetSkill.id}"]`
              : '[data-testid="agent-skills-unified"]';
            const target = document.querySelector(selector);
            if (target) target.focus();
            else pendingFocusRef.current = selector;
          }}
        >
          {renderedCustomSkills.map((skill) => (
            <div
              key={skill.id}
              data-testid={`agent-skill-item-${skill.id}`}
              role="group"
              aria-label={skillRowLabel(
                { name: skill.name, source: classifiedById.get(skill.id)?.source ?? "installed", enabled: skill.enabled },
                t,
              )}
              data-highlighted={highlightId === skill.id ? "true" : undefined}
              className={`flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-200 ${
                highlightId === skill.id ? "ring-1 ring-[#a7ffd4]/60" : ""
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <TheSvgIcon
                  brand={skill.name}
                  size={16}
                  fallback={
                    <Sparkle
                      size={14}
                      strokeWidth={1.7}
                      className="shrink-0 text-neutral-400"
                      aria-hidden="true"
                    />
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <div title={skill.name} className="truncate font-medium text-neutral-100">{skill.name}</div>
                    <SkillSourceBadge source={classifiedById.get(skill.id)?.source ?? "installed"} />
                  </div>
                  {skill.description && (
                    <div title={skill.description} className="truncate text-[11px] text-neutral-400">{skill.description}</div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <SkillDetailsButton
                  id={skill.id}
                  name={skill.name}
                  onClick={() =>
                    setPreview({ title: skill.name, source: "installed", description: skill.description, content: skill.content })
                  }
                />
                <button
                  type="button"
                  data-testid={`agent-skill-edit-${skill.id}`}
                  aria-label={namedAction(t("agent.skills.edit"), skill.name)}
                  className={LINK_BUTTON_CLASS}
                  onClick={() => startEdit(skill)}
                >
                  {t("agent.skills.edit")}
                </button>
                <button
                  type="button"
                  data-testid={`agent-skill-export-${skill.id}`}
                  aria-label={namedAction(t("agent.skills.export"), skill.name)}
                  className={LINK_BUTTON_CLASS}
                  onClick={() => handleExport(skill)}
                >
                  {t("agent.skills.export")}
                </button>
                <Switch
                  checked={skill.enabled}
                  onChange={(checked) => handleToggle(skill.id, checked)}
                  label={skill.name}
                />
                <SkillRemoveButton
                  id={skill.id}
                  label={skill.name}
                  onRemove={() => handleRemove(skill.id)}
                  onAnnounce={announce}
                />
              </div>
            </div>
          ))}
        </div>
          )}
          {hiddenCustomSkills > 0 && (
            <button
              type="button"
              data-testid="agent-skills-show-more"
              className={LINK_BUTTON_CLASS}
              onClick={() => setCustomLimit((limit) => limit + 100)}
            >
              {t("agent.skills.showMore")} ({hiddenCustomSkills}) · {renderedCustomSkills.length} / {visibleCustomSkills.length}
            </button>
          )}
        </>
      )

    ),
    external: (
      visiblePacks.length > 0 && (
        <>
          <SkillGroupHeader id="external" title={t("agent.skills.group.external")} count={groupCounts.external} expanded={groupExpanded("external")} onToggle={() => toggleGroup("external")} onMove={(direction) => moveGroupBy("external", direction)} canMoveUp={groupOrder.indexOf("external") > 0} canMoveDown={groupOrder.indexOf("external") < groupOrder.length - 1} />
          {groupExpanded("external") && (
      <div id="agent-skills-group-body-external" className="flex flex-col gap-2.5">
      {visiblePacks.map((pack) => {
        const packState = externalPacks[pack.id] || { status: "installable" };
        const installedSkill = skills.find(
          (item) => item.id === pack.id || String(item.name).toLowerCase() === pack.name.toLowerCase(),
        );
        const packEntry = classifiedById.get(pack.id);
        const source = packEntry?.source ?? (installedSkill ? "installed" : "installable");
        const updateInfo = packUpdateInfo(pack, externalPacks);
        return (
          <div
            key={pack.id}
            data-testid={`agent-skill-external-${pack.id}`}
            className="flex flex-col gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-200"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <TheSvgIcon
                  brand={pack.icon || pack.name}
                  size={16}
                  fallback={<Sparkle size={14} strokeWidth={1.7} className="shrink-0 text-neutral-400" aria-hidden="true" />}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span title={pack.name} className="truncate font-medium text-neutral-100"><HighlightedText text={pack.name} query={query} /></span>
                    <SkillSourceBadge source={source} />
                  </div>
                  <div title={t(pack.descriptionKey)} className="truncate text-[11px] text-neutral-400"><HighlightedText text={t(pack.descriptionKey)} query={query} /></div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {installedSkill ? (
                  <>
                    <Switch
                      checked={packEntry?.enabled ?? false}
                      onChange={(checked) => handleToggle(installedSkill.id, checked)}
                      label={pack.name}
                    />
                    <SkillRemoveButton
                      id={pack.id}
                      label={pack.name}
                      onRemove={() => handleRemove(installedSkill.id)}
                      onAnnounce={announce}
                    />
                  </>
                ) : packState.status === "pending" ? (
                  <>
                    <span role="status" data-testid={`agent-skill-external-status-${pack.id}`} className="animate-pulse text-[11px] text-amber-300">
                      {t("agent.skills.installPending")}
                    </span>
                    <button type="button" className={LINK_BUTTON_CLASS} onClick={() => handleCancelPack(pack)}>
                      {t("agent.skills.cancelInstall")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid={`agent-skill-install-${pack.id}`}
                    className={SECONDARY_BTN_CLASS}
                    onClick={() => handleInstallPack(pack)}
                  >
                    {t("agent.skills.install")}
                  </button>
                )}
              </div>
            </div>
            {installedSkill && updateInfo.state !== "unknown" && (
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-neutral-500">
                <span data-testid={`agent-skill-external-version-${pack.id}`}>
                  {updateInfo.state === "outdated"
                    ? `v${updateInfo.installed} → v${updateInfo.latest}`
                    : t("agent.skills.packCurrent")}
                </span>
                {updateInfo.state === "outdated" && (
                  <button
                    type="button"
                    data-testid={`agent-skill-external-refresh-${pack.id}`}
                    className={LINK_BUTTON_CLASS}
                    onClick={() => handleRefreshPack(pack)}
                  >
                    {t("agent.skills.refreshPack")}
                  </button>
                )}
                {packNotice?.id === pack.id && (
                  <span role="status" data-testid={`agent-skill-external-notice-${pack.id}`} className="text-neutral-400">
                    {t(packNotice.key)}
                  </span>
                )}
              </div>
            )}
            {packState.status === "pending" && !installedSkill && (
              <div className="flex flex-col gap-1.5 rounded-lg bg-black/30 px-2.5 py-2">
                <div className="text-[11px] text-neutral-400">{t("agent.skills.installCommand")}</div>
                <div className="flex items-center gap-2">
                  <code
                    ref={(element) => {
                      if (element) commandRefs.current.set(pack.id, element);
                      else commandRefs.current.delete(pack.id);
                    }}
                    tabIndex={0}
                    data-testid={`agent-skill-command-${pack.id}`}
                    className="min-w-0 flex-1 select-text whitespace-pre-wrap break-all text-[11px] text-neutral-200 outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                  >
                    {pack.installCommand}
                  </code>
                  <button
                    type="button"
                    data-testid={`agent-skill-copy-${pack.id}`}
                    className={LINK_BUTTON_CLASS}
                    disabled={copyingPack === pack.id}
                    onClick={() => handleCopyCommand(pack)}
                  >
                    {copyingPack === pack.id
                      ? t("agent.skills.copying")
                      : copiedPack === pack.id
                        ? t("agent.skills.copied")
                        : t("agent.skills.copyCommand")}
                  </button>
                </div>
                {copyErrorPack === pack.id && (
                  <div role="status" aria-live="polite" data-testid={`agent-skill-copy-error-${pack.id}`} className="text-[10px] leading-snug text-rose-400">
                    {t("agent.skills.copyFailed")}
                  </div>
                )}
                <div className="text-[10px] leading-snug text-neutral-500">{t("agent.skills.externalNoAuto")}</div>
                <a href={pack.sourceUrl} target="_blank" rel="noreferrer" className={`${LINK_BUTTON_CLASS} -my-3 inline-flex h-11 items-center`}>
                  {pack.sourceUrl}
                </a>
              </div>
            )}
          </div>
        );
      })}
      </div>
          )}
        </>
      )
    ),
  };

  return (
    <SettingsSection title={t("agent.skills.title")} hint={t("agent.skills.hint")} flush>
      <div className="relative">
        <input
          ref={searchRef}
          data-testid="agent-skills-search"
          aria-describedby={resultCountId}
          aria-label={t("agent.skills.searchPlaceholder")}
          className={SETTINGS_INPUT_CLASS}
          value={query}
          onChange={(event) => {
            if (shouldApplySearchChange(composingRef.current)) setQuery(event.target.value);
          }}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(event) => {
            composingRef.current = false;
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // While composing, Escape belongs to the IME candidate window.
            if (!shouldClearSearchOnEscape(composingRef.current)) return;
            event.preventDefault();
            setQuery("");
          }}
          placeholder={t("agent.skills.searchPlaceholder")}
        />
        {query && (
          <button
            type="button"
            data-testid="agent-skills-search-clear"
            aria-label={t("agent.skills.clearSearch")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-1 text-xs text-neutral-400 outline-none hover:text-neutral-100 focus-visible:ring-1 focus-visible:ring-white/30"
            onClick={() => setQuery("")}
          >
            ×
          </button>
        )}
      </div>
      {!query.trim() && searchHistory.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="agent-skills-recent">
          <span className="text-[11px] text-neutral-500">{t("agent.skills.recentSearches")}</span>
          {searchHistory.map((entry, index) => (
            <button
              key={entry}
              type="button"
              data-testid={`agent-skill-recent-${index}`}
              className={LINK_BUTTON_CLASS}
              onClick={() => setQuery(entry)}
            >
              {entry}
            </button>
          ))}
          <button
            type="button"
            data-testid="agent-skills-clear-history"
            aria-label={t("agent.skills.clearHistory")}
            className={LINK_BUTTON_CLASS}
            onClick={clearSearchHistory}
          >
            ×
          </button>
        </div>
      )}
      <div className="flex flex-col gap-2.5" data-testid="agent-skills-unified" tabIndex={-1}>
        <span id={resultCountId} className="sr-only" data-testid="agent-skills-result-count">
          {resultCountLabel(visiblePresets.length + visibleCustomSkills.length + visiblePacks.length, t)}
        </span>
        <span className="sr-only" role="status" aria-live="polite" data-testid="agent-skills-announcer">{announcementText(announcement, t)}</span>
        <div className="flex justify-end gap-2">
          {!isDefaultGroupOrder(groupOrder) && (
            <button
              type="button"
              data-testid="agent-skills-groups-reset-order"
              className={LINK_BUTTON_CLASS}
              onClick={resetGroupOrder}
            >
              {t("agent.skills.resetGroupOrder")}
            </button>
          )}
          <button
            type="button"
            data-testid="agent-skills-groups-toggle-all"
            className={LINK_BUTTON_CLASS}
            onClick={toggleAllGroups}
          >
            {t(allGroupsCollapsed ? "agent.skills.expandAll" : "agent.skills.collapseAll")}
          </button>
        </div>
      {groupOrder.map((id) => (
        <Fragment key={id}>{groupBlocks[id]}</Fragment>
      ))}
      {skillsListEmpty && (
        <div
          data-testid="agent-skills-empty"
          className="rounded-xl bg-white/[0.03] px-3 py-2 text-xs text-neutral-400"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !query) return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
            searchRef.current?.focus();
          }}
        >
          <p>{t("agent.skills.searchEmpty")}</p>
          {query.trim() && (
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" data-testid="agent-skills-clear-filters" className={LINK_BUTTON_CLASS} onClick={() => setQuery("")}>
                {t("agent.skills.clearFilters")}
              </button>
              <button
                type="button"
                data-testid="agent-skills-show-all"
                className={LINK_BUTTON_CLASS}
                onClick={() => {
                  setQuery("");
                  setCollapsedGroups([]);
                  persist("agent.skillGroupCollapsed", []);
                  searchRef.current?.focus();
                }}
              >
                {t("agent.skills.showAllSources")}
              </button>
            </div>
          )}
        </div>
      )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="agent-skills-form-toggle"
          aria-expanded={formOpen}
          aria-controls={formId}
          className={SECONDARY_BTN_CLASS}
          onClick={toggleForm}
        >
          {t(formOpen ? "agent.mcp.hideForm" : "agent.skills.add")}
        </button>
        {exportedName && (
          <span role="status" data-testid="agent-skills-export-notice" className="text-[11px] text-neutral-400">
            {t("agent.skills.exported")} {exportedName}
          </span>
        )}
        <button
          type="button"
          data-testid="agent-skills-import-btn"
          className={SECONDARY_BTN_CLASS}
          onClick={() => fileInputRef.current?.click()}
        >
          {t("agent.skills.importMd")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt"
          className="hidden"
          onChange={handleImportFile}
        />
      </div>

      {pendingImport && (
        <div
          data-testid="agent-skills-import-duplicate"
          className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-neutral-300"
        >
          <span className="min-w-0 flex-1">
            {t("agent.skills.importDuplicate")} {pendingImport.parsed.name}
          </span>
          <button type="button" data-testid="agent-skills-import-overwrite" className={LINK_BUTTON_CLASS} onClick={confirmImportOverwrite}>
            {t("agent.skills.overwrite")}
          </button>
          <button type="button" data-testid="agent-skills-import-skip" className={LINK_BUTTON_CLASS} onClick={skipImport}>
            {t("agent.skills.skip")}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" data-testid="agent-skills-error" className="text-xs text-rose-400">
          {t(error)}
          {Object.keys(failedWrites).length > 0 && (
            <button
              type="button"
              data-testid="agent-skills-retry"
              className="ml-2 underline underline-offset-2"
              onClick={retryPersist}
            >
              {t("agent.skills.retry")}
            </button>
          )}
        </p>
      )}
      {versionNotice && (
        <p role="status" data-testid="agent-skills-version-notice" className="text-[11px] text-neutral-400">
          {t(versionNotice)}
        </p>
      )}
      {upgradedNotice && (
        <p role="status" data-testid="agent-skills-upgraded" className="text-[11px] text-neutral-400">
          {t("agent.skills.upgraded")}
        </p>
      )}
      {undoRemoval && (
        <p role="status" data-testid="agent-skills-undo-notice" className="text-xs text-neutral-400">
          {t("agent.skills.removed")}
          <button
            type="button"
            data-testid="agent-skills-undo-remove"
            className="ml-2 underline underline-offset-2"
            onClick={handleUndoRemove}
          >
            {t("agent.skills.undoRemove")}
          </button>
        </p>
      )}
      {notice && (
        <p data-testid="agent-skills-notice" className="text-xs text-neutral-400">
          {t("agent.skills.updatedExisting")} {notice}
        </p>
      )}

      {formOpen && (
        <form id={formId} onSubmit={handleAdd} className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3.5">
          <SettingsField label={t("agent.skills.name")}>
            <input
              ref={nameInputRef}
              data-testid="agent-skill-name-input"
              className={SETTINGS_INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onCompositionStart={() => {
                formComposingRef.current = true;
              }}
              onCompositionEnd={(event) => {
                formComposingRef.current = false;
                setName(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !shouldSubmitOnEnter(formComposingRef.current)) {
                  event.preventDefault();
                }
              }}
              required
            />
          </SettingsField>
          <SettingsField label={t("agent.skills.description")}>
            <input
              className={SETTINGS_INPUT_CLASS}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onCompositionStart={() => {
                formComposingRef.current = true;
              }}
              onCompositionEnd={(event) => {
                formComposingRef.current = false;
                setDescription(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !shouldSubmitOnEnter(formComposingRef.current)) {
                  event.preventDefault();
                }
              }}
            />
          </SettingsField>
          <SettingsField label={t("agent.skills.content")}>
            <textarea
              rows={5}
              className={`${SETTINGS_INPUT_CLASS} resize-y font-mono`}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
            />
          </SettingsField>
          <button
            type="submit"
            className="min-h-9 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-neutral-200 outline-none hover:bg-white/10 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("agent.skills.save")}
          </button>
        </form>
      )}
      {preview && <SkillPreview entry={preview} onClose={() => setPreview(null)} />}
    </SettingsSection>
  );
}
