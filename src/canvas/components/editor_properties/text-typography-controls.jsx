/** Compact inspector-aligned controls for typography (matching Transform/Appearance). */
import PropTypes from "prop-types";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import ScrubField from "../scrub_field.jsx";
import MixedField from "./mixed_field.jsx";
import { loadEditorPanelSectionState, toggleEditorPanelSectionState } from "../editor_panel_preferences.js";

export const TYPE_ICON_PROPS = { size: 13, strokeWidth: 1.5, "aria-hidden": true };

export function TextField({ label, children, className = "" }) {
  return (
    <div data-typography-field role="group" aria-label={label} className={`min-w-0 ${className}`}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
TextField.propTypes = {
  label: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
  className: PropTypes.string,
};

export function TextMetricField({
  label,
  icon: Icon,
  unit,
  value,
  min,
  max,
  step = 1,
  precision = 0,
  mixed = false,
  onChange,
  onCommit,
  ariaLabel = label,
  scrubHint,
}) {
  const icon = <Icon {...TYPE_ICON_PROPS} data-typography-icon="" />;
  return (
    <TextField label={label}>
      {mixed ? (
        <MixedField
          label={icon}
          suffix={unit}
          min={min}
          max={max}
          precision={precision}
          ariaLabel={ariaLabel}
          onValueChange={onChange}
          commitNow={onCommit}
        />
      ) : (
        <ScrubField
          prefix={icon}
          suffix={unit}
          min={min}
          max={max}
          step={step}
          precision={precision}
          value={value}
          onValueChange={onChange}
          onCommit={onCommit}
          ariaLabel={ariaLabel}
          scrubHint={scrubHint}
          className="max-sm:h-11"
        />
      )}
    </TextField>
  );
}
TextMetricField.propTypes = {
  label: PropTypes.string.isRequired,
  icon: PropTypes.elementType.isRequired,
  unit: PropTypes.string.isRequired,
  value: PropTypes.number.isRequired,
  min: PropTypes.number.isRequired,
  max: PropTypes.number.isRequired,
  step: PropTypes.number,
  precision: PropTypes.number,
  mixed: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  onCommit: PropTypes.func,
  ariaLabel: PropTypes.string,
  scrubHint: PropTypes.string,
};

export function TextSegmentedGroup({ children, className = "" }) {
  return (
    <div className={`flex h-7 items-center gap-0.5 rounded-xl bg-neutral-800 p-0.5 max-sm:h-11 ${className}`}>
      {children}
    </div>
  );
}
TextSegmentedGroup.propTypes = {
  children: PropTypes.node.isRequired,
  className: PropTypes.string,
};

export function TextToggleButton({ active, onClick, label, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-inspector-control="toggle"
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={`flex h-full min-w-0 flex-1 items-center justify-center rounded-lg px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${active ? "bg-white/15 text-neutral-100" : "text-neutral-400 hover:text-neutral-200"}`}
    >
      {children}
    </button>
  );
}
TextToggleButton.propTypes = {
  active: PropTypes.bool.isRequired,
  onClick: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

export function TextOptionsDisclosure({ storageKey, title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(() => loadEditorPanelSectionState()[storageKey] ?? defaultOpen);
  const contentId = useId();
  return (
    <div className="pt-0.5">
      <button
        type="button"
        onClick={() => setOpen(toggleEditorPanelSectionState(storageKey, open))}
        aria-expanded={open}
        aria-controls={contentId}
        title={title}
        className="flex h-6 w-full items-center gap-1.5 rounded-lg text-left text-[11px] text-neutral-400 transition-colors max-sm:h-10 hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      >
        <ChevronDown {...TYPE_ICON_PROPS} className={`shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} />
        <span>{title}</span>
      </button>
      <div id={contentId} hidden={!open} className="space-y-1.5 pt-1.5">{children}</div>
    </div>
  );
}
TextOptionsDisclosure.propTypes = {
  storageKey: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  defaultOpen: PropTypes.bool,
  children: PropTypes.node.isRequired,
};
