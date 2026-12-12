import PropTypes from "prop-types";
import { useRef } from "react";
import { useI18n } from "../use_i18n.js";
import { PICKER_LABEL_CLASS } from "./picker_label.js";

/** Grid-aware roving index for the preset swatches. */
export function nextSwatchIndex(key, index, count, columns = 9) {
  if (count <= 0) return -1;
  switch (key) {
    case "ArrowRight": return (index + 1) % count;
    case "ArrowLeft": return (index - 1 + count) % count;
    case "ArrowDown": return (index + columns) % count;
    case "ArrowUp": return (index - columns + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return index;
  }
}

export const DEFAULT_SWATCHES = [
  "#000000",
  "#FFFFFF",
  "#F3F4F6",
  "#9CA3AF",
  "#4B5563",
  "#1F2937",
  "#EF4444",
  "#F97316",
  "#F59E0B",
  "#10B981",
  "#06B6D4",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#EC4899",
  "#F43F5E",
  "#84CC16",
  "#14B8A6",
];

export function SwatchGrid({ onSelectColor, swatches = DEFAULT_SWATCHES }) {
  const { t } = useI18n();
  const gridRef = useRef(null);
  const columns = 9;

  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <span className={PICKER_LABEL_CLASS}>{t("editor.colorPicker.presets")}</span>
      <div
        ref={gridRef}
        onKeyDown={(event) => {
          const buttons = [...(gridRef.current?.querySelectorAll("button:not(:disabled)") ?? [])];
          const index = buttons.indexOf(document.activeElement);
          if (index < 0) return;
          const next = nextSwatchIndex(event.key, index, buttons.length, columns);
          if (next === index) return;
          event.preventDefault();
          buttons[next]?.focus();
        }}
        className="grid grid-cols-9 gap-1.5"
      >
        {swatches.map((color, index) => (
          <button
            key={`${color}-${index}`}
            type="button"
            onClick={() => onSelectColor(color)}
            aria-label={t("editor.colorPicker.colorSwatch", { color })}
            style={{ backgroundColor: color }}
            className="h-5 w-5 rounded-full transition-transform hover:scale-110 active:scale-95"
          />
        ))}
      </div>
    </div>
  );
}

SwatchGrid.propTypes = {
  onSelectColor: PropTypes.func.isRequired,
  swatches: PropTypes.arrayOf(PropTypes.string),
};
