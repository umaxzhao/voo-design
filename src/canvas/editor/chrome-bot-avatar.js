/**
 * Canvas 2D renderer for the 7 geometric Design Bot avatars.
 * Mirrors the exact 64x64 silhouettes and expressive eyes from
 * `src/canvas/components/agent-panel/design_bot_avatar.jsx` so the
 * on-canvas Agent cursor always matches the active Design Bot.
 */

import { botArtwork } from "../agent/bot_artwork.js";
import { getActiveDesignBot } from "../../shared/agent_persona.js";

const DEFAULT_BOT = Object.freeze({
  id: "general",
  codename: "Voo",
  shape: "squircle",
  color: "#A640FF",
  eyeStyle: "angled",
  eyeColor: "#FFFFFF",
});

const pathCache = new Map();

function getShapePath2D(d) {
  if (typeof globalThis.Path2D !== "function") return null;
  let cached = pathCache.get(d);
  if (!cached) {
    cached = new globalThis.Path2D(d);
    pathCache.set(d, cached);
  }
  return cached;
}

/** Normalize a persona object or bot profile into a flat avatar descriptor. */
export function resolveBotIdentity(bot) {
  let source = bot;
  if (!source) {
    try {
      source = getActiveDesignBot();
    } catch {
      source = null;
    }
  }
  const profile = source?.bot ?? source ?? {};
  return {
    isCustom: source?.isCustom === true,
    id: source?.id || profile.id || DEFAULT_BOT.id,
    codename: profile.codename || DEFAULT_BOT.codename,
    shape: profile.shape || DEFAULT_BOT.shape,
    color: profile.color || DEFAULT_BOT.color,
    eyeStyle: profile.eyeStyle || DEFAULT_BOT.eyeStyle,
    eyeColor: profile.eyeColor || DEFAULT_BOT.eyeColor,
  };
}

/** Convert a #RRGGBB hex color into an rgba(...) string for canvas tints/halos. */
export function hexToRgba(hex, alpha) {
  if (typeof hex !== "string") return `rgba(155, 92, 255, ${alpha})`;
  const match = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!match) return `rgba(155, 92, 255, ${alpha})`;
  const value = parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Draw the Design Bot avatar onto a 2D canvas context at (x, y) with side `size`. */
export function drawBotAvatar2d(
  ctx,
  bot,
  { x = 0, y = 0, size = 18, mood = "idle", timeMs = 0, reducedMotion = false } = {},
) {
  const identity = resolveBotIdentity(bot);
  const scale = size / 64;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const art = botArtwork(identity);
  const body = getShapePath2D(art.body);
  ctx.fillStyle = art.color;
  if (body) {
    ctx.fill(body);
    ctx.fillStyle = art.accent;
    ctx.fill(getShapePath2D(art.mark));
    const glance = !reducedMotion && mood === "thinking" ? Math.sin(timeMs / 260) * 2 : 0;
    ctx.translate(art.x + glance, art.y);
    ctx.scale(art.direction, 1);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill(getShapePath2D(art.eye));
    ctx.fillStyle = "#000000";
    ctx.fill(getShapePath2D(art.pupil));
  } else {
    ctx.beginPath();
    ctx.arc(32, 32, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(32, 29, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#000000";
    ctx.beginPath();
    ctx.arc(28, 29, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
