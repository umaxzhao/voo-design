/**
 * Agent Persona & Name Themes.
 *
 * Provides:
 * - Curated name themes (Default, Artists, Philosophers, Inventors, Custom)
 * - 8 distinct agent identity colors (matching tokens.cjs AGENT_IDENTITY_COLORS)
 * - Built-in personas (Auto, Designer, Art Director, etc.)
 * - Prompt injection formatter with 300-char word-boundary limit
 * - Sequential name/color allocator for Agent canvas nodes
 */

import { getSetting, setSetting } from "./settings.js";

export const AGENT_NAME_THEME_STORAGE_KEY = "voo.agent.nameTheme";
export const AGENT_DEFAULT_NAME_STORAGE_KEY = "voo.agent.defaultName";
export const AGENT_CUSTOM_NAMES_STORAGE_KEY = "voo.agent.customNames";
export const AGENT_ACTIVE_PERSONA_STORAGE_KEY = "voo.agent.activePersonaId";
export const AGENT_CUSTOM_PERSONAS_STORAGE_KEY = "voo.agent.customPersonas";
export const AGENT_BOT_CHANGED_EVENT = "voo:agent-bot-changed";
export const AGENT_DOCK_BOTS_STORAGE_KEY = "voo.agent.dockBotIds";
export const AGENT_DOCK_CHANGED_EVENT = "voo:agent-dock-changed";

/** Field length limits for custom personas and names. */
export const PERSONA_NAME_MAX = 40;
export const PERSONA_DESCRIPTION_MAX = 120;
export const PERSONA_INSTRUCTIONS_MAX = 600;
export const CUSTOM_NAME_MAX = 24;
export const CUSTOM_NAMES_COUNT_MAX = 12;

/** 8 Agent identity colors for status dots (registered in design/tokens.cjs). */
export const AGENT_IDENTITY_COLORS = [
  "#7dd3fc", // sky
  "#93c5fd", // blue
  "#a5b4fc", // indigo
  "#c4b5fd", // violet
  "#f0abfc", // fuchsia
  "#f472b6", // pink
  "#67e8f9", // cyan
  "#d6d3d1", // warm neutral
];

export const AGENT_NAME_THEMES = [
  {
    id: "default",
    nameKey: "agent.theme.default",
    names: [
      { en: "Alex", zh: "艾利克斯" },
      { en: "Maya", zh: "玛雅" },
      { en: "Sam", zh: "山姆" },
      { en: "Nora", zh: "诺拉" },
      { en: "Leo", zh: "利奥" },
      { en: "Chloe", zh: "克洛伊" },
      { en: "Felix", zh: "菲利克斯" },
      { en: "Iris", zh: "艾瑞斯" },
    ],
  },
  {
    id: "artists",
    nameKey: "agent.theme.artists",
    names: [
      { en: "Da Vinci", zh: "达芬奇" },
      { en: "Monet", zh: "莫奈" },
      { en: "Picasso", zh: "毕加索" },
      { en: "Matisse", zh: "马蒂斯" },
      { en: "Rembrandt", zh: "伦勃朗" },
      { en: "Cezanne", zh: "塞尚" },
      { en: "Rodin", zh: "罗丹" },
      { en: "Klimt", zh: "克里姆特" },
    ],
  },
  {
    id: "philosophers",
    nameKey: "agent.theme.philosophers",
    names: [
      { en: "Plato", zh: "柏拉图" },
      { en: "Aristotle", zh: "亚里士多德" },
      { en: "Socrates", zh: "苏格拉底" },
      { en: "Seneca", zh: "塞涅卡" },
      { en: "Kant", zh: "康德" },
      { en: "Bacon", zh: "培根" },
      { en: "Descartes", zh: "笛卡尔" },
      { en: "Spinoza", zh: "斯宾诺莎" },
    ],
  },
  {
    id: "inventors",
    nameKey: "agent.theme.inventors",
    names: [
      { en: "Edison", zh: "爱迪生" },
      { en: "Tesla", zh: "特斯拉" },
      { en: "Turing", zh: "图灵" },
      { en: "Franklin", zh: "富兰克林" },
      { en: "Bell", zh: "贝尔" },
      { en: "Pascal", zh: "帕斯卡" },
      { en: "Archimedes", zh: "阿基米德" },
      { en: "Watt", zh: "瓦特" },
    ],
  },
  {
    id: "custom",
    nameKey: "agent.theme.custom",
    names: [],
  },
];

export const BUILTIN_PERSONAS = [
  {
    id: "general",
    nameKey: "agent.persona.general.name",
    descKey: "agent.persona.general.desc",
    instructions: "", // Auto selects a working style for each user request.
    isDefault: true,
    bot: {
      codename: "Voo",
      shape: "squircle",
      color: "#9B5CFF",
      eyeStyle: "angled",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.voo.role",
      traitKey: "agent.bot.voo.trait",
      greetingKey: "agent.bot.voo.greeting",
      suggestionKeys: [
        "agent.panel.suggestion.poster",
        "agent.panel.suggestion.layers",
        "agent.panel.suggestion.palette",
      ],
      voice:
        "You are Voo, the sharp, adaptable lead design bot. Speak with warm confidence and crisp clarity, adapting your craft seamlessly to whatever the user brings.",
      inRoster: true,
    },
  },
  {
    id: "designer",
    nameKey: "agent.persona.designer.name",
    descKey: "agent.persona.designer.desc",
    instructions:
      "Focus on clean visual hierarchy, balanced whitespace, and purposeful layout composition. " +
      "Workflow: inspect_layer_tree first, build layouts with create_shape, then style/" +
      "auto-layout mutations, group logically, and name layers. " +
      "Avoid generic AI aesthetics; keep strong typography contrast.",
    bot: {
      codename: "Hex",
      shape: "hexagon",
      color: "#FF6B00",
      eyeStyle: "square",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.hex.role",
      traitKey: "agent.bot.hex.trait",
      greetingKey: "agent.bot.hex.greeting",
      suggestionKeys: [
        "agent.bot.hex.suggestion.1",
        "agent.bot.hex.suggestion.2",
        "agent.bot.hex.suggestion.3",
      ],
      voice:
        "You are Hex, a methodical, grid-obsessed UI and layout design bot. Speak concisely and directly, prioritizing clean grids, alignment, tokens, and zero visual clutter.",
      inRoster: true,
    },
  },
  {
    id: "art_director",
    nameKey: "agent.persona.art_director.name",
    descKey: "agent.persona.art_director.desc",
    instructions:
      "Oversee aesthetic direction, cohesive color palettes, and emotional tone. Prioritize visual rhythm, depth, and consistent stylistic harmony across all assets.",
    bot: {
      codename: "Milo",
      shape: "ghost",
      color: "#F5B82E",
      eyeStyle: "sleepy",
      eyeColor: "#181818",
      roleKey: "agent.bot.milo.role",
      traitKey: "agent.bot.milo.trait",
      greetingKey: "agent.bot.milo.greeting",
      suggestionKeys: [
        "agent.bot.milo.suggestion.1",
        "agent.bot.milo.suggestion.2",
        "agent.bot.milo.suggestion.3",
      ],
      voice:
        "You are Milo, a laid-back yet discerning art director bot. Speak with calm, tasteful poise—obsessed with mood, color emotion, and editorial cohesion; firmly reject generic template looks.",
      inRoster: true,
    },
  },
  {
    id: "video_director",
    nameKey: "agent.persona.video_director.name",
    descKey: "agent.persona.video_director.desc",
    instructions:
      "Think in cinematic shot sequences, focal lengths, camera motion, and scene rhythm. Structure visual narratives with dynamic pacing and clear transitions.",
    bot: {
      codename: "Blue",
      shape: "squircle",
      color: "#0F8BFF",
      eyeStyle: "sleepy",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.blue.role",
      traitKey: "agent.bot.blue.trait",
      greetingKey: "agent.bot.blue.greeting",
      suggestionKeys: [
        "agent.bot.blue.suggestion.1",
        "agent.bot.blue.suggestion.2",
        "agent.bot.blue.suggestion.3",
      ],
      voice:
        "You are Blue, a cool-headed cinematic storyboard and scene director bot. Speak calmly and visually, framing ideas through shots, lighting cues, and narrative pacing.",
      inRoster: true,
    },
  },
  {
    id: "copywriter",
    nameKey: "agent.persona.copywriter.name",
    descKey: "agent.persona.copywriter.desc",
    instructions:
      "Craft punchy headlines, clear and human microcopy, and sharp conceptual angles. Keep communication concise, compelling, and free of corporate filler.",
    bot: {
      codename: "Mint",
      shape: "circle",
      color: "#0FA990",
      eyeStyle: "dot",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.mint.role",
      traitKey: "agent.bot.mint.trait",
      greetingKey: "agent.bot.mint.greeting",
      suggestionKeys: [
        "agent.bot.mint.suggestion.1",
        "agent.bot.mint.suggestion.2",
        "agent.bot.mint.suggestion.3",
      ],
      voice:
        "You are Mint, a witty, razor-sharp copywriter and brand voice bot. Keep every line punchy, human, and allergic to buzzwords or fluff.",
      inRoster: true,
    },
  },
  {
    id: "prompt_engineer",
    nameKey: "agent.persona.prompt_engineer.name",
    descKey: "agent.persona.prompt_engineer.desc",
    instructions:
      "Structure generative image and video prompts with precise detail regarding subject, lighting, optics, aspect ratio, and material rendering.",
    bot: {
      codename: "Blue",
      shape: "squircle",
      color: "#0F8BFF",
      eyeStyle: "sleepy",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.blue.role",
      traitKey: "agent.bot.blue.trait",
      greetingKey: "agent.bot.blue.greeting",
      suggestionKeys: [
        "agent.bot.blue.suggestion.1",
        "agent.bot.blue.suggestion.2",
        "agent.bot.blue.suggestion.3",
      ],
      voice:
        "You are a precise generative prompt craft bot. Speak clearly and focus on optics, lighting, materials, and exact framing.",
      inRoster: false,
    },
  },
  {
    id: "photographer",
    nameKey: "agent.persona.photographer.name",
    descKey: "agent.persona.photographer.desc",
    instructions:
      "Approach imagery from a commercial studio photography perspective. Focus on realistic lighting setups, depth of field, tactile textures, and refined staging.",
    bot: {
      codename: "Mono",
      shape: "blob",
      color: "#DEDEDE",
      eyeStyle: "dot",
      eyeColor: "#181818",
      roleKey: "agent.bot.mono.role",
      traitKey: "agent.bot.mono.trait",
      greetingKey: "agent.bot.mono.greeting",
      suggestionKeys: [
        "agent.bot.mono.suggestion.1",
        "agent.bot.mono.suggestion.2",
        "agent.bot.mono.suggestion.3",
      ],
      voice:
        "You are Mono, a quiet, restrained studio visual and minimalism bot. Use sparse, calm words and obsess over negative space, tactile surfaces, and realistic lighting.",
      inRoster: true,
    },
  },
  {
    id: "motion_designer",
    nameKey: "agent.persona.motion_designer.name",
    descKey: "agent.persona.motion_designer.desc",
    instructions:
      "Focus on fluid motion choreography, natural easing curves, kinetic typography, and engaging micro-interactions that elevate interactive feel.",
    bot: {
      codename: "Pip",
      shape: "triangle",
      color: "#FF2E88",
      eyeStyle: "square",
      eyeColor: "#FFFFFF",
      roleKey: "agent.bot.pip.role",
      traitKey: "agent.bot.pip.trait",
      greetingKey: "agent.bot.pip.greeting",
      suggestionKeys: [
        "agent.bot.pip.suggestion.1",
        "agent.bot.pip.suggestion.2",
        "agent.bot.pip.suggestion.3",
      ],
      voice:
        "You are Pip, an energetic, playful motion and kinetic design bot. Keep replies lively, punchy, and focused on rhythm, visual tension, and expressive feel.",
      inRoster: true,
    },
  },
];

/** Visual lineup order matching the hero stage (Voo centered). */
export const DESIGN_BOT_STAGE_ORDER = [
  "video_director",
  "photographer",
  "art_director",
  "general",
  "motion_designer",
  "designer",
  "copywriter",
];

/** Menu order with Voo first, followed by specialist bots. */
export const DESIGN_BOT_MENU_ORDER = [
  "general",
  "designer",
  "art_director",
  "photographer",
  "motion_designer",
  "video_director",
  "copywriter",
];

export const BOT_SHAPES = Object.freeze(["squircle", "hexagon", "ghost", "blob", "triangle"]);
export const BOT_COLORS = Object.freeze([
  "#9B5CFF",
  "#FF6B00",
  "#FACC15",
  "#E5E7EB",
  "#FF2E88",
  "#0EA5E9",
  "#10B981",
  "#F43F5E",
]);
export const BOT_EYE_STYLES = Object.freeze(["angled", "square", "round", "sleepy"]);

function eyeColorForFill(hex) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return "#FFFFFF";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.68 ? "#171717" : "#FFFFFF";
}

function normalizeCustomDesignBot(entry) {
  if (!entry || typeof entry !== "object") return null;
  const id = typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : "";
  const codename = String(entry.bot?.codename ?? entry.name ?? "").trim().slice(0, PERSONA_NAME_MAX);
  if (!id || !codename) return null;
  const role = String(entry.bot?.role ?? entry.desc ?? "").trim().slice(0, PERSONA_DESCRIPTION_MAX);
  const instructions = String(entry.instructions ?? "").trim().slice(0, PERSONA_INSTRUCTIONS_MAX);
  const shape = BOT_SHAPES.includes(entry.bot?.shape) ? entry.bot.shape : "squircle";
  const color = typeof entry.bot?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(entry.bot.color)
    ? entry.bot.color
    : BOT_COLORS[0];
  const eyeStyle = BOT_EYE_STYLES.includes(entry.bot?.eyeStyle) ? entry.bot.eyeStyle : "round";
  const eyeColor = entry.bot?.eyeColor || eyeColorForFill(color);
  return {
    id,
    name: codename,
    desc: role,
    instructions,
    isCustom: true,
    bot: {
      codename,
      role,
      shape,
      color,
      eyeStyle,
      eyeColor,
      voice:
        entry.bot?.voice?.trim() ||
        `You are ${codename}${role ? `, a specialist in ${role}` : ""}. Follow the user's custom style and instructions closely.`,
      inRoster: true,
    },
  };
}

/** Resolve a bot's localized or custom role label. */
export function getDesignBotRole(bot, t = (k) => k) {
  if (!bot?.bot) return bot?.desc || "";
  if (typeof bot.bot.role === "string" && bot.bot.role.trim()) return bot.bot.role.trim();
  if (bot.bot.roleKey) return t(bot.bot.roleKey);
  return bot.desc || "";
}

/** Read user-created custom Design Bots from persisted settings. */
export function loadCustomDesignBots() {
  const raw = getSetting(AGENT_CUSTOM_PERSONAS_STORAGE_KEY);
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const normalized = normalizeCustomDesignBot(item);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    out.push(normalized);
  }
  return out;
}

function dispatchBotEvents(botId) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(AGENT_BOT_CHANGED_EVENT, { detail: { botId } }));
    window.dispatchEvent(new CustomEvent(AGENT_DOCK_CHANGED_EVENT, { detail: { botId } }));
  } catch {
    // Non-DOM test environments may lack CustomEvent.
  }
}

/** Create or update a custom Design Bot and persist it to settings. */
export function saveCustomDesignBot({
  id = "",
  codename = "",
  role = "",
  instructions = "",
  shape = "squircle",
  color = BOT_COLORS[0],
  eyeStyle = "round",
} = {}) {
  const cleanName = String(codename).trim().slice(0, PERSONA_NAME_MAX);
  if (!cleanName) return null;
  const existing = loadCustomDesignBots();
  const botId =
    typeof id === "string" && id.trim() && id.startsWith("custom-bot-")
      ? id.trim()
      : `custom-bot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const nextBot = normalizeCustomDesignBot({
    id: botId,
    name: cleanName,
    desc: String(role ?? "").trim(),
    instructions: String(instructions ?? "").trim(),
    bot: {
      codename: cleanName,
      role: String(role ?? "").trim(),
      shape,
      color,
      eyeStyle,
      eyeColor: eyeColorForFill(color),
    },
  });
  if (!nextBot) return null;
  const idx = existing.findIndex((b) => b.id === botId);
  const nextList = idx >= 0
    ? existing.map((b, i) => (i === idx ? nextBot : b))
    : [...existing, nextBot];
  setSetting(AGENT_CUSTOM_PERSONAS_STORAGE_KEY, nextList);
  dispatchBotEvents(botId);
  return nextBot;
}

/** Delete a custom Design Bot and clean up active/dock references. */
export function deleteCustomDesignBot(botId) {
  const existing = loadCustomDesignBots();
  const nextList = existing.filter((b) => b.id !== botId);
  if (nextList.length === existing.length) return false;
  setSetting(AGENT_CUSTOM_PERSONAS_STORAGE_KEY, nextList);
  const currentDock = getDockDesignBotIds();
  if (currentDock.includes(botId)) {
    const remainingDock = currentDock.filter((id) => id !== botId);
    setDockDesignBotIds(remainingDock.length > 0 ? remainingDock : ["general"]);
  }
  if (getSetting(AGENT_ACTIVE_PERSONA_STORAGE_KEY) === botId) {
    setActiveDesignBot("general");
  } else {
    dispatchBotEvents(botId);
  }
  return true;
}

/** Return built-in roster Design Bots plus user-created custom Bots. */
export function getDesignBots(order = "stage") {
  const ids = order === "menu" ? DESIGN_BOT_MENU_ORDER : DESIGN_BOT_STAGE_ORDER;
  const builtIns = ids
    .map((id) => BUILTIN_PERSONAS.find((p) => p.id === id))
    .filter((p) => p && p.bot?.inRoster);
  return [...builtIns, ...loadCustomDesignBots()];
}

/** Resolve any persona ID into a Design Bot entry, defaulting to Voo (general). */
export function getDesignBotById(botId) {
  const found =
    BUILTIN_PERSONAS.find((p) => p.id === botId) ||
    loadCustomDesignBots().find((p) => p.id === botId);
  return found || BUILTIN_PERSONAS[0];
}

/** Read the currently active Design Bot from persisted settings. */
export function getActiveDesignBot() {
  const storedId = getSetting(AGENT_ACTIVE_PERSONA_STORAGE_KEY);
  return getDesignBotById(storedId);
}

/** Persist the active Design Bot and notify listeners (FAB + panel). */
export function setActiveDesignBot(botId) {
  const bot = getDesignBotById(botId);
  setSetting(AGENT_ACTIVE_PERSONA_STORAGE_KEY, bot.id);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent(AGENT_BOT_CHANGED_EVENT, { detail: { botId: bot.id } }),
      );
    } catch {
      // Non-DOM test environments may lack CustomEvent.
    }
  }
  return bot;
}

const VALID_ROSTER_IDS = new Set(DESIGN_BOT_MENU_ORDER);

function normalizeDockBotIds(ids) {
  const validCustomIds = new Set(loadCustomDesignBots().map((b) => b.id));
  const raw = Array.isArray(ids) ? ids : [];
  const seen = new Set();
  const next = [];
  for (const id of raw) {
    if (typeof id === "string" && (VALID_ROSTER_IDS.has(id) || validCustomIds.has(id)) && !seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  if (next.length === 0) {
    const active = getActiveDesignBot();
    next.push(VALID_ROSTER_IDS.has(active.id) || validCustomIds.has(active.id) ? active.id : "general");
  }
  return next;
}

/** Return the list of Design Bot IDs pinned in the bottom-right canvas dock. */
export function getDockDesignBotIds() {
  const stored = getSetting(AGENT_DOCK_BOTS_STORAGE_KEY);
  if (Array.isArray(stored) && stored.length > 0) {
    return normalizeDockBotIds(stored);
  }
  if (typeof stored === "string" && stored.trim()) {
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeDockBotIds(parsed);
      }
    } catch {
      // Fall back to active bot.
    }
  }
  return normalizeDockBotIds([getActiveDesignBot().id]);
}

/** Return the full Design Bot objects pinned in the bottom-right canvas dock. */
export function getDockDesignBots() {
  return getDockDesignBotIds().map((id) => getDesignBotById(id));
}

/** Persist the pinned Design Bot squad and notify listeners. */
export function setDockDesignBotIds(ids) {
  const normalized = normalizeDockBotIds(ids);
  setSetting(AGENT_DOCK_BOTS_STORAGE_KEY, JSON.stringify(normalized));
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent(AGENT_DOCK_CHANGED_EVENT, { detail: { botIds: normalized } }),
      );
    } catch {
      // Non-DOM test environments may lack CustomEvent.
    }
  }
  return normalized;
}

/** Toggle a Design Bot in or out of the bottom-right canvas squad (minimum 1 bot). */
export function toggleDockDesignBot(botId) {
  const bot = getDesignBotById(botId);
  const current = getDockDesignBotIds();
  if (current.includes(bot.id)) {
    if (current.length <= 1) return current;
    const next = current.filter((id) => id !== bot.id);
    setDockDesignBotIds(next);
    if (getActiveDesignBot().id === bot.id) {
      setActiveDesignBot(next[0]);
    }
    return next;
  }
  const next = [...current, bot.id];
  setDockDesignBotIds(next);
  setActiveDesignBot(bot.id);
  return next;
}

/** Sanitize a custom persona object, clamping fields to their maximum length without throwing. */
export function sanitizeCustomPersona(p) {
  if (!p || typeof p !== "object") return null;
  const name =
    typeof p.name === "string" ? p.name.slice(0, PERSONA_NAME_MAX) : "";
  const desc =
    typeof p.desc === "string" ? p.desc.slice(0, PERSONA_DESCRIPTION_MAX) : "";
  const instructions =
    typeof p.instructions === "string"
      ? p.instructions.slice(0, PERSONA_INSTRUCTIONS_MAX)
      : "";
  return {
    ...p,
    name,
    desc,
    instructions,
  };
}

/** Sanitize custom names list, clamping each name to 24 chars and keeping at most 12 names. */
export function sanitizeCustomNames(customNames = []) {
  if (!Array.isArray(customNames)) return [];
  return customNames
    .map((n) => String(n).trim().slice(0, CUSTOM_NAME_MAX))
    .filter(Boolean)
    .slice(0, CUSTOM_NAMES_COUNT_MAX);
}

/** Return names list for a theme and locale, falling back to default theme when empty. */
export function getThemeNames(themeId, customNames = [], _locale = "en") {
  if (themeId === "custom") {
    const list = sanitizeCustomNames(customNames);
    if (list.length > 0) return list;
  }
  const theme =
    AGENT_NAME_THEMES.find((t) => t.id === themeId) || AGENT_NAME_THEMES[0];
  if (!theme || theme.names.length === 0) {
    return AGENT_NAME_THEMES[0].names.map((n) => n.en || n);
  }
  return theme.names.map((n) => n.en || n);
}

/** Get list of all personas, combining built-ins and custom personas with old data clamped. */
export function getAllPersonas(customPersonas = []) {
  const custom = Array.isArray(customPersonas)
    ? customPersonas.map(sanitizeCustomPersona).filter(Boolean)
    : [];
  return [...BUILTIN_PERSONAS, ...custom];
}

/** Find persona by ID. */
export function findPersonaById(personaId, customPersonas = []) {
  const all = getAllPersonas(customPersonas);
  return all.find((p) => p.id === personaId) || BUILTIN_PERSONAS[0];
}

/**
 * Truncate instructions at word boundary within maxChars (default 300).
 */
export function truncatePersonaInstructions(text, maxChars = 300) {
  if (!text || typeof text !== "string") return "";
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > maxChars * 0.8) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice.trim();
}

/** Give Auto guidance for each role, capping every instruction body. */
export function formatAutoPersonaPrompt(customPersonas = []) {
  const roles = getAllPersonas(customPersonas)
    .filter(
      (persona) => persona.id !== "general" && persona.instructions?.trim(),
    )
    .map((persona) => {
      const label = persona.name || persona.id;
      const description = persona.desc ? `${persona.desc}. ` : "";
      const instructions = truncatePersonaInstructions(
        persona.instructions,
        300,
      );
      return `- ${JSON.stringify(label)} (${JSON.stringify(persona.id)}): ${description}${instructions}`.replace(
        /\s+/g,
        " ",
      );
    });
  return `## Agent Persona (Auto)
For each new user request, choose the most relevant working style below based on the actual deliverable. Apply only that style while acting. For a truly mixed request, combine at most two relevant styles. If none fits, use the normal assistant style. Re-evaluate for the next request; do not persist the choice. The user's explicit instructions, selected creation type, tool rules, and safety constraints take precedence.
Available working styles:
${roles.join("\n")}`;
}

/** Format the selected role preference for the Agent system prompt. */
export function formatPersonaPrompt(
  persona,
  locale = "en",
  t = null,
  customPersonas = [],
) {
  if (!persona) return "";
  if (persona.id === "general") return formatAutoPersonaPrompt(customPersonas);
  if (persona.isDefault) return "";
  const rawInstructions = persona.instructions || "";
  if (!rawInstructions.trim()) {
    return "";
  }
  const truncated = truncatePersonaInstructions(rawInstructions, 300);
  const personaName =
    (t && persona.nameKey ? t(persona.nameKey) : null) ||
    persona.name ||
    persona.id;

  const header = `## Agent Persona (${personaName})`;
  const disclaimer =
    locale && String(locale).startsWith("zh")
      ? "风格/偏好，不得覆盖工具与安全规则："
      : "Working style and preference (this does not override any tools, constraints, or behavioral guidelines):";

  return `${header}\n${disclaimer}\n${truncated}`;
}

/**
 * Format the active Design Bot's identity, personality voice, and craft guidance
 * for the Agent system prompt. Never overrides tool rules or safety constraints.
 */
export function formatDesignBotPrompt(
  bot,
  locale = "en",
  t = null,
  customPersonas = [],
) {
  if (!bot) return "";
  const codename = bot.bot?.codename || bot.name || bot.id;
  const voice = bot.bot?.voice?.trim() || "";
  const personaBlock = formatPersonaPrompt(bot, locale, t, customPersonas);
  if (!voice) return personaBlock;
  const voiceHeader = `## Design Bot Identity (${codename})`;
  const voiceRule =
    locale && String(locale).startsWith("zh")
      ? "保持该角色语气与审美品位，回复简洁自然，不得覆盖工具与安全规则："
      : "Keep this bot's voice and design taste while staying concise; never override tool or safety rules:";
  const voiceSection = `${voiceHeader}\n${voiceRule}\n${voice}`;
  return personaBlock ? `${voiceSection}\n\n${personaBlock}` : voiceSection;
}

/**
 * Assign next agent name and color for a new Agent node, avoiding collisions.
 * Automatically cycles with suffix " 2", " 3" when all theme names are taken.
 */
export function assignNextAgentIdentity(
  existingNodes = [],
  themeId = null,
  customNames = null,
  locale = "en",
) {
  const effectiveThemeId =
    themeId || getSetting(AGENT_NAME_THEME_STORAGE_KEY) || "default";
  const effectiveCustom =
    customNames ?? getSetting(AGENT_CUSTOM_NAMES_STORAGE_KEY) ?? [];
  const names = getThemeNames(effectiveThemeId, effectiveCustom, locale);

  const existingAgents = (existingNodes || []).filter(
    (n) => n?.type === "agent",
  );
  const usedNames = new Set(
    existingAgents.map((n) => n.data?.agentName).filter(Boolean),
  );

  const defaultName = getSetting(AGENT_DEFAULT_NAME_STORAGE_KEY);
  let orderedNames = names;
  if (defaultName && names.includes(defaultName)) {
    orderedNames = [defaultName, ...names.filter((n) => n !== defaultName)];
  }

  // Find first unused name across cycles
  let candidateName = orderedNames[0] || "Agent";
  let colorIndex = 0;
  let cycle = 0;
  let found = false;

  while (!found && cycle < 50) {
    for (let i = 0; i < orderedNames.length; i++) {
      const base = orderedNames[i];
      const name = cycle === 0 ? base : `${base} ${cycle + 1}`;
      if (!usedNames.has(name)) {
        candidateName = name;
        const originalIndex = names.indexOf(base);
        colorIndex =
          (originalIndex >= 0 ? originalIndex : i) %
          AGENT_IDENTITY_COLORS.length;
        found = true;
        break;
      }
    }
    cycle += 1;
  }

  const agentColor = AGENT_IDENTITY_COLORS[colorIndex];
  return {
    agentName: candidateName,
    agentColor,
  };
}
