import PropTypes from "prop-types";
import { botArtwork } from "../../agent/bot_artwork.js";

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
  const art = botArtwork({ shape, color, eyeStyle, eyeColor, codename: profile.codename });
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
      <path d={art.body} fill={art.color} />
      <path d={art.visor} fill={art.visorColor} />
      <g transform={`translate(${art.dx} ${art.dy})`}>
        <path
          className={eyeAnimClass}
          d={art.eyes}
          fill={art.sleepy ? "none" : art.eyeColor}
          stroke={art.sleepy ? art.eyeColor : "none"}
          strokeWidth={3.6}
          strokeLinecap="round"
        />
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
