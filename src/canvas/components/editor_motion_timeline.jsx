import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Diamond, Pause, Play, X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import ScrubField from "./scrub_field.jsx";
import { changeMotionKeyframe, evaluateMotionTrack, getMotionTimeline, MOTION_PROPERTIES } from "../editor/scene-motion.js";

const BUTTON = "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-neutral-200 hover:bg-neutral-800 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#b2ffd6] disabled:opacity-35";
const FIELD = "h-7 rounded-md border border-white/10 bg-neutral-800 px-2 text-[11px] text-neutral-100";
const propertyKey = (property) => `editor.motion.property${property[0].toUpperCase()}${property.slice(1)}`;

function MotionValueField({ value, onChange, label, testId, step = "any" }) {
  return <input type="number" aria-label={label} data-testid={testId} step={step}
    key={value} defaultValue={Number(value.toFixed(3))}
    className={`${FIELD} w-[70px]`}
    onBlur={(event) => {
      const next = event.currentTarget.valueAsNumber;
      if (Number.isFinite(next) && next !== value) onChange(next);
      else event.currentTarget.value = Number(value.toFixed(3));
    }}
    onKeyDown={(event) => {
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
    }} />;
}

MotionValueField.propTypes = {
  value: PropTypes.number.isRequired, onChange: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired, testId: PropTypes.string.isRequired, step: PropTypes.string,
};

/** A compact, opt-in timeline for the existing design canvas. */
export default function EditorMotionTimeline({
  engine,
  doc,
  selectedNode,
  onClose,
  playing: controlledPlaying,
  onPlayingChange,
}) {
  const { t } = useI18n();
  const [time, setTime] = useState(0);
  const [internalPlaying, setInternalPlaying] = useState(false);
  const playing = typeof controlledPlaying === "boolean" ? controlledPlaying : internalPlaying;
  const setPlaying = (next) => {
    const resolved = typeof next === "function" ? next(playing) : Boolean(next);
    if (typeof onPlayingChange === "function") onPlayingChange(resolved);
    else setInternalPlaying(resolved);
  };
  const [property, setProperty] = useState("x");
  const { duration, fps, loop } = getMotionTimeline(doc);
  const track = selectedNode?.animations?.find((entry) => entry.property === property);
  const times = track?.keyframes ?? [];
  const currentFrame = times.find((frame) => Math.abs(frame.time - time) < 0.5 / fps);
  const value = evaluateMotionTrack(track, time) ?? selectedNode?.[property] ?? (property === "opacity" ? 1 : 0);
  const rows = doc.nodes.flatMap((node) =>
    (node.animations ?? []).filter((entry) => MOTION_PROPERTIES.includes(entry.property)).map((entry) => ({ node, ...entry })));
  const canEdit = Boolean(selectedNode && !selectedNode.locked && selectedNode.kind !== "region");

  useEffect(() => () => engine.setMotionPreviewTime(null), [engine]);
  useEffect(() => {
    if (!playing) return;
    let frame;
    let started;
    const start = engine.getMotionPreviewTime() ?? 0;
    const tick = (now) => {
      started ??= now;
      const elapsed = start + (now - started) / 1000;
      const next = loop ? elapsed % duration : Math.min(elapsed, duration);
      engine.setMotionPreviewTime(next);
      setTime(next);
      if (!loop && next >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing, duration, loop]);

  function seek(value) {
    const next = Math.min(duration, Math.max(0, value));
    setPlaying(false);
    setTime(next);
    engine.setMotionPreviewTime(next);
  }

  function editFrame(nextValue) {
    if (!canEdit) return;
    const live = engine.getDocument();
    const frameTime = currentFrame?.time ?? Math.min(duration, Math.round(time * fps) / fps);
    const next = changeMotionKeyframe({ ...live, timeline: getMotionTimeline(live) }, selectedNode.id, property, frameTime, nextValue);
    engine.setDoc(next, { name: t("editor.motion.addKeyframe") });
    seek(frameTime);
  }

  return (
    <section aria-label={t("editor.motion.timeline")} data-testid="editor-motion-timeline"
      className="pointer-events-auto absolute inset-x-0 bottom-12 z-30 mx-auto flex max-h-[min(220px,42vh)] w-[min(720px,calc(100%_-_24px))] flex-col overflow-hidden rounded-xl border border-white/10 bg-neutral-900 text-[11px] text-neutral-100 shadow-pop">
      <header className="flex min-h-9 flex-wrap items-center gap-x-1.5 gap-y-0.5 border-b border-white/10 px-2 py-1">
        <h2 className="mr-1 text-[12px] font-semibold">{t("editor.motion.timeline")}</h2>
        <button type="button" className={BUTTON} data-testid="motion-play"
          aria-label={t(playing ? "editor.motion.pause" : "editor.motion.play")}
          onClick={() => {
            if (playing) { setPlaying(false); return; }
            if (time >= duration) seek(0);
            setPlaying(true);
          }}>
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <MotionValueField value={duration} testId="motion-duration" label={t("editor.motion.duration")}
          onChange={(seconds) => {
            if (seconds <= 0) return;
            const live = engine.getDocument();
            const timeline = getMotionTimeline({ ...live, timeline: { ...live.timeline, duration: seconds } });
            engine.setDoc({ ...live, timeline }, { name: t("editor.motion.duration") });
            if (time > timeline.duration) seek(timeline.duration);
          }} />
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onClose}
          aria-label={t("editor.motion.close")} data-testid="motion-close"><X size={14} /></button>
      </header>
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-1">
        <span className="tabular-nums">0 s</span>
        <ScrubField
          min={0}
          max={duration}
          step={0.001}
          precision={3}
          value={Number(Math.min(time, duration).toFixed(3))}
          ariaLabel={t("editor.motion.time")}
          rangeTestId="motion-playhead"
          suffix="s"
          onValueChange={seek}
          className="flex-1"
          showRange
        />
      </div>
      {canEdit && <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 px-3 py-1">
        <span className="max-w-36 truncate">{selectedNode.name || t("editor.motion.unnamedObject")}</span>
        <select aria-label={t("editor.motion.property")} data-testid="motion-property" value={property}
          className={FIELD} onChange={(event) => setProperty(event.currentTarget.value)}>
          {MOTION_PROPERTIES.map((key) => <option key={key} value={key}>{t(propertyKey(key))}</option>)}
        </select>
        <MotionValueField value={value} onChange={editFrame} label={t("editor.motion.currentValue")} testId="motion-value" />
        <button type="button" className={BUTTON} data-testid="motion-keyframe"
          aria-label={t(currentFrame ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
          onClick={() => editFrame(currentFrame ? null : value)}>
          <Diamond size={13} fill={currentFrame ? "currentColor" : "none"} />
        </button>
      </div>}
      <div className="min-h-0 overflow-auto px-3 py-1" data-testid="motion-tracks">
        {rows.length === 0 && <p className="py-1 text-neutral-400">{t(canEdit ? "editor.motion.noTracks" : "editor.motion.selectObject")}</p>}
        {rows.map(({ node, property: key, keyframes }) => (
          <div key={`${node.id}:${key}`} className="flex h-6 items-center gap-2 border-b border-white/5">
            <button type="button" className="w-32 shrink-0 truncate text-left text-neutral-200 hover:text-white"
              onClick={() => { engine.selectExactly([node.id]); setProperty(key); }}>
              {node.name || t("editor.motion.unnamedObject")} · {t(propertyKey(key))}
            </button>
            <div className="relative h-px flex-1 bg-white/15">
              {keyframes.map((frame) => (
                <button key={frame.time} type="button" aria-label={t("editor.motion.frameLabel", { property: t(propertyKey(key)), time: frame.time })}
                  style={{ left: `${(frame.time / duration) * 100}%` }}
                  className="absolute -top-2 -translate-x-1/2 rounded-md px-1 text-[#b2ffd6] hover:text-white"
                  onClick={() => { engine.selectExactly([node.id]); setProperty(key); seek(frame.time); }}>
                  <Diamond size={12} fill="currentColor" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

EditorMotionTimeline.propTypes = {
  engine: PropTypes.object.isRequired, doc: PropTypes.object.isRequired,
  selectedNode: PropTypes.object, onClose: PropTypes.func.isRequired,
  playing: PropTypes.bool, onPlayingChange: PropTypes.func,
};
