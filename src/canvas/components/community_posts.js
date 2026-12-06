import { getSetting, setSetting } from "../../shared/settings.js";
import {
  AGENT_SKILLS_KEY,
  resolveAgentSkills,
  validateAgentSkills,
} from "../../shared/agent_skills.js";
import { resolveCommentAuthor } from "./community_template_comments.js";

export const COMMUNITY_POSTS_STORAGE_KEY = "voo.community.userPosts.v1";
export const COMMUNITY_LIKES_STORAGE_KEY = "voo.community.postLikes.v1";
export const COMMUNITY_SAVED_STORAGE_KEY = "voo.community.savedPosts.v1";

export const COMMUNITY_POST_KIND = Object.freeze({
  DESIGN: "design",
  SKILL: "skill",
  PROMPT: "prompt",
  DISCUSSION: "discussion",
});

export const DISCUSSION_CATEGORIES = Object.freeze([
  { id: "general", labelKey: "welcome.community.discussionCatGeneral" },
  { id: "showcase", labelKey: "welcome.community.discussionCatShowcase" },
  { id: "tips", labelKey: "welcome.community.discussionCatTips" },
  { id: "feedback", labelKey: "welcome.community.discussionCatFeedback" },
]);

export const BUILTIN_COMMUNITY_DISCUSSIONS = Object.freeze([
  {
    id: "bbs-welcome-voo",
    kind: "discussion",
    discussionCategory: "general",
    pinned: true,
    title: {
      zh: "欢迎来到 VOO Create 社区讨论区：作品分享、技巧交流与建议反馈",
      en: "Welcome to VOO Create Discussions — Showcase, Tips & Feedback",
    },
    body: {
      zh: "这里是一个面向设计师与创作者的开放 BBS 讨论区。\n\n你可以在这里：\n1. 分享你在 VOO Create 中生成的界面、海报或设计系统\n2. 交流自定义 Design Bot、Skills 与提示词搭配心得\n3. 提出功能建议或使用中遇到的问题\n\n点击右上角「发帖」即可发布新主题，点击任意帖子即可参与回复。",
      en: "Welcome to the open BBS forum for VOO Create designers and builders.\n\nUse this board to:\n1. Share interfaces, posters, and design systems built in VOO Create\n2. Exchange Custom Design Bot, Skill, and prompt recipes\n3. Share workflow feedback and feature ideas\n\nClick New Post to start a topic, or open any thread to reply.",
    },
    author: { name: "VOO Team", verified: true },
    stats: { likes: 42 },
    createdAt: Date.UTC(2026, 11, 1, 9, 0),
  },
  {
    id: "bbs-design-board-tips",
    kind: "discussion",
    discussionCategory: "tips",
    pinned: false,
    title: {
      zh: "分享一个技巧：用「Auto 根据需求制造」搭配自定义 Bot，生成质量提升很明显",
      en: "Tip: Pairing Auto Design System with a Custom Design Bot gives cleaner layouts",
    },
    body: {
      zh: "最近测试下来，在设置里把设计系统保持默认的 Auto（根据需求制造），然后在 AI Bot 里针对不同项目建几个专属 Bot（比如一个做极简 SaaS 看板、一个做复古 editorial 海报），每次只需在画布右下角切一下 Bot，生成出来的配色和字体层级会稳定很多。大家都是怎么配置自己的 Bot 的？",
      en: "Keeping Design System on Auto while creating a few focused Custom Design Bots (e.g. one for dense SaaS dashboards and one for editorial posters) has made my canvas outputs much more consistent. How are you organizing your bots?",
    },
    author: { name: "Lin", verified: false },
    stats: { likes: 28 },
    createdAt: Date.UTC(2026, 11, 4, 14, 30),
  },
  {
    id: "bbs-showcase-ios-weather",
    kind: "discussion",
    discussionCategory: "showcase",
    pinned: false,
    title: {
      zh: "用设计风格直接导入画布做了一套极简天气 App 界面",
      en: "Built a minimal daylight weather app starting from a Design Style board",
    },
    body: {
      zh: "直接从「设计风格」挑了一个浅色暖灰的风格应用到画布，自带的色板和排版规范直接当参考，20 分钟就把 3 个核心页面搭完了，而且全部都是可编辑矢量图层，微调间距非常顺手。",
      en: "Picked a warm light preset from Design Styles, applied it straight onto the canvas as an editable token board, and assembled three screens in about 20 minutes with full vector control.",
    },
    author: { name: "Mika", verified: false },
    stats: { likes: 19 },
    createdAt: Date.UTC(2026, 11, 5, 18, 15),
  },
  {
    id: "bbs-feedback-skills-pack",
    kind: "discussion",
    discussionCategory: "feedback",
    pinned: false,
    title: {
      zh: "大家最希望社区里新增哪些领域的 Skill？",
      en: "Which domain Skills would you love to see next in the Community?",
    },
    body: {
      zh: "目前内置的界面排版、动效、信息图表 Skill 都很好用。大家平时做电商详情页、PPT 演示文稿、还是品牌 VI 手册比较多？可以在下面回帖说说需求。",
      en: "The built-in UI, motion, and chart skills have been great. What are you designing most — e-commerce pages, pitch decks, or brand guidelines? Drop your ideas below.",
    },
    author: { name: "Kira", verified: false },
    stats: { likes: 15 },
    createdAt: Date.UTC(2026, 11, 6, 10, 45),
  },
]);

const MAX_TITLE = 80;
const MAX_DESC = 240;
const MAX_BODY = 6000;
const MAX_POSTS = 100;

function readJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadUserCommunityPosts() {
  const raw = readJson(COMMUNITY_POSTS_STORAGE_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => item && typeof item.id === "string" && item.title);
}

export function createUserCommunityPost({
  kind = COMMUNITY_POST_KIND.DESIGN,
  title = "",
  description = "",
  body = "",
  skillContent = "",
  preview = "",
  document = null,
  width = 1440,
  height = 900,
  category = "web",
  author = "",
} = {}) {
  const cleanTitle = String(title ?? "").trim().slice(0, MAX_TITLE);
  if (!cleanTitle) return null;
  const cleanKind = Object.values(COMMUNITY_POST_KIND).includes(kind)
    ? kind
    : COMMUNITY_POST_KIND.DESIGN;
  const cleanDesc = String(description ?? "").trim().slice(0, MAX_DESC);
  const cleanBody = String(body ?? "").trim().slice(0, MAX_BODY);
  const cleanSkill = String(skillContent ?? "").trim().slice(0, MAX_BODY);
  const resolvedAuthor = String(author || resolveCommentAuthor()).trim().slice(0, 40) || "VOO User";

  const post = {
    id: `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind: cleanKind,
    type: cleanKind,
    title: cleanTitle,
    description: cleanDesc,
    body:
      cleanKind === COMMUNITY_POST_KIND.PROMPT || cleanKind === COMMUNITY_POST_KIND.DISCUSSION
        ? cleanBody
        : "",
    skillContent: cleanKind === COMMUNITY_POST_KIND.SKILL ? cleanSkill : "",
    discussionCategory:
      cleanKind === COMMUNITY_POST_KIND.DISCUSSION
        ? String(category || "general")
        : "",
    preview: typeof preview === "string" ? preview : "",
    document: cleanKind === COMMUNITY_POST_KIND.DESIGN && document ? document : null,
    width: Number(width) > 0 ? Number(width) : 1440,
    height: Number(height) > 0 ? Number(height) : 900,
    category: String(category || "web"),
    author: resolvedAuthor,
    createdAt: Date.now(),
    isUserPost: true,
  };

  const existing = loadUserCommunityPosts();
  const next = [post, ...existing].slice(0, MAX_POSTS);
  writeJson(COMMUNITY_POSTS_STORAGE_KEY, next);
  return post;
}

export function deleteUserCommunityPost(postId) {
  if (!postId) return loadUserCommunityPosts();
  const existing = loadUserCommunityPosts();
  const next = existing.filter((item) => item.id !== postId);
  writeJson(COMMUNITY_POSTS_STORAGE_KEY, next);
  return next;
}

export function loadCommunityLikes() {
  const raw = readJson(COMMUNITY_LIKES_STORAGE_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export function toggleCommunityPostLike(postId) {
  const id = String(postId ?? "").trim();
  if (!id) return loadCommunityLikes();
  const current = loadCommunityLikes();
  const next = { ...current };
  if (next[id]) {
    delete next[id];
  } else {
    next[id] = true;
  }
  writeJson(COMMUNITY_LIKES_STORAGE_KEY, next);
  return next;
}

export function loadCommunitySavedPosts() {
  const raw = readJson(COMMUNITY_SAVED_STORAGE_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export function toggleCommunityPostSave(postId) {
  const id = String(postId ?? "").trim();
  if (!id) return loadCommunitySavedPosts();
  const current = loadCommunitySavedPosts();
  const next = { ...current };
  if (next[id]) {
    delete next[id];
  } else {
    next[id] = true;
  }
  writeJson(COMMUNITY_SAVED_STORAGE_KEY, next);
  return next;
}

export function parseLikeMetric(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const str = String(raw ?? "").trim().toLowerCase();
  if (!str) return 0;
  if (str.endsWith("k")) return Math.round(parseFloat(str) * 1000) || 0;
  return parseInt(str, 10) || 0;
}

export function formatLikeCount(baseRaw, liked) {
  const base = parseLikeMetric(baseRaw);
  const total = base + (liked ? 1 : 0);
  if (total <= 0) return "";
  if (total >= 1000) return `${(total / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(total);
}

export function getInstalledSkillIds() {
  const skills = resolveAgentSkills(getSetting(AGENT_SKILLS_KEY));
  return new Set(skills.filter((s) => s.enabled !== false).map((s) => s.id));
}

export function toggleInstallCommunitySkill(skillPost) {
  if (!skillPost?.id) return getInstalledSkillIds();
  const current = resolveAgentSkills(getSetting(AGENT_SKILLS_KEY));
  const skillId = skillPost.skillId || `community-${skillPost.id}`;
  const exists = current.find((item) => item.id === skillId || item.id === skillPost.id);
  let next;
  if (exists) {
    next = current.filter((item) => item.id !== exists.id);
  } else {
    const entry = {
      id: skillId,
      name: String(skillPost.title || skillPost.name || "Community Skill").slice(0, 60),
      content: String(skillPost.skillContent || skillPost.content || skillPost.description || "").trim(),
      enabled: true,
    };
    if (!entry.content) return getInstalledSkillIds();
    next = [...current, entry];
  }
  const validated = validateAgentSkills(next);
  setSetting(AGENT_SKILLS_KEY, validated);
  return new Set(validated.filter((s) => s.enabled !== false).map((s) => s.id));
}
