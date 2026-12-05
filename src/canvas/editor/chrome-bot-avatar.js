/**
 * Canvas 2D renderer for the 7 geometric Design Bot avatars.
 * Mirrors the exact 64x64 silhouettes and expressive eyes from
 * `src/canvas/components/agent-panel/design_bot_avatar.jsx` so the
 * on-canvas Agent cursor always matches the active Design Bot.
 */

import { getActiveDesignBot } from "../../shared/agent_persona.js";

const DEFAULT_BOT = Object.freeze({
  id: "general",
  codename: "Voo",
  shape: "squircle",
  color: "#E5B2FF",
  eyeStyle: "angled",
  eyeColor: "#181818",
});

const SHAPE_PATHS = Object.freeze({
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
});

const pathCache = new Map();

function getShapePath2D(shape) {
  if (typeof globalThis.Path2D !== "function") return null;
  const d = SHAPE_PATHS[shape] || SHAPE_PATHS.squircle;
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

  // 1. Silhouette
  ctx.fillStyle = identity.color;
  if (identity.shape === "circle") {
    ctx.beginPath();
    ctx.arc(32, 32, 27, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const path = getShapePath2D(identity.shape);
    if (path) {
      ctx.fill(path);
    } else {
      ctx.beginPath();
      ctx.arc(32, 32, 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Expressive eyes (subtle horizontal glance when thinking)
  const glance =
    !reducedMotion && mood === "thinking"
      ? Math.sin(timeMs / 260) * 2.4
      : 0;
  const dx = (identity.shape === "triangle" ? -3.5 : 0) + glance;
  const dy = identity.shape === "ghost" ? -1 : 0;

  ctx.fillStyle = identity.eyeColor;
  ctx.strokeStyle = identity.eyeColor;

  if (identity.eyeStyle === "angled") {
    const drawBar = (cx, cy, deg) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(-2.6, -7.5, 5.2, 15, 2.6);
      } else {
        ctx.rect(-2.6, -7.5, 5.2, 15);
      }
      ctx.fill();
      ctx.restore();
    };
    drawBar(23.6 + dx, 28.5 + dy, -14);
    drawBar(40.4 + dx, 28.5 + dy, 14);
  } else if (identity.eyeStyle === "sleepy") {
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(19.5 + dx, 29 + dy);
    ctx.quadraticCurveTo(23.5 + dx, 33.5 + dy, 27.5 + dx, 29 + dy);
    ctx.moveTo(36.5 + dx, 29 + dy);
    ctx.quadraticCurveTo(40.5 + dx, 33.5 + dy, 44.5 + dx, 29 + dy);
    ctx.stroke();
  } else if (identity.eyeStyle === "square") {
    const drawSquare = (sx, sy) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(sx, sy, 6, 6, 1.2);
      } else {
        ctx.rect(sx, sy, 6, 6);
      }
      ctx.fill();
    };
    drawSquare(21 + dx, 27.5 + dy);
    drawSquare(37 + dx, 27.5 + dy);
  } else {
    ctx.beginPath();
    ctx.arc(24 + dx, 29 + dy, 3.5, 0, Math.PI * 2);
    ctx.arc(40 + dx, 29 + dy, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
