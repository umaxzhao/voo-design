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
});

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
    body: cleanKind === COMMUNITY_POST_KIND.PROMPT ? cleanBody : "",
    skillContent: cleanKind === COMMUNITY_POST_KIND.SKILL ? cleanSkill : "",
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
