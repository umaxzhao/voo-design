import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  ImagePlus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Video,
  Volume2,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";
import {
  aspectCss,
  DEFAULT_VIDEO_OUTPUT,
  VIDEO_ASPECTS,
  VIDEO_QUALITIES,
  videoOutputDimensions,
} from "../storyboard/video_output_presets.js";
import { drawCaption } from "../storyboard/storyboard_caption.js";
import {
  CAMERA_ANGLES,
  CAMERA_MOVES,
  SHOT_SIZES,
  shotPlayableDuration,
  storyboardReady,
  totalDuration,
} from "../storyboard/storyboard_model.js";

const FIELD =
  "h-6 min-w-0 rounded-md bg-neutral-900/80 px-1.5 text-[10px] text-neutral-100 outline-none focus:ring-1 focus:ring-[#a7ffd4]/60";
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const MINI =
  "inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10px] transition-colors disabled:opacity-30";

/** Compact in-card player for the real generated clip. */
function ShotVideoPreview({ shot, index, t }) {
  const videoRef = useRef(null);
  const boxRef = useRef(null);
  const captionRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const start = Math.max(0, Number(shot.inPoint) || 0);
  const end = Math.max(
    start,
    shot.outPoint != null ? Number(shot.outPoint) : Number(shot.videoAsset?.duration) || start,
  );
  const [current, setCurrent] = useState(start);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    video.currentTime = start;
    setCurrent(start);
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
    // The parent keys this component by asset URL and row index, so a change
    // here always means a genuinely different preview.
  }, [shot.videoAsset?.url, start, end]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = captionRef.current;
    if (!box || !canvas) return undefined;
    const paint = () => {
      const rect = box.getBoundingClientRect();
      const dpr = globalThis.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawCaption(ctx, shot, rect.width, rect.height);
    };
    paint();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(paint) : null;
    observer?.observe(box);
    globalThis.addEventListener?.("resize", paint);
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener?.("resize", paint);
    };
  }, [shot]);

  const seek = (time) => {
    const video = videoRef.current;
    if (!video) return;
    const next = clamp(time, start, end);
    video.currentTime = next;
    setCurrent(next);
  };
  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.currentTime >= end - 0.01) video.currentTime = start;
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };
  const onKeyDown = (event) => {
    if (event.target?.tagName === "INPUT") return;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      toggle();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      seek((videoRef.current?.currentTime ?? current) - 0.1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      seek((videoRef.current?.currentTime ?? current) + 0.1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setVolume((value) => clamp(Math.round((value + 0.1) * 100) / 100, 0, 1));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setVolume((value) => clamp(Math.round((value - 0.1) * 100) / 100, 0, 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      seek(start);
    } else if (event.key === "End") {
      event.preventDefault();
      seek(end);
    }
  };

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`${t("storyboard.clipPreview")} ${index + 1}`}
      data-testid={`shot-preview-${index}`}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1 rounded-md bg-neutral-950/70 p-1 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/60"
    >
      <div ref={boxRef} className="relative">
        <video
          ref={videoRef}
          src={shot.videoAsset?.url}
          preload="metadata"
          playsInline
          className="h-24 w-full rounded-md bg-black object-contain"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = start;
            setCurrent(start);
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            if (video.currentTime >= end) {
              video.pause();
              video.currentTime = start;
            }
            setCurrent(video.currentTime);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <canvas
          ref={captionRef}
          aria-hidden="true"
          data-testid={`shot-preview-caption-${index}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      </div>
      <div className="flex items-center gap-1">
        <EditorTooltip title={t(playing ? "storyboard.pauseClip" : "storyboard.playClip")} className="shrink-0">
          <button
            type="button"
            data-testid={`shot-preview-play-${index}`}
            aria-label={t(playing ? "storyboard.pauseClip" : "storyboard.playClip")}
            title={t(playing ? "storyboard.pauseClip" : "storyboard.playClip")}
            onClick={toggle}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-neutral-200 hover:bg-white/[0.16] hover:text-white"
          >
            {playing ? <Pause size={9} /> : <Play size={9} />}
          </button>
        </EditorTooltip>
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-neutral-400">
          {current.toFixed(2)} / {end.toFixed(2)}s
        </span>
        <input
          type="range"
          min={start}
          max={end}
          step="0.01"
          value={clamp(current, start, end)}
          aria-label={t("storyboard.seekClip")}
          data-testid={`shot-preview-seek-${index}`}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          className="flat-range min-w-0 flex-1"
        />
        <Volume2 size={9} className="shrink-0 text-neutral-500" />
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={volume}
          aria-label={t("storyboard.clipVolume")}
          data-testid={`shot-preview-volume-${index}`}
          onChange={(event) => setVolume(event.currentTarget.valueAsNumber)}
          className="flat-range w-10 shrink-0"
        />
      </div>
    </div>
  );
}

ShotVideoPreview.propTypes = {
  shot: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  t: PropTypes.func.isRequired,
};
const STATE_TONE = {
  draft: "bg-white/[0.06] text-neutral-400",
  generating: "bg-amber-500/15 text-amber-300 animate-pulse",
  generated: "bg-[#E5B2FF]/15 text-[#E5B2FF]",
  failed: "bg-rose-500/15 text-rose-300",
  approved: "bg-[#a7ffd4]/15 text-[#a7ffd4]",
  ready: "bg-white/[0.06] text-neutral-300",
  completed: "bg-[#E5B2FF]/15 text-[#E5B2FF]",
  outdated: "bg-amber-500/10 text-amber-200",
};

/** Review and edit the shot list before any video generation is dispatched. */
export default function StoryboardReview({
  shots,
  onChange,
  onRemove,
  onAdd,
  onApprove,
  onCancel,
  onSplit,
  onRegenerate,
  onGenerate,
  onApproveShot,
  onUseSelection,
  onRenderMp4,
  onAttachVideo,
  onMove,
  onSplitShot,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  movie = null,
  renderProgress = null,
  onCancelRender,
  output = DEFAULT_VIDEO_OUTPUT,
  onOutputChange,
  mode = null,
  onModeChange,
  busy = false,
  error = null,
}) {
  const { t } = useI18n();
  const videoInputRef = useRef(null);
  const [videoIndex, setVideoIndex] = useState(null);
  const [splitTimes, setSplitTimes] = useState({});
  const seconds = totalDuration(shots);
  const ready = storyboardReady(shots);
  const outputDims = videoOutputDimensions(output.aspect, output.quality);
  const previewScale = Math.min(88 / outputDims.width, 48 / outputDims.height);
  return (
    <div
      data-testid="storyboard-review"
      className="flex w-[min(520px,calc(100vw-32px))] flex-col gap-1.5 rounded-xl bg-neutral-900/95 p-2 text-[11px] text-neutral-200"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="font-medium text-neutral-100">{t("node.storyboard.title")}</span>
        <span className="font-mono text-[10px] text-neutral-400">
          {t("node.storyboard.summary", { count: shots.length, seconds })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1 px-1 text-[9px] text-neutral-500">
        <span>{t("storyboard.output")}</span>
        {VIDEO_ASPECTS.map((aspect) => (
          <button
            key={aspect}
            type="button"
            data-testid={`storyboard-aspect-${aspect}`}
            aria-pressed={output.aspect === aspect}
            onClick={() => onOutputChange?.({ ...output, aspect })}
            className={`rounded-md px-1.5 py-0.5 font-mono transition-colors ${output.aspect === aspect ? "bg-white/[0.14] text-white" : "hover:bg-white/10 hover:text-neutral-200"}`}
          >
            {aspect}
          </button>
        ))}
        <span className="mx-1 h-3 w-px bg-white/10" aria-hidden="true" />
        {VIDEO_QUALITIES.map((quality) => (
          <button
            key={quality}
            type="button"
            data-testid={`storyboard-quality-${quality}`}
            aria-pressed={output.quality === quality}
            onClick={() => onOutputChange?.({ ...output, quality })}
            className={`rounded-md px-1.5 py-0.5 font-mono transition-colors ${output.quality === quality ? "bg-white/[0.14] text-white" : "hover:bg-white/10 hover:text-neutral-200"}`}
          >
            {quality}
          </button>
        ))}
        <span className="ml-auto font-mono text-neutral-400">
          {outputDims.width}×{outputDims.height}
        </span>
      </div>
      <div
        className="flex items-center gap-1 px-1 text-[9px] text-neutral-500"
        data-testid="storyboard-mode"
        data-mode={mode ?? "unset"}
      >
        <span>{t("storyboard.mode")}</span>
        {[
          ["llm_animation", t("storyboard.mode.llm"), t("storyboard.mode.llmHint")],
          ["video_model", t("storyboard.mode.video"), t("storyboard.mode.videoHint")],
        ].map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            title={hint}
            aria-pressed={mode === value}
            data-testid={`storyboard-mode-${value}`}
            onClick={() => onModeChange?.(value)}
            className={`rounded-md px-1.5 py-0.5 transition-colors ${
              mode === value
                ? "bg-[#a7ffd4]/15 text-[#a7ffd4]"
                : "hover:bg-white/10 hover:text-neutral-200"
            }`}
          >
            {label}
          </button>
        ))}
        {!mode ? (
          <span className="ml-auto text-amber-300/80">{t("storyboard.mode.hint")}</span>
        ) : null}
      </div>
      <div className="flex items-center gap-2 px-1">
        <div className="flex h-14 w-24 items-center justify-center rounded-md bg-black">
          <div
            data-testid="storyboard-output-preview"
            data-aspect={output.aspect}
            className="rounded-md bg-white/10"
            style={{
              width: Math.round(outputDims.width * previewScale),
              height: Math.round(outputDims.height * previewScale),
            }}
            title={`${output.aspect} · ${outputDims.width}×${outputDims.height}`}
          />
        </div>
        <span className="font-mono text-[9px] text-neutral-500">
          {output.aspect} · {output.quality} · {aspectCss(output.aspect)}
        </span>
      </div>
      {error ? (
        <div role="alert" className="rounded-md bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">
          {error}
        </div>
      ) : null}
      {renderProgress ? (
        <div
          data-testid="storyboard-render-progress"
          role="status"
          className="flex flex-col gap-1 rounded-md bg-white/[0.04] px-2 py-1.5 text-[9px] text-neutral-400"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-mono text-[10px] text-neutral-200">
              {Math.round((renderProgress.fraction ?? 0) * 100)}%
            </span>
            <span>{t("storyboard.progressShots", { current: renderProgress.shotIndex ?? 0, total: renderProgress.shotCount ?? shots.length })}</span>
            <span>{t("storyboard.progressFrames", { frame: renderProgress.frame ?? 0, total: renderProgress.totalFrames ?? 0 })}</span>
            {Number.isFinite(renderProgress.etaMs) ? (
              <span>{t("storyboard.eta", { seconds: Math.max(1, Math.ceil(renderProgress.etaMs / 1000)) })}</span>
            ) : null}
            <button
              type="button"
              data-testid="storyboard-cancel-render"
              onClick={onCancelRender}
              className="ml-auto rounded-md bg-rose-500/15 px-1.5 py-0.5 text-rose-300 hover:bg-rose-500/25"
            >
              {t("storyboard.cancelRender")}
            </button>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#a7ffd4] transition-[width] duration-150"
              style={{ width: `${Math.max(0, Math.min(1, renderProgress.fraction ?? 0)) * 100}%` }}
            />
          </div>
        </div>
      ) : null}
      {movie ? (
        <div className="rounded-lg bg-white/[0.04] p-1.5">
          <video
            key={movie.url}
            data-testid="storyboard-movie-preview"
            src={movie.url}
            controls
            playsInline
            className="max-h-40 w-full rounded-md bg-black object-contain"
          />
          <div className="flex min-w-0 items-center gap-2 pt-1 font-mono text-[9px] text-neutral-500">
            <span className="truncate" title={movie.filename}>{movie.filename}</span>
            <span className="shrink-0">
              {movie.width}×{movie.height} · {Number(movie.duration ?? 0).toFixed(2)}s
            </span>
            <a
              href={movie.url}
              download={movie.filename}
              data-testid="storyboard-movie-download"
              className="ml-auto shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-neutral-200 hover:bg-white/[0.16] hover:text-white"
            >
              {t("storyboard.downloadMovie")}
            </a>
            {movie.srtUrl ? (
              <a
                href={movie.srtUrl}
                download={movie.srtFilename}
                data-testid="storyboard-srt-download"
                className="shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-neutral-200 hover:bg-white/[0.16] hover:text-white"
              >
                {t("storyboard.downloadSrt")}
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="sr-only"
        aria-label={t("storyboard.attachVideo")}
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          const index = videoIndex;
          event.currentTarget.value = "";
          setVideoIndex(null);
          if (!file || index === null) return;
          const url = URL.createObjectURL(file);
          const video = document.createElement("video");
          video.preload = "metadata";
          video.src = url;
          const meta = await new Promise((resolve) => {
            video.onloadedmetadata = () =>
              resolve({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
            video.onerror = () => resolve(null);
          });
          if (!meta) {
            URL.revokeObjectURL(url);
            return;
          }
          onAttachVideo?.(index, { url, name: file.name, blob: file, ...meta });
        }}
      />
      <div className="no-scrollbar flex max-h-[42vh] flex-col gap-1 overflow-y-auto">
        {shots.map((shot, index) => (
          <div
            key={shot.id}
            data-testid={`storyboard-shot-${index}`}
            title={shot.promptSummary || undefined}
            className="flex flex-col gap-1 rounded-lg bg-white/[0.04] p-1.5"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/voo-shot"));
              if (Number.isInteger(from) && from !== index) onMove?.(from, index);
            }}
          >
            <div className="flex items-center gap-1.5">
              <span
                draggable
                role="button"
                tabIndex={-1}
                aria-label={t("storyboard.reorderShot")}
                title={t("storyboard.reorderShot")}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/voo-shot", String(index));
                }}
                data-testid={`storyboard-drag-${index}`}
                className="cursor-grab text-neutral-400 hover:text-neutral-300 active:cursor-grabbing"
              >
                <GripVertical size={11} />
              </span>
              <div className="flex h-7 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-neutral-800 text-[10px] font-mono text-neutral-400">
                {shot.thumbnail ? (
                  <img src={shot.thumbnail} alt="" className="h-full w-full object-cover" />
                ) : (
                  index + 1
                )}
              </div>
              <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                {t("node.storyboard.shot", { number: index + 1 })}
              </span>
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ${STATE_TONE[shot.state] ?? STATE_TONE.draft}`}>
                {t(`storyboard.state.${shot.state ?? "draft"}`)}
              </span>
              <EditorTooltip title={t("storyboard.moveUp")} className="shrink-0">
                <button
                  type="button"
                  data-testid={`storyboard-up-${index}`}
                  aria-label={t("storyboard.moveUp")}
                  title={t("storyboard.moveUp")}
                  disabled={index === 0}
                  onClick={() => onMove?.(index, index - 1)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ChevronUp size={10} />
                </button>
              </EditorTooltip>
              <EditorTooltip title={t("storyboard.moveDown")} className="shrink-0">
                <button
                  type="button"
                  data-testid={`storyboard-down-${index}`}
                  aria-label={t("storyboard.moveDown")}
                  title={t("storyboard.moveDown")}
                  disabled={index === shots.length - 1}
                  onClick={() => onMove?.(index, index + 1)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ChevronDown size={10} />
                </button>
              </EditorTooltip>
              <label className="ml-auto flex items-center gap-1 text-[10px] text-neutral-500">
                {t("node.storyboard.duration")}
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={shot.duration}
                  aria-label={`${t("node.storyboard.duration")} ${index + 1}`}
                  onChange={(event) => onChange(index, { duration: Math.max(1, Math.round(event.currentTarget.valueAsNumber || 1)) })}
                  className={`${FIELD} w-12 text-right`}
                />
                {t("node.storyboard.secondsUnit")}
              </label>
              <EditorTooltip title={t("storyboard.rippleDelete")} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  disabled={shots.length <= 1}
                  data-testid={`storyboard-delete-${index}`}
                  aria-label={t("storyboard.rippleDelete")}
                  title={t("storyboard.rippleDelete")}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-rose-300 disabled:opacity-30"
                >
                  <Trash2 size={11} />
                </button>
              </EditorTooltip>
            </div>
            <textarea
              rows={2}
              value={shot.action}
              aria-label={`${t("node.storyboard.action")} ${index + 1}`}
              placeholder={t("node.storyboard.actionPlaceholder")}
              onChange={(event) => onChange(index, { action: event.currentTarget.value })}
              className="w-full resize-none rounded-md bg-neutral-900/80 px-1.5 py-1 text-[10px] leading-4 text-neutral-100 outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-[#a7ffd4]/60"
            />
            <input
              value={shot.imagePrompt}
              aria-label={`${t("node.storyboard.imagePrompt")} ${index + 1}`}
              placeholder={t("node.storyboard.imagePrompt")}
              onChange={(event) => onChange(index, { imagePrompt: event.currentTarget.value })}
              className={`${FIELD} w-full placeholder:text-neutral-400`}
            />
            <input
              value={shot.motionPrompt}
              aria-label={`${t("node.storyboard.motionPrompt")} ${index + 1}`}
              placeholder={t("node.storyboard.motionPrompt")}
              onChange={(event) => onChange(index, { motionPrompt: event.currentTarget.value })}
              className={`${FIELD} w-full placeholder:text-neutral-400`}
            />
            <div className="grid grid-cols-3 gap-1">
              <select
                value={shot.shotSize}
                aria-label={`${t("node.storyboard.shotSize")} ${index + 1}`}
                onChange={(event) => onChange(index, { shotSize: event.currentTarget.value })}
                className={FIELD}
              >
                {Object.keys(SHOT_SIZES).map((key) => (
                  <option key={key} value={key}>{t(`storyboard.shotSize.${key}`)}</option>
                ))}
              </select>
              <select
                value={shot.angle}
                aria-label={`${t("node.storyboard.angle")} ${index + 1}`}
                onChange={(event) => onChange(index, { angle: event.currentTarget.value })}
                className={FIELD}
              >
                {Object.keys(CAMERA_ANGLES).map((key) => (
                  <option key={key} value={key}>{t(`storyboard.angle.${key}`)}</option>
                ))}
              </select>
              <select
                value={shot.cameraMove}
                aria-label={`${t("node.storyboard.cameraMove")} ${index + 1}`}
                onChange={(event) => onChange(index, { cameraMove: event.currentTarget.value })}
                className={FIELD}
              >
                {Object.keys(CAMERA_MOVES).map((key) => (
                  <option key={key} value={key}>{t(`storyboard.move.${key}`)}</option>
                ))}
              </select>
            </div>
            {shot.videoAsset ? (() => {
              const max = Math.max(0, Number(shot.videoAsset.duration) || 0);
              const start = Math.min(max, Math.max(0, Number(shot.inPoint) || 0));
              const end = shot.outPoint == null ? max : Math.min(max, Math.max(start, Number(shot.outPoint)));
              return (
                <div className="flex items-center gap-1 text-[9px] text-neutral-500">
                  <span>In</span>
                  <input
                    type="number"
                    min="0"
                    max={end}
                    step="0.01"
                    value={start}
                    aria-label={`In point ${index + 1}`}
                    onChange={(event) => {
                      const next = Math.min(end, Math.max(0, event.currentTarget.valueAsNumber || 0));
                      onChange(index, { inPoint: next });
                    }}
                    className={`${FIELD} h-5 w-14 text-right`}
                  />
                  <span>Out</span>
                  <input
                    type="number"
                    min={start}
                    max={max}
                    step="0.01"
                    value={end}
                    aria-label={`Out point ${index + 1}`}
                    onChange={(event) => {
                      const next = Math.min(max, Math.max(start, event.currentTarget.valueAsNumber || max));
                      onChange(index, { outPoint: next });
                    }}
                    className={`${FIELD} h-5 w-14 text-right`}
                  />
                  <span className="truncate">/ {max.toFixed(2)}s · {(end - start).toFixed(2)}s</span>
                  <select
                    value={shot.fit ?? "cover"}
                    aria-label={`Fit ${index + 1}`}
                    onChange={(event) => onChange(index, { fit: event.currentTarget.value })}
                    className={`${FIELD} ml-auto h-5 w-16 text-[9px]`}
                  >
                    <option value="cover">{t("storyboard.fit.cover")}</option>
                    <option value="contain">{t("storyboard.fit.contain")}</option>
                  </select>
                </div>
              );
            })() : null}
            {shot.videoAsset ? (
              <div className="flex flex-wrap items-center gap-1 text-[9px] text-neutral-500">
                <span>{t("storyboard.audioVolume")}</span>
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.05"
                  value={shot.volume ?? 1}
                  aria-label={`Volume ${index + 1}`}
                  onChange={(event) => onChange(index, { volume: Math.min(1, Math.max(0, event.currentTarget.valueAsNumber || 0)) })}
                  className={`${FIELD} w-12 text-right`}
                />
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={shot.muted === true}
                    onChange={(event) => onChange(index, { muted: event.currentTarget.checked })}
                    className="flat-check"
                  />
                  {t("storyboard.mute")}
                </label>
                <span>{t("storyboard.fade")}</span>
                <input
                  type="number"
                  min="0"
                  max="60"
                  step="0.1"
                  value={shot.fadeIn ?? 0}
                  aria-label={`Fade in ${index + 1}`}
                  onChange={(event) => onChange(index, { fadeIn: Math.max(0, event.currentTarget.valueAsNumber || 0) })}
                  className={`${FIELD} w-11 text-right`}
                />
                <input
                  type="number"
                  min="0"
                  max="60"
                  step="0.1"
                  value={shot.fadeOut ?? 0}
                  aria-label={`Fade out ${index + 1}`}
                  onChange={(event) => onChange(index, { fadeOut: Math.max(0, event.currentTarget.valueAsNumber || 0) })}
                  className={`${FIELD} w-11 text-right`}
                />
              </div>
            ) : null}
            {index > 0 ? (() => {
              const maxT = Math.max(
                0.1,
                Math.min(shotPlayableDuration(shots[index - 1]), shotPlayableDuration(shot)) / 2,
              );
              const mode = shot.transitionIn ?? "none";
              return (
                <div className="flex items-center gap-1 text-[9px] text-neutral-500">
                  <span>{t("storyboard.transition")}</span>
                  <select
                    value={mode}
                    aria-label={`Transition ${index + 1}`}
                    onChange={(event) => {
                      const next = event.currentTarget.value;
                      onChange(index, {
                        transitionIn: next,
                        transitionDuration:
                          next === "dissolve"
                            ? Math.min(maxT, shot.transitionDuration || 0.3)
                            : 0,
                      });
                    }}
                    className={`${FIELD} w-20`}
                  >
                    <option value="none">{t("storyboard.transition.none")}</option>
                    <option value="dissolve">{t("storyboard.transition.dissolve")}</option>
                  </select>
                  {mode === "dissolve" ? (
                    <>
                      <input
                        type="number"
                        min="0.1"
                        max={maxT}
                        step="0.1"
                        value={Math.min(maxT, shot.transitionDuration ?? 0.3)}
                        aria-label={`Transition duration ${index + 1}`}
                        onChange={(event) =>
                          onChange(index, {
                            transitionDuration: Math.min(
                              maxT,
                              Math.max(0.1, event.currentTarget.valueAsNumber || 0.1),
                            ),
                          })
                        }
                        className={`${FIELD} w-14 text-right`}
                      />
                      <span>s</span>
                    </>
                  ) : null}
                </div>
              );
            })() : null}
            <div className="flex flex-col gap-1 rounded-md bg-neutral-900/60 p-1">
              <textarea
                rows={2}
                value={shot.captionText ?? ""}
                aria-label={`Caption ${index + 1}`}
                placeholder={t("storyboard.caption")}
                onChange={(event) => onChange(index, { captionText: event.currentTarget.value })}
                className="w-full resize-none rounded-md bg-neutral-900/80 px-1.5 py-1 text-[10px] leading-4 text-neutral-100 outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-[#a7ffd4]/60"
              />
              {shot.captionText?.trim() ? (
                <div className="flex flex-wrap items-center gap-1 text-[9px] text-neutral-500">
                  <input
                    value={shot.captionFont ?? ""}
                    aria-label={`Caption font ${index + 1}`}
                    placeholder={t("storyboard.captionFont")}
                    onChange={(event) => onChange(index, { captionFont: event.currentTarget.value })}
                    className={`${FIELD} w-24`}
                  />
                  <input
                    type="number"
                    min="8"
                    max="120"
                    value={shot.captionSize ?? 36}
                    aria-label={`Caption size ${index + 1}`}
                    onChange={(event) => onChange(index, { captionSize: Math.min(120, Math.max(8, event.currentTarget.valueAsNumber || 36)) })}
                    className={`${FIELD} w-12 text-right`}
                  />
                  <input
                    type="color"
                    value={shot.captionColor ?? "#ffffff"}
                    aria-label={`Caption colour ${index + 1}`}
                    onChange={(event) => onChange(index, { captionColor: event.currentTarget.value })}
                    className="h-6 w-8 shrink-0 rounded-md bg-neutral-900 p-0.5"
                  />
                  <select
                    value={shot.captionPosition ?? "bottom"}
                    aria-label={`Caption position ${index + 1}`}
                    onChange={(event) => onChange(index, { captionPosition: event.currentTarget.value })}
                    className={`${FIELD} w-16`}
                  >
                    <option value="top">{t("storyboard.captionPosition.top")}</option>
                    <option value="center">{t("storyboard.captionPosition.center")}</option>
                    <option value="bottom">{t("storyboard.captionPosition.bottom")}</option>
                  </select>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={shot.captionBackground !== false}
                      onChange={(event) => onChange(index, { captionBackground: event.currentTarget.checked })}
                      className="flat-check"
                    />
                    {t("storyboard.captionBg")}
                  </label>
                  <span className="flex items-center gap-1">
                    {t("storyboard.subtitleRange")}
                    <input
                      type="number"
                      min="0"
                      max={shotPlayableDuration(shot)}
                      step="0.01"
                      value={Math.min(shotPlayableDuration(shot), Math.max(0, Number(shot.subtitleIn) || 0))}
                      aria-label={`Subtitle in ${index + 1}`}
                      onChange={(event) => onChange(index, { subtitleIn: Math.max(0, event.currentTarget.valueAsNumber || 0) })}
                      className={`${FIELD} w-12 text-right`}
                    />
                    <input
                      type="number"
                      min="0"
                      max={shotPlayableDuration(shot)}
                      step="0.01"
                      value={Math.min(shotPlayableDuration(shot), Math.max(0, shot.subtitleOut != null ? Number(shot.subtitleOut) : shotPlayableDuration(shot)))}
                      aria-label={`Subtitle out ${index + 1}`}
                      onChange={(event) => onChange(index, { subtitleOut: Math.max(0, event.currentTarget.valueAsNumber || 0) })}
                      className={`${FIELD} w-12 text-right`}
                    />
                  </span>
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[9px] text-neutral-500">
              {shot.model ? <span>{shot.model}</span> : null}
              {shot.videoAsset ? (
                <span>
                  {shot.videoAsset.width ?? "?"}×{shot.videoAsset.height ?? "?"} · {Number(shot.videoAsset.duration ?? 0).toFixed(2)}s
                </span>
              ) : null}
              {shot.retryCount ? <span>retry {shot.retryCount}</span> : null}
              {shot.assetHash ? <span title={shot.assetHash}>{shot.assetHash.slice(0, 8)}</span> : null}
            </div>
            {shot.videoAsset?.url && shot.state !== "generating" ? (
              <ShotVideoPreview
                key={`${shot.id}:${shot.videoAsset.url}:${index}`}
                shot={shot}
                index={index}
                t={t}
              />
            ) : null}
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={busy || shot.state === "generating"}
                onClick={() => onGenerate(index)}
                className={`${MINI} bg-[#E5B2FF]/15 text-[#E5B2FF] hover:bg-[#E5B2FF]/25`}
              >
                <Play size={10} /> {t(shot.state === "generating" ? "storyboard.generatingShot" : "storyboard.generateShot")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApproveShot(index)}
                data-testid={`storyboard-approve-shot-${index}`}
                className={`${MINI} ${shot.state === "approved" ? "bg-[#a7ffd4]/15 text-[#a7ffd4]" : "bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]"}`}
              >
                <Check size={10} /> {t(shot.state === "approved" ? "storyboard.unapproveShot" : "storyboard.approveShot")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRegenerate(index)}
                className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
              >
                <RefreshCw size={10} /> {t("storyboard.regenerateShot")}
              </button>
              {shot.videoAsset ? (() => {
                const start = Math.max(0, Number(shot.inPoint) || 0);
                const end = shot.outPoint != null ? Number(shot.outPoint) : Number(shot.videoAsset.duration) || start;
                const value = Math.min(end, Math.max(start, splitTimes[shot.id] ?? (start + end) / 2));
                const canSplit = end - start >= 0.2;
                return (
                  <>
                    <input
                      type="number"
                      min={start}
                      max={end}
                      step="0.01"
                      value={Number(value.toFixed(2))}
                      aria-label={`Split at ${index + 1}`}
                      disabled={!canSplit}
                      onChange={(event) => setSplitTimes((times) => ({ ...times, [shot.id]: event.currentTarget.valueAsNumber }))}
                      className={`${FIELD} h-5 w-14 text-right`}
                    />
                    <EditorTooltip title={t("storyboard.splitShot")}>
                      <button
                        type="button"
                        data-testid={`storyboard-split-${index}`}
                        disabled={busy || !canSplit}
                        onClick={() => onSplitShot?.(index, value)}
                        title={t("storyboard.splitShot")}
                        aria-label={t("storyboard.splitShot")}
                        className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
                      >
                        <Scissors size={10} />
                      </button>
                    </EditorTooltip>
                  </>
                );
              })() : null}
              <EditorTooltip title={t("storyboard.attachVideo")} className="shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setVideoIndex(index);
                    videoInputRef.current?.click();
                  }}
                  data-testid={`storyboard-video-${index}`}
                  title={t("storyboard.attachVideo")}
                  aria-label={t("storyboard.attachVideo")}
                  className={`${MINI} ${shot.videoAsset ? "text-[#a7ffd4]" : "text-neutral-400 hover:bg-white/10 hover:text-white"}`}
                >
                  <Video size={10} />
                  {shot.videoAsset ? t("storyboard.videoReady") : null}
                </button>
              </EditorTooltip>
              <EditorTooltip title={t("storyboard.useSelection")} className="ml-auto">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onUseSelection(index)}
                  title={t("storyboard.useSelection")}
                  aria-label={t("storyboard.useSelection")}
                  className={`${MINI} ml-auto text-neutral-400 hover:bg-white/10 hover:text-white`}
                >
                  <ImagePlus size={10} />
                </button>
              </EditorTooltip>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 px-1">
        <button
          type="button"
          disabled={busy}
          onClick={onSplit}
          className={`${MINI} bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12] hover:text-white`}
        >
          <Sparkles size={10} /> {t("storyboard.splitAi")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onAdd}
          className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
        >
          <Plus size={10} /> {t("node.storyboard.addShot")}
        </button>
        <span className="flex-1" />
        <button
          type="button"
          data-testid="storyboard-undo"
          onClick={onUndo}
          disabled={!canUndo || busy}
          className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
        >
          ↶
        </button>
        <button
          type="button"
          data-testid="storyboard-redo"
          onClick={onRedo}
          disabled={!canRedo || busy}
          className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
        >
          ↷
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
        >
          {t("browser.cancel")}
        </button>
        <EditorTooltip title={ready ? undefined : t("storyboard.approveHint")}>
          <button
            type="button"
            onClick={onApprove}
            disabled={!ready || busy}
            data-testid="storyboard-approve"
            title={ready ? undefined : t("storyboard.approveHint")}
            className={`${MINI} bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12] hover:text-white`}
          >
            {t("storyboard.approve")}
          </button>
        </EditorTooltip>
        <EditorTooltip title={ready ? undefined : t("storyboard.approveHint")}>
          <button
            type="button"
            onClick={onRenderMp4}
            disabled={!ready || busy}
            data-testid="storyboard-render"
            title={ready ? undefined : t("storyboard.approveHint")}
            className={`${MINI} bg-[#E5B2FF] px-2.5 font-medium text-black hover:bg-[#eed0ff]`}
          >
            {busy ? t("storyboard.working") : t("storyboard.renderMp4")}
          </button>
        </EditorTooltip>
      </div>
    </div>
  );
}

StoryboardReview.propTypes = {
  shots: PropTypes.array.isRequired,
  onChange: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  onAdd: PropTypes.func.isRequired,
  onApprove: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onSplit: PropTypes.func,
  onRegenerate: PropTypes.func,
  onGenerate: PropTypes.func,
  onApproveShot: PropTypes.func,
  onUseSelection: PropTypes.func,
  onRenderMp4: PropTypes.func,
  onAttachVideo: PropTypes.func,
  onMove: PropTypes.func,
  onSplitShot: PropTypes.func,
  onUndo: PropTypes.func,
  onRedo: PropTypes.func,
  canUndo: PropTypes.bool,
  canRedo: PropTypes.bool,
  movie: PropTypes.object,
  renderProgress: PropTypes.object,
  onCancelRender: PropTypes.func,
  output: PropTypes.shape({ aspect: PropTypes.string, quality: PropTypes.string }),
  onOutputChange: PropTypes.func,
  mode: PropTypes.oneOf(["llm_animation", "video_model"]),
  onModeChange: PropTypes.func,
  busy: PropTypes.bool,
  error: PropTypes.string,
};
