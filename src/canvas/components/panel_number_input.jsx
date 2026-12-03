import { forwardRef, useImperativeHandle, useRef } from "react";
import PropTypes from "prop-types";
import { useScrubDrag } from "./use_scrub_drag.js";
import { snapToStep } from "../editor/scrub_math.js";

/** Native numeric editors keep their typing handlers. Drag previews the number
 * in place and applies the field's existing command once on release. */
const PanelNumberInput = forwardRef(function PanelNumberInput({
  onScrubCommit, min, max, step, snapStepOnShift, readOnly, disabled, className = "", ...props
}, forwardedRef) {
  const input = useRef(null);
  const start = useRef("");
  const last = useRef(null);
  useImperativeHandle(forwardedRef, () => input.current, []);
  const increment = step === "any" ? 0.1 : Number(step) || 1;
  const scrub = useScrubDrag({
    getStartValue(event) {
      start.current = event.currentTarget.value;
      last.current = null;
      return Number(start.current) || 0;
    },
    step: increment,
    snapStepOnShift,
    min: min == null ? undefined : Number(min),
    max: max == null ? undefined : Number(max),
    onTap: () => input.current?.focus(),
    onScrub(next) {
      const snapped = step === "any" ? next : snapToStep(next, increment);
      const value = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, snapped));
      last.current = value;
      input.current.value = String(value);
    },
    onScrubEnd() {
      if (last.current !== null && last.current !== Number(start.current)) {
        onScrubCommit?.(last.current);
      } else if (input.current) {
        input.current.value = start.current;
      }
    },
    onScrubCancel() {
      if (input.current) input.current.value = start.current;
    },
  });
  return <input {...props} type="number" ref={input}
    min={min} max={max} step={step} readOnly={readOnly} disabled={disabled}
    {...(disabled || readOnly ? {} : scrub)}
    className={`${className} ${disabled || readOnly ? "" : "cursor-ew-resize touch-pan-y"}`}
  />;
});

const numberProp = PropTypes.oneOfType([PropTypes.string, PropTypes.number]);
PanelNumberInput.propTypes = {
  onScrubCommit: PropTypes.func,
  min: numberProp,
  max: numberProp,
  step: numberProp,
  snapStepOnShift: PropTypes.number,
  className: PropTypes.string,
  disabled: PropTypes.bool,
  readOnly: PropTypes.bool,
};
export default PanelNumberInput;
