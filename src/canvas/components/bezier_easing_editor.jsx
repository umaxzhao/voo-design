import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../use_i18n.js";

const NAMED_POINTS = Object.freeze({
  linear: [0, 0, 1, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  hold: [0, 0, 1, 0],
});

export const EASING_PRESETS = Object.freeze([
  { id: "linear", easing: "linear" },
  { id: "ease-in", easing: "ease-in" },
  { id: "ease-out", easing: "ease-out" },
  { id: "ease-in-out", easing: "ease-in-out" },
  { id: "hold", easing: "hold" },
]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value) => Math.round(value * 1000) / 1000;

/** CSS x handles must stay in 0..1; y may overshoot for anticipation/overshoot. */
export function clampBezier(points) {
  const values = Array.isArray(points) ? points : NAMED_POINTS.linear;
  return [
    clamp(Number(values[0]) || 0, 0, 1),
    clamp(Number(values[1]) || 0, -2, 2),
    clamp(Number(values[2]) || 0, 0, 1),
    clamp(Number(values[3]) || 0, -2, 2),
  ];
}

export function parseEasing(value) {
  if (typeof value !== "string") return NAMED_POINTS.linear;
  if (NAMED_POINTS[value]) return NAMED_POINTS[value];
  const match = /cubic-bezier\(\s*([^)]+)\)/i.exec(value);
  if (!match) return NAMED_POINTS.linear;
  const numbers = match[1].split(",").map(Number);
  return numbers.length === 4 && numbers.every(Number.isFinite)
    ? clampBezier(numbers)
    : NAMED_POINTS.linear;
}

/** One keyboard step for a handle coordinate: arrows move 0.01, Shift 0.1. */
export function bezierKeyboardStep(key, { shiftKey = false } = {}) {
  const step = shiftKey ? 0.1 : 0.01;
  switch (key) {
    case "ArrowLeft": return [-step, 0];
    case "ArrowRight": return [step, 0];
    case "ArrowUp": return [0, step];
    case "ArrowDown": return [0, -step];
    default: return null;
  }
}

export function formatBezier(points) {
  return `cubic-bezier(${clampBezier(points).map(round).join(", ")})`;
}

const PAD = 10;
const SIZE = 120;
const INNER = SIZE - PAD * 2;

function handlePosition(x, y) {
  return { x: PAD + x * INNER, y: PAD + (1 - y) * INNER };
}

/** Visual cubic-bezier editor with draggable tangent handles and numeric fields. */
export default function BezierEasingEditor({ value, onChange, className = "" }) {
  const { t } = useI18n();
  const [points, setPoints] = useState(() => parseEasing(value));
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const dragRef = useRef(null);
  const svgRef = useRef(null);

  useEffect(() => {
    if (dragRef.current === null) setPoints(parseEasing(value));
  }, [value]);

  const update = (next, commit) => {
    const clamped = clampBezier(next);
    setPoints(clamped);
    onChange?.(formatBezier(clamped), { commit });
  };

  const drag = (event, index) => {
    dragRef.current = index;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const move = (event) => {
    if (dragRef.current === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left - PAD) / INNER, 0, 1);
    const y = clamp(1 - (event.clientY - rect.top - PAD) / INNER, -2, 2);
    const next = [...pointsRef.current];
    next[dragRef.current * 2] = x;
    next[dragRef.current * 2 + 1] = y;
    update(next, false);
  };
  const onHandleKeyDown = (event, index) => {
    const delta = bezierKeyboardStep(event.key, { shiftKey: event.shiftKey });
    if (!delta) return;
    event.preventDefault();
    const next = [...pointsRef.current];
    next[index * 2] += delta[0];
    next[index * 2 + 1] += delta[1];
    update(next, true);
  };

  const end = () => {
    if (dragRef.current === null) return;
    dragRef.current = null;
    onChange?.(formatBezier(pointsRef.current), { commit: true });
  };

  const start = handlePosition(points[0], points[1]);
  const finish = handlePosition(points[2], points[3]);
  const origin = handlePosition(0, 0);
  const target = handlePosition(1, 1);
  const curve = `M ${origin.x} ${origin.y} C ${start.x} ${start.y} ${finish.x} ${finish.y} ${target.x} ${target.y}`;

  return (
    <div
      data-testid="bezier-easing-editor"
      className={`flex flex-col gap-1.5 rounded-lg bg-white/[0.03] p-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-neutral-300">{t("editor.motion.easing")}</span>
        <span className="truncate font-mono text-[9px] text-neutral-500">{formatBezier(points)}</span>
      </div>
      <div className="flex items-start gap-2">
        <svg
          ref={svgRef}
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="shrink-0 touch-none rounded-md bg-neutral-950"
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {[0.25, 0.5, 0.75].map((step) => (
            <g key={step} stroke="rgba(255,255,255,0.06)">
              <line x1={PAD + step * INNER} y1={PAD} x2={PAD + step * INNER} y2={PAD + INNER} />
              <line x1={PAD} y1={PAD + step * INNER} x2={PAD + INNER} y2={PAD + step * INNER} />
            </g>
          ))}
          <line x1={origin.x} y1={origin.y} x2={start.x} y2={start.y} stroke="#737373" strokeWidth="1" />
          <line x1={target.x} y1={target.y} x2={finish.x} y2={finish.y} stroke="#737373" strokeWidth="1" />
          <path d={curve} fill="none" stroke="#b2ffd6" strokeWidth="2" />
          <circle cx={origin.x} cy={origin.y} r="2.5" fill="#a3a3a3" />
          <circle cx={target.x} cy={target.y} r="2.5" fill="#a3a3a3" />
          {[{ point: start, index: 0 }, { point: finish, index: 1 }].map(({ point, index }) => (
            <circle
              key={index}
              data-testid={`bezier-handle-${index + 1}`}
              cx={point.x}
              cy={point.y}
              r="5"
              fill="#b2ffd6"
              className="cursor-grab outline-none focus-visible:stroke-white"
              tabIndex={0}
              role="slider"
              aria-label={t(index === 0 ? "editor.motion.easing.x1" : "editor.motion.easing.x2")}
              onPointerDown={(event) => drag(event, index)}
              onKeyDown={(event) => onHandleKeyDown(event, index)}
            />
          ))}
        </svg>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-1">
          {["x1", "y1", "x2", "y2"].map((field, index) => (
            <label key={field} className="flex min-w-0 flex-col gap-0.5 text-[9px] uppercase text-neutral-500">
              {t(`editor.motion.easing.${field}`)}
              <input
                type="number"
                step="0.01"
                min={index % 2 === 0 ? 0 : -2}
                max={index % 2 === 0 ? 1 : 2}
                value={round(points[index])}
                data-testid={`bezier-input-${field}`}
                onChange={(event) => {
                  const next = [...points];
                  next[index] = event.currentTarget.valueAsNumber;
                  if (Number.isFinite(next[index])) update(next, true);
                }}
                className="h-6 w-full min-w-0 rounded-md bg-neutral-900 px-1 font-mono text-[10px] text-neutral-100 outline-none focus:ring-1 focus:ring-[#b2ffd6]/60"
              />
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {EASING_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange?.(preset.easing, { commit: true })}
            className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white"
          >
            {t(`editor.motion.easing.${preset.id}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

BezierEasingEditor.propTypes = {
  value: PropTypes.string,
  onChange: PropTypes.func,
  className: PropTypes.string,
};
