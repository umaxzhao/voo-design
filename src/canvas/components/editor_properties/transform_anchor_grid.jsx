/** 3x3 reference point grid selector for transform positioning and pinning. */

import PropTypes from "prop-types";
import { ANCHOR_KEYS } from "../../editor/scene_geometry.js";
import EditorTooltip from "../editor_tooltip.jsx";

/**
 * The 3×3 reference-point selector: the anchor is the point of the box that
 * numeric X/Y edits position and that W/H edits keep pinned (Figma/Photopea
 * semantics). It lives in component state only — a session preference, never
 * serialised into the document.
 */
const GRID_SIZE = 3;

export default function AnchorPointGrid({ value, onChange, label }) {
  const activeKey = ANCHOR_KEYS.includes(value) ? value : ANCHOR_KEYS[0];

  // APG radio group on a 3x3 grid: arrows move spatially (wrapping at the
  // edges), Home/End jump to the first/last corner, and only the selected
  // radio is a Tab stop.
  const handleKeyDown = (event) => {
    const index = ANCHOR_KEYS.indexOf(activeKey);
    const row = Math.floor(index / GRID_SIZE);
    const col = index % GRID_SIZE;
    let next;
    switch (event.key) {
      case "ArrowRight":
        next = row * GRID_SIZE + ((col + 1) % GRID_SIZE);
        break;
      case "ArrowLeft":
        next = row * GRID_SIZE + ((col - 1 + GRID_SIZE) % GRID_SIZE);
        break;
      case "ArrowDown":
        next = ((row + 1) % GRID_SIZE) * GRID_SIZE + col;
        break;
      case "ArrowUp":
        next = ((row - 1 + GRID_SIZE) % GRID_SIZE) * GRID_SIZE + col;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = ANCHOR_KEYS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(ANCHOR_KEYS[next]);
    event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      title={label}
      onKeyDown={handleKeyDown}
      className="grid shrink-0 h-14 w-14 grid-cols-3 content-center items-center justify-items-center rounded-xl bg-neutral-800 p-2"
    >
      {ANCHOR_KEYS.map((key) => {
        const isSelected = activeKey === key;
        return (
          <EditorTooltip title={`${label} ${key}`} key={key}>
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              aria-label={`${label} ${key}`}
              title={`${label} ${key}`}
              onClick={() => onChange(key)}
              className={`relative flex h-3.5 w-3.5 items-center justify-center rounded-full before:absolute before:-inset-1 before:content-[''] transition-all ${
                isSelected ? "cursor-default" : "cursor-pointer hover:scale-125"
              }`}
            >
              <span
                className={`rounded-full transition-all ${
                  isSelected
                    ? "h-1.5 w-1.5 bg-[#a7ffd4]"
                    : "h-1 w-1 bg-neutral-600 hover:bg-neutral-300"
                }`}
              />
            </button>
          </EditorTooltip>
        );
      })}
    </div>
  );
}

AnchorPointGrid.propTypes = {
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
};
