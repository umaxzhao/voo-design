import PropTypes from "prop-types";
import { useState } from "react";
import {
  IconBend,
  IconBox3,
  IconExpand,
  IconImageUpscale,
  IconLayers,
  IconPaint,
  IconSettings,
  IconSticker,
  IconWand,
} from "../icons.jsx";
import InfoHint from "./info_hint.jsx";
import ScrubField from "./scrub_field.jsx";
import { useScrubDrag } from "./use_scrub_drag.js";
import { useI18n } from "../use_i18n.js";
import { VECTORIZE_DETAIL_DEFAULT, VECTORIZE_THRESHOLD_DEFAULT, useVectorizeDetail, useVectorizeMode, useVectorizeThreshold } from "../use_editor_setting.js";
import { vectorizeModeHintKey } from "../editor/vectorize_source_classify.js";
import { CAPABILITY, isCapabilitySupported } from "../platform_capabilities.js";
import { isHostAvailable } from "../rpc.js";
import {
  RETOUCH_SLIDERS,
  defaultRetouchStrengths,
  hasRetouchWork,
} from "../editor/portrait_retouch_plan.js";
import EditorTooltip from "./editor_tooltip.jsx";

/**
 * The single-image AI actions that live in the taskbar's More menu.
 *
 * The taskbar keeps only Remove BG, Generative Fill, Adjustments, More and the
 * Agent on its face; expand, upscale, auto enhance, portrait retouch and split
 * layers sit in an AI group inside More. That group carries its own slider
 * model (retouch), so it lives beside the taskbar rather than inside it.
 *
 * The icon-button classes are exported from here so the taskbar and these
 * actions cannot drift into two slightly different AI buttons.
 */

/** Compact icon-only button used throughout the taskbar. */
export const ICON_BTN =
  "flex h-6 w-6 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20";
export const ICON_BTN_DEFAULT = `${ICON_BTN} text-neutral-400 hover:bg-white/10 hover:text-neutral-200`;
export const ICON_BTN_AI = `${ICON_BTN} bg-white/10 text-accent-purple hover:bg-white/20 hover:text-accent-purple`;

/** One retouch row: a caption, slider, and percent input. */
function RetouchSlider({ slider, value, disabled, onChange, t }) {
  const label = t(slider.labelKey);
  const scrub = useScrubDrag({
    value,
    step: slider.step,
    min: slider.min,
    max: slider.max,
    onScrub: onChange,
  });
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span
        title={label}
        aria-hidden="true"
        {...(disabled ? {} : scrub)}
        className={`w-[84px] shrink-0 text-[9px] font-mono uppercase tracking-tight text-neutral-400 ${
          disabled ? "opacity-40" : "cursor-ew-resize touch-none select-none"
        }`}
      >
        {label}
      </span>
      <ScrubField
        value={value}
        min={slider.min}
        max={slider.max}
        step={slider.step}
        suffix="%"
        onValueChange={onChange}
        ariaLabel={label}
        scrubHint={t("editor.props.dragToAdjust")}
        disabled={disabled}
        showRange
        className="min-w-0 flex-1"
      />
    </div>
  );
}

RetouchSlider.propTypes = {
  slider: PropTypes.object.isRequired,
  value: PropTypes.number.isRequired,
  disabled: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired,
};


/**
 * Portrait retouch's three strengths and one apply action, shown inline in the
 * More menu. The strengths start conservative and are not persisted, so a
 * second visit cannot silently re-apply a strength nobody chose.
 */
function PortraitRetouchPanel({ busy = false, onApply }) {
  const { t } = useI18n();
  const [strengths, setStrengths] = useState(defaultRetouchStrengths);
  // Every step at zero is a no-op; the engine would return a copy and the
  // click would look broken, so the action stays disabled instead.
  const ready = hasRetouchWork(strengths);

  return (
    <div className="flex flex-col gap-2 px-2.5 pb-2 pt-1">
      <InfoHint
        label={t("editor.taskbar.retouch")}
        text={t("editor.retouch.hint")}
        className="text-[10px] uppercase tracking-wide text-neutral-400"
      />
      {RETOUCH_SLIDERS.map((slider) => (
        <RetouchSlider
          key={slider.key}
          slider={slider}
          value={strengths[slider.key]}
          disabled={busy}
          onChange={(value) =>
            setStrengths((current) => ({ ...current, [slider.key]: value }))
          }
          t={t}
        />
      ))}
      <button
        type="button"
        data-testid="more-retouch-apply"
        disabled={busy || !ready}
        onClick={() => onApply(strengths)}
        className="rounded-lg bg-white py-1.5 text-[11px] font-semibold text-black transition-colors hover:bg-neutral-200 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
      >
        {busy ? t("editor.retouch.working") : t("editor.apply")}
      </button>
    </div>
  );
}

PortraitRetouchPanel.propTypes = {
  busy: PropTypes.bool,
  onApply: PropTypes.func.isRequired,
};

const MENU_ITEM =
  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-neutral-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent";

/** One AI row of the AI tools menu: a purple Lucide icon and a label. */
function AiMenuItem({ icon: Icon, label, testId, disabled, onClick, title }) {
  return (
    <EditorTooltip title={title}>
      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        title={title}
        onClick={onClick}
        className={MENU_ITEM}
      >
        <Icon size={13} className="shrink-0 text-accent-purple" />
        <span className="min-w-0 truncate">{label}</span>
      </button>
    </EditorTooltip>
  );
}

AiMenuItem.propTypes = {
  icon: PropTypes.elementType.isRequired,
  label: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
  title: PropTypes.string,
};

/**
 * Fill/Line choice for the Vectorize action. The value is persisted by
 * `useVectorizeMode`, so the next session reopens with the last choice.
 */
export function VectorizeModeToggle({ mode = "fill", onChange, disabled = false }) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t("editor.vectorize.mode")}
      data-testid="vectorize-mode"
      className="flex shrink-0 items-center rounded-md bg-white/[0.06] p-0.5"
    >
      {["fill", "line"].map((value) => (
        <EditorTooltip key={value} title={t(`editor.vectorize.mode.${value}`)} className="shrink-0">
        <button
          type="button"
          data-testid={`vectorize-mode-${value}`}
          aria-pressed={mode === value}
          disabled={disabled}
          title={t(`editor.vectorize.mode.${value}`)}
          onClick={(event) => {
            event.stopPropagation();
            onChange?.(value);
          }}
          className={`rounded-md px-1.5 py-0.5 text-[9px] font-medium transition-colors disabled:opacity-40 ${
            mode === value
              ? "bg-white/15 text-white"
              : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          {t(`editor.vectorize.mode.${value}`)}
        </button>
        </EditorTooltip>
      ))}
    </div>
  );
}

VectorizeModeToggle.propTypes = {
  mode: PropTypes.oneOf(["fill", "line"]),
  onChange: PropTypes.func,
  disabled: PropTypes.bool,
};

/** Advanced line-mode knobs, shown only while Line is selected. */
export function VectorizeAdvancedControls({
  threshold,
  detail,
  onThresholdChange,
  onDetailChange,
  disabled = false,
}) {
  const { t } = useI18n();
  return (
    <div data-testid="vectorize-advanced" className="flex flex-col gap-1 px-2.5 pb-1 pt-0.5">
      <div className="flex items-center justify-between">
        <span className="text-[9px] uppercase tracking-wide text-neutral-500">
          {t("editor.vectorize.advanced")}
        </span>
        <button
          type="button"
          data-testid="vectorize-advanced-reset"
          disabled={disabled || (threshold === VECTORIZE_THRESHOLD_DEFAULT && detail === VECTORIZE_DETAIL_DEFAULT)}
          onClick={(event) => {
            event.stopPropagation();
            onThresholdChange(VECTORIZE_THRESHOLD_DEFAULT);
            onDetailChange(VECTORIZE_DETAIL_DEFAULT);
          }}
          className="rounded-md px-1.5 py-0.5 text-[9px] font-medium text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-neutral-200 disabled:opacity-40"
        >
          {t("editor.vectorize.reset")}
        </button>
      </div>
      <ScrubField
        prefix={t("editor.vectorize.threshold")}
        value={threshold}
        min={0}
        max={255}
        step={1}
        onValueChange={onThresholdChange}
        ariaLabel={t("editor.vectorize.threshold")}
        showRange
        rangeTestId="vectorize-threshold-range"
        disabled={disabled}
      />
      <ScrubField
        prefix={t("editor.vectorize.detail")}
        value={detail}
        min={1}
        max={10}
        step={1}
        onValueChange={onDetailChange}
        ariaLabel={t("editor.vectorize.detail")}
        showRange
        rangeTestId="vectorize-detail-range"
        disabled={disabled}
      />
    </div>
  );
}

VectorizeAdvancedControls.propTypes = {
  threshold: PropTypes.number.isRequired,
  detail: PropTypes.number.isRequired,
  onThresholdChange: PropTypes.func.isRequired,
  onDetailChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};

/**
 * The AI group of the More menu for a selected image layer. Every action
 * closes the menu through `onDone`, except Portrait Retouch, which first
 * unfolds its sliders in place.
 */
export function EditorAiMenuSection({
  onOutpaint = null,
  onUpscale = null,
  upscaleBusy = false,
  onAutoEnhance = null,
  onPortraitRetouch = null,
  portraitRetouchBusy = false,
  onSplitLayers = null,
  splitLayersBusy = false,
  onVectorize = null,
  vectorizeBusy = false,
  vectorizeDisabled = false,
  sourceKind = null,
  onImageTo3d = null,
  onImageTo3dSettings = null,
  imageTo3dBusy = false,
  onRepaint = null,
  repaintBusy = false,
  onDone,
}) {
  const { t } = useI18n();
  const [vectorizeMode, setVectorizeMode] = useVectorizeMode();
  const [vectorizeThreshold, setVectorizeThreshold] = useVectorizeThreshold();
  const [vectorizeDetail, setVectorizeDetail] = useVectorizeDetail();
  const vectorizeHintKey = vectorizeModeHintKey(vectorizeMode, sourceKind);
  const [retouchOpen, setRetouchOpen] = useState(false);
  const canSplitLayers =
    isCapabilitySupported(CAPABILITY.AI_LAYER_SPLIT) && isHostAvailable();
  const run = (action) => () => {
    onDone();
    void action?.();
  };

  return (
    <div data-testid="more-ai-section" className="flex flex-col gap-0.5">
      <div className="px-2.5 pb-0.5 pt-1 text-[9px] uppercase tracking-wide text-neutral-500">
        {t("editor.taskbar.aiSection")}
      </div>
      {onRepaint ? (
        <AiMenuItem
          icon={IconPaint}
          label={t("editor.taskbar.repaint")}
          testId="editor-taskbar-ai-repaint"
          disabled={repaintBusy}
          onClick={run(onRepaint)}
        />
      ) : null}
      {onOutpaint ? (
        <AiMenuItem
          icon={IconExpand}
          label={t("editor.taskbar.outpaint")}
          testId="more-outpaint"
          // Expand shares Repaint's busy flag: the two never run at once.
          disabled={repaintBusy}
          onClick={run(onOutpaint)}
        />
      ) : null}
      {onUpscale ? (
        <>
          <AiMenuItem
            icon={IconImageUpscale}
            label={t("editor.upscale.2x")}
            title={t("editor.upscale.2xHint")}
            testId="more-upscale-2x"
            disabled={upscaleBusy}
            onClick={run(() => onUpscale(2))}
          />
          <AiMenuItem
            icon={IconImageUpscale}
            label={t("editor.upscale.4x")}
            title={t("editor.upscale.4xHint")}
            testId="more-upscale-4x"
            disabled={upscaleBusy}
            onClick={run(() => onUpscale(4))}
          />
          <AiMenuItem
            icon={IconImageUpscale}
            label={t("editor.upscale.anime")}
            title={t("editor.upscale.animeHint")}
            testId="more-upscale-anime"
            disabled={upscaleBusy}
            onClick={run(() => onUpscale({ scale: 4, modelId: "realesrgan-anime-4x" }))}
          />
        </>
      ) : null}
      {onAutoEnhance ? (
        <AiMenuItem
          icon={IconWand}
          label={t("editor.taskbar.autoEnhance")}
          testId="more-auto-enhance"
          onClick={run(onAutoEnhance)}
        />
      ) : null}
      {onPortraitRetouch ? (
        <>
          <AiMenuItem
            icon={IconSticker}
            label={t("editor.taskbar.retouch")}
            testId="more-retouch"
            disabled={portraitRetouchBusy}
            onClick={() => setRetouchOpen((open) => !open)}
          />
          {retouchOpen ? (
            <PortraitRetouchPanel
              busy={portraitRetouchBusy}
              onApply={(strengths) => {
                onDone();
                onPortraitRetouch(strengths);
              }}
            />
          ) : null}
        </>
      ) : null}
      {onSplitLayers ? (
        <AiMenuItem
          icon={IconLayers}
          label={t("editor.taskbar.splitLayers")}
          title={
            canSplitLayers
              ? undefined
              : t("editor.taskbar.splitLayersUnavailableWeb")
          }
          testId="more-split-layers"
          disabled={!canSplitLayers || splitLayersBusy}
          onClick={run(onSplitLayers)}
        />
      ) : null}
      {onVectorize ? (
        <div className="flex flex-col gap-1" data-testid="more-vectorize-row">
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <AiMenuItem
                icon={IconBend}
                label={vectorizeBusy ? t("editor.vectorize.cancel") : t("editor.taskbar.vectorize")}
                title={t("editor.taskbar.vectorizeHint")}
                testId="more-vectorize"
                disabled={vectorizeDisabled}
                onClick={run(() =>
                  onVectorize(vectorizeMode, { threshold: vectorizeThreshold, detail: vectorizeDetail }),
                )}
              />
            </div>
            <VectorizeModeToggle
              mode={vectorizeMode}
              onChange={setVectorizeMode}
              disabled={vectorizeBusy || vectorizeDisabled}
            />
          </div>
          {vectorizeMode === "line" ? (
            <VectorizeAdvancedControls
              threshold={vectorizeThreshold}
              detail={vectorizeDetail}
              onThresholdChange={setVectorizeThreshold}
              onDetailChange={setVectorizeDetail}
              disabled={vectorizeBusy || vectorizeDisabled}
            />
          ) : null}
          {vectorizeHintKey ? (
            <p
              data-testid="vectorize-mode-hint"
              className="px-2.5 pb-1 text-[10px] leading-snug text-neutral-400"
            >
              {t(vectorizeHintKey)}
            </p>
          ) : null}
        </div>
      ) : null}
      {onImageTo3d ? (
        <div className="flex items-center gap-0.5">
          <AiMenuItem
            icon={IconBox3}
            label={t("hy3d.action")}
            title={t("hy3d.actionHint")}
            testId="more-image-to-3d"
            disabled={imageTo3dBusy}
            onClick={run(onImageTo3d)}
          />
          {onImageTo3dSettings ? (
            <EditorTooltip title={t("hy3d.openSettings")} className="shrink-0">
              <button
                type="button"
                data-testid="more-image-to-3d-settings"
                aria-label={t("hy3d.openSettings")}
                title={t("hy3d.openSettings")}
                disabled={imageTo3dBusy}
                onClick={run(onImageTo3dSettings)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
              >
                <IconSettings size={12} strokeWidth={1.5} />
              </button>
            </EditorTooltip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

EditorAiMenuSection.propTypes = {
  onOutpaint: PropTypes.func,
  onUpscale: PropTypes.func,
  upscaleBusy: PropTypes.bool,
  onAutoEnhance: PropTypes.func,
  onPortraitRetouch: PropTypes.func,
  portraitRetouchBusy: PropTypes.bool,
  onSplitLayers: PropTypes.func,
  splitLayersBusy: PropTypes.bool,
  onVectorize: PropTypes.func,
  vectorizeBusy: PropTypes.bool,
  vectorizeDisabled: PropTypes.bool,
  sourceKind: PropTypes.oneOf(["photo", "line-art"]),
  onImageTo3d: PropTypes.func,
  onImageTo3dSettings: PropTypes.func,
  imageTo3dBusy: PropTypes.bool,
  onRepaint: PropTypes.func,
  repaintBusy: PropTypes.bool,
  onDone: PropTypes.func.isRequired,
};
