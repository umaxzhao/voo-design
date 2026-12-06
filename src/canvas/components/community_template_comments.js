import { getSetting } from "../../shared/settings.js";

export const COMMUNITY_COMMENTS_STORAGE_KEY = "voo.community.templateComments.v1";
const MAX_COMMENT_LENGTH = 500;

function readStore() {
  try {
    const raw = globalThis.localStorage?.getItem(COMMUNITY_COMMENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    globalThis.localStorage?.setItem(COMMUNITY_COMMENTS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadAllTemplateComments() {
  return readStore();
}

export function getTemplateComments(templateId) {
  if (!templateId) return [];
  const list = readStore()[String(templateId)];
  return Array.isArray(list) ? list : [];
}

export function resolveCommentAuthor(fallback = "VOO User") {
  const profile = getSetting("account.profile");
  const candidates = [
    profile?.displayName,
    profile?.name,
    profile?.nickname,
    profile?.username,
    getSetting("user.name"),
  ];
  for (const item of candidates) {
    if (typeof item === "string" && item.trim()) {
      return item.trim().slice(0, 40);
    }
  }
  return fallback;
}

export function addTemplateComment(templateId, { author, text } = {}) {
  const idKey = String(templateId ?? "").trim();
  const body = String(text ?? "").trim().slice(0, MAX_COMMENT_LENGTH);
  if (!idKey || !body) return getTemplateComments(idKey);
  const store = readStore();
  const existing = Array.isArray(store[idKey]) ? store[idKey] : [];
  const nextComment = {
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    author: String(author || resolveCommentAuthor()).trim().slice(0, 40) || "VOO User",
    text: body,
    createdAt: Date.now(),
  };
  const nextList = [nextComment, ...existing];
  writeStore({ ...store, [idKey]: nextList });
  return nextList;
}

export function deleteTemplateComment(templateId, commentId) {
  const idKey = String(templateId ?? "").trim();
  if (!idKey || !commentId) return getTemplateComments(idKey);
  const store = readStore();
  const existing = Array.isArray(store[idKey]) ? store[idKey] : [];
  const nextList = existing.filter((item) => item?.id !== commentId);
  writeStore({ ...store, [idKey]: nextList });
  return nextList;
}
