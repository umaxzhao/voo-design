import PropTypes from "prop-types";

const SHAPE_PATHS = {
  squircle:
    "M 32 4 C 52 4 60 12 60 32 C 60 52 52 60 32 60 C 12 60 4 52 4 32 C 4 12 12 4 32 4 Z",
  blob:
    "M 32 7 C 50 7 59 15 58 31 C 57 46 47 56 32 56 C 17 56 7 46 6 31 C 5 15 14 7 32 7 Z",
  ghost:
    "M 32 6 C 48 6 54 16 54 32 L 54 54 C 54 57 50 58 48 55.5 C 46 53 43 53 41 55.5 C 39 58 35 58 33 55.5 C 32.3 54.7 31.7 54.7 31 55.5 C 29 58 25 58 23 55.5 C 21 53 18 53 16 55.5 C 14 58 10 57 10 54 L 10 32 C 10 16 16 6 32 6 Z",
  triangle:
    "M 14 14.5 C 14 8.5 20.5 5 25.8 8 L 53.5 25.5 C 58.6 28.7 58.6 35.3 53.5 38.5 L 25.8 56 C 20.5 59 14 55.5 14 49.5 Z",
  hexagon:
    "M 28.5 5.8 C 30.7 4.5 33.3 4.5 35.5 5.8 L 53.5 16.2 C 55.7 17.5 57 19.8 57 22.3 L 57 41.7 C 57 44.2 55.7 46.5 53.5 47.8 L 35.5 58.2 C 33.3 59.5 30.7 59.5 28.5 58.2 L 10.5 47.8 C 8.3 46.5 7 44.2 7 41.7 L 7 22.3 C 7 19.8 8.3 17.5 10.5 16.2 Z",
};

function BotEyes({ eyeStyle, eyeColor, shape }) {
  const dx = shape === "triangle" ? -3.5 : 0;
  const dy = shape === "ghost" ? -1 : 0;

  if (eyeStyle === "angled") {
    return (
      <>
        <rect
          x={21 + dx}
          y={21 + dy}
          width="5.2"
          height="15"
          rx="2.6"
          fill={eyeColor}
          transform={`rotate(-14 ${23.6 + dx} ${28.5 + dy})`}
        />
        <rect
          x={37.8 + dx}
          y={21 + dy}
          width="5.2"
          height="15"
          rx="2.6"
          fill={eyeColor}
          transform={`rotate(14 ${40.4 + dx} ${28.5 + dy})`}
        />
      </>
    );
  }

  if (eyeStyle === "sleepy") {
    return (
      <>
        <path
          d={`M ${19.5 + dx} ${29 + dy} Q ${23.5 + dx} ${33.5 + dy} ${27.5 + dx} ${29 + dy}`}
          fill="none"
          stroke={eyeColor}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d={`M ${36.5 + dx} ${29 + dy} Q ${40.5 + dx} ${33.5 + dy} ${44.5 + dx} ${29 + dy}`}
          fill="none"
          stroke={eyeColor}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      </>
    );
  }

  if (eyeStyle === "square") {
    return (
      <>
        <rect x={21 + dx} y={27.5 + dy} width="6" height="6" rx="1.2" fill={eyeColor} />
        <rect x={37 + dx} y={27.5 + dy} width="6" height="6" rx="1.2" fill={eyeColor} />
      </>
    );
  }

  return (
    <>
      <circle cx={24 + dx} cy={29 + dy} r="3.5" fill={eyeColor} />
      <circle cx={40 + dx} cy={29 + dy} r="3.5" fill={eyeColor} />
    </>
  );
}

BotEyes.propTypes = {
  eyeStyle: PropTypes.string.isRequired,
  eyeColor: PropTypes.string.isRequired,
  shape: PropTypes.string.isRequired,
};

/**
 * Geometric Design Bot character SVG.
 * Renders each bot's unique silhouette, signature color, and expressive eyes.
 */
export default function DesignBotAvatar({
  bot,
  size = 32,
  mood = "idle",
  animated = false,
  className = "",
}) {
  const profile = bot?.bot ?? bot ?? {};
  const shape = profile.shape || "squircle";
  const color = profile.color || "#9B5CFF";
  const eyeStyle = profile.eyeStyle || "angled";
  const eyeColor = profile.eyeColor || "#FFFFFF";
  const eyeAnimClass =
    mood === "thinking"
      ? "voo-bot-eyes-thinking"
      : animated
        ? "voo-bot-eyes-blink"
        : "";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 select-none ${animated ? "voo-bot-float" : ""} ${className}`}
    >
      {shape === "circle" ? (
        <circle cx="32" cy="32" r="27" fill={color} />
      ) : (
        <path d={SHAPE_PATHS[shape] || SHAPE_PATHS.squircle} fill={color} />
      )}
      <g className={eyeAnimClass}>
        <BotEyes eyeStyle={eyeStyle} eyeColor={eyeColor} shape={shape} />
      </g>
    </svg>
  );
}

DesignBotAvatar.propTypes = {
  bot: PropTypes.object,
  size: PropTypes.number,
  // "happy" is the dock's just-returned mood; it renders like idle until it
  // gets its own animation.
  mood: PropTypes.oneOf(["idle", "thinking", "happy"]),
  animated: PropTypes.bool,
  className: PropTypes.string,
};
