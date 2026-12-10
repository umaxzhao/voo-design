import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { useDesignStore } from "../../store/design_store.js";
import { useModalFocus } from "./use_modal_focus.js";
import {
  clearCrashDraft,
  listCrashDrafts,
} from "../../shared/crash_recovery.js";

export async function resolveCrashRecovery(draft, restore, store = useDesignStore.getState(), onClose = () => {}) {
  if (!draft?.id) return;
  // A draft that cannot be restored must not be cleared (that would lose it).
  if (restore && !draft.document) return;
  if (restore) store.restoreCrashDraft(draft);
  await clearCrashDraft(draft.id);
  onClose();
}

/** Stable, locale-independent timestamp for the recovery list. */
export function formatDraftSavedAt(savedAt) {
  const time = Number(savedAt);
  if (!Number.isFinite(time) || time <= 0) return "";
  return `${new Date(time).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/** Accessible name of one draft entry: project/page name plus saved time. */
export function draftEntryName(draft) {
  const name = draft?.label || draft?.id || "";
  const savedAt = formatDraftSavedAt(draft?.savedAt);
  return savedAt ? `${name}, ${savedAt}` : name;
}

/** Asks before discarding one draft; only an accepted confirmation discards. */
export function confirmDraftDiscard(
  draft,
  confirm = (message) => window.confirm(message),
  translate = (key, values) => `${key} ${values?.name ?? ""}`,
) {
  const name = draft?.label || draft?.id || "";
  return Boolean(
    confirm(translate("app.crashRecovery.discardConfirm", { name })),
  );
}

export function CrashRecoveryDialog({
  draft = null,
  drafts = null,
  onRestore,
  onDiscard,
  onClose,
  busy = false,
}) {
  const { t } = useI18n();
  const panel = useRef(null);
  const items = [...(drafts ?? (draft ? [draft] : []))].sort(
    (left, right) => Number(right.savedAt || 0) - Number(left.savedAt || 0),
  );
  useModalFocus({
    open: items.length > 0,
    dialogRef: panel,
    onClose,
    // Primary action of the first (newest) entry.
    initialFocus: '[data-action="restore"]',
  });
  if (!items.length) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
      <section ref={panel} role="dialog" aria-modal="true" aria-labelledby="crash-recovery-title" aria-describedby="crash-recovery-body"
        className="w-full max-w-md rounded-3xl bg-neutral-900/95 p-7 text-neutral-200 shadow-panel backdrop-blur-md">
        <h2 id="crash-recovery-title" className="text-[15px] font-medium text-white">{t("app.crashRecovery.title")}</h2>
        <p id="crash-recovery-body" className="mt-2 text-xs leading-relaxed text-neutral-400">{t("app.crashRecovery.body")}</p>
        <ul className="mt-4 space-y-2">
          {items.map((item) => {
            const entryName = draftEntryName(item);
            return (
              <li
                key={item.id}
                data-draft-id={item.id}
                role="group"
                aria-label={entryName}
                className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-neutral-100">{item.label || item.id}</p>
                  <p className="mt-0.5 text-[11px] text-neutral-500">{formatDraftSavedAt(item.savedAt)}</p>
                </div>
                <button type="button" data-action="discard" aria-label={`${t("app.crashRecovery.discard")}: ${entryName}`} disabled={busy} onClick={() => onDiscard?.(item)} className="rounded-lg px-3 py-1.5 text-xs hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#E5B2FF] disabled:opacity-50">{t("app.crashRecovery.discard")}</button>
                <button type="button" data-action="restore" aria-label={`${t("app.crashRecovery.restore")}: ${entryName}`} disabled={busy} onClick={() => onRestore?.(item)} className="rounded-lg bg-[#E5B2FF] px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50">{t("app.crashRecovery.restore")}</button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export default function CrashRecoveryPrompt() {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let active = true;
    listCrashDrafts().then((entries) => {
      if (active) setDrafts(entries);
    });
    return () => { active = false; };
  }, []);

  const resolve = async (draft, restore) => {
    setBusy(true);
    try {
      await resolveCrashRecovery(draft, restore, useDesignStore.getState(), () => {
        setDrafts((current) => current.filter((item) => item.id !== draft.id));
      });
    } finally {
      setBusy(false);
    }
  };

  const discard = (draft) => {
    if (!confirmDraftDiscard(draft, window.confirm, t)) return;
    void resolve(draft, false);
  };

  if (!drafts.length || hidden) return null;
  return (
    <CrashRecoveryDialog
      drafts={drafts}
      busy={busy}
      onClose={() => setHidden(true)}
      onRestore={(draft) => void resolve(draft, true)}
      onDiscard={discard}
    />
  );
}
