import PropTypes from "prop-types";
import { useRef, useState } from "react";
import {
  Check,
  GripVertical,
  ImagePlus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Video,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import {
  CAMERA_ANGLES,
  CAMERA_MOVES,
  SHOT_SIZES,
  storyboardReady,
  totalDuration,
} from "../storyboard/storyboard_model.js";

const FIELD =
  "h-6 min-w-0 rounded-md bg-neutral-900/80 px-1.5 text-[10px] text-neutral-100 outline-none focus:ring-1 focus:ring-[#b2ffd6]/60";
const MINI =
  "inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10px] transition-colors disabled:opacity-30";
const STATE_TONE = {
  draft: "bg-white/[0.06] text-neutral-400",
  generating: "bg-amber-500/15 text-amber-300 animate-pulse",
  generated: "bg-[#E5B2FF]/15 text-[#E5B2FF]",
  failed: "bg-rose-500/15 text-rose-300",
  approved: "bg-[#b2ffd6]/15 text-[#b2ffd6]",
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
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  movie = null,
  renderProgress = null,
  onCancelRender,
  busy = false,
  error = null,
}) {
  const { t } = useI18n();
  const videoInputRef = useRef(null);
  const [videoIndex, setVideoIndex] = useState(null);
  const seconds = totalDuration(shots);
  const ready = storyboardReady(shots);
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
              className="h-full rounded-full bg-[#b2ffd6] transition-[width] duration-150"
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
                className="cursor-grab text-neutral-500 hover:text-neutral-300 active:cursor-grabbing"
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
              <button
                type="button"
                onClick={() => onRemove(index)}
                disabled={shots.length <= 1}
                aria-label={t("node.storyboard.deleteShot")}
                title={t("node.storyboard.deleteShot")}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-500 hover:bg-white/10 hover:text-rose-300 disabled:opacity-30"
              >
                <Trash2 size={11} />
              </button>
            </div>
            <textarea
              rows={2}
              value={shot.action}
              aria-label={`${t("node.storyboard.action")} ${index + 1}`}
              placeholder={t("node.storyboard.actionPlaceholder")}
              onChange={(event) => onChange(index, { action: event.currentTarget.value })}
              className="w-full resize-none rounded-md bg-neutral-900/80 px-1.5 py-1 text-[10px] leading-4 text-neutral-100 outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-[#b2ffd6]/60"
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
                </div>
              );
            })() : null}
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
                className={`${MINI} ${shot.state === "approved" ? "bg-[#b2ffd6]/15 text-[#b2ffd6]" : "bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]"}`}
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
                className={`${MINI} ${shot.videoAsset ? "text-[#b2ffd6]" : "text-neutral-400 hover:bg-white/10 hover:text-white"}`}
              >
                <Video size={10} />
                {shot.videoAsset ? t("storyboard.videoReady") : null}
              </button>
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
          onClick={onUndo}
          disabled={!canUndo || busy}
          className={`${MINI} text-neutral-400 hover:bg-white/10 hover:text-white`}
        >
          ↶
        </button>
        <button
          type="button"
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
  onUndo: PropTypes.func,
  onRedo: PropTypes.func,
  canUndo: PropTypes.bool,
  canRedo: PropTypes.bool,
  movie: PropTypes.object,
  renderProgress: PropTypes.object,
  onCancelRender: PropTypes.func,
  busy: PropTypes.bool,
  error: PropTypes.string,
};
