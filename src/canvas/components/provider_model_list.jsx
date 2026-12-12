import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import {
  IconAdd,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconEdit,
  IconRefresh,
  IconTrash,
} from "../icons.jsx";
import { listProviderModels } from "../provider_client.js";
import {
  addProviderModel,
  mediaTypesFor,
  mergeFetchedModels,
  providerModelList,
  PROVIDER_MODELS_KEY,
  removeProviderModel,
  updateProviderModel,
} from "../../shared/provider_models.js";
import { API_MEDIA_TYPE } from "../../shared/providers.js";
import {
  getSettingAsync,
  onSettingChange,
  setSetting,
} from "../../shared/settings.js";
import { useI18n } from "../use_i18n.js";
import { nextTabIndex } from "./tab_roving.js";
import ImeInput from "./ime_input.jsx";
import EditorTooltip from "./editor_tooltip.jsx";

const MEDIA_LABEL_KEY = {
  [API_MEDIA_TYPE.IMAGE]: "settings.models.image",
  [API_MEDIA_TYPE.TEXT]: "settings.models.text",
};

const inputClass =
  "h-8 w-full rounded-xl bg-neutral-800 px-2.5 text-[11px] text-neutral-100 outline-none transition-colors placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

/** The media type an arrow/Home/End key selects, or null for any other key. */
export function mediaTypeTabTarget(key, active, values) {
  const index = values.indexOf(active);
  const next = nextTabIndex(key, index < 0 ? 0 : index, values.length);
  return next === null ? null : values[next];
}

/**
 * Media-type tabs for the model list: APG tabs pattern with one roving tab
 * stop, arrows selecting and focusing the neighbour, Home/End at the ends.
 */
export function ProviderMediaTabs({ values, active, onSelect, t }) {
  const handleKeyDown = (event) => {
    const target = mediaTypeTabTarget(event.key, active, values);
    if (target === null) return;
    event.preventDefault();
    onSelect(target);
    event.currentTarget.querySelectorAll('[role="tab"]')[values.indexOf(target)]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={t("settings.providers.availableModels")}
      onKeyDown={handleKeyDown}
      className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5"
    >
      {values.map((mt) => {
        const selected = mt === active;
        return (
          <button
            key={mt}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(mt)}
            className={`rounded-md px-2 py-0.5 text-[10px] outline-none transition-colors ${
              selected
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:text-neutral-200"
            }`}
          >
            {t(MEDIA_LABEL_KEY[mt] ?? "settings.models.text")}
          </button>
        );
      })}
    </div>
  );
}

ProviderMediaTabs.propTypes = {
  values: PropTypes.arrayOf(PropTypes.string).isRequired,
  active: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired,
};

export default function ProviderModelList({ providerId, configured = false }) {
  const { t } = useI18n();
  const [stored, setStored] = useState(null);
  const [expanded, setExpanded] = useState(configured);
  const [adding, setAdding] = useState(false);
  const [draftId, setDraftId] = useState("");
  const [draftLabel, setDraftLabel] = useState("");
  const [editingModelId, setEditingModelId] = useState(null);
  const [editId, setEditId] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const allowedMediaTypes = mediaTypesFor(providerId).filter(
    (mt) => mt === API_MEDIA_TYPE.TEXT || mt === API_MEDIA_TYPE.IMAGE,
  );
  const [activeMediaType, setActiveMediaType] = useState(
    () => allowedMediaTypes[0] ?? API_MEDIA_TYPE.TEXT,
  );

  useEffect(() => {
    setExpanded(configured);
  }, [configured]);

  useEffect(() => {
    if (
      allowedMediaTypes.length > 0 &&
      !allowedMediaTypes.includes(activeMediaType)
    ) {
      setActiveMediaType(allowedMediaTypes[0]);
    }
  }, [activeMediaType, allowedMediaTypes]);

  useEffect(() => {
    let active = true;
    getSettingAsync(PROVIDER_MODELS_KEY).then((value) => {
      if (active) setStored(value ?? {});
    });
    const stop = onSettingChange(PROVIDER_MODELS_KEY, (value) =>
      setStored(value ?? {}),
    );
    return () => {
      active = false;
      stop();
    };
  }, []);

  if (stored === null || allowedMediaTypes.length === 0) return null;

  const persist = async (next) => {
    setStored(next);
    await setSetting(PROVIDER_MODELS_KEY, next);
    window.dispatchEvent(new Event("ciw-provider-config-changed"));
  };

  const totalCount = allowedMediaTypes.reduce(
    (sum, mt) => sum + providerModelList(stored, providerId, mt).length,
    0,
  );
  const models = providerModelList(stored, providerId, activeMediaType);

  const fetchAll = async () => {
    setBusy(true);
    setNote(null);
    try {
      const result = await listProviderModels({
        providerId,
        mediaType: activeMediaType,
      });
      const next = mergeFetchedModels(
        stored,
        providerId,
        activeMediaType,
        result?.models,
      );
      const added =
        providerModelList(next, providerId, activeMediaType).length -
        models.length;
      await persist(next);
      setNote(
        added > 0
          ? t("settings.models.fetchedCount", { count: String(added) })
          : t("settings.models.fetchedNone"),
      );
    } catch {
      setNote(t("settings.models.fetchFailed"));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const trimmedId = draftId.trim();
    if (!trimmedId) return;
    const trimmedLabel = draftLabel.trim() || trimmedId;
    const { stored: next, added } = addProviderModel(
      stored,
      providerId,
      activeMediaType,
      { id: trimmedId, label: trimmedLabel },
    );
    if (!added) {
      setNote(t("settings.models.addDuplicate"));
      return;
    }
    setDraftId("");
    setDraftLabel("");
    setAdding(false);
    setNote(null);
    await persist(next);
  };

  const startEdit = (model) => {
    setEditingModelId(model.id);
    setEditId(model.id);
    setEditLabel(model.label || model.id);
  };

  const cancelEdit = () => {
    setEditingModelId(null);
    setEditId("");
    setEditLabel("");
  };

  const saveEdit = async (oldId) => {
    const trimmedId = editId.trim();
    if (!trimmedId) return;
    const trimmedLabel = editLabel.trim() || trimmedId;
    const next = updateProviderModel(
      stored,
      providerId,
      activeMediaType,
      oldId,
      { id: trimmedId, label: trimmedLabel },
    );
    cancelEdit();
    await persist(next);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:text-neutral-100"
        >
          <IconChevronDown
            size={13}
            className={`text-neutral-400 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
          <span>{t("settings.providers.availableModels")}</span>
          <span className="text-[11px] font-normal text-neutral-400">
            ({totalCount})
          </span>
        </button>

        {expanded ? (
          <div className="flex items-center gap-1.5">
            {allowedMediaTypes.length > 1 ? (
              <ProviderMediaTabs
                values={allowedMediaTypes}
                active={activeMediaType}
                onSelect={(mt) => {
                  setActiveMediaType(mt);
                  setNote(null);
                  setEditingModelId(null);
                }}
                t={t}
              />
            ) : null}

            <EditorTooltip title={configured ? t("settings.models.fetchAll") : t("platform.apiNotConfigured")} className="shrink-0">
            <button
              type="button"
              onClick={fetchAll}
              disabled={busy || !configured}
              title={configured ? t("settings.models.fetchAll") : t("platform.apiNotConfigured")}
              className="flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconRefresh
                size={11}
                aria-hidden="true" className={busy ? "animate-spin" : undefined}
              />
              <span>{t("settings.providers.syncModels")}</span>
            </button>
            </EditorTooltip>

            <button
              type="button"
              aria-expanded={adding}
              onClick={() => setAdding((prev) => !prev)}
              className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] transition-colors ${
                adding
                  ? "bg-white/[0.14] text-neutral-100"
                  : "bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12] hover:text-neutral-100"
              }`}
            >
              <IconAdd size={11} />
              <span>{t("settings.providers.addModel")}</span>
            </button>
          </div>
        ) : null}
      </div>

      {expanded ? (
        <div className="flex flex-col gap-2">
          {adding ? (
            <div className="flex items-center gap-1.5 rounded-xl bg-white/[0.04] p-2">
              <ImeInput
                value={draftId}
                onValueChange={setDraftId}
                placeholder={t("settings.models.idField")}
                ariaLabel={t("settings.models.idField")}
                className={inputClass}
              />
              <ImeInput
                value={draftLabel}
                onValueChange={setDraftLabel}
                placeholder={t("settings.models.labelField")}
                ariaLabel={t("settings.models.labelField")}
                className={inputClass}
              />
              <EditorTooltip title={t("settings.models.add")} className="shrink-0">
                <button
                  type="button"
                  onClick={add}
                  disabled={!draftId.trim()}
                  aria-label={t("settings.models.add")}
                  title={t("settings.models.add")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white font-medium text-black transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <IconCheck size={13} />
                </button>
              </EditorTooltip>
            </div>
          ) : null}

          <div className="flex flex-col gap-1">
            {models.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-neutral-400">
                {t("settings.models.fetchedNone")}
              </div>
            ) : (
              models.map((model) => {
                const isEditing = editingModelId === model.id;
                if (isEditing) {
                  return (
                    <div
                      key={model.id}
                      className="flex flex-col gap-1.5 rounded-xl bg-white/[0.06] p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-[10px] text-neutral-400">
                          {t("settings.models.labelField")}
                        </span>
                        <ImeInput
                          value={editLabel}
                          onValueChange={setEditLabel}
                          placeholder={model.id}
                          className={inputClass}
                          ariaLabel={t("settings.models.labelField")}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-[10px] text-neutral-400">
                          {t("settings.models.idField")}
                        </span>
                        <ImeInput
                          value={editId}
                          onValueChange={setEditId}
                          placeholder="model-id"
                          className={inputClass}
                          ariaLabel={t("settings.models.idField")}
                        />
                      </div>
                      <div className="flex justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="flex h-6 items-center gap-1 rounded-lg bg-white/10 px-2 text-[10px] text-neutral-300 transition-colors hover:bg-white/15 hover:text-neutral-100"
                        >
                          <IconClose size={11} />
                          <span>{t("common.cancel")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEdit(model.id)}
                          disabled={!editId.trim()}
                          className="flex h-6 items-center gap-1 rounded-lg bg-white px-2 text-[10px] font-medium text-black transition-colors hover:bg-neutral-200 disabled:opacity-40"
                        >
                          <IconCheck size={11} />
                          <span>{t("common.save")}</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={model.id}
                    className="group flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-2.5 py-1.5 transition-colors hover:bg-white/[0.06]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className="truncate text-[11px] text-neutral-200"
                        title={model.id}
                      >
                        {model.label || model.id}
                      </span>
                      {model.label && model.label !== model.id ? (
                        <span className="hidden truncate text-[10px] text-neutral-400 sm:inline">
                          {model.id}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <EditorTooltip title={t("settings.models.edit")}>
                        <button
                          type="button"
                          aria-label={t("settings.models.edit")}
                          title={t("settings.models.edit")}
                          onClick={() => startEdit(model)}
                          className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100"
                        >
                          <IconEdit size={11} />
                        </button>
                      </EditorTooltip>
                      <EditorTooltip title={t("settings.models.remove")}>
                        <button
                          type="button"
                          aria-label={t("settings.models.remove")}
                          title={t("settings.models.remove")}
                          onClick={() =>
                            persist(
                              removeProviderModel(
                                stored,
                                providerId,
                                activeMediaType,
                                model.id,
                              ),
                            )
                          }
                          className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <IconTrash size={11} />
                        </button>
                      </EditorTooltip>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {note ? (
            <span className="px-1 text-[10px] text-neutral-400">{note}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

ProviderModelList.propTypes = {
  providerId: PropTypes.string.isRequired,
  configured: PropTypes.bool,
};
