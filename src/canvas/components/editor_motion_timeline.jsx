import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ChevronLeft, ChevronRight, Diamond, Pause, Play, Repeat, SkipBack, X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { changeMotionKeyframe, evaluateMotionTrack, getMotionTimeline, MOTION_PROPERTIES, retimeMotionKeyframes, setMotionKeyframeEasing } from "../editor/scene-motion.js";
import { setMotionPlayhead } from "./editor_properties/motion_playhead.js";
import { setAutoKeyEnabled, useAutoKeyEnabled } from "./editor_properties/motion_auto_key.js";
import BezierEasingEditor from "./bezier_easing_editor.jsx";
import EditorTooltip from "./editor_tooltip.jsx";

const HEIGHT_STORAGE_KEY = "voo.motionTimelineHeight";
const readStoredHeight = () => {
  const value = Number(globalThis.localStorage?.getItem(HEIGHT_STORAGE_KEY));
  return Number.isFinite(value) && value > 0 ? Math.min(520, Math.max(96, value)) : 168;
};

const ICON_BTN = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] disabled:opacity-35";
const FIELD = "h-7 rounded-lg bg-white/[0.06] px-2 text-[11px] text-neutral-100 tabular-nums outline-none transition-colors hover:bg-white/[0.1] focus:bg-white/[0.12] focus:ring-1 focus:ring-[#a7ffd4]/60";
const propertyKey = (property) => `editor.motion.property${property[0].toUpperCase()}${property.slice(1)}`;

function formatTimecode(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(2).padStart(5, "0")}`;
}

/** Map a pointer inside a track lane to timeline seconds. */
export function timeAtLaneX(rect, clientX, duration) {
  const width = Number(rect?.width) || 0;
  if (!(width > 0) || !(duration > 0)) return 0;
  const raw = ((Number(clientX) - rect.left) / width) * duration;
  return Math.min(duration, Math.max(0, raw));
}

/** Pull a dragged time to the nearest target within `threshold` seconds. */
export function snapMotionTime(time, targets, threshold) {
  let best = time;
  let bestDistance = Math.max(0, Number(threshold) || 0);
  for (const target of targets ?? []) {
    if (!Number.isFinite(target)) continue;
    const distance = Math.abs(time - target);
    if (distance <= bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

/** Seek step for keys the editor pipeline yields to the timeline. */
export function motionSeekForKey(key, { time = 0, duration = 0, fps = 30, shiftKey = false } = {}) {
  const rate = fps > 0 ? fps : 30;
  const clamp = (value) => Math.min(duration, Math.max(0, value));
  const frames = shiftKey ? 10 : 1;
  switch (key) {
    case "ArrowLeft": return clamp((Math.round(time * rate) - frames) / rate);
    case "ArrowRight": return clamp((Math.round(time * rate) + frames) / rate);
    case "Home": return 0;
    case "End": return clamp(duration);
    default: return null;
  }
}

function buildRulerTicks(duration) {
  const safe = Math.max(0.5, Number(duration) || 5);
  const step = safe <= 2 ? 0.5 : safe <= 10 ? 1 : safe <= 30 ? 5 : 10;
  const ticks = [];
  for (let t = 0; t <= safe + 0.0001; t += step) {
    const clamped = Math.min(safe, Number(t.toFixed(3)));
    ticks.push({ time: clamped, pct: (clamped / safe) * 100 });
  }
  return ticks;
}

function MotionValueField({ value, onChange, label, testId, step = "any", suffix = null, widthClass = "w-[62px]" }) {
  return (
    <div className="relative inline-flex items-center">
      <input
        type="number"
        aria-label={label}
        data-testid={testId}
        step={step}
        key={value}
        defaultValue={Number(value.toFixed(2))}
        className={`${FIELD} ${widthClass} ${suffix ? "pr-4" : ""}`}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (Number.isFinite(next) && next !== value) onChange(next);
          else event.currentTarget.value = Number(value.toFixed(2));
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        }}
      />
      {suffix ? (
        <span className="pointer-events-none absolute right-1.5 text-[10px] text-neutral-500">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

MotionValueField.propTypes = {
  value: PropTypes.number.isRequired,
  onChange: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  step: PropTypes.string,
  suffix: PropTypes.string,
  widthClass: PropTypes.string,
};

/** A sleek, opt-in NLE-style motion timeline docked above the editor zoom bar. */
export function buildMotionRows(doc, selectedNode, property) {
  const rows = (doc?.nodes ?? []).flatMap((node) =>
    (node.animations ?? [])
      .filter((entry) => MOTION_PROPERTIES.includes(entry.property))
      .map((entry) => ({ node, ...entry })));
  if (!selectedNode || selectedNode.kind === "region") return rows;
  const selectedTrack = selectedNode.animations?.find((entry) => entry.property === property);
  const selected = {
    node: selectedNode,
    property,
    keyframes: selectedTrack?.keyframes ?? [],
  };
  // Lead with the current object so opening the timeline always shows it,
  // even before its first keyframe creates a real track.
  return [selected, ...rows.filter((row) => !(row.node.id === selectedNode.id && row.property === property))];
}

export default function EditorMotionTimeline({
  engine,
  doc,
  selectedNode,
  onClose,
  playing: controlledPlaying,
  onPlayingChange,
  embedded = false,
}) {
  const { t } = useI18n();
  const autoKey = useAutoKeyEnabled();
  const [time, setTime] = useState(0);
  const [panelHeight, setPanelHeight] = useState(readStoredHeight);
  const [easingOpen, setEasingOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const [dragFrame, setDragFrame] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(() => new Map());
  const selectedKeysRef = useRef(selectedKeys);
  selectedKeysRef.current = selectedKeys;
  const clipboardRef = useRef([]);
  const [marquee, setMarquee] = useState(null);
  const marqueeRef = useRef(null);
  const tracksRef = useRef(null);
  const keyDragRef = useRef(null);
  const heightDragRef = useRef(null);
  const resizeTimeline = (pointerY) => {
    const drag = heightDragRef.current;
    if (!drag) return;
    const next = Math.min(520, Math.max(96, drag.startHeight + (drag.startY - pointerY)));
    drag.height = next;
    setPanelHeight(next);
  };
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
  const rows = buildMotionRows(doc, selectedNode, property);
  const keyId = (nodeId, propertyName, frameTime) => `${nodeId}:${propertyName}:${frameTime}`;
  const canEdit = Boolean(selectedNode && !selectedNode.locked && selectedNode.kind !== "region");
  const ticks = useMemo(() => buildRulerTicks(duration), [duration]);
  const playheadPct = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0;
  const contentStyle = {
    width: `${zoom * 100}%`,
    transform: `translateX(-${scroll * ((zoom - 1) / zoom) * 100}%)`,
  };
  const setZoomClamped = (next) => setZoom(Math.min(8, Math.max(1, next)));

  useEffect(() => () => engine.setMotionPreviewTime(null), [engine]);
  useEffect(() => {
    if (zoom === 1) setScroll(0);
  }, [zoom]);
  useEffect(() => {
    if (!currentFrame) setEasingOpen(false);
  }, [currentFrame]);
  useEffect(() => () => setMotionPlayhead(0), []);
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
      setMotionPlayhead(next);
      setTime(next);
      if (!loop && next >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing, duration, loop]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === "c") {
        event.preventDefault();
        copySelectedKeyframes();
        return;
      }
      if (modifier && event.key.toLowerCase() === "v") {
        event.preventDefault();
        pasteKeyframes();
        return;
      }
      if (event.target?.closest?.('[data-testid="editor-motion-timeline"]')) {
        const nextTime = motionSeekForKey(event.key, { time, duration, fps, shiftKey: event.shiftKey });
        if (nextTime !== null && nextTime !== time) {
          event.preventDefault();
          seek(nextTime);
          return;
        }
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelectedKeyframes();
        return;
      }
      if (event.key !== " " || event.repeat) return;
      if (event.target?.closest?.("button")) return;
      event.preventDefault();
      if (playing) {
        setPlaying(false);
      } else {
        if (time >= duration) seek(0);
        setPlaying(true);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [playing, time, duration, fps]);

  function seek(nextValue) {
    const next = Math.min(duration, Math.max(0, Number(nextValue) || 0));
    setPlaying(false);
    setTime(next);
    setMotionPlayhead(next);
    engine.setMotionPreviewTime(next);
  }

  function editFrameFor(targetNode, targetProperty, nextValue, atTime = time) {
    if (!targetNode) return;
    const live = engine.getDocument();
    const liveNode = live.nodes.find((node) => node.id === targetNode.id) ?? targetNode;
    const track = liveNode.animations?.find((entry) => entry.property === targetProperty);
    const at = track?.keyframes?.find((frame) => Math.abs(frame.time - atTime) < 0.5 / fps);
    const frameTime = at?.time ?? Math.min(duration, Math.round(atTime * fps) / fps);
    const next = changeMotionKeyframe({ ...live, timeline: getMotionTimeline(live) }, liveNode.id, targetProperty, frameTime, nextValue);
    engine.setDoc(next, { name: t("editor.motion.addKeyframe") });
    seek(frameTime);
  }

  function editFrame(nextValue) {
    if (!canEdit) return;
    editFrameFor(selectedNode, property, nextValue);
  }

  function applyEasing(easing, { commit = true } = {}) {
    if (!canEdit || !currentFrame) return;
    const currentKey = keyId(selectedNode.id, property, currentFrame.time);
    const targets = selectedKeysRef.current.has(currentKey)
      ? [...selectedKeysRef.current.values()]
      : [{ nodeId: selectedNode.id, property, time: currentFrame.time }];
    const live = engine.getDocument();
    let next = live;
    for (const target of targets) {
      next = setMotionKeyframeEasing(
        { ...next, timeline: getMotionTimeline(next) },
        target.nodeId,
        target.property,
        target.time,
        easing,
      );
    }
    if (next !== live) {
      engine.setDoc(next, commit
        ? { name: t("editor.motion.easing") }
        : { commit: false, preview: true });
    } else if (commit) {
      // A live preview already wrote this value; land that preview now.
      engine.commit?.(t("editor.motion.easing"));
    }
  }

  function toggleRowKeyframe(entry) {
    const liveNode = engine.getDocument().nodes.find((node) => node.id === entry.node.id) ?? entry.node;
    if (!liveNode || liveNode.kind === "region") return;
    const track = liveNode.animations?.find((item) => item.property === entry.property);
    const at = track?.keyframes?.find((frame) => Math.abs(frame.time - time) < 0.5 / fps);
    const current = evaluateMotionTrack(track, time) ?? liveNode[entry.property] ?? (entry.property === "opacity" ? 1 : 0);
    engine.selectExactly([liveNode.id]);
    setProperty(entry.property);
    editFrameFor(liveNode, entry.property, at ? null : current);
  }

  /** Move or duplicate one keyframe in time as a single undoable edit. */
  function retimeFrame(drag) {
    const live = engine.getDocument();
    const draggedKey = keyId(drag.nodeId, drag.property, drag.fromTime);
    const selection = selectedKeysRef.current;
    // A selected keyframe drags its whole selection as one undoable edit.
    const entries = selection.has(draggedKey)
      ? [...selection.values()]
      : [{ nodeId: drag.nodeId, property: drag.property, time: drag.fromTime }];
    const delta = drag.time - drag.fromTime;
    if (!delta) return;
    const next = retimeMotionKeyframes(live, entries, delta, { copy: drag.copy });
    if (next === live) return;
    engine.setDoc(next, { name: t(drag.copy ? "editor.motion.duplicateKeyframe" : "editor.motion.moveKeyframe") });
    const round = (time) => Math.round(time * 1e6) / 1e6;
    setSelectedKeys(new Map(entries.map((entry) => {
      const time = Math.max(0, round(entry.time + delta));
      return [keyId(entry.nodeId, entry.property, time), { ...entry, time }];
    })));
    seek(drag.time);
  }

  function selectKeyframe(entry, mode = "replace") {
    setSelectedKeys((previous) => {
      const next = mode === "replace" ? new Map() : new Map(previous);
      const id = keyId(entry.nodeId, entry.property, entry.time);
      if (mode !== "replace" && next.has(id)) next.delete(id);
      else next.set(id, entry);
      return next;
    });
  }

  function deleteSelectedKeyframes() {
    const entries = [...selectedKeysRef.current.values()];
    if (!entries.length) return;
    let next = engine.getDocument();
    for (const entry of entries) {
      next = changeMotionKeyframe(
        { ...next, timeline: getMotionTimeline(next) },
        entry.nodeId,
        entry.property,
        entry.time,
        null,
      );
    }
    engine.setDoc(next, { name: t("editor.motion.removeKeyframe") });
    setSelectedKeys(new Map());
  }

  function copySelectedKeyframes() {
    const entries = [...selectedKeysRef.current.values()];
    if (!entries.length) return;
    const frames = entries
      .map((entry) => {
        const node = engine.getDocument().nodes.find((item) => item.id === entry.nodeId);
        const frame = node?.animations
          ?.find((track) => track.property === entry.property)
          ?.keyframes?.find((item) => item.time === entry.time);
        return frame ? { ...entry, value: frame.value, easing: frame.easing } : null;
      })
      .filter(Boolean);
    const start = Math.min(...frames.map((frame) => frame.time));
    clipboardRef.current = frames.map((frame) => ({ ...frame, offset: frame.time - start }));
  }

  function pasteKeyframes() {
    const clipboard = clipboardRef.current;
    if (!clipboard.length) return;
    let next = engine.getDocument();
    const pasted = new Map();
    for (const entry of clipboard) {
      const target = Math.min(
        duration,
        Math.max(0, Math.round((time + entry.offset) * fps) / fps),
      );
      next = changeMotionKeyframe(
        { ...next, timeline: getMotionTimeline(next) },
        entry.nodeId,
        entry.property,
        target,
        entry.value,
      );
      next = setMotionKeyframeEasing(next, entry.nodeId, entry.property, target, entry.easing);
      pasted.set(keyId(entry.nodeId, entry.property, target), {
        nodeId: entry.nodeId,
        property: entry.property,
        time: target,
      });
    }
    engine.setDoc(next, { name: t("editor.motion.addKeyframe") });
    setSelectedKeys(pasted);
  }

  return (
    <section
      aria-label={t("editor.motion.timeline")}
      data-testid="editor-motion-timeline"
      className={
        embedded
          ? "flex min-h-0 w-[min(740px,calc(100vw-32px))] flex-col overflow-hidden rounded-xl text-[11px] text-neutral-100 select-none"
          : "pointer-events-auto absolute inset-x-0 bottom-12 z-30 mx-auto flex min-h-0 w-[min(780px,calc(100%_-_24px))] flex-col overflow-hidden rounded-2xl bg-neutral-900/95 text-[11px] text-neutral-100 shadow-pop backdrop-blur-xl select-none"
      }
      style={{ height: panelHeight }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("editor.motion.resize")}
        data-testid="motion-resize-handle"
        onPointerDown={(event) => {
          event.preventDefault();
          heightDragRef.current = { startY: event.clientY, startHeight: panelHeight, height: panelHeight };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => resizeTimeline(event.clientY)}
        onPointerUp={(event) => {
          if (!heightDragRef.current) return;
          globalThis.localStorage?.setItem(HEIGHT_STORAGE_KEY, String(heightDragRef.current.height));
          heightDragRef.current = null;
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        }}
        onPointerCancel={() => { heightDragRef.current = null; }}
        className="group/resize flex h-2 shrink-0 cursor-ns-resize items-center justify-center touch-none"
      >
        <span className="h-0.5 w-8 rounded-full bg-white/15 transition-colors group-hover/resize:bg-[#a7ffd4]/70" />
      </div>
      {/* Top Transport & Keyframe Bar */}
      <header className="no-scrollbar flex min-h-8 shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto px-2 py-1">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[11px] font-medium tracking-wide text-neutral-200">{t("editor.motion.timeline")}</h2>
          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
            {fps}fps
          </span>
        </div>

        <div className="mx-0.5 h-1 w-1 rounded-full bg-white/20" aria-hidden="true" />

        {/* Transport Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={ICON_BTN}
            aria-label={t("editor.motion.jumpStartEnd")}
            onClick={() => seek(0)}
          >
            <SkipBack size={13} />
          </button>
          <EditorTooltip title={t("editor.motion.previousFrame")}>
            <button
              type="button"
              className={ICON_BTN}
              aria-label={t("editor.motion.previousFrame")}
              title={t("editor.motion.previousFrame")}
              onClick={() => seek(Math.max(0, (Math.round(time * fps) - 1) / fps))}
            >
              <ChevronLeft size={13} />
            </button>
          </EditorTooltip>
          <EditorTooltip title={t("editor.motion.nextFrame")}>
            <button
              type="button"
              className={ICON_BTN}
              aria-label={t("editor.motion.nextFrame")}
              title={t("editor.motion.nextFrame")}
              onClick={() => seek(Math.min(duration, (Math.round(time * fps) + 1) / fps))}
            >
              <ChevronRight size={13} />
            </button>
          </EditorTooltip>
          <button
            type="button"
            data-testid="motion-play"
            aria-label={t(playing ? "editor.motion.pause" : "editor.motion.play")}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#a7ffd4] ${
              playing
                ? "bg-[#a7ffd4] text-black hover:bg-[#a7ffd4]"
                : "bg-white/10 text-white hover:bg-white/15"
            }`}
            onClick={() => {
              if (playing) { setPlaying(false); return; }
              if (time >= duration) seek(0);
              setPlaying(true);
            }}
          >
            {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="translate-x-[0.5px]" />}
          </button>
          <span className="ml-1 font-mono text-[10px] tabular-nums text-neutral-300">
            {formatTimecode(time)}
            <span className="text-neutral-500"> / {formatTimecode(duration)}</span>
          </span>
          <EditorTooltip title={t("editor.motion.loop")}>
            <button
              type="button"
              data-testid="motion-loop"
              aria-pressed={loop}
              aria-label={t("editor.motion.loop")}
              title={t("editor.motion.loop")}
              onClick={() => {
                const live = engine.getDocument();
                const timeline = { ...getMotionTimeline(live), loop: !loop };
                engine.setDoc({ ...live, timeline }, { name: t("editor.motion.loop") });
              }}
              className={`${ICON_BTN} ${loop ? "bg-[#a7ffd4]/15 text-[#a7ffd4]" : ""}`}
            >
              <Repeat size={13} />
            </button>
          </EditorTooltip>
          <button
            type="button"
            data-testid="motion-auto-key"
            aria-pressed={autoKey}
            aria-label={t("editor.motion.autoKey")}
            title={t("editor.motion.autoKey")}
            onClick={() => setAutoKeyEnabled(!autoKey)}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-1.5 text-[9px] font-mono transition-colors ${
              autoKey
                ? "bg-[#a7ffd4]/15 text-[#a7ffd4]"
                : "text-neutral-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Diamond size={9} fill={autoKey ? "currentColor" : "none"} />
            K
          </button>
          <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] px-1">
            <button
              type="button"
              data-testid="motion-zoom-out"
              className={ICON_BTN}
              aria-label={t("editor.motion.zoomOut")}
              onClick={() => setZoomClamped(zoom / 1.5)}
            >
              −
            </button>
            <span className="min-w-7 text-center font-mono text-[9px] tabular-nums text-neutral-400">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              data-testid="motion-zoom-in"
              className={ICON_BTN}
              aria-label={t("editor.motion.zoomIn")}
              onClick={() => setZoomClamped(zoom * 1.5)}
            >
              +
            </button>
          </div>
        </div>

        <MotionValueField
          value={duration}
          testId="motion-duration"
          label={t("editor.motion.duration")}
          suffix="s"
          widthClass="w-[48px]"
          onChange={(seconds) => {
            if (seconds <= 0) return;
            const live = engine.getDocument();
            const timeline = getMotionTimeline({ ...live, timeline: { ...live.timeline, duration: seconds } });
            engine.setDoc({ ...live, timeline }, { name: t("editor.motion.duration") });
            if (time > timeline.duration) seek(timeline.duration);
          }}
        />

        {/* Inline Keyframe Editor */}
        {canEdit ? (
          <div className="ml-auto flex items-center gap-1.5 rounded-xl bg-white/[0.04] px-2 py-0.5">
            <select
              aria-label={t("editor.motion.property")}
              data-testid="motion-property"
              value={property}
              className={`${FIELD} h-6 min-w-[68px] bg-neutral-900/80 px-1.5 text-[10px]`}
              onChange={(event) => setProperty(event.currentTarget.value)}
            >
              {MOTION_PROPERTIES.map((key) => <option key={key} value={key}>{t(propertyKey(key))}</option>)}
            </select>
            <MotionValueField
              value={value}
              onChange={editFrame}
              label={t("editor.motion.currentValue")}
              testId="motion-value"
              widthClass="w-[58px]"
            />
            <EditorTooltip title={t(currentFrame ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")} className="shrink-0">
              <button
                type="button"
                data-testid="motion-keyframe"
                aria-label={t(currentFrame ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
                title={t(currentFrame ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#a7ffd4] ${
                  currentFrame
                    ? "bg-[#a7ffd4]/15 text-[#a7ffd4] hover:bg-[#a7ffd4]/25"
                    : "text-neutral-400 hover:bg-white/10 hover:text-white"
                }`}
                onClick={() => editFrame(currentFrame ? null : value)}
              >
                <Diamond size={12} fill={currentFrame ? "currentColor" : "none"} />
              </button>
            </EditorTooltip>
            {currentFrame ? (
              <button
                type="button"
                data-testid="motion-easing-trigger"
                aria-label={t("editor.motion.easing")}
                aria-expanded={easingOpen}
                title={t("editor.motion.easing")}
                onClick={() => setEasingOpen((open) => !open)}
                className={`${FIELD} h-6 max-w-[98px] truncate bg-neutral-900/80 px-1.5 text-left text-[10px] ${easingOpen ? "text-[#a7ffd4]" : ""}`}
              >
                {String(currentFrame.easing ?? "linear").startsWith("cubic-bezier")
                  ? t("editor.motion.easing.custom")
                  : t(`editor.motion.easing.${currentFrame.easing ?? "linear"}`)}
              </button>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          className={`${ICON_BTN} ${canEdit ? "" : "ml-auto"}`}
          onClick={onClose}
          aria-label={t("editor.motion.close")}
          data-testid="motion-close"
        >
          <X size={14} />
        </button>
      </header>

      {easingOpen && currentFrame ? (
        <div className="shrink-0 px-2 pb-1">
          <BezierEasingEditor
            value={currentFrame.easing ?? "linear"}
            onChange={applyEasing}
          />
        </div>
      ) : null}

      {/* Ruler & Tracks Area (2-column NLE alignment) */}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Time Ruler Row */}
        <div className="mx-2 mt-1 flex h-6 shrink-0 items-stretch rounded-lg bg-white/[0.04]">
          <div className="flex w-44 shrink-0 items-center px-3 text-[10px] font-medium text-neutral-500">
            {t("editor.motion.tracksCount", { count: rows.length })}
          </div>
          <div className="relative flex-1 px-3">
            <div className="relative h-full" style={contentStyle}>
              {ticks.map((tick) => (
                <div
                  key={tick.time}
                  style={{ left: `${tick.pct}%` }}
                  className="pointer-events-none absolute inset-y-0 flex flex-col justify-end"
                >
                  <span className="-translate-x-1/2 font-mono text-[9px] tabular-nums text-neutral-500">
                    {tick.time}s
                  </span>
                  <span className="h-1 w-1 rounded-full bg-white/20" />
                </div>
              ))}
              {/* Playhead Cap on Ruler */}
              <div
                style={{ left: `${playheadPct}%` }}
                className="pointer-events-none absolute inset-y-0 z-10 -translate-x-1/2"
              >
                <div className="mx-auto mt-0.5 h-2 w-2.5 rounded-full bg-[#a7ffd4]" />
                <div className="mx-auto h-full w-0.5 rounded-full bg-[#a7ffd4]" />
              </div>
              {/* Accessible Scrubber Overlay */}
              <input
                type="range"
                min={0}
                max={duration}
                step={0.001}
                value={Number(Math.min(time, duration).toFixed(3))}
                aria-label={t("editor.motion.time")}
                data-testid="motion-playhead"
                onChange={(event) => seek(event.currentTarget.valueAsNumber)}
                className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>
          </div>
        </div>

        {/* Track Lanes */}
        <div
          ref={tracksRef}
          className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto"
          data-testid="motion-tracks"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            if (event.target.closest?.("button, input, select, textarea, [data-motion-key]")) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const box = {
              x1: event.clientX,
              y1: event.clientY,
              x2: event.clientX,
              y2: event.clientY,
            };
            marqueeRef.current = box;
            setMarquee(box);
          }}
          onPointerMove={(event) => {
            if (!marqueeRef.current) return;
            const box = {
              ...marqueeRef.current,
              x2: event.clientX,
              y2: event.clientY,
            };
            marqueeRef.current = box;
            setMarquee(box);
          }}
          onPointerUp={(event) => {
            const current = marqueeRef.current;
            if (!current) return;
            const box = {
              left: Math.min(current.x1, current.x2),
              right: Math.max(current.x1, current.x2),
              top: Math.min(current.y1, current.y2),
              bottom: Math.max(current.y1, current.y2),
            };
            const hits = new Map();
            for (const element of tracksRef.current?.querySelectorAll?.("[data-motion-key]") ?? []) {
              const rect = element.getBoundingClientRect();
              if (
                rect.right >= box.left &&
                rect.left <= box.right &&
                rect.bottom >= box.top &&
                rect.top <= box.bottom
              ) {
                hits.set(element.dataset.motionKey, {
                  nodeId: element.dataset.motionNode,
                  property: element.dataset.motionProperty,
                  time: Number(element.dataset.motionTime),
                });
              }
            }
            if (hits.size) {
              setSelectedKeys((previous) =>
                event.shiftKey ? new Map([...previous, ...hits]) : hits,
              );
            }
            setMarquee(null);
            marqueeRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
          }}
          onPointerCancel={() => {
            marqueeRef.current = null;
            setMarquee(null);
          }}
          onWheel={(event) => {
            if (event.ctrlKey || event.metaKey) {
              event.preventDefault();
              setZoomClamped(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
              return;
            }
            const delta =
              Math.abs(event.deltaX) > Math.abs(event.deltaY)
                ? event.deltaX
                : event.shiftKey
                  ? event.deltaY
                  : 0;
            if (!delta) return;
            event.preventDefault();
            setScroll((value) => Math.min(1, Math.max(0, value + delta / 500)));
          }}
        >
          {marquee && tracksRef.current ? (() => {
            const rect = tracksRef.current.getBoundingClientRect();
            return (
              <div
                className="pointer-events-none absolute z-30 rounded-md border border-[#a7ffd4] bg-[#a7ffd4]/10"
                style={{
                  left: Math.min(marquee.x1, marquee.x2) - rect.left,
                  top: Math.min(marquee.y1, marquee.y2) - rect.top,
                  width: Math.abs(marquee.x2 - marquee.x1),
                  height: Math.abs(marquee.y2 - marquee.y1),
                }}
              />
            );
          })() : null}
          {rows.length === 0 ? (
            <div className="flex h-16 items-center justify-center px-4 text-[11px] text-neutral-500">
              {t(canEdit ? "editor.motion.noTracks" : "editor.motion.selectObject")}
            </div>
          ) : (
            <div className="relative">
              {rows.map(({ node, property: key, keyframes }) => {
                const isSelectedTrack = selectedNode?.id === node.id && property === key;
                const timesList = keyframes.map((f) => f.time);
                const hasKeyAtPlayhead = keyframes.some((frame) => Math.abs(frame.time - time) < 0.5 / fps);
                const minPct = timesList.length > 1 ? (Math.min(...timesList) / duration) * 100 : null;
                const maxPct = timesList.length > 1 ? (Math.max(...timesList) / duration) * 100 : null;
                return (
                  <div
                    key={`${node.id}:${key}`}
                    className={`mx-2 mb-0.5 flex h-6 items-stretch rounded-lg transition-colors ${
                      isSelectedTrack ? "bg-white/[0.05]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex w-44 shrink-0 items-center gap-0.5 pl-3 pr-1">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left text-neutral-300 hover:text-white"
                        onClick={() => { engine.selectExactly([node.id]); setProperty(key); }}
                      >
                        <span className="truncate text-[11px]">{node.name || t("editor.motion.unnamedObject")}</span>
                        <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-neutral-400">
                          {t(propertyKey(key))}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid={`motion-row-keyframe-${node.id}-${key}`}
                        aria-label={t(hasKeyAtPlayhead ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
                        onClick={() => toggleRowKeyframe({ node, property: key, keyframes })}
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${hasKeyAtPlayhead ? "text-[#a7ffd4] hover:bg-[#a7ffd4]/15" : "text-neutral-400 hover:bg-white/10 hover:text-white"}`}
                      >
                        <Diamond size={9} fill={hasKeyAtPlayhead ? "currentColor" : "none"} />
                      </button>
                    </div>
                    <div className="relative flex-1 px-3">
                      <div
                        className="relative h-full"
                        style={contentStyle}
                        onClick={(event) =>
                          seek(timeAtLaneX(event.currentTarget.getBoundingClientRect(), event.clientX, duration))
                        }
                        onDoubleClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          const at = Math.round(timeAtLaneX(rect, event.clientX, duration) * fps) / fps;
                          const track = { property: key, keyframes };
                          const next =
                            evaluateMotionTrack(track, at) ??
                            node[key] ??
                            (key === "opacity" ? 1 : 0);
                          editFrameFor(node, key, next, at);
                        }}
                      >
                        {/* Active keyframe span bar */}
                        {minPct !== null && maxPct !== null ? (
                          <div
                            style={{ left: `${minPct}%`, width: `${Math.max(0.5, maxPct - minPct)}%` }}
                            className="pointer-events-none absolute top-1/2 h-3 -translate-y-1/2 rounded-full bg-[#a7ffd4]/20"
                          />
                        ) : null}
                        {/* Continuous playhead line */}
                        <div
                          style={{ left: `${playheadPct}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 rounded-full bg-[#a7ffd4]/70"
                        />
                        {/* Keyframe diamonds */}
                        {keyframes.map((frame) => {
                          const frameKey = keyId(node.id, key, frame.time);
                          const frameSelected = selectedKeys.has(frameKey);
                          const dragging =
                            dragFrame?.nodeId === node.id &&
                            dragFrame?.property === key &&
                            dragFrame?.fromTime === frame.time;
                          const shownTime = dragging ? dragFrame.time : frame.time;
                          const activeKf = Math.abs(shownTime - time) < 0.5 / fps;
                          return (
                            <EditorTooltip title={formatTimecode(shownTime)} key={frame.time}>
                              <button
                                key={frame.time}
                                type="button"
                                data-motion-key={frameKey}
                                data-motion-node={node.id}
                                data-motion-property={key}
                                data-motion-time={frame.time}
                                aria-label={t("editor.motion.frameLabel", { property: t(propertyKey(key)), time: shownTime })}
                                aria-pressed={frameSelected}
                                title={formatTimecode(shownTime)}
                                style={{ left: `${(shownTime / duration) * 100}%` }}
                                className={`absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none rounded-md p-0.5 transition-transform hover:scale-125 ${
                                  activeKf ? "text-white" : "text-[#a7ffd4]"
                                } ${frameSelected ? "ring-1 ring-[#a7ffd4]" : ""}`}
                                onClick={(event) => event.stopPropagation()}
                                onDoubleClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => {
                                  if (event.button !== 0) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (event.metaKey || event.ctrlKey || event.shiftKey) {
                                    selectKeyframe(
                                      { nodeId: node.id, property: key, time: frame.time },
                                      event.metaKey || event.ctrlKey ? "toggle" : "add",
                                    );
                                    return;
                                  }
                                  selectKeyframe({ nodeId: node.id, property: key, time: frame.time });
                                  const lane = event.currentTarget.parentElement?.getBoundingClientRect();
                                  keyDragRef.current = {
                                    nodeId: node.id,
                                    property: key,
                                    fromTime: frame.time,
                                    time: frame.time,
                                    copy: event.altKey,
                                    startX: event.clientX,
                                    laneWidth: Math.max(1, lane?.width ?? 1),
                                  };
                                  event.currentTarget.setPointerCapture?.(event.pointerId);
                                  engine.selectExactly([node.id]);
                                  setProperty(key);
                                }}
                                onPointerMove={(event) => {
                                  const drag = keyDragRef.current;
                                  if (!drag) return;
                                  const delta = ((event.clientX - drag.startX) / drag.laneWidth) * duration;
                                  const raw = Math.min(duration, Math.max(0, drag.fromTime + delta));
                                  const targets = [
                                    ...keyframes
                                      .filter((item) => item.time !== drag.fromTime)
                                      .map((item) => item.time),
                                    time,
                                    0,
                                    duration,
                                  ];
                                  const threshold = (6 / drag.laneWidth) * duration;
                                  const snapped = event.shiftKey
                                    ? raw
                                    : snapMotionTime(raw, targets, threshold);
                                  const next = Math.min(
                                    duration,
                                    Math.max(0, Math.round(snapped * fps) / fps),
                                  );
                                  if (next === drag.time) return;
                                  drag.time = next;
                                  setDragFrame({ ...drag });
                                }}
                                onPointerUp={(event) => {
                                  const drag = keyDragRef.current;
                                  keyDragRef.current = null;
                                  setDragFrame(null);
                                  event.currentTarget.releasePointerCapture?.(event.pointerId);
                                  if (!drag) return;
                                  if (drag.time === drag.fromTime) seek(frame.time);
                                  else retimeFrame(drag);
                                }}
                                onPointerCancel={() => {
                                  keyDragRef.current = null;
                                  setDragFrame(null);
                                }}
                              >
                                <Diamond size={10} fill="currentColor" />
                              </button>
                            </EditorTooltip>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

EditorMotionTimeline.propTypes = {
  engine: PropTypes.object.isRequired,
  doc: PropTypes.object.isRequired,
  selectedNode: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  playing: PropTypes.bool,
  onPlayingChange: PropTypes.func,
  embedded: PropTypes.bool,
};
