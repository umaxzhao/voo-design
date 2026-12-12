import PropTypes from "prop-types";
import { useRef } from "react";
import BoundedNumberInput from "./bounded_number_input.jsx";
import { useScrubDrag } from "./use_scrub_drag.js";
import EditorTooltip from "./editor_tooltip.jsx";

const RANGE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"]);

function ParameterRange({ value, min, max, step, ariaLabel, testId, disabled, onValueChange, onCommit, onScrubStart, onScrubEnd }) {
  const gesture = useRef(null);

  function begin(kind, pointerId = null) {
    if (gesture.current) return;
    gesture.current = { kind, pointerId, initial: value, latest: value };
    onScrubStart?.();
  }

  function finish(cancel = false) {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    const changed = current.latest !== current.initial;
    if (cancel && changed) onValueChange(current.initial);
    onScrubEnd?.();
    if (!cancel && changed) onCommit?.();
  }

  const fill = Math.max(0, Math.min(100, (value - min) * 100 / Math.max(max - min, 1e-9)));
  return (
    <input
      type="range"
      data-testid={testId}
      aria-label={ariaLabel}
      disabled={disabled || max <= min}
      min={min}
      max={max}
      step={step}
      value={value}
      className="flat-range block min-w-0 flex-1 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#a7ffd4]"
      style={{ "--range-percent": `${fill}%` }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        finish();
        begin("pointer", event.pointerId);
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerUp={(event) => {
        if (gesture.current?.pointerId === event.pointerId) finish();
      }}
      onPointerCancel={(event) => {
        if (gesture.current?.pointerId === event.pointerId) finish(true);
      }}
      onLostPointerCapture={(event) => {
        if (gesture.current?.pointerId === event.pointerId) finish(true);
      }}
      onKeyDown={(event) => {
        if (RANGE_KEYS.has(event.key)) {
          event.stopPropagation();
          begin("keyboard");
        } else if (event.key === "Escape" && gesture.current) {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
      }}
      onKeyUp={(event) => {
        if (RANGE_KEYS.has(event.key)) {
          event.stopPropagation();
          if (gesture.current?.kind === "keyboard") finish();
        }
      }}
      onBlur={() => {
        if (gesture.current?.kind === "keyboard") finish();
      }}
      onChange={(event) => {
        const next = event.currentTarget.valueAsNumber;
        if (!Number.isFinite(next)) return;
        const direct = !gesture.current;
        if (direct) begin("direct");
        if (gesture.current.latest !== next) {
          gesture.current.latest = next;
          onValueChange(next);
        }
        if (direct) finish();
      }}
    />
  );
}

ParameterRange.propTypes = {
  value: PropTypes.number.isRequired,
  min: PropTypes.number.isRequired,
  max: PropTypes.number.isRequired,
  step: PropTypes.number.isRequired,
  ariaLabel: PropTypes.string.isRequired,
  testId: PropTypes.string,
  disabled: PropTypes.bool,
  onValueChange: PropTypes.func.isRequired,
  onCommit: PropTypes.func,
  onScrubStart: PropTypes.func,
  onScrubEnd: PropTypes.func,
};

/**
 * Compact numeric field, optionally paired with a separate parameter slider.
 * In numeric-only mode the label sits inside the box as an inline
 * prefix (`X | 123`) and doubles as a drag handle — dragging it horizontally
 * scrubs the value through the same `onValueChange` path as typing, so the
 * panel's debounced commit keeps working unchanged.
 *
 * The prefix is decorative (aria-hidden, non-focusable); keyboard users drive
 * the real input, which keeps its aria-label and focus behaviour.
 */
export default function ScrubField({
  prefix = undefined,
  suffix = undefined,
  value,
  min,
  max,
  step = 1,
  precision = 0,
  onValueChange,
  onCommit = undefined,
  onScrubStart = undefined,
  onScrubEnd = undefined,
  ariaLabel,
  scrubHint = undefined,
  placeholder = undefined,
  bare = false,
  disabled = false,
  showRange = false,
  fieldClassName = "",
  rangeTestId,
  trailing = null,
  className = undefined,
}) {
  const inputRef = useRef(null);
  // A malformed document can hand us NaN/Infinity; fields display a finite
  // fallback instead of the literal text.
  const safeValue = Number.isFinite(value)
    ? value
    : Number.isFinite(min) && min > 0
      ? min
      : 0;
  const scrub = useScrubDrag({
    value: safeValue,
    step,
    min,
    max,
    onScrub: onValueChange,
    onTap: () => !disabled && inputRef.current?.focus(),
    onScrubStart: () => {
      inputRef.current?.blur();
      onScrubStart?.();
    },
    // A released scrub is an interaction boundary: land the snapshot.
    onScrubEnd: () => {
      onScrubEnd?.();
      onCommit?.();
    },
  });

  const fieldClass = showRange
    ? `group/field flex h-7 w-[60px] shrink-0 items-center rounded-lg bg-neutral-800 focus-within:bg-neutral-700 ${fieldClassName}`
    : bare
    ? `group/field flex flex-1 min-w-0 items-center bg-transparent ${disabled ? "opacity-40 pointer-events-none" : ""} ${className ?? ""}`
    : `group/field flex h-7 min-w-0 items-center rounded-xl bg-neutral-800 transition-colors hover:bg-neutral-800/80 focus-within:bg-neutral-700 ${disabled ? "opacity-40 pointer-events-none" : ""} ${className ?? ""}`;

  const field = (
    <div
      data-inspector-control={bare ? "bare-field" : "field"}
      className={fieldClass}
      onPointerDown={() => {
        // Focus the input immediately on pointer-down so that subsequent
        // Tab / Enter sequences see the correct focused field without waiting
        // for the pointer-up / onTap round-trip (fixes P2 / P3 input races).
        if (!disabled) inputRef.current?.focus();
      }}
    >
      {prefix && !showRange ? (
        <EditorTooltip title={ariaLabel || scrubHint} side="left" delay={250}>
          <span
            data-inspector-part="label"
            aria-hidden="true"
            tabIndex={-1}
            {...(disabled ? {} : scrub)}
            className="inline-flex items-center shrink-0 cursor-ew-resize touch-none select-none pl-2.5 pr-1 text-[11px] font-mono uppercase tracking-wide text-neutral-400 transition-colors hover:text-neutral-200"
          >
            {prefix}
          </span>
        </EditorTooltip>
      ) : null}
      <BoundedNumberInput
        min={min}
        max={max}
        step={step}
        precision={precision}
        value={safeValue}
        placeholder={placeholder}
        onValueChange={onValueChange}
        onCommit={onCommit}
        onScrubStart={onScrubStart}
        onScrubEnd={onScrubEnd}
        ariaLabel={ariaLabel}
        inputRef={inputRef}
        disabled={disabled}
        scrubbable={!showRange}
        className={`h-full w-full min-w-0 bg-transparent text-[11px] font-mono tabular-nums text-neutral-100 outline-none disabled:cursor-not-allowed ${showRange ? "px-1.5 text-right cursor-text" : "px-2 cursor-ew-resize focus:cursor-text"}`}
      />
      {suffix ? (
        <span
          data-inspector-part="unit"
          aria-hidden="true"
          title={ariaLabel || scrubHint}
          {...(disabled || showRange ? {} : scrub)}
          className={`shrink-0 select-none text-[11px] font-mono text-neutral-400 ${showRange ? "pr-1.5" : "pr-2.5 cursor-ew-resize touch-none transition-colors hover:text-neutral-200"}`}
        >
          {suffix}
        </span>
      ) : null}
      {trailing ? (
        <span data-inspector-part="motion" className="flex shrink-0 items-center pr-1.5">
          {trailing}
        </span>
      ) : null}
    </div>
  );
  if (!showRange) return field;

  return (
    <div data-parameter-slider="" className={`flex min-w-0 items-center gap-1.5 ${disabled ? "opacity-40" : ""} ${className ?? ""}`}>
      {prefix && (
        <span aria-hidden="true" title={ariaLabel}
          className="max-w-[32%] shrink-0 truncate text-[10px] font-mono text-neutral-400">
          {prefix}
        </span>
      )}
      <ParameterRange testId={rangeTestId} {...{ value: safeValue, min, max, step, ariaLabel, disabled, onValueChange, onCommit, onScrubStart, onScrubEnd }} />
      {field}
    </div>
  );
}

ScrubField.propTypes = {
  prefix: PropTypes.node,
  suffix: PropTypes.node,
  value: PropTypes.number.isRequired,
  min: PropTypes.number.isRequired,
  max: PropTypes.number.isRequired,
  step: PropTypes.number,
  /** Decimal places kept on commit; 0 keeps the historical integer fields. */
  precision: PropTypes.number,
  onValueChange: PropTypes.func.isRequired,
  /** Called at the interaction boundary (scrub release / typed commit / arrow). */
  onCommit: PropTypes.func,
  onScrubStart: PropTypes.func,
  onScrubEnd: PropTypes.func,
  ariaLabel: PropTypes.string.isRequired,
  scrubHint: PropTypes.string,
  bare: PropTypes.bool,
  disabled: PropTypes.bool,
  showRange: PropTypes.bool,
  fieldClassName: PropTypes.string,
  rangeTestId: PropTypes.string,
  /** Optional control rendered inside the field, after the unit suffix. */
  trailing: PropTypes.node,
  className: PropTypes.string,
};
