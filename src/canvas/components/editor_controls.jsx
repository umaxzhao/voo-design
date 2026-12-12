import PropTypes from "prop-types";
import { Switch } from "./ui/switch.jsx";

export const controlClass =
  "w-full rounded-lg bg-transparent px-0 py-1 text-[11px] leading-relaxed text-neutral-200 outline-none transition-colors placeholder:text-neutral-400";

export function EditorField({ label, children, compact = false }) {
  return (
    <label className={compact ? "block min-w-0" : "block"}>
      <span className="mb-1.5 block text-[9px] font-medium uppercase tracking-[0.12em] text-neutral-500">
        {label}
      </span>
      {children}
    </label>
  );
}

EditorField.propTypes = {
  label: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
  compact: PropTypes.bool,
};

export function InlineToggle({ label, checked, onChange, title = undefined }) {
  return (
    <label
      title={title ?? label}
      className="group/toggle flex shrink-0 cursor-pointer items-center gap-1.5"
    >
      <Switch checked={checked} onChange={onChange} label={label} />
      <span className="whitespace-nowrap text-[10px] text-neutral-500">
        {label}
      </span>
    </label>
  );
}

InlineToggle.propTypes = {
  label: PropTypes.string.isRequired,
  checked: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
  title: PropTypes.string,
};
