import PropTypes from "prop-types";
import { Switch } from "./ui/switch.jsx";

export { Switch };

/**
 * Compact toggle switch with an inline label, for the agent panel and
 * inspector rows. Always renders the shared Switch so every toggle in the
 * app has the same size, colours, focus ring and disabled behaviour.
 */
export default function Toggle({
  checked,
  onChange,
  label,
  hint = undefined,
  disabled = false,
  testId = undefined,
}) {
  return (
    <label
      title={hint}
      data-testid={testId}
      className={`nodrag flex cursor-pointer select-none items-center gap-2 text-[11px] font-mono ${
        disabled ? "cursor-not-allowed opacity-40" : ""
      }`}
    >
      <Switch
        checked={checked}
        onChange={onChange}
        label={label}
        disabled={disabled}
      />
      <span className="text-neutral-300">{label}</span>
    </label>
  );
}

Toggle.propTypes = {
  checked: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
  hint: PropTypes.string,
  disabled: PropTypes.bool,
  testId: PropTypes.string,
};
