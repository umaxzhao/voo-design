import PropTypes from "prop-types";

/**
 * Custom vector icons for the stroke properties panel:
 * - strokeSide: top, right, bottom, left
 * - strokeLinejoin: miter, round, bevel
 * - strokeLinecap: butt, round, square
 * - strokeDash: solid, dashed, dotted, custom
 * - pen anchor editing: corner, smooth, delete
 *
 * Each glyph is authored on a 16x16 icon grid using stroke="currentColor".
 */

const SIDE_LINE = {
  top: { x1: 3, y1: 3, x2: 13, y2: 3 },
  right: { x1: 13, y1: 3, x2: 13, y2: 13 },
  bottom: { x1: 3, y1: 13, x2: 13, y2: 13 },
  left: { x1: 3, y1: 3, x2: 3, y2: 13 },
};

export function StrokeSideIcon({ side, size = 15 }) {
  const line = SIDE_LINE[side] ?? SIDE_LINE.top;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-stroke-side={side}
    >
      <rect
        x="3"
        y="3"
        width="10"
        height="10"
        rx="1"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="1.5 1.5"
        opacity="0.32"
      />
      <line
        x1={line.x1}
        y1={line.y1}
        x2={line.x2}
        y2={line.y2}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

StrokeSideIcon.propTypes = {
  side: PropTypes.oneOf(["top", "right", "bottom", "left"]).isRequired,
  size: PropTypes.number,
};

/** Figma-style two-track circular-knob icon for advanced stroke settings. */
export function StrokeSettingsIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-stroke-settings="true"
    >
      <line x1="2.5" y1="5.5" x2="4.5" y2="5.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <circle cx="6.5" cy="5.5" r="2" stroke="currentColor" strokeWidth="1.35" />
      <line x1="8.5" y1="5.5" x2="13.5" y2="5.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <line x1="2.5" y1="10.5" x2="7.5" y2="10.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <circle cx="9.5" cy="10.5" r="2" stroke="currentColor" strokeWidth="1.35" />
      <line x1="11.5" y1="10.5" x2="13.5" y2="10.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

StrokeSettingsIcon.propTypes = {
  size: PropTypes.number,
};

const JOIN_PATHS = {
  miter: {
    fill: "M 2.5 13.5 V 2.5 H 13.5 V 8 H 8 V 13.5 Z",
    outer: "M 2.5 13.5 V 2.5 H 13.5",
    inner: "M 8 13.5 V 8 H 13.5",
  },
  round: {
    fill: "M 2.5 13.5 V 7.5 A 5 5 0 0 1 7.5 2.5 H 13.5 V 8 H 9 A 1 1 0 0 0 8 9 V 13.5 Z",
    outer: "M 2.5 13.5 V 7.5 A 5 5 0 0 1 7.5 2.5 H 13.5",
    inner: "M 8 13.5 V 9 A 1 1 0 0 1 9 8 H 13.5",
  },
  bevel: {
    fill: "M 2.5 13.5 V 6.5 L 6.5 2.5 H 13.5 V 8 H 8 V 13.5 Z",
    outer: "M 2.5 13.5 V 6.5 L 6.5 2.5 H 13.5",
    inner: "M 8 13.5 V 8 H 13.5",
  },
};

export function StrokeJoinIcon({ join, size = 15 }) {
  const geom = JOIN_PATHS[join] ?? JOIN_PATHS.miter;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-stroke-join={join}
    >
      <path d={geom.fill} fill="currentColor" fillOpacity="0.16" />
      <path
        d={geom.outer}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin={join}
        strokeLinecap="round"
      />
      <path
        d={geom.inner}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin={join}
        strokeLinecap="round"
      />
      <path
        d="M 5.25 13.5 V 5.25 H 13.5"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeDasharray="1.5 1.5"
        opacity="0.4"
      />
      <circle cx="5.25" cy="5.25" r="1.1" fill="currentColor" />
    </svg>
  );
}

StrokeJoinIcon.propTypes = {
  join: PropTypes.oneOf(["miter", "round", "bevel"]).isRequired,
  size: PropTypes.number,
};

const CAP_PATHS = {
  butt: {
    fill: "M 2 4.5 H 9.5 V 11.5 H 2 Z",
    outline: "M 2 4.5 H 9.5 V 11.5 H 2",
  },
  round: {
    fill: "M 2 4.5 H 9.5 A 3.5 3.5 0 0 1 9.5 11.5 H 2 Z",
    outline: "M 2 4.5 H 9.5 A 3.5 3.5 0 0 1 9.5 11.5 H 2",
  },
  square: {
    fill: "M 2 4.5 H 13 V 11.5 H 2 Z",
    outline: "M 2 4.5 H 13 V 11.5 H 2",
  },
};

export function StrokeCapIcon({ cap, size = 15 }) {
  const geom = CAP_PATHS[cap] ?? CAP_PATHS.butt;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-stroke-cap={cap}
    >
      <path d={geom.fill} fill="currentColor" fillOpacity="0.16" />
      <path
        d={geom.outline}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="2"
        y1="8"
        x2="9.5"
        y2="8"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap={cap}
        opacity="0.45"
      />
      <circle cx="9.5" cy="8" r="1.35" fill="currentColor" />
    </svg>
  );
}

StrokeCapIcon.propTypes = {
  cap: PropTypes.oneOf(["butt", "round", "square"]).isRequired,
  size: PropTypes.number,
};

export function StrokeDashIcon({ dash, size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-stroke-dash={dash}
    >
      {dash === "solid" && (
        <line
          x1="2"
          y1="8"
          x2="14"
          y2="8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      )}
      {dash === "dashed" && (
        <>
          <line x1="2" y1="8" x2="4.75" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="butt" />
          <line x1="6.6" y1="8" x2="9.4" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="butt" />
          <line x1="11.25" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="butt" />
        </>
      )}
      {dash === "dotted" && (
        <>
          <circle cx="2.75" cy="8" r="1.15" fill="currentColor" />
          <circle cx="6.25" cy="8" r="1.15" fill="currentColor" />
          <circle cx="9.75" cy="8" r="1.15" fill="currentColor" />
          <circle cx="13.25" cy="8" r="1.15" fill="currentColor" />
        </>
      )}
      {dash === "custom" && (
        <>
          <line x1="2" y1="8" x2="5.5" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="8" cy="8" r="1.15" fill="currentColor" />
          <line x1="10.5" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

StrokeDashIcon.propTypes = {
  dash: PropTypes.oneOf(["solid", "dashed", "dotted", "custom"]).isRequired,
  size: PropTypes.number,
};

export function PenAnchorIcon({ type, size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-pen-anchor={type}
    >
      {type === "corner" && (
        <>
          <path
            d="M 2.5 13 L 8 4.5 L 13.5 13"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="miter"
          />
          <rect
            x="6.5"
            y="3"
            width="3"
            height="3"
            fill="currentColor"
            stroke="none"
          />
        </>
      )}
      {type === "smooth" && (
        <>
          <path
            d="M 2.5 12.5 C 4.5 5.5, 11.5 5.5, 13.5 12.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <line
            x1="3"
            y1="6.8"
            x2="13"
            y2="6.8"
            stroke="currentColor"
            strokeWidth="0.8"
            strokeDasharray="1 1"
            opacity="0.65"
          />
          <circle cx="3" cy="6.8" r="1" fill="currentColor" />
          <circle cx="13" cy="6.8" r="1" fill="currentColor" />
          <rect
            x="6.5"
            y="5.3"
            width="3"
            height="3"
            fill="currentColor"
            stroke="none"
          />
        </>
      )}
      {type === "delete" && (
        <>
          <rect
            x="3"
            y="4.5"
            width="5.5"
            height="5.5"
            rx="0.75"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <line
            x1="10.5"
            y1="7.25"
            x2="14.5"
            y2="7.25"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}

PenAnchorIcon.propTypes = {
  type: PropTypes.oneOf(["corner", "smooth", "delete"]).isRequired,
  size: PropTypes.number,
};
