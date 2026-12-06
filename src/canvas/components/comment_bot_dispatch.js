import {
  getDesignBots,
  setActiveDesignBot,
} from "../../shared/agent_persona.js";
import { isAgentEnabled } from "../use_editor_setting.js";
import { setAgentCursor } from "../editor/chrome-agent-feedback.js";
import { dispatchToAgent } from "./dispatch_to_agent.js";
import { extractNodeContext } from "./editor_contextual_ai_input.jsx";

function botDisplayLabel(bot, t) {
  if (!bot) return "";
  if (bot.name) return String(bot.name).trim();
  if (bot.nameKey && typeof t === "function") {
    const translated = t(bot.nameKey);
    if (translated && translated !== bot.nameKey) return String(translated).trim();
  }
  return String(bot.id || "").trim();
}

/**
 * Parses an `@Bot` mention from a canvas comment body.
 * Returns `{ bot, instruction, mention }` or `null` if no Bot is mentioned.
 */
export function parseCommentBotMention(body, bots = getDesignBots(), t) {
  const raw = String(body ?? "").trim();
  if (!raw || !raw.includes("@")) return null;
  const list = Array.isArray(bots) ? bots.filter(Boolean) : [];
  if (list.length === 0) return null;

  const match = raw.match(/(?:^|\s)@([^\s@,，。!?！？:：]+)/);
  if (!match?.[1]) return null;
  const token = match[1].trim();
  const needle = token.toLowerCase();

  let bot = list.find((candidate) => {
    const aliases = [
      candidate.id,
      candidate.name,
      candidate.nameZh,
      botDisplayLabel(candidate, t),
    ]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase());
    return aliases.some(
      (alias) =>
        alias === needle ||
        alias.replace(/\s+/g, "") === needle ||
        alias.startsWith(needle),
    );
  });

  if (!bot && (needle === "bot" || needle === "ai" || needle === "voo")) {
    bot = list[0];
  }
  if (!bot) return null;

  const stripped = raw
    .replace(new RegExp(`(^|\\s)@${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$|[，。,.!?！？:：])`), " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    bot,
    mention: `@${token}`,
    instruction: stripped || raw,
  };
}

/** Inserts or replaces a leading `@Bot` mention in a comment input. */
export function insertBotMention(currentText, mentionLabel) {
  const cleanLabel = String(mentionLabel ?? "").trim().replace(/\s+/g, "");
  if (!cleanLabel) return String(currentText ?? "");
  const prefix = `@${cleanLabel} `;
  const raw = String(currentText ?? "");
  if (/^\s*@[^\s]+\s*/.test(raw)) {
    return raw.replace(/^\s*@[^\s]+\s*/, prefix);
  }
  return `${prefix}${raw.trimStart()}`;
}

/**
 * If a canvas comment mentions a Design Bot (`@BotName`), activates that Bot,
 * flies its live cursor to the comment pin `(x, y)`, and dispatches the
 * instruction headlessly with spatial `workArea` + `commentPin` context.
 */
export function dispatchCommentToBot({
  body,
  x,
  y,
  threadId = null,
  editor = null,
  bots = null,
  t = null,
}) {
  if (!isAgentEnabled()) return null;
  const availableBots = Array.isArray(bots) ? bots : getDesignBots();
  const parsed = parseCommentBotMention(body, availableBots, t);
  if (!parsed) return null;

  const { bot, instruction } = parsed;
  try {
    setActiveDesignBot(bot.id);
  } catch {
    // ignore storage errors in isolated environments
  }

  const px = Number.isFinite(x) ? Math.round(x) : 0;
  const py = Number.isFinite(y) ? Math.round(y) : 0;
  const workArea = {
    x: px - 160,
    y: py - 120,
    width: 320,
    height: 240,
  };

  const selectedNode = editor?.getSelectedNodes?.()?.[0] ?? null;
  const baseContext = selectedNode ? extractNodeContext(selectedNode) : null;
  const context = {
    ...(baseContext || {}),
    workArea,
    commentPin: { x: px, y: py, ...(threadId ? { threadId } : {}) },
    source: "comment-mention",
  };

  if (editor) {
    setAgentCursor({
      x: px,
      y: py,
      bot,
      status: typeof t === "function" ? t("agent.canvas.thinking") : "Thinking…",
      mood: "thinking",
      editor,
      durationMs: 30000,
      travelMs: 320,
    });
  }

  const prompt = `[Canvas Comment @ (${px}, ${py})] ${instruction}`;
  dispatchToAgent({
    prompt,
    context,
    autoSend: true,
    headless: true,
  });

  return { bot, prompt, context };
}
