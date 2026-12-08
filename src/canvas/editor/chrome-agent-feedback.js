/** Agent feedback is interaction chrome: never artwork, selection or history. */
import { drawBotAvatar2d, hexToRgba, resolveBotIdentity } from "./chrome-bot-avatar.js";

const FALLBACK_ACCENT = "#E5B2FF";
const FOCUS_DURATION_MS = 1400;
const STATUS_MAX_WIDTH = 168;
const BORDER_CYCLE_MS = 3200;

let focus = null;
let cursor = null;
let generatingFrame = null;
let focusTimer;
let cursorTimer;
let animationFrame;
const botSelectionAccents = new Map();
const botAccentListeners = new Set();
let botAccentVersion = 0;

function notifyBotAccentListeners() {
  botAccentVersion += 1;
  for (const listener of botAccentListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

/** Assign a Bot's signature color to a selected node/Frame's selection border. */
export function setBotSelectionAccent({
  nodeId,
  color,
  bot,
  editor = hostEditor(),
} = {}) {
  if (!nodeId) return;
  const identity = resolveBotIdentity(bot);
  const accent = color || identity.color || FALLBACK_ACCENT;
  botSelectionAccents.set(nodeId, {
    nodeId,
    color: accent,
    bot: identity,
    editor,
  });
  notifyBotAccentListeners();
  repaint(editor);
}

/** Read the Bot accent assigned to a node/Frame, or null if none. */
export function getBotSelectionAccent(nodeId) {
  if (!nodeId) return null;
  return botSelectionAccents.get(nodeId) ?? null;
}

/** Clear one node's Bot accent (or all if nodeId is omitted). */
export function clearBotSelectionAccent(nodeId = null) {
  if (nodeId) {
    const prev = botSelectionAccents.get(nodeId);
    if (!prev) return;
    botSelectionAccents.delete(nodeId);
    notifyBotAccentListeners();
    repaint(prev.editor);
    return;
  }
  if (botSelectionAccents.size === 0) return;
  const editors = new Set();
  for (const entry of botSelectionAccents.values()) {
    if (entry.editor) editors.add(entry.editor);
  }
  botSelectionAccents.clear();
  notifyBotAccentListeners();
  for (const ed of editors) repaint(ed);
}

export function subscribeBotSelectionAccent(listener) {
  botAccentListeners.add(listener);
  return () => botAccentListeners.delete(listener);
}

export function getBotSelectionAccentVersion() {
  return botAccentVersion;
}

function hostEditor() {
  return typeof window === "undefined" ? null : window.__vooEditor;
}
function readDocument(editor) {
  return editor?.getDocument?.() ?? editor?.getDoc?.();
}
function ownsDocument(feedback, doc) {
  return !doc || !feedback?.canvasId || feedback.canvasId === doc.canvasId;
}
function repaint(editor) {
  editor?.requestRender?.();
}
function reducedMotion() {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}
function cancelFeedbackAnimationIfIdle() {
  if (!cursor && !focus && !generatingFrame && animationFrame !== undefined) {
    globalThis.cancelAnimationFrame?.(animationFrame);
    animationFrame = undefined;
  }
}
function scheduleFeedbackAnimation(editor) {
  if (animationFrame !== undefined || globalThis.document?.hidden) return;
  animationFrame = globalThis.requestAnimationFrame?.(() => {
    animationFrame = undefined;
    const activeEditor = editor ?? cursor?.editor ?? focus?.editor ?? generatingFrame?.editor;
    if (cursor || focus || generatingFrame) repaint(activeEditor);
  });
}
function createAnimatedBorderStrokeStyle(ctx, rx, ry, rw, rh, now, isReduced, fallbackAccent) {
  const phase = isReduced ? 0 : (now % BORDER_CYCLE_MS) / BORDER_CYCLE_MS;
  const angle = phase * Math.PI * 2 - Math.PI / 2;
  if (typeof ctx.createConicGradient === "function") {
    const grad = ctx.createConicGradient(angle, rx + rw / 2, ry + rh / 2);
    grad.addColorStop(0, "#a7ffd4");
    grad.addColorStop(0.18, "#b2ccff");
    grad.addColorStop(0.38, "#E5B2FF");
    grad.addColorStop(0.58, "rgba(229, 178, 255, 0.24)");
    grad.addColorStop(0.8, "rgba(167, 255, 212, 0.24)");
    grad.addColorStop(1, "#a7ffd4");
    return grad;
  }
  if (typeof ctx.createLinearGradient === "function") {
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;
    const radius = Math.max(1, Math.hypot(rw, rh) / 2);
    const dx = Math.cos(angle) * radius;
    const dy = Math.sin(angle) * radius;
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    grad.addColorStop(0, "#a7ffd4");
    grad.addColorStop(0.5, "#b2ccff");
    grad.addColorStop(1, "#E5B2FF");
    return grad;
  }
  return fallbackAccent;
}

/** Pick a natural starting point on the canvas (selection center or upper-center of doc). */
export function computeInitialAgentCursorPoint(editor = hostEditor()) {
  const doc = readDocument(editor);
  const nodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
  const selectedIds = typeof editor?.getSelectedIds === "function"
    ? editor.getSelectedIds()
    : [];
  if (Array.isArray(selectedIds) && selectedIds.length > 0) {
    const selected = nodes.filter((n) => selectedIds.includes(n.id));
    if (selected.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of selected) {
        const nx = Number(n.x) || 0;
        const ny = Number(n.y) || 0;
        const nw = Math.max(0, Number(n.width) || 0);
        const nh = Math.max(0, Number(n.height) || 0);
        if (nx < minX) minX = nx;
        if (ny < minY) minY = ny;
        if (nx + nw > maxX) maxX = nx + nw;
        if (ny + nh > maxY) maxY = ny + nh;
      }
      if (Number.isFinite(minX) && Number.isFinite(minY)) {
        return {
          x: (minX + maxX) / 2,
          y: minY + Math.min((maxY - minY) / 2, 36),
        };
      }
    }
  }
  const width = Number(doc?.width) || 1200;
  const height = Number(doc?.height) || 800;
  return {
    x: Math.round(width * 0.48),
    y: Math.round(height * 0.34),
  };
}

export function setAgentCursor({
  x,
  y,
  label,
  status = "",
  bot,
  mood = "working",
  active = true,
  durationMs = 3000,
  editor = hostEditor(),
  owner,
  drag,
  travelMs = 140,
} = {}) {
  if (!active || !Number.isFinite(x) || !Number.isFinite(y)) {
    clearAgentCursor(owner);
    return;
  }
  const identity = resolveBotIdentity(bot);
  const resolvedLabel = label && label !== "VOO" ? label : identity.codename;
  const previous = cursor && cursor.editor === editor ? cursorPosition(cursor) : { x, y };
  clearTimeout(cursorTimer);
  cursor = {
    x,
    y,
    label: resolvedLabel,
    status: typeof status === "string" ? status : "",
    bot: identity,
    accent: identity.color || FALLBACK_ACCENT,
    mood,
    owner,
    editor,
    drag,
    canvasId: readDocument(editor)?.canvasId,
    from: previous,
    timestamp: Date.now(),
    travelMs: reducedMotion() ? 0 : travelMs,
  };
  cursorTimer = setTimeout(() => clearAgentCursor(owner), durationMs);
  cursorTimer.unref?.();
  repaint(editor);
}

/** Update live status/mood on the active cursor without jumping its position. */
export function updateAgentCursorStatus(
  status,
  { mood = "thinking", bot, editor = hostEditor(), owner, durationMs = 30000 } = {},
) {
  if (cursor && (owner === undefined || cursor.owner === owner)) {
    const pos = cursorPosition(cursor);
    setAgentCursor({
      x: pos.x,
      y: pos.y,
      status,
      mood,
      bot: bot ?? cursor.bot,
      editor: cursor.editor ?? editor,
      owner: cursor.owner,
      durationMs,
      travelMs: 0,
    });
    return;
  }
  if (!editor) return;
  const point = computeInitialAgentCursorPoint(editor);
  setAgentCursor({
    x: point.x,
    y: point.y,
    status,
    mood,
    bot,
    editor,
    owner,
    durationMs,
    travelMs: 0,
  });
}

export function getAgentCursor(doc) {
  return ownsDocument(cursor, doc) ? cursor : null;
}

export function clearAgentCursor(owner) {
  if (owner !== undefined && cursor?.owner !== owner) return;
  const editor = cursor?.editor;
  cursor = null;
  clearTimeout(cursorTimer);
  cancelFeedbackAnimationIfIdle();
  repaint(editor);
}

export function setAgentGeneratingFrame(frame, options = {}) {
  const editor = options.editor ?? hostEditor();
  if (!frame || !Number.isFinite(frame.width) || frame.width <= 0 || !Number.isFinite(frame.height) || frame.height <= 0) {
    clearAgentGeneratingFrame(options.owner);
    return;
  }
  generatingFrame = {
    layerId: frame.id ?? null,
    x: Number(frame.x) || 0,
    y: Number(frame.y) || 0,
    width: frame.width,
    height: frame.height,
    cornerRadius: Number(frame.cornerRadius) || 0,
    editor,
    owner: options.owner,
    canvasId: readDocument(editor)?.canvasId,
  };
  repaint(editor);
}

export function getAgentGeneratingFrame(doc) {
  return ownsDocument(generatingFrame, doc) ? generatingFrame : null;
}

export function clearAgentGeneratingFrame(owner) {
  if (owner !== undefined && generatingFrame?.owner !== owner) return;
  const editor = generatingFrame?.editor;
  generatingFrame = null;
  cancelFeedbackAnimationIfIdle();
  repaint(editor);
}

export function setAgentFocusNode(node, status = "", options = {}) {
  const editor = options.editor ?? hostEditor();
  clearTimeout(focusTimer);
  if (!node) {
    clearAgentFocusNode(options.owner);
    return;
  }
  const identity = resolveBotIdentity(options.bot);
  const accent = identity.color || FALLBACK_ACCENT;
  const cleanStatus = typeof status === "string" ? status.replace(/^AI:\s*/, "") : "";
  const focusDurationMs = options.durationMs ?? FOCUS_DURATION_MS;
  focus = {
    layerId: node.id,
    x: node.x ?? 0,
    y: node.y ?? 0,
    width: node.width ?? 100,
    height: node.height ?? 100,
    status,
    accent,
    timestamp: Date.now(),
    durationMs: focusDurationMs,
    editor,
    owner: options.owner,
    canvasId: readDocument(editor)?.canvasId,
  };
  if (options.cursor !== false) {
    setAgentCursor({
      x: focus.x + focus.width / 2,
      y: focus.y,
      label: options.label ?? (cleanStatus || identity.codename),
      status: cleanStatus,
      bot: identity,
      mood: options.mood ?? "working",
      editor,
      owner: options.owner,
      durationMs: options.durationMs ?? 3000,
    });
  }
  focusTimer = setTimeout(() => clearAgentFocusNode(options.owner), focusDurationMs);
  focusTimer.unref?.();
  repaint(editor);
}

export function getAgentFocusNode(doc) {
  return ownsDocument(focus, doc) ? focus : null;
}

export function clearAgentFocusNode(owner) {
  if (owner !== undefined && focus?.owner !== owner) return;
  const editor = focus?.editor;
  focus = null;
  clearTimeout(focusTimer);
  cancelFeedbackAnimationIfIdle();
  repaint(editor);
}

function cursorPosition(value) {
  const fraction = value.travelMs ? Math.min(1, (Date.now() - value.timestamp) / value.travelMs) : 1;
  const eased = 1 - (1 - fraction) ** 3;
  return {
    x: value.from.x + (value.x - value.from.x) * eased,
    y: value.from.y + (value.y - value.from.y) * eased,
    moving: fraction < 1,
  };
}

function truncateText(ctx, text, maxWidth) {
  if (!text) return "";
  if (typeof ctx.measureText !== "function") return text;
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export function drawAgentGeneratingFrameOverlay(ctx, value, viewport, doc) {
  if (!value || !viewport) return;
  if (
    doc &&
    !doc.isCanvasRoot &&
    Math.abs(value.x) < 2 &&
    Math.abs(value.y) < 2 &&
    Math.abs(value.width - (doc.width || 0)) < 4 &&
    Math.abs(value.height - (doc.height || 0)) < 4
  ) {
    return;
  }
  const { zoom, panX, panY } = viewport;
  const rx = value.x * zoom + panX;
  const ry = value.y * zoom + panY;
  const rw = Math.max(0, value.width * zoom);
  const rh = Math.max(0, value.height * zoom);
  if (rw <= 0 || rh <= 0) return;

  const now = Date.now();
  const isReduced = reducedMotion();
  const radius = Math.max(0, (value.cornerRadius || 0) * zoom);

  ctx.save();
  ctx.strokeStyle = createAnimatedBorderStrokeStyle(ctx, rx, ry, rw, rh, now, isReduced, FALLBACK_ACCENT);
  ctx.lineWidth = 2;
  if (radius > 0 && typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, radius);
    ctx.stroke();
  } else {
    ctx.strokeRect(rx, ry, rw, rh);
  }
  ctx.restore();

  if (!isReduced) scheduleFeedbackAnimation(value.editor);
}

export function drawAgentFocusOverlay(ctx, value, viewport) {
  if (!value || !viewport) return;
  const { zoom, panX, panY } = viewport;
  const accent = value.accent || FALLBACK_ACCENT;
  const rx = value.x * zoom + panX;
  const ry = value.y * zoom + panY;
  const rw = Math.max(0, value.width * zoom);
  const rh = Math.max(0, value.height * zoom);
  const now = Date.now();
  const isReduced = reducedMotion();
  const elapsed = now - (value.timestamp ?? 0);
  const duration = value.durationMs || FOCUS_DURATION_MS;
  const fade = elapsed > duration - 350 ? Math.max(0, (duration - elapsed) / 350) : 1;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = hexToRgba(accent, 0.06);
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeStyle = createAnimatedBorderStrokeStyle(ctx, rx, ry, rw, rh, now, isReduced, accent);
  ctx.lineWidth = 2;
  ctx.strokeRect(rx, ry, rw, rh);

  // Subtle corner handles for a crisp design-tool authoring cue
  if (rw >= 12 && rh >= 12) {
    const size = 4;
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    const corners = [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
      ctx.strokeRect(cx - size / 2, cy - size / 2, size, size);
    }
  }
  ctx.restore();

  if (!isReduced && fade > 0) scheduleFeedbackAnimation(value.editor);
}

export function drawAgentCursorOverlay(ctx, value, viewport) {
  if (!value || !viewport) return;
  const now = Date.now();
  const isReduced = reducedMotion();
  const position = cursorPosition(value);
  const x = position.x * viewport.zoom + viewport.panX;
  const y = position.y * viewport.zoom + viewport.panY;
  const accent = value.accent || value.bot?.color || FALLBACK_ACCENT;
  const isThinking = value.mood === "thinking";
  const isActive = isThinking || value.mood === "working";

  ctx.save();

  // 1. Carried creation ghost while cursor glides to a new element
  if (value.drag && position.moving) {
    const { width, height, offsetX = 0, offsetY = 0 } = value.drag;
    ctx.strokeStyle = accent;
    ctx.fillStyle = hexToRgba(accent, 0.1);
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    const rect = [
      x - offsetX * viewport.zoom,
      y - offsetY * viewport.zoom,
      width * viewport.zoom,
      height * viewport.zoom,
    ];
    ctx.fillRect(...rect);
    ctx.strokeRect(...rect);
    ctx.setLineDash([]);
  }

  ctx.translate(x, y);

  // 2. Gentle pulsing halo around cursor tip while thinking
  if (isThinking && !isReduced) {
    const phase = (now % 1400) / 1400;
    const radius = 5 + phase * 14;
    ctx.save();
    ctx.strokeStyle = hexToRgba(accent, (1 - phase) * 0.55);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(1, 1, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Minimalist stemless dart pointer in the bot's signature color
  ctx.save();
  ctx.fillStyle = accent;
  ctx.strokeStyle = "#111113";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 15.5);
  ctx.lineTo(4.6, 11.4);
  ctx.lineTo(11.8, 10.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 4. Standalone Design Bot avatar + flat borderless status pill
  const botName = value.bot?.codename || "Voo";
  const rawStatus =
    value.status ||
    (value.label && value.label !== botName && value.label !== "VOO" ? value.label : "");
  const avatarX = 14;
  const avatarY = 9;
  const avatarSize = 28;

  drawBotAvatar2d(ctx, value.bot, {
    x: avatarX,
    y: avatarY,
    size: avatarSize,
    mood: value.mood || "idle",
    timeMs: now,
    reducedMotion: isReduced,
  });

  ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  const nameWidth =
    typeof ctx.measureText === "function"
      ? ctx.measureText(botName).width
      : botName.length * 7;
  ctx.font = "500 11px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  const statusText = rawStatus ? truncateText(ctx, rawStatus, STATUS_MAX_WIDTH) : "";
  const statusWidth = statusText
    ? typeof ctx.measureText === "function"
      ? ctx.measureText(statusText).width
      : statusText.length * 7
    : 0;
  const nameGap = statusText ? 5 : 0;
  const pillH = 26;
  const padX = 11;
  const pillW = Math.ceil(nameWidth + nameGap + statusWidth + padX * 2);
  const pillX = avatarX + avatarSize + 4;
  const pillY = avatarY + (avatarSize - pillH) / 2;

  ctx.save();
  ctx.fillStyle = "rgba(24, 24, 27, 0.94)";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
  } else {
    ctx.rect(pillX, pillY, pillW, pillH);
  }
  ctx.fill();
  ctx.restore();

  ctx.textBaseline = "middle";
  ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  ctx.fillStyle = accent;
  ctx.fillText(botName, pillX + padX, pillY + pillH / 2 + 0.5);
  if (statusText) {
    ctx.font = "500 11px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.fillStyle = "#F5F5F7";
    ctx.fillText(statusText, pillX + padX + nameWidth + nameGap, pillY + pillH / 2 + 0.5);
  }

  ctx.restore();

  // Keep animating smoothly while gliding or pulsing in thinking/working mood
  const needsFrame = position.moving || (isActive && !isReduced);
  if (needsFrame) scheduleFeedbackAnimation(value.editor);
}
