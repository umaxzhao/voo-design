import PropTypes from "prop-types";
import { VOO_BRAND_MARK_PATH, VOO_BRAND_MARK_VIEW_BOX } from "../../shared/voo_brand_mark.js";

/** Canonical VOO brand hexagon logo with inscribed triangle & circle */
export default function VooBrandLogo({ className = "size-5 text-black" }) {
  return (
    <svg
      className={className}
      viewBox={VOO_BRAND_MARK_VIEW_BOX}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d={VOO_BRAND_MARK_PATH}
        fill="currentColor"
      />
    </svg>
  );
}

VooBrandLogo.propTypes = { className: PropTypes.string };
