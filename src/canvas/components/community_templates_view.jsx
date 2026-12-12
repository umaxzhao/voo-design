import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Heart,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkle,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { VOO_RUN_ORIGIN } from "../../shared/vps_origin.js";
import { DESIGN_SKILL_PRESETS } from "../../shared/agent_skills.js";
import { communityPrompt, localizedTemplateValue as localized } from "./community-template-selection.js";
import {
  COMMUNITY_CATEGORIES,
} from "./community_templates_data.js";
import {
  addTemplateComment,
  deleteTemplateComment,
  loadAllTemplateComments,
  resolveCommentAuthor,
} from "./community_template_comments.js";
import {
  COMMUNITY_POST_KIND,
  deleteUserCommunityPost,
  formatLikeCount,
  getInstalledSkillIds,
  loadCommunityLikes,
  loadCommunitySavedPosts,
  loadUserCommunityPosts,
  parseLikeMetric,
  toggleCommunityPostLike,
  toggleCommunityPostSave,
  toggleInstallCommunitySkill,
} from "./community_posts.js";
import CommunityPostComposer from "./community_post_composer.jsx";
import CommunityStylesGallery, { UI_INSPIRATION, PhoneStage, StyleDialog } from "./community_styles_gallery.jsx";
import CommunityImagePrompt, { CommunityPromptAction } from "./community_image_prompt.jsx";
import CommunityDiscussionsBbs from "./community_discussions_bbs.jsx";
import { debounce, SEARCH_DEBOUNCE_MS } from "../community_search.js";
import { resolveTheSvgUrl, TheSvgIcon } from "./thesvg_icon.jsx";

const UI_PAGE_SIZE = 24;
const uiPosts = UI_INSPIRATION.map(style => ({
  id: "ui:" + style.id,
  uiStyle: style,
  author: style.sourceName || "Stringers",
  title: { en: style.name, zh: style.nameZh || style.name },
  description: { en: style.tagline, zh: style.taglineZh || style.tagline },
  preview: style.coverImage,
  prompt: style.designMd,
}));

function mixInspirations(posts, styles) {
  const result = [];
  for (let i = 0; i < Math.max(posts.length, styles.length); i++) {
    if (posts[i]) result.push(posts[i]);
    if (styles[i]) result.push(styles[i]);
  }
  return result;
}

const TEMPLATE_API_URL = `${VOO_RUN_ORIGIN}/api/v1/templates`;

const MASONRY_FALLBACK_ASPECTS = [
  "aspect-[4/5]",
  "aspect-[16/10]",
  "aspect-[3/4]",
  "aspect-[4/3]",
  "aspect-[1/1]",
  "aspect-[4/5]",
];

const BUILTIN_COMMUNITY_SKILLS = DESIGN_SKILL_PRESETS.map((preset) => ({
  id: preset.id,
  skillId: preset.id,
  kind: COMMUNITY_POST_KIND.SKILL,
  type: COMMUNITY_POST_KIND.SKILL,
  title: preset.name,
  description: preset.description,
  descriptionKey: preset.descriptionKey,
  skillContent: preset.content,
  author: { name: preset.author || "VOO", verified: true },
  icon: preset.icon || "",
  iconUrl: preset.iconUrl || "",
  category: "skill",
}));

function CommunitySkillIcon({ item }) {
  const [failed, setFailed] = useState(false);
  if (item.iconUrl && !failed) {
    return (
      <img
        src={item.iconUrl}
        alt=""
        width={32}
        height={32}
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    );
  }
  const brand = resolveTheSvgUrl(item.icon) ? item.icon : item.title || item.icon || "";
  return (
    <TheSvgIcon
      brand={brand}
      size={15}
      fallback={<Sparkle size={14} strokeWidth={1.7} aria-hidden="true" />}
    />
  );
}

function resolveAuthorInfo(template, fallback) {
  if (template?.author && typeof template.author === "object") {
    return {
      name: template.author.name || fallback,
      verified: Boolean(template.author.verified),
    };
  }
  if (typeof template?.author === "string" && template.author.trim()) {
    return { name: template.author.trim(), verified: false };
  }
  return { name: fallback, verified: false };
}

function AuthorAvatar({ name, iconUrl = "" }) {
  const initial = String(name || "V").trim().charAt(0).toUpperCase() || "V";
  return (
    <span
      data-testid="community-author-avatar"
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.1] text-[10px] font-medium text-neutral-200"
    >
      {iconUrl ? (
        <img src={iconUrl} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        initial
      )}
    </span>
  );
}

function CommunityPostIcon({ item, authorName }) {
  const isSkill = item?.kind === COMMUNITY_POST_KIND.SKILL || Boolean(item?.skillContent);
  if (!isSkill) return <AuthorAvatar name={authorName} iconUrl={item?.iconUrl} />;
  return (
    <span
      data-testid="community-skill-icon"
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black text-white"
    >
      <CommunitySkillIcon item={item} />
    </span>
  );
}

function TemplatePreview({ template, natural = false }) {
  const { locale } = useI18n();
  if (template.preview) {
    return (
      <img
        src={template.preview}
        alt=""
        className={natural ? "block h-auto w-full object-cover" : "h-full w-full object-cover"}
        loading="lazy"
      />
    );
  }

  if (template.kind === COMMUNITY_POST_KIND.SKILL || template.skillContent) {
    const snippet = String(template.skillContent || template.description || "").trim();
    return (
      <div className="flex w-full flex-col gap-2.5 bg-neutral-950 p-4 text-left">
        <div className="flex items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-black text-neutral-200">
            {template.iconUrl ? (
              <img src={template.iconUrl} alt="" className="size-4 rounded-md object-cover" loading="lazy" />
            ) : (
              <Sparkle size={14} strokeWidth={1.6} aria-hidden="true" />
            )}
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">SKILL</span>
        </div>
        <pre className="line-clamp-5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-neutral-300">
          {snippet}
        </pre>
      </div>
    );
  }

  const text = communityPrompt(template, locale) || localized(template.description, locale);
  if (text) {
    return (
      <div className="flex w-full flex-col gap-2 bg-neutral-950 p-4 text-left">
        <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">PROMPT</span>
        <p className="line-clamp-6 text-xs leading-relaxed text-neutral-300">
          {text}
        </p>
      </div>
    );
  }

  return null;
}

function formatCommentTime(ts, locale) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

// Instagram-style split-view post dialog: visual/code left, author + caption + comments + actions right.
function TemplateDialog({
  template,
  title,
  locale,
  t,
  comments,
  focusComments,
  liked,
  saved,
  onToggleLike,
  onToggleSave,
  isSkillInstalled,
  onToggleSkill,
  onAddComment,
  onDeleteComment,
  onClose,
  onUse,
}) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const isSkill = template.kind === COMMUNITY_POST_KIND.SKILL || Boolean(template.skillContent);
  const textContent = isSkill
    ? String(template.skillContent || "")
    : communityPrompt(template, locale);
  const author = resolveAuthorInfo(template, t("welcome.community.commentAuthorFallback"));
  const likeLabel = formatLikeCount(template.stats?.likes, liked);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    if (focusComments) {
      inputRef.current?.focus();
    }
    return () => dialog.close();
  }, [focusComments]);

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onAddComment?.(template.id, trimmed);
    setDraft("");
  };

  const handleCopy = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard?.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const desc = template.descriptionKey
    ? t(template.descriptionKey)
    : localized(template.description, locale);

  return (
    <dialog
      ref={dialogRef}
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      aria-labelledby="template-dialog-title"
      data-testid="community-post-dialog"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-4xl max-h-[86vh] overflow-hidden rounded-2xl bg-neutral-900 p-0 text-white backdrop:bg-black/75"
    >
      <div className="flex max-h-[86vh] flex-col md:flex-row">
        {/* Left: Visual stage or Skill/Prompt specimen */}
        <div className="flex min-h-[240px] flex-1 flex-col justify-center overflow-y-auto bg-neutral-950 p-5 md:w-[56%]">
          {template.preview ? (
            <div className="overflow-hidden rounded-xl bg-black">
              <TemplatePreview template={template} natural />
            </div>
          ) : null}
          {!isSkill && template.preview && <CommunityImagePrompt key={template.id} src={template.preview} />}
          {textContent ? (
            <div className={template.preview ? "mt-4 rounded-xl bg-neutral-900 p-4" : "rounded-xl bg-neutral-900 p-4"}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                  {isSkill ? "SKILL" : "PROMPT"}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-1 text-[11px] text-neutral-300 hover:bg-white/[0.12] hover:text-white"
                >
                  {copied ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copied ? t("welcome.community.copied") : t("welcome.community.copyContent")}</span>
                </button>
              </div>
              <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-neutral-200">
                {textContent}
              </pre>
            </div>
          ) : !template.preview ? (
            <div className="aspect-[16/10] w-full overflow-hidden rounded-xl bg-neutral-900">
              <TemplatePreview template={template} />
            </div>
          ) : null}
        </div>

        {/* Right: Instagram-style author header, caption, comments, and sticky action bar */}
        <div className="flex min-h-0 flex-col border-t border-white/[0.06] md:w-[44%] md:border-l md:border-t-0">
          {/* Author Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <CommunityPostIcon item={template} authorName={author.name} />
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="truncate text-xs font-medium text-neutral-100">{author.name}</span>
                  {author.verified ? (
                    <CheckCircle2 size={12} className="shrink-0 text-[#a7ffd4]" aria-hidden="true" />
                  ) : null}
                </div>
                {template.createdAt ? (
                  <span className="block text-[10px] text-neutral-400">
                    {formatCommentTime(template.createdAt, locale)}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {isSkill ? (
                <button
                  type="button"
                  data-testid="install-community-skill"
                  onClick={() => onToggleSkill?.(template)}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                    isSkillInstalled
                      ? "bg-neutral-800 text-white hover:bg-neutral-700"
                      : "bg-white text-black hover:bg-neutral-200"
                  }`}
                >
                  {isSkillInstalled ? <Check size={12} /> : <Plus size={12} />}
                  <span>{isSkillInstalled ? t("welcome.community.installedSkill") : t("welcome.community.installSkill")}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="use-template"
                  onClick={() => onUse(template)}
                  className="h-7 rounded-lg bg-white px-3 text-[11px] font-medium text-black hover:bg-neutral-200"
                >
                  {t("welcome.community.useTemplate")}
                </button>
              )}
              <button
                type="button"
                autoFocus={!focusComments}
                onClick={onClose}
                aria-label={t("welcome.community.close")}
                className="rounded-md p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Caption + Tags + Scrollable Comments */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
            <div className="space-y-1.5">
              <h2 id="template-dialog-title" className="text-xs font-medium text-white">{title}</h2>
              {desc ? <p className="text-xs leading-relaxed text-neutral-300">{desc}</p> : null}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {(template.tags || []).slice(0, 4).map((tag) => (
                  <span key={tag} className="font-mono text-[10px] text-neutral-400">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>

            <section
              data-testid="template-comments-section"
              aria-label={t("welcome.community.comments")}
              className="space-y-2.5 border-t border-white/[0.06] pt-3"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-300">
                <span>{t("welcome.community.comments")}</span>
                <span className="tabular-nums text-neutral-400">{comments.length}</span>
              </div>
              {comments.length > 0 ? (
                <ul data-testid="template-comments-list" className="space-y-2">
                  {comments.map((item) => (
                    <li
                      key={item.id}
                      data-testid="template-comment-item"
                      className="flex items-start justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="truncate font-medium text-neutral-200">{item.author}</span>
                          {item.createdAt ? (
                            <span className="shrink-0 tabular-nums text-[10px] text-neutral-400">
                              {formatCommentTime(item.createdAt, locale)}
                            </span>
                          ) : null}
                        </div>
                        <p className="break-words text-xs leading-relaxed text-neutral-300">{item.text}</p>
                      </div>
                      <button
                        type="button"
                        data-testid="template-comment-delete"
                        aria-label={t("welcome.community.commentDelete")}
                        onClick={() => onDeleteComment?.(template.id, item.id)}
                        className="shrink-0 rounded-md p-1 text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-neutral-100"
                      >
                        <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-xs text-neutral-400">{t("welcome.community.commentEmpty")}</p>
              )}
            </section>
          </div>

          {/* Sticky Bottom Instagram Action Bar + Comment Input */}
          <div className="space-y-2.5 border-t border-white/[0.06] px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-pressed={liked}
                  aria-label={t("welcome.community.like")}
                  onClick={() => onToggleLike?.(template.id)}
                  className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
                    liked ? "text-rose-400" : "text-neutral-300 hover:text-white"
                  }`}
                >
                  <Heart size={16} strokeWidth={1.7} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
                  {likeLabel ? <span className="font-mono text-[11px] tabular-nums">{likeLabel}</span> : null}
                </button>
                <button
                  type="button"
                  aria-label={t("welcome.community.comments")}
                  onClick={() => inputRef.current?.focus()}
                  className="inline-flex items-center gap-1.5 text-xs text-neutral-300 hover:text-white"
                >
                  <MessageSquare size={15} strokeWidth={1.7} aria-hidden="true" />
                  {comments.length > 0 ? <span className="font-mono text-[11px] tabular-nums">{comments.length}</span> : null}
                </button>
              </div>
              <button
                type="button"
                aria-pressed={saved}
                aria-label={saved ? t("welcome.community.saved") : t("welcome.community.save")}
                onClick={() => onToggleSave?.(template.id)}
                className={`inline-flex items-center gap-1 text-xs transition-colors ${
                  saved ? "text-[#a7ffd4]" : "text-neutral-300 hover:text-white"
                }`}
              >
                <Bookmark size={16} strokeWidth={1.7} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                data-testid="template-comment-input"
                aria-label={t("welcome.community.commentPlaceholder")}
                placeholder={t("welcome.community.commentPlaceholder")}
                maxLength={500}
                className="min-w-0 flex-1 rounded-lg bg-neutral-950 px-3 py-2 text-xs text-white placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-white/30"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                data-testid="template-comment-submit"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:bg-white/[0.08] disabled:text-neutral-400"
              >
                <Send size={12} strokeWidth={1.8} aria-hidden="true" />
                <span>{t("welcome.community.commentPost")}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </dialog>
  );
}

const IS_BROWSER_ENV = typeof document !== "undefined";

/** The API sends inspiration images as `mediaType: "image"` without a kind. */
export function isDesignTemplate(template) {
  return (
    typeof template?.createDoc === "function" ||
    Boolean(template?.document) ||
    template?.kind === COMMUNITY_POST_KIND.DESIGN ||
    template?.type === COMMUNITY_POST_KIND.DESIGN ||
    Boolean(template?.preview && template?.mediaType !== "video") ||
    template?.mediaType === "image"
  );
}

/** Which online templates one community tab consumes; the rest own their catalogs. */
export function onlineTemplatesForTab(tab, templates) {
  const list = Array.isArray(templates) ? templates : [];
  if (tab === "templates") return list.filter(isDesignTemplate);
  if (tab === "prompts") return list.filter((template) => !isDesignTemplate(template));
  return [];
}

export default function CommunityTemplatesView({ onUseTemplate, onSelectDesignStyle }) {
  const { t, locale } = useI18n();
  const [viewMode, setViewMode] = useState("templates");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [sortBy, setSortBy] = useState("popular");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  // The input stays immediate; the catalog re-filters after the debounce.
  const commitSearch = useMemo(() => debounce(setSearchQuery, SEARCH_DEBOUNCE_MS), []);
  useEffect(() => () => commitSearch.cancel(), [commitSearch]);
  const updateSearch = (value) => {
    setSearchInput(value);
    commitSearch(value);
  };
  const clearSearch = () => {
    commitSearch.cancel();
    setSearchInput("");
    setSearchQuery("");
  };
  const [activeModalTemplate, setActiveModalTemplate] = useState(null);
  const [focusCommentsOnOpen, setFocusCommentsOnOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [userPosts, setUserPosts] = useState(() => loadUserCommunityPosts());
  const [likesByPost, setLikesByPost] = useState(() => loadCommunityLikes());
  const [savedByPost, setSavedByPost] = useState(() => loadCommunitySavedPosts());
  const [installedSkillIds, setInstalledSkillIds] = useState(() => getInstalledSkillIds());
  const [commentsByTemplate, setCommentsByTemplate] = useState(() => loadAllTemplateComments());
  const [onlineCategories, setOnlineCategories] = useState([]);
  const [onlineTemplates, setOnlineTemplates] = useState([]);
  const [onlineLoadState, setOnlineLoadState] = useState(() => (IS_BROWSER_ENV ? "loading" : "ready"));
  const [onlineReload, setOnlineReload] = useState(0);

  const userDesignPosts = userPosts.filter((p) => p.kind === COMMUNITY_POST_KIND.DESIGN);
  const userSkillPosts = userPosts.filter((p) => p.kind === COMMUNITY_POST_KIND.SKILL);
  const userPromptPosts = userPosts.filter((p) => p.kind === COMMUNITY_POST_KIND.PROMPT);
  const userDiscussionPosts = userPosts.filter((p) => p.kind === COMMUNITY_POST_KIND.DISCUSSION);

  const onlineDesignTemplates = onlineTemplatesForTab("templates", onlineTemplates);
  const onlinePromptTemplates = onlineTemplatesForTab("prompts", onlineTemplates);
  const isPromptMode = viewMode === "templates" && selectedCategory === "text-prompts";
  const isSkillMode = viewMode === "skills";
  const inInspiration = viewMode === "templates";
  const showInspiration = inInspiration && selectedCategory === "ui-design";
  const mixed = inInspiration && selectedCategory === "all";
  const [uiLimit, setUiLimit] = useState(UI_PAGE_SIZE);
  useEffect(() => setUiLimit(UI_PAGE_SIZE), [viewMode, selectedCategory, searchQuery, sortBy]);
  const textPrompts = [...userPromptPosts.filter(item => !isDesignTemplate(item)), ...onlinePromptTemplates]
    .filter(item => communityPrompt(item, locale).trim());
  const designs = [...userDesignPosts, ...userPromptPosts.filter(isDesignTemplate), ...onlineDesignTemplates]
    .filter(item => item.preview?.trim() || item.document || communityPrompt(item, locale).trim());
  const templates = isSkillMode
    ? [...userSkillPosts, ...BUILTIN_COMMUNITY_SKILLS]
    : isPromptMode ? textPrompts : designs;
  const categories = isSkillMode ? [] : [...COMMUNITY_CATEGORIES, ...onlineCategories].filter(
    (category, index, all) => all.findIndex(item => item.id === category.id) === index &&
      (category.id === "all" || designs.some(item => [item.category || item.categories].flat().includes(category.id))),
  );
  const loadState = isPromptMode && userPromptPosts.length === 0 ? onlineLoadState : "ready";

  const switchMode = (mode) => {
    setViewMode(mode);
    setSelectedCategory("all");
  };
  const [applyError, setApplyError] = useState(false);

  const handleAddComment = (templateId, text) => {
    const author = resolveCommentAuthor(t("welcome.community.commentAuthorFallback"));
    const nextList = addTemplateComment(templateId, { author, text });
    setCommentsByTemplate((prev) => ({ ...prev, [templateId]: nextList }));
  };

  const handleDeleteComment = (templateId, commentId) => {
    const nextList = deleteTemplateComment(templateId, commentId);
    setCommentsByTemplate((prev) => ({ ...prev, [templateId]: nextList }));
  };

  const handleToggleLike = (postId) => {
    setLikesByPost(toggleCommunityPostLike(postId));
  };

  const handleToggleSave = (postId) => {
    setSavedByPost(toggleCommunityPostSave(postId));
  };

  const handleToggleSkill = (skillPost) => {
    setInstalledSkillIds(toggleInstallCommunitySkill(skillPost));
  };

  const handleDeletePost = (postId) => {
    setUserPosts(deleteUserCommunityPost(postId));
    if (activeModalTemplate?.id === postId) setActiveModalTemplate(null);
  };

  const handlePublished = (created) => {
    setUserPosts(loadUserCommunityPosts());
    if (created.kind === COMMUNITY_POST_KIND.SKILL) {
      switchMode("skills");
    } else if (created.kind === COMMUNITY_POST_KIND.PROMPT) {
      switchMode("templates");
      if (!isDesignTemplate(created)) setSelectedCategory("text-prompts");
    } else if (created.kind === COMMUNITY_POST_KIND.DISCUSSION) {
      switchMode("discussions");
    } else {
      switchMode("templates");
    }
  };

  const openModal = (template, focusComments = false) => {
    setFocusCommentsOnOpen(focusComments);
    setActiveModalTemplate(template);
  };

  useEffect(() => {
    const controller = new AbortController();
    setOnlineLoadState("loading");
    fetch(TEMPLATE_API_URL, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Template API returned ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data.templates) || !Array.isArray(data.categories)) {
          throw new Error("Template API returned an invalid catalog");
        }
        setOnlineCategories(data.categories);
        setOnlineTemplates(
          data.templates.filter(
            (template) =>
              template?.id &&
              (template.body || template.prompt || template.preview || template.document || template.kind === "design" || template.type === "design"),
          ),
        );
        setOnlineLoadState("ready");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        console.error("[VOO] Failed to load online templates:", error);
        setOnlineLoadState("error");
      });
    return () => controller.abort();
  }, [onlineReload]);

  const title = (template) => {
    const key = `welcome.community.template.${template.id}`;
    const translated = t(key);
    if (translated && translated !== key) return translated;
    return localized(template.title, locale) || template.id;
  };
  const categoryLabel = (id) => {
    const category = categories.find((item) => item.id === id);
    if (category?.label) return t(category.label);
    return localized(category, locale) || id;
  };

  const filteredPosts = (() => {
    const query = searchQuery.trim().toLowerCase();
    const matches = (template) => {
      if (sortBy === "saved" && !savedByPost[template.id]) return false;
      const cat = template.category || template.categories;
      const matchCat =
        isPromptMode || selectedCategory === "all" ||
        (Array.isArray(cat) ? cat.includes(selectedCategory) : cat === selectedCategory);
      const catLabels = Array.isArray(cat) ? cat.map(categoryLabel) : [categoryLabel(cat || "")];
      const authorName = resolveAuthorInfo(template, "").name;
      return (
        matchCat &&
        (!query ||
          [
            title(template),
            localized(template.description, locale),
            localized(template.body, locale),
            localized(template.prompt, locale),
            template.uiStyle?.name, template.uiStyle?.tagline, template.uiStyle?.fits,
            template.skillContent,
            authorName,
            ...(template.tags || []),
            ...catLabels,
          ].some((value) => typeof value === "string" && value.toLowerCase().includes(query)))
      );
    };
    const list = templates.filter(matches);
    const styles = mixed ? uiPosts.filter(matches) : [];
    for (const group of [list, styles]) {
      if (sortBy === "newest") {
        group.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      } else if (sortBy === "popular") {
        group.sort((a, b) => {
          if (a.isUserPost !== b.isUserPost) return a.isUserPost ? -1 : 1;
          const likesA = parseLikeMetric(a.stats?.likes) + (likesByPost[a.id] ? 1 : 0);
          const likesB = parseLikeMetric(b.stats?.likes) + (likesByPost[b.id] ? 1 : 0);
          return likesB - likesA;
        });
      }
    }
    return { list, styles };
  })();
  const filteredTemplates = mixed
    ? mixInspirations(filteredPosts.list, filteredPosts.styles.slice(0, uiLimit))
    : filteredPosts.list;
  const remainingStyles = filteredPosts.styles.length - uiLimit;

  const handleUse = async (template, prompt) => {
    setActiveModalTemplate(null);
    setApplyError(false);
    try {
      if (template.uiStyle) await onSelectDesignStyle?.(template.uiStyle, prompt || template.prompt);
      else await onUseTemplate?.(template);
    } catch (error) {
      console.error("[VOO] Template could not be opened:", error);
      setApplyError(true);
    }
  };

  const isSkillPostInstalled = (item) => {
    const key = item.skillId || `community-${item.id}`;
    return installedSkillIds.has(key) || installedSkillIds.has(item.id);
  };

  const initialComposerKind =
    viewMode === "skills"
      ? COMMUNITY_POST_KIND.SKILL
      : isPromptMode
        ? COMMUNITY_POST_KIND.PROMPT
        : viewMode === "discussions"
          ? COMMUNITY_POST_KIND.DISCUSSION
          : COMMUNITY_POST_KIND.DESIGN;

  return (
    <CommunityPromptAction.Provider value={handleUse}>
    <section data-testid="community-templates" className="w-full space-y-5" aria-labelledby="templates-title">
      {applyError ? <p role="alert" className="text-xs text-rose-400">{t("welcome.community.applyFailed")}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="templates-title" className="text-[15px] font-medium text-white">{t("welcome.community.title")}</h1>
          <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-0.5" role="group">
            <button
              type="button"
              aria-pressed={viewMode === "templates"}
              data-testid="community-tab-templates"
              onClick={() => switchMode("templates")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "templates" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabTemplates")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "styles"}
              data-testid="community-tab-styles"
              onClick={() => switchMode("styles")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "styles" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabStyles")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "skills"}
              data-testid="community-tab-skills"
              onClick={() => switchMode("skills")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "skills" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabSkills")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "discussions"}
              data-testid="community-tab-discussions"
              onClick={() => switchMode("discussions")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "discussions" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabDiscussions")}
            </button>
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-56">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input type="search" value={searchInput} data-testid="community-search-input"
              onChange={(event) => updateSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !searchInput) return;
                event.preventDefault();
                clearSearch();
              }}
              aria-label={t(viewMode === "styles" ? "welcome.community.styleSearchPlaceholder" : viewMode === "discussions" ? "welcome.community.discussionSearchPlaceholder" : isSkillMode ? "welcome.community.skillSearchPlaceholder" : isPromptMode ? "welcome.community.promptSearchPlaceholder" : "welcome.community.searchPlaceholder")}
              placeholder={t(viewMode === "styles" ? "welcome.community.styleSearchPlaceholder" : viewMode === "discussions" ? "welcome.community.discussionSearchPlaceholder" : isSkillMode ? "welcome.community.skillSearchPlaceholder" : isPromptMode ? "welcome.community.promptSearchPlaceholder" : "welcome.community.searchPlaceholder")}
              className="w-full rounded-lg bg-neutral-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40" />
          </div>
          <button
            type="button"
            data-testid="community-new-post"
            onClick={() => setComposerOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>{t("welcome.community.newPost")}</span>
          </button>
        </div>
      </div>

      {viewMode === "styles" ? (
        <CommunityStylesGallery collection="brands" searchQuery={searchQuery} onClearSearch={clearSearch} onSelectDesignStyle={onSelectDesignStyle} />
      ) : viewMode === "discussions" ? (
        <CommunityDiscussionsBbs
          userDiscussions={userDiscussionPosts}
          searchQuery={searchQuery}
          locale={locale}
          t={t}
          commentsByPost={commentsByTemplate}
          likesByPost={likesByPost}
          onToggleLike={handleToggleLike}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onDeletePost={handleDeletePost}
        />
      ) : isSkillMode ? (
        <>
          {filteredTemplates.length ? (
            <div
              data-testid="community-skills-grid"
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
            >
              {filteredTemplates.map((skill) => {
                const skillInstalled = isSkillPostInstalled(skill);
                const desc = skill.descriptionKey
                  ? t(skill.descriptionKey)
                  : localized(skill.description, locale);
                return (
                  <div
                    key={skill.id}
                    data-testid="community-skill-card"
                    className={`flex items-start justify-between gap-2.5 rounded-2xl px-3.5 py-3 transition-colors ${
                      skillInstalled ? "bg-white/[0.08]" : "bg-white/[0.04]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openModal(skill, false)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left focus-visible:outline-none"
                    >
                      <span
                        data-testid="community-skill-icon"
                        aria-hidden="true"
                        className="mt-0.5 flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black text-white"
                      >
                        <CommunitySkillIcon item={skill} />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-neutral-100">
                          {title(skill)}
                        </div>
                        {desc ? (
                          <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-neutral-400">
                            {desc}
                          </div>
                        ) : null}
                      </div>
                    </button>
                    <div className="mt-0.5 flex shrink-0 items-center gap-1">
                      {skill.isUserPost ? (
                        <button
                          type="button"
                          data-testid="delete-community-post"
                          aria-label={t("welcome.community.deletePost")}
                          onClick={() => handleDeletePost(skill.id)}
                          className="inline-flex h-6 items-center justify-center rounded-md px-1.5 text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        data-testid="install-community-skill"
                        aria-pressed={skillInstalled}
                        onClick={() => handleToggleSkill(skill)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/30 ${
                          skillInstalled
                            ? "bg-neutral-800 text-white hover:bg-neutral-700"
                            : "bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12] hover:text-white"
                        }`}
                      >
                        {skillInstalled ? (
                          <Check size={12} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Plus size={12} strokeWidth={2} aria-hidden="true" />
                        )}
                        <span>
                          {skillInstalled ? t("welcome.community.installedSkill") : t("welcome.community.installSkill")}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-20 text-center">
              <p role="status" className="text-xs text-neutral-400">{t("welcome.community.empty")}</p>
              <button type="button" onClick={() => { clearSearch(); setSelectedCategory("all"); setSortBy("popular"); }}
                className="mt-3 text-xs text-neutral-300 hover:text-white hover:underline">{t("welcome.community.reset")}</button>
            </div>
          )}
          {activeModalTemplate && (
            <TemplateDialog
              template={activeModalTemplate}
              title={title(activeModalTemplate)}
              locale={locale}
              t={t}
              comments={commentsByTemplate[activeModalTemplate.id] || []}
              focusComments={focusCommentsOnOpen}
              liked={Boolean(likesByPost[activeModalTemplate.id])}
              saved={Boolean(savedByPost[activeModalTemplate.id])}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              isSkillInstalled={isSkillPostInstalled(activeModalTemplate)}
              onToggleSkill={handleToggleSkill}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onClose={() => { setActiveModalTemplate(null); setFocusCommentsOnOpen(false); }}
              onUse={handleUse}
            />
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {categories.length > 0 ? (
              <div className="flex flex-wrap gap-1" role="group" aria-label={t("welcome.community.categories")}>
                {(categories.some((c) => c.id === "all") ? categories : [{ id: "all" }, ...categories]).map((category) => (
                  <button key={category.id} type="button" aria-pressed={selectedCategory === category.id}
                    onClick={() => setSelectedCategory(category.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${selectedCategory === category.id ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}>
                    {category.id === "all" ? t("welcome.community.all") : (category.label ? t(category.label) : categoryLabel(category.id))}
                  </button>
                ))}
                {inInspiration && [
                  { id: "ui-design", test: "community-ui-inspiration", name: locale === "zh" ? "UI 设计" : "UI Design" },
                  ...(textPrompts.length ? [{ id: "text-prompts", test: "community-text-prompts", name: locale === "zh" ? "文字提示词" : "Text prompts" }] : []),
                ].map(item => (
                  <button key={item.id} type="button" aria-pressed={selectedCategory === item.id}
                    data-testid={item.test}
                    onClick={() => setSelectedCategory(item.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${selectedCategory === item.id ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}>
                    {item.name}
                  </button>
                ))}
              </div>
            ) : <div />}

            {/* Instagram-style feed sort: Popular / Newest / Saved */}
            {!showInspiration && <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5" role="group">
              {[
                { id: "popular", labelKey: "welcome.community.sortPopular" },
                { id: "newest", labelKey: "welcome.community.sortNewest" },
                { id: "saved", labelKey: "welcome.community.sortSaved" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sortBy === opt.id}
                  data-testid={`community-sort-${opt.id}`}
                  onClick={() => setSortBy(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                    sortBy === opt.id
                      ? "bg-white/10 font-medium text-white"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {t(opt.labelKey)}
                </button>
              ))}
            </div>}
          </div>

          {showInspiration ? null : loadState === "loading" ? (
            <div
              role="status"
              aria-label={t("welcome.community.loading")}
              data-testid="community-templates-loading"
              className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7].map((slot) => (
                <div key={slot} className="mb-4 break-inside-avoid">
                  <div
                    className={`w-full rounded-xl bg-neutral-900 ${
                      MASONRY_FALLBACK_ASPECTS[slot % MASONRY_FALLBACK_ASPECTS.length]
                    }`}
                  />
                </div>
              ))}
            </div>
          ) : loadState === "error" ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-20 text-center">
              <p className="text-xs text-neutral-400">{t("welcome.community.loadFailed")}</p>
              <button
                type="button"
                data-testid="community-templates-retry"
                onClick={() => setOnlineReload((value) => value + 1)}
                className="h-9 rounded-lg border border-white/15 px-4 text-xs text-neutral-200 outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#a7ffd4]/50"
              >
                {t("welcome.community.retry")}
              </button>
            </div>
          ) : filteredTemplates.length ? (
            <div
              data-testid="community-templates-masonry"
              className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4"
            >
              {filteredTemplates.map((template) => {
                const commentCount = (commentsByTemplate[template.id] || []).length;
                const liked = Boolean(likesByPost[template.id]);
                const saved = Boolean(savedByPost[template.id]);
                const likeLabel = formatLikeCount(template.stats?.likes, liked);
                const isSkill = template.kind === COMMUNITY_POST_KIND.SKILL || Boolean(template.skillContent);
                const skillInstalled = isSkill && isSkillPostInstalled(template);
                const author = resolveAuthorInfo(template, t("welcome.community.commentAuthorFallback"));
                return (
                  <article
                    key={template.id}
                    data-testid="template-card" data-template-id={template.id}
                    className="mb-4 break-inside-avoid overflow-hidden rounded-2xl bg-neutral-900/90"
                  >
                    {/* Instagram-style author header */}
                    <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <CommunityPostIcon item={template} authorName={author.name} />
                        <span className="truncate text-[11px] font-medium text-neutral-200">
                          {author.name}
                        </span>
                        {author.verified ? (
                          <CheckCircle2 size={11} className="shrink-0 text-[#a7ffd4]" aria-hidden="true" />
                        ) : null}
                      </div>
                      {template.createdAt ? (
                        <span className="shrink-0 text-[10px] text-neutral-400">
                          {formatCommentTime(template.createdAt, locale)}
                        </span>
                      ) : null}
                    </div>

                    {/* Visual media / preview (double-click to like) */}
                    <button
                      type="button"
                      data-testid={template.uiStyle ? `community-style-card-${template.uiStyle.id}` : undefined}
                      onClick={() => openModal(template, false)}
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        if (!liked) handleToggleLike(template.id);
                      }}
                      aria-label={`${t("welcome.community.preview")}: ${title(template)}`}
                      className="block w-full overflow-hidden bg-neutral-950 transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/50"
                    >
                      <div aria-hidden="true" className="w-full">
                        {template.uiStyle ? <PhoneStage style={template.uiStyle} /> : <TemplatePreview template={template} natural />}
                      </div>
                    </button>

                    {/* Instagram-style social action bar + caption */}
                    <div className="space-y-2 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            data-testid="template-like-trigger"
                            aria-pressed={liked}
                            aria-label={likeLabel ? `${t("welcome.community.like")} ${likeLabel}` : t("welcome.community.like")}
                            onClick={() => handleToggleLike(template.id)}
                            className={`inline-flex items-center gap-1 text-[11px] transition-colors ${
                              liked ? "text-rose-400" : "text-neutral-300 hover:text-white"
                            }`}
                          >
                            <Heart size={14} strokeWidth={1.7} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
                            {likeLabel ? <span className="font-mono tabular-nums">{likeLabel}</span> : null}
                          </button>
                          <button
                            type="button"
                            data-testid="template-comment-trigger"
                            aria-label={`${t("welcome.community.comments")}: ${title(template)}`}
                            onClick={() => openModal(template, true)}
                            className="inline-flex items-center gap-1 text-[11px] text-neutral-300 transition-colors hover:text-white"
                          >
                            <MessageSquare size={14} strokeWidth={1.7} aria-hidden="true" />
                            {commentCount > 0 ? <span className="font-mono tabular-nums">{commentCount}</span> : null}
                          </button>
                          <button
                            type="button"
                            data-testid="template-save-trigger"
                            aria-pressed={saved}
                            aria-label={saved ? t("welcome.community.saved") : t("welcome.community.save")}
                            onClick={() => handleToggleSave(template.id)}
                            className={`inline-flex items-center text-[11px] transition-colors ${
                              saved ? "text-[#a7ffd4]" : "text-neutral-300 hover:text-white"
                            }`}
                          >
                            <Bookmark size={14} strokeWidth={1.7} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {template.isUserPost ? (
                            <button
                              type="button"
                              data-testid="delete-community-post"
                              aria-label={t("welcome.community.deletePost")}
                              onClick={() => handleDeletePost(template.id)}
                              className="inline-flex h-6 items-center justify-center rounded-md px-1.5 text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                            </button>
                          ) : null}
                          {isSkill ? (
                            <button
                              type="button"
                              data-testid="install-community-skill"
                              onClick={() => handleToggleSkill(template)}
                              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                skillInstalled
                                  ? "bg-neutral-800 text-white hover:bg-neutral-700"
                                  : "bg-white/10 text-white hover:bg-white/20"
                              }`}
                            >
                              {skillInstalled ? t("welcome.community.installedSkill") : t("welcome.community.installSkill")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={template.uiStyle ? `community-style-use-${template.uiStyle.id}` : "use-template"}
                              onClick={() => handleUse(template)}
                              className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20"
                            >
                              {t("welcome.community.useTemplate")}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="min-w-0">
                        <h2 className="truncate text-xs font-medium text-white">{title(template)}</h2>
                        {(template.tags || []).length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {template.tags.slice(0, 3).map((tag) => (
                              <span key={tag} className="font-mono text-[10px] text-neutral-400">
                                #{tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="py-20 text-center">
              <p role="status" className="text-xs text-neutral-400">{t("welcome.community.empty")}</p>
              <button type="button" onClick={() => { clearSearch(); setSelectedCategory("all"); setSortBy("popular"); }}
                className="mt-3 text-xs text-neutral-300 hover:text-white hover:underline">{t("welcome.community.reset")}</button>
            </div>
          )}
          {remainingStyles > 0 && (
            <div className="flex justify-center">
              <button type="button" data-testid="community-styles-load-more"
                onClick={() => setUiLimit(limit => limit + UI_PAGE_SIZE)}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs text-neutral-100 hover:bg-white/15">
                {t("welcome.community.loadMoreStyles")} ({remainingStyles})
              </button>
            </div>
          )}
          {showInspiration && (
            <CommunityStylesGallery collection="inspiration" searchQuery={searchQuery}
              onClearSearch={clearSearch}
              onSelectDesignStyle={onSelectDesignStyle} />
          )}
          {activeModalTemplate?.uiStyle && !focusCommentsOnOpen ? (
            <StyleDialog style={activeModalTemplate.uiStyle} locale={locale} t={t}
              onClose={() => setActiveModalTemplate(null)}
              onUse={(_, prompt) => handleUse(activeModalTemplate, prompt)} />
          ) : activeModalTemplate && (
            <TemplateDialog
              template={activeModalTemplate}
              title={title(activeModalTemplate)}
              locale={locale}
              t={t}
              comments={commentsByTemplate[activeModalTemplate.id] || []}
              focusComments={focusCommentsOnOpen}
              liked={Boolean(likesByPost[activeModalTemplate.id])}
              saved={Boolean(savedByPost[activeModalTemplate.id])}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              isSkillInstalled={isSkillPostInstalled(activeModalTemplate)}
              onToggleSkill={handleToggleSkill}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              onClose={() => { setActiveModalTemplate(null); setFocusCommentsOnOpen(false); }}
              onUse={handleUse}
            />
          )}
        </>
      )}
      {composerOpen && (
        <CommunityPostComposer
          initialKind={initialComposerKind}
          t={t}
          onClose={() => setComposerOpen(false)}
          onPublished={handlePublished}
        />
      )}
    </section>
    </CommunityPromptAction.Provider>
  );
}
