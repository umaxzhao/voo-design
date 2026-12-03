import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { setSetting } from "../../shared/settings.js";
import { AI_REPAIR_MODELS, deleteAiRepairModel, downloadAiRepairModel } from "../editor/local_ai_repair.js";
import { deleteModel, downloadModel } from "../editor/local_matting.js";
import {
  BUNDLED_MATTING_MODEL,
  MATTING_MODEL_KEY,
  MATTING_MODELS,
  currentMattingModel,
  formatModelSize,
} from "../editor/matting_models.js";
import {
  RUSTORIZER_MODEL,
  deleteRustorizerModel,
  downloadRustorizerModel,
} from "../editor/local_vectorize.js";
import { modelAssetAvailability } from "../editor/model_asset_loader.js";
import {
  AI_REPAIR_MODEL_CACHE,
  MATTING_MODEL_CACHE,
  VECTORIZE_MODEL_CACHE,
} from "../editor/model_cache_names.js";
import SettingsSection from "./settings_section.jsx";
import FlatSelect from "./flat_select.jsx";
import { Button } from "./ui/button.jsx";

function mattingEntry(model) {
  return {
    model,
    cacheName: MATTING_MODEL_CACHE,
    titleKey: model.labelKey,
    download: (options) => downloadModel(model, options),
    remove: () => deleteModel(model),
  };
}

const VECTORIZE_WEIGHT = {
  model: RUSTORIZER_MODEL,
  cacheName: VECTORIZE_MODEL_CACHE,
  titleKey: RUSTORIZER_MODEL.labelKey,
  download: (options) => downloadRustorizerModel(options),
  remove: () => deleteRustorizerModel(),
};

const CUTOUT_WEIGHTS = [BUNDLED_MATTING_MODEL, ...MATTING_MODELS].map(mattingEntry);

const REPAIR_WEIGHTS = AI_REPAIR_MODELS.map((model) => ({
  model,
  cacheName: AI_REPAIR_MODEL_CACHE,
  titleKey: model.labelKey,
  download: (options) => downloadAiRepairModel({ model, ...options }),
  remove: () => deleteAiRepairModel(model),
}));

const ACTIONS = {
  cached: { kind: "remove", label: "settings.weights.remove" },
  missing: { kind: "download", label: "settings.weights.download" },
  unknown: { kind: "check", label: "settings.weights.check" },
};

function WeightRow({ entry }) {
  const { model, cacheName, titleKey } = entry;
  const { t } = useI18n();
  const [availability, setAvailability] = useState("checking");
  const [action, setAction] = useState(null);
  const [percent, setPercent] = useState(null);
  const [notice, setNotice] = useState("");
  const operation = useRef(null);
  const mounted = useRef(false);

  function check() {
    return modelAssetAvailability({
      filename: model.filename ?? model.url.split("/").pop(),
      fallbackUrl: model.url,
      cacheName,
    });
  }

  useEffect(() => {
    mounted.current = true;
    let current = true;
    check()
      .then((result) => { if (current) setAvailability(result); })
      .catch(() => { if (current) setAvailability("unknown"); });
    return () => { current = false; mounted.current = false; operation.current?.abort(); };
  }, [model, cacheName]);

  async function manage(kind) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setNotice("");
    setPercent(null);
    setAction(kind);
    try {
      if (kind === "download") {
        await entry.download({
          signal: controller.signal,
          onProgress: (progress) => { if (mounted.current) setPercent(progress.percent ?? null); },
        });
      } else if (kind === "remove") {
        await entry.remove();
      }
      const result = await check();
      if (mounted.current) {
        setAvailability(result);
        if (kind === "download" && result === "missing") setNotice("settings.weights.cacheFailed");
        if (kind === "remove" && result === "cached") setNotice("settings.weights.removeFailed");
      }
    } catch {
      if (mounted.current && !controller.signal.aborted) setNotice("settings.weights.failed");
    } finally {
      operation.current = null;
      if (mounted.current) setAction(null);
    }
  }

  const button = ACTIONS[availability];
  const status = action === "download" ? "downloading" : availability;
  return (
    <div data-testid={`local-weight-${model.id}`} className="flex flex-wrap items-center justify-between gap-2 py-1">
      <div className="min-w-0">
        <div className="text-xs text-neutral-200">{t(titleKey)}</div>
        <div className="text-[11px] text-neutral-400" role="status">
          {formatModelSize(model.bytes)} · {t(`settings.weights.${status}`)}
          {action === "download" && percent != null ? ` ${percent}%` : ""}
        </div>
        {notice && <div role="alert" className="text-xs text-neutral-300">{t(notice)}</div>}
      </div>
      {action === "download" && <Button onClick={() => operation.current?.abort()}>{t("common.cancel")}</Button>}
      {action !== "download" && button && (
        <Button disabled={Boolean(action)} onClick={() => void manage(button.kind)}>{t(button.label)}</Button>
      )}
    </div>
  );
}

WeightRow.propTypes = { entry: PropTypes.object.isRequired };

export default function EditorLocalWeights() {
  const { t } = useI18n();
  const [activeCutoutId, setActiveCutoutId] = useState(null);
  const [readFailed, setReadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    currentMattingModel()
      .then(model => { if (active) setActiveCutoutId(model.id); })
      .catch(() => { if (active) setReadFailed(true); });
    return () => { active = false; };
  }, []);

  async function selectCutoutModel(modelId) {
    setSaving(true);
    setReadFailed(false);
    try {
      await setSetting(MATTING_MODEL_KEY, modelId);
      setActiveCutoutId(modelId);
    } catch {
      setReadFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection title={t("settings.weights.title")} hint={t("settings.weights.hint")} testId="editor-local-weights">
      {activeCutoutId && (
        <FlatSelect
          label={t("settings.weights.cutoutModel")}
          value={activeCutoutId}
          onChange={id => void selectCutoutModel(id)}
          options={CUTOUT_WEIGHTS.map(({ model }) => ({ value: model.id, label: model.label }))}
          triggerProps={{ "data-testid": "local-cutout-model" }}
          disabled={saving}
        />
      )}
      {readFailed && <p role="status" className="text-xs text-neutral-400">{t("settings.weights.failed")}</p>}
      {CUTOUT_WEIGHTS.map(entry => <WeightRow key={entry.model.id} entry={entry} />)}
      <WeightRow entry={VECTORIZE_WEIGHT} />
      {REPAIR_WEIGHTS.map((entry) => <WeightRow key={entry.model.id} entry={entry} />)}
      <p className="text-xs text-neutral-400">{t("settings.weights.fill")}</p>
    </SettingsSection>
  );
}
