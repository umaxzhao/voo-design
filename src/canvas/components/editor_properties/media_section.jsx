import PanelNumberInput from "../panel_number_input.jsx";
import ScrubField from "../scrub_field.jsx";
import EditorTooltip from "../editor_tooltip.jsx";
import { MIN_VIDEO_SPEED, MAX_VIDEO_SPEED } from "../../editor/scene-video.js";
import { exportModel3dNodeGlb } from "../../editor/model3d_export.js";
import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import {
  Box,
  Compass,
  Download,
  Droplets,
  Eye,
  Maximize2,
  MoveVertical,
  Sparkle,
  Sun,
  ZoomIn,
} from "lucide-react";
import { CollapsibleSection, fieldClass } from "./property_section.jsx";
import CustomSelect from "../custom_select.jsx";
import MotionKeyframeButton from "./motion_keyframe_button.jsx";
import { putImage } from "../../store/db.js";
import MaterialGraphEditor from "./material_graph_editor.jsx";

const NUMBER_FIELDS = {
  video: [
    ["inPoint", "editor.media.trimIn", 0, 86400, 0.01],
    ["outPoint", "editor.media.trimOut", 0, 86400, 0.01],
    ["speed", "editor.media.speed", MIN_VIDEO_SPEED, MAX_VIDEO_SPEED, "any"],
    ["volume", "editor.media.volume", 0, 1, 0.01],
    ["fadeIn", "editor.media.fadeIn", 0, 600, 0.1],
    ["fadeOut", "editor.media.fadeOut", 0, 600, 0.1],
  ],
  audio: [
    ["inPoint", "editor.media.trimIn", 0, 86400, 0.01],
    ["outPoint", "editor.media.trimOut", 0, 86400, 0.01],
    ["volume", "editor.media.volume", 0, 1, 0.01],
    ["fadeIn", "editor.media.fadeIn", 0, 600, 0.1],
    ["fadeOut", "editor.media.fadeOut", 0, 600, 0.1],
  ],
  rotation: [
    ["x", "editor.media.rotationX", -360, 360, 1],
    ["y", "editor.media.rotationY", -360, 360, 1],
    ["z", "editor.media.rotationZ", -360, 360, 1],
  ],
  camera: [
    ["azimuth", "editor.media.azimuth", -360, 360, 1],
    ["elevation", "editor.media.elevation", -90, 90, 1],
    ["distance", "editor.media.distance", 0.1, 100, 0.1],
    ["fov", "editor.media.fov", 1, 179, 1],
  ],
  material: [
    ["metalness", "editor.media.metalness", 0, 1, 0.01],
    ["roughness", "editor.media.roughness", 0, 1, 0.01],
  ],
};

function NumberField({
  label,
  value,
  min,
  max,
  step,
  nullable,
  onChange,
  onCommit,
  trailing = null,
  t,
}) {
  const displayValue = value;
  const [draft, setDraft] = useState(
    displayValue == null ? "" : String(displayValue),
  );
  useEffect(
    () => setDraft(displayValue == null ? "" : String(displayValue)),
    [displayValue],
  );
  return (
    <div className="flex min-w-0 items-center gap-2 text-[11px] text-neutral-400">
      <span className="w-20 shrink-0">{t(label)}</span>
      <PanelNumberInput
        className={`${fieldClass} min-w-0 flex-1 pr-2`}
        aria-label={t(label)}
        min={min}
        max={max}
        step={step}
        value={draft}
        onScrub={next => {
          setDraft(String(next));
          onChange(next);
        }}
        onScrubCommit={next => {
          setDraft(String(next));
          onChange(next);
          onCommit?.();
        }}
        onScrubCancel={base => {
          setDraft(String(base));
          onChange(base);
        }}
        placeholder={nullable ? t("editor.media.auto") : undefined}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          if (nullable && raw === "") {
            onChange(null);
            return;
          }
          const next = Number(raw);
          if (
            raw !== "" &&
            Number.isFinite(next) &&
            next >= min &&
            next <= max
          ) {
            onChange(next);
          }
        }}
        onBlur={() => {
          setDraft(displayValue == null ? "" : String(displayValue));
          onCommit?.();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      {trailing}
    </div>
  );
}

NumberField.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.number,
  min: PropTypes.number.isRequired,
  max: PropTypes.number.isRequired,
  step: PropTypes.oneOfType([PropTypes.number, PropTypes.oneOf(["any"])]).isRequired,
  nullable: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  onCommit: PropTypes.func,
  trailing: PropTypes.node,
  t: PropTypes.func.isRequired,
};

function MediaFields({
  fields,
  values,
  onChange,
  onCommit,
  t,
  nullableField = null,
  motionKey = null,
  motionGroup = null,
}) {
  const motionProperty = (key) => {
    if (!motionKey || !motionGroup) return null;
    if (motionGroup === "rotation") return `modelRotation${key[0].toUpperCase()}${key.slice(1)}`;
    if (motionGroup === "camera") return `camera${key[0].toUpperCase()}${key.slice(1)}`;
    if (motionGroup === "material" && (key === "metalness" || key === "roughness")) return key;
    return null;
  };
  return fields.map(([key, label, min, max, step]) => (
    <NumberField
      key={key}
      label={label}
      value={values?.[key] ?? null}
      min={min}
      max={max}
      step={step}
      nullable={key === nullableField}
      onChange={(value) => onChange(key, value)}
      onCommit={onCommit}
      trailing={
        motionProperty(key) ? (
          <MotionKeyframeButton motionKey={motionKey} property={motionProperty(key)} />
        ) : null
      }
      t={t}
    />
  ));
}

MediaFields.propTypes = {
  fields: PropTypes.array.isRequired,
  values: PropTypes.object,
  onChange: PropTypes.func.isRequired,
  onCommit: PropTypes.func,
  t: PropTypes.func.isRequired,
  nullableField: PropTypes.string,
  motionKey: PropTypes.shape({ engine: PropTypes.object, node: PropTypes.object }),
  motionGroup: PropTypes.oneOf(["rotation", "camera", "material"]),
};

export default function MediaSection({
  object,
  engine,
  edit,
  editAndCommit,
  commitNow,
  motionKey = null,
  t,
  error,
}) {
  const [fieldError, setFieldError] = useState(null);
  const isVideo = object.kind === "video";
  const isAudio = object.kind === "audio";
  const isModel = object.kind === "model3d";
  if (!isVideo && !isAudio && !isModel)
    return null;

  const media = object.media ?? {};
  const model = object.model ?? {};
  const currentMediaObject = () => {
    const current = engine
      ? engine.getDocument()?.nodes?.find((node) => node.id === object.id)
      : object;
    if (!current) throw new Error("Selected video clip is unavailable");
    return current;
  };
  const patchMedia = (key, value) => {
    const current = currentMediaObject();
    const next = { ...current.media, [key]: value };
    if (next.outPoint !== null && next.outPoint <= (next.inPoint ?? 0)) {
      setFieldError(t("editor.media.invalidTrim"));
      return;
    }
    setFieldError(null);
    edit({ media: next });
  };
  const patchModel = (key, value) =>
    edit({ model: { ...model, [key]: value } });
  const patchNested = (key, field, value) =>
    edit({ model: { ...model, [key]: { ...model[key], [field]: value } } });

  return (
    <CollapsibleSection
      title={t(
        isVideo
          ? "editor.media.video"
          : isAudio
            ? "editor.media.audio"
            : "editor.media.model",
      )}
    >
      {error || fieldError ? (
        <p
          role="alert"
          className="rounded-lg bg-rose-500/10 px-2 py-1 text-[11px] text-rose-400"
        >
          {fieldError || error}
        </p>
      ) : null}
      {isVideo ? (
        <div className="flex flex-col gap-2">
          <MediaFields
            fields={NUMBER_FIELDS.video}
            values={media}
            onChange={patchMedia}
            onCommit={commitNow}
            nullableField="outPoint"
            t={t}
          />
          <label className="flex items-center gap-2 text-[11px] text-neutral-300">
            <input
              className="flat-check"
              type="checkbox"
              checked={Boolean(media.muted)}
              onChange={(event) =>
                editAndCommit({
                  media: {
                    ...currentMediaObject().media,
                    muted: event.target.checked,
                  },
                })
              }
            />
            {t("editor.media.muted")}
          </label>
        </div>
      ) : isAudio ? (
        <div className="flex flex-col gap-2">
          <MediaFields
            fields={NUMBER_FIELDS.audio}
            values={media}
            onChange={patchMedia}
            onCommit={commitNow}
            nullableField="outPoint"
            t={t}
          />
          <label className="flex items-center gap-2 text-[11px] text-neutral-300">
            <input
              className="flat-check"
              type="checkbox"
              checked={Boolean(media.muted)}
              onChange={(event) =>
                editAndCommit({
                  media: {
                    ...currentMediaObject().media,
                    muted: event.target.checked,
                  },
                })
              }
            />
            {t("editor.media.muted")}
          </label>
        </div>
      ) : (
        <div className="flex flex-col gap-2" data-testid="model3d-properties">
          {(Number.isFinite(model.vertices) || Number.isFinite(model.faces)) ? (
            <div className="flex items-center justify-between rounded-lg bg-white/[0.04] px-2.5 py-1 text-[10px] font-mono text-neutral-400">
              <span>{t("hy3d.meshStats", { vertices: model.vertices ?? 0, faces: model.faces ?? 0 })}</span>
            </div>
          ) : null}

          <button
            type="button"
            data-testid="model3d-open-preview"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent("voo:open-model3d-preview", {
                  detail: { nodeId: object.id, assetId: object.assetId, name: object.name, model },
                }),
              );
            }}
            className="flex h-7 w-full items-center justify-center gap-1.5 rounded-xl bg-neutral-800 px-2 text-[11px] text-neutral-200 transition-colors hover:bg-white/10"
          >
            <Box size={13} strokeWidth={1.5} className="shrink-0 text-neutral-400" aria-hidden="true" />
            <span className="truncate">{t("hy3d.inspect3d")}</span>
          </button>

          {/* 3D Rotation X / Y / Z */}
          <div className="grid grid-cols-2 gap-1.5">
            {[
              ["x", "X", "editor.media.rotationX"],
              ["y", "Y", "editor.media.rotationY"],
              ["z", "Z", "editor.media.rotationZ"],
            ].map(([axis, prefix, labelKey]) => (
              <ScrubField
                key={axis}
                prefix={prefix}
                suffix="°"
                min={-360}
                max={360}
                step={1}
                value={model.rotation?.[axis] ?? 0}
                onValueChange={(value) => patchNested("rotation", axis, value)}
                onCommit={commitNow}
                ariaLabel={t(labelKey)}
                scrubHint={t(labelKey)}
                trailing={
                  <MotionKeyframeButton
                    motionKey={motionKey}
                    property={`modelRotation${axis.toUpperCase()}`}
                  />
                }
              />
            ))}
            <ScrubField
              prefix={<Maximize2 size={11} strokeWidth={1.5} />}
              suffix="×"
              min={0.01}
              max={100}
              step={0.05}
              precision={2}
              value={model.scale ?? 1}
              onValueChange={(value) => patchModel("scale", value)}
              onCommit={commitNow}
              ariaLabel={t("editor.media.scale")}
              scrubHint={t("editor.media.scale")}
            />
          </div>
          <CollapsibleSection title={t("editor.three.camera")} storageKey="model3d.camera" defaultOpen={false}>
            {/* Camera: Azimuth / Elevation / Distance / FOV */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.azimuth")}</span>
                <ScrubField
                  prefix={<Compass size={11} strokeWidth={1.5} />}
                  suffix="°"
                  min={-360}
                  max={360}
                  step={1}
                  value={model.camera?.azimuth ?? 0}
                  onValueChange={(value) => patchNested("camera", "azimuth", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.azimuth")}
                  scrubHint={t("editor.media.azimuth")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="cameraAzimuth" />}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.elevation")}</span>
                <ScrubField
                  prefix={<MoveVertical size={11} strokeWidth={1.5} />}
                  suffix="°"
                  min={-90}
                  max={90}
                  step={1}
                  value={model.camera?.elevation ?? 0}
                  onValueChange={(value) => patchNested("camera", "elevation", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.elevation")}
                  scrubHint={t("editor.media.elevation")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="cameraElevation" />}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.distance")}</span>
                <ScrubField
                  prefix={<ZoomIn size={11} strokeWidth={1.5} />}
                  min={0.1}
                  max={100}
                  step={0.1}
                  precision={1}
                  value={model.camera?.distance ?? 3}
                  onValueChange={(value) => patchNested("camera", "distance", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.distance")}
                  scrubHint={t("editor.media.distance")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="cameraDistance" />}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.fov")}</span>
                <ScrubField
                  prefix={<Eye size={11} strokeWidth={1.5} />}
                  suffix="°"
                  min={1}
                  max={179}
                  step={1}
                  value={model.camera?.fov ?? 40}
                  onValueChange={(value) => patchNested("camera", "fov", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.fov")}
                  scrubHint={t("editor.media.fov")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="cameraFov" />}
                />
              </div>
            </div>
          </CollapsibleSection>
          <CollapsibleSection title={t("editor.three.lighting")} storageKey="model3d.lighting" defaultOpen={false}>
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[11px] text-neutral-400">{t("editor.media.exposure")}</span>
              <ScrubField className="flex-1"
                prefix={<Sun size={11} strokeWidth={1.5} />}
                min={0}
                max={10}
                step={0.05}
                precision={2}
                value={model.exposure ?? 1}
                onValueChange={(value) => patchModel("exposure", value)}
                onCommit={commitNow}
                ariaLabel={t("editor.media.exposure")}
                scrubHint={t("editor.media.exposure")}
              />
            </div>

            {/* Color swatch + Environment select on one compact row */}
            <div className="flex items-center gap-1.5">
              <EditorTooltip title={t("editor.media.color")} side="top">
                <label className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-neutral-800 transition-colors hover:bg-neutral-700">
                  <span
                    className="h-4 w-4 rounded-md border border-white/20"
                    style={{
                      backgroundColor: /^#[\da-fA-F]{6}$/.test(model.color ?? "")
                        ? model.color
                        : "#ffffff",
                    }}
                  />
                  <input
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    type="color"
                    aria-label={t("editor.media.color")}
                    value={
                      /^#[\da-fA-F]{6}$/.test(model.color ?? "")
                        ? model.color
                        : "#ffffff"
                    }
                    onChange={(event) =>
                      editAndCommit({
                        model: { ...model, color: event.target.value },
                      })
                    }
                  />
                </label>
              </EditorTooltip>
              <CustomSelect
                  rootClassName="min-w-0 flex-1"
                  className="h-7 w-full bg-transparent pr-6 text-[11px] text-neutral-200 outline-none"
                  aria-label={t("editor.media.environment")}
                  value={model.environment ?? "studio"}
                  onChange={(event) =>
                    editAndCommit({
                      model: { ...model, environment: event.target.value },
                    })
                  }
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <option value="studio">
                    {t("editor.media.environmentStudio")}
                  </option>
                  <option value="neutral">
                    {t("editor.media.environmentNeutral")}
                  </option>
                </CustomSelect>
              <label
                title={t("editor.media.environmentMap")}
                className="relative flex h-7 shrink-0 cursor-pointer items-center rounded-xl bg-neutral-800 px-2 text-[10px] text-neutral-300 transition-colors hover:bg-neutral-700"
              >
                HDRI
                <input
                  type="file"
                  accept=".hdr,image/png,image/jpeg,image/webp"
                  aria-label={t("editor.media.environmentMap")}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  onChange={async (event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (!file) return;
                    const assetId = `env-${crypto.randomUUID()}`;
                    await putImage(assetId, file);
                    editAndCommit({ model: { ...model, environmentAssetId: assetId } });
                  }}
                />
              </label>
              {model.environmentAssetId ? (
                <button
                  type="button"
                  aria-label={t("editor.media.clearEnvironment")}
                  title={t("editor.media.clearEnvironment")}
                  onClick={() => editAndCommit({ model: { ...model, environmentAssetId: null } })}
                  className="flex h-7 w-6 shrink-0 items-center justify-center rounded-xl bg-neutral-800 text-neutral-400 hover:bg-neutral-700 hover:text-white"
                >
                  ×
                </button>
              ) : null}
            </div>
          </CollapsibleSection>
          <CollapsibleSection title={t("editor.three.material")} storageKey="model3d.material" defaultOpen={Boolean(model.materialGraph)}>
            {/* Material: Metalness & Roughness */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.metalness")}</span>
                <ScrubField
                  prefix={<Sparkle size={11} strokeWidth={1.5} />}
                  min={0}
                  max={1}
                  step={0.01}
                  precision={2}
                  value={model.metalness ?? 0.12}
                  onValueChange={(value) => patchModel("metalness", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.metalness")}
                  scrubHint={t("editor.media.metalness")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="metalness" />}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate px-1 text-[10px] text-neutral-400">{t("editor.media.roughness")}</span>
                <ScrubField
                  prefix={<Droplets size={11} strokeWidth={1.5} />}
                  min={0}
                  max={1}
                  step={0.01}
                  precision={2}
                  value={model.roughness ?? 0.68}
                  onValueChange={(value) => patchModel("roughness", value)}
                  onCommit={commitNow}
                  ariaLabel={t("editor.media.roughness")}
                  scrubHint={t("editor.media.roughness")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="roughness" />}
                />
              </div>
            </div>

            <MaterialGraphEditor
              graph={model.materialGraph}
              onChange={(next) =>
                editAndCommit({ model: { ...model, materialGraph: next } })
              }
            />
          </CollapsibleSection>
        </div>
      )}
    </CollapsibleSection>
  );
}

MediaSection.propTypes = {
  object: PropTypes.object.isRequired,
  engine: PropTypes.object,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  motionKey: PropTypes.shape({ engine: PropTypes.object, node: PropTypes.object }),
  t: PropTypes.func.isRequired,
  error: PropTypes.string,
};
