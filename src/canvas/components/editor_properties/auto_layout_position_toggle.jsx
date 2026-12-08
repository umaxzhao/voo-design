import PropTypes from "prop-types";
import { useI18n } from "../../use_i18n.js";
import { sectionActionClass } from "./property_section.jsx";

/** Figma's absolute-position mark: a frame outline with an object in the corner. */
function AbsolutePositionIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <rect x="4.25" y="4.25" width="4.5" height="3.25" rx="0.5" fill="currentColor" />
    </svg>
  );
}

/** Ignore the parent's auto layout without changing the child's own layout. */
export default function AutoLayoutPositionToggle({ object, editAndCommit }) {
  const { t } = useI18n();
  const absolute = object.layoutPosition === "absolute";
  return (
    <button
      type="button"
      data-testid="editor-auto-layout-child-position"
      aria-label={t("editor.autoLayout.absolute")}
      aria-pressed={absolute}
      title={t(
        absolute ? "editor.autoLayout.flow" : "editor.autoLayout.absolute",
      )}
      onClick={() =>
        editAndCommit({ layoutPosition: absolute ? "flow" : "absolute" })
      }
      className={`${sectionActionClass} ${absolute ? "bg-[#a7ffd4]/10 !text-[#a7ffd4]" : ""}`}
    >
      <AbsolutePositionIcon />
    </button>
  );
}

AutoLayoutPositionToggle.propTypes = {
  object: PropTypes.object.isRequired,
  editAndCommit: PropTypes.func.isRequired,
};
