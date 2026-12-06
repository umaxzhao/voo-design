import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, Search, Send, Trash2, X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { VOO_RUN_ORIGIN } from "../../shared/vps_origin.js";
import { localizedTemplateValue as localized } from "./community-template-selection.js";
import {
  COMMUNITY_TEMPLATES,
  COMMUNITY_CATEGORIES,
} from "./community_templates_data.js";
import {
  addTemplateComment,
  deleteTemplateComment,
  loadAllTemplateComments,
  resolveCommentAuthor,
} from "./community_template_comments.js";
import CommunityStylesGallery from "./community_styles_gallery.jsx";
import { COMMUNITY_STYLE_PRESETS } from "../editor/design_system_presets.js";

const TEMPLATE_API_URL = `${VOO_RUN_ORIGIN}/api/v1/templates`;

const MASONRY_FALLBACK_ASPECTS = [
  "aspect-[4/5]",
  "aspect-[16/10]",
  "aspect-[3/4]",
  "aspect-[4/3]",
  "aspect-[1/1]",
  "aspect-[4/5]",
];

function TemplatePreview({ template, fallbackIndex = 0, natural = false }) {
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

  const aspectClass = natural
    ? template.width && template.height && template.height > template.width
      ? "aspect-[3/4]"
      : MASONRY_FALLBACK_ASPECTS[fallbackIndex % MASONRY_FALLBACK_ASPECTS.length]
    : "h-full";
  return <div className={`w-full bg-neutral-900 ${aspectClass}`} />;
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

// Native dialog supplies focus containment, Escape dismissal, and focus restoration.
function TemplateDialog({
  template,
  title,
  locale,
  t,
  comments,
  focusComments,
  onAddComment,
  onDeleteComment,
  onClose,
  onUse,
}) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const [draft, setDraft] = useState("");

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

  return (
    <dialog ref={dialogRef} onClose={onClose} aria-labelledby="template-dialog-title"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl bg-neutral-900 p-0 text-white backdrop:bg-black/70">
      <div className="flex items-center justify-between px-5 py-4">
        <h2 id="template-dialog-title" className="text-xs font-medium">{title}</h2>
        <button type="button" autoFocus={!focusComments} onClick={onClose} aria-label={t("welcome.community.close")}
          className="rounded-md p-1 text-neutral-400 hover:bg-white/10 hover:text-white"><X size={16} /></button>
      </div>
      <div aria-hidden="true" className="mx-5 aspect-[16/10] overflow-hidden rounded-lg bg-neutral-950">
        <TemplatePreview template={template} />
      </div>
      <div className="flex items-center justify-between gap-4 p-5">
        <span className="line-clamp-2 max-w-[70%] text-xs text-neutral-400">{localized(template.description, locale)}</span>
        <button type="button" data-testid="use-template" onClick={() => onUse(template)}
          className="shrink-0 rounded-lg bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200">{t("welcome.community.useTemplate")}</button>
      </div>

      <section
        data-testid="template-comments-section"
        aria-label={t("welcome.community.comments")}
        className="space-y-3 border-t border-white/[0.06] px-5 py-4"
      >
        <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-200">
          <MessageSquare size={13} strokeWidth={1.7} aria-hidden="true" className="text-neutral-400" />
          <span>{t("welcome.community.comments")}</span>
          <span className="tabular-nums text-[11px] text-neutral-500">{comments.length}</span>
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
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:bg-white/[0.08] disabled:text-neutral-500"
          >
            <Send size={12} strokeWidth={1.8} aria-hidden="true" />
            <span>{t("welcome.community.commentPost")}</span>
          </button>
        </form>

        {comments.length > 0 ? (
          <ul data-testid="template-comments-list" className="space-y-2">
            {comments.map((item) => (
              <li
                key={item.id}
                data-testid="template-comment-item"
                className="flex items-start justify-between gap-3 rounded-lg bg-neutral-950 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="truncate font-medium text-neutral-200">{item.author}</span>
                    {item.createdAt ? (
                      <span className="shrink-0 tabular-nums text-[10px] text-neutral-500">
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
                  className="shrink-0 rounded-md p-1 text-neutral-500 transition-colors hover:bg-white/[0.06] hover:text-neutral-200"
                >
                  <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-xs text-neutral-500">{t("welcome.community.commentEmpty")}</p>
        )}
      </section>
    </dialog>
  );
}

const IS_BROWSER_ENV = typeof document !== "undefined";

export default function CommunityTemplatesView({ onUseTemplate, onSelectDesignStyle }) {
  const { t, locale } = useI18n();
  const [viewMode, setViewMode] = useState("templates");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeModalTemplate, setActiveModalTemplate] = useState(null);
  const [focusCommentsOnOpen, setFocusCommentsOnOpen] = useState(false);
  const [commentsByTemplate, setCommentsByTemplate] = useState(() => loadAllTemplateComments());
  const [onlineTemplates, setOnlineTemplates] = useState([]);
  const [onlineCategories, setOnlineCategories] = useState([]);
  const [onlineLoadState, setOnlineLoadState] = useState(() => (IS_BROWSER_ENV ? "loading" : "ready"));
  // Real page templates (editable scene documents) vs. prompt-only entries.
  const isDesignTemplate = (template) =>
    typeof template.createDoc === "function" ||
    Boolean(template.document) ||
    template.kind === "design" ||
    template.type === "design";
  const onlineDesignTemplates = onlineTemplates.filter(isDesignTemplate);
  const onlinePromptTemplates = onlineTemplates.filter((template) => !isDesignTemplate(template));
  const isPromptMode = viewMode === "prompts";
  const templates = isPromptMode
    ? onlinePromptTemplates
    : [...COMMUNITY_TEMPLATES, ...onlineDesignTemplates];
  const categories = isPromptMode ? onlineCategories : COMMUNITY_CATEGORIES;
  const loadState = isPromptMode ? onlineLoadState : "ready";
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

  const openModal = (template, focusComments = false) => {
    setFocusCommentsOnOpen(focusComments);
    setActiveModalTemplate(template);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch(TEMPLATE_API_URL, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Template API returned ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data.templates) || !Array.isArray(data.categories)) {
          throw new Error("Template API returned an invalid catalog");
        }
        setOnlineTemplates(
          data.templates.filter(
            (template) =>
              template?.id &&
              (template.body || template.document || template.kind === "design" || template.type === "design"),
          ),
        );
        setOnlineCategories(data.categories);
        setOnlineLoadState("ready");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        console.error("[VOO] Failed to load online templates:", error);
        setOnlineLoadState("error");
      });
    return () => controller.abort();
  }, []);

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
  const filteredTemplates = (() => {
    const query = searchQuery.trim().toLowerCase();
    return templates.filter((template) => {
      const cat = template.category || template.categories;
      const matchCat =
        selectedCategory === "all" ||
        (Array.isArray(cat) ? cat.includes(selectedCategory) : cat === selectedCategory);
      const catLabels = Array.isArray(cat) ? cat.map(categoryLabel) : [categoryLabel(cat || "")];
      return (
        matchCat &&
        (!query ||
          [
            title(template),
            localized(template.description, locale),
            localized(template.body, locale),
            ...catLabels,
          ].some((value) => typeof value === "string" && value.toLowerCase().includes(query)))
      );
    });
  })();
  const handleUse = async (template) => {
    setActiveModalTemplate(null);
    setApplyError(false);
    try { await onUseTemplate?.(template); }
    catch (error) {
      console.error("[VOO] Template could not be opened:", error);
      setApplyError(true);
    }
  };
  return (
    <section data-testid="community-templates" className="w-full space-y-5" aria-labelledby="templates-title">
      {applyError ? <p role="alert" className="text-xs text-rose-400">{t("welcome.community.applyFailed")}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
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
              aria-pressed={viewMode === "prompts"}
              data-testid="community-tab-prompts"
              onClick={() => switchMode("prompts")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "prompts" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabPrompts")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "styles"}
              data-testid="community-tab-styles"
              onClick={() => switchMode("styles")}
              className={`rounded-lg px-3 py-1 text-xs transition-colors ${viewMode === "styles" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}
            >
              {t("welcome.community.tabStyles", { count: COMMUNITY_STYLE_PRESETS.length })}
            </button>
          </div>
        </div>
        <div className="relative w-full sm:w-64">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)}
            aria-label={t(viewMode === "styles" ? "welcome.community.styleSearchPlaceholder" : isPromptMode ? "welcome.community.promptSearchPlaceholder" : "welcome.community.searchPlaceholder")}
            placeholder={t(viewMode === "styles" ? "welcome.community.styleSearchPlaceholder" : isPromptMode ? "welcome.community.promptSearchPlaceholder" : "welcome.community.searchPlaceholder")}
            className="w-full rounded-lg bg-neutral-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40" />
        </div>
      </div>
      {viewMode === "styles" ? (
        <CommunityStylesGallery searchQuery={searchQuery} onSelectDesignStyle={onSelectDesignStyle} />
      ) : (
        <>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t("welcome.community.categories")}>
        {(categories.some((c) => c.id === "all") ? categories : [{ id: "all" }, ...categories]).map((category) => (
          <button key={category.id} type="button" aria-pressed={selectedCategory === category.id}
            onClick={() => setSelectedCategory(category.id)}
            className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${selectedCategory === category.id ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"}`}>
            {category.id === "all" ? t("welcome.community.all") : (category.label ? t(category.label) : categoryLabel(category.id))}
          </button>
        ))}
      </div>
      {loadState === "loading" ? (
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
        <p role="alert" className="py-20 text-center text-xs text-neutral-400">{t("welcome.community.loadFailed")}</p>
      ) : filteredTemplates.length ? (
        <div
          data-testid="community-templates-masonry"
          className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4"
        >
          {filteredTemplates.map((template, index) => {
            const commentCount = (commentsByTemplate[template.id] || []).length;
            return (
            <article
              key={template.id}
              data-testid="template-card"
              className="mb-4 break-inside-avoid overflow-hidden rounded-xl bg-neutral-900/80"
            >
              <button
                type="button"
                onClick={() => openModal(template, false)}
                aria-label={`${t("welcome.community.preview")}: ${title(template)}`}
                className="block w-full overflow-hidden bg-neutral-900 transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/50"
              >
                <div aria-hidden="true" className="w-full">
                  <TemplatePreview template={template} fallbackIndex={index} natural />
                </div>
              </button>
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <h2 className="truncate text-xs font-medium text-white">{title(template)}</h2>
                  <p className="mt-0.5 truncate text-[11px] text-neutral-500">
                    {categoryLabel(template.category || template.categories?.[0] || "")}
                    {template.width && template.height ? ` · ${template.width} × ${template.height} px` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="template-comment-trigger"
                    aria-label={`${t("welcome.community.comments")}: ${title(template)}`}
                    onClick={() => openModal(template, true)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white"
                  >
                    <MessageSquare size={12} strokeWidth={1.7} aria-hidden="true" />
                    {commentCount > 0 ? <span className="tabular-nums">{commentCount}</span> : null}
                  </button>
                  <button type="button" data-testid="use-template" onClick={() => handleUse(template)}
                    className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white transition-colors hover:bg-white/20">{t("welcome.community.useTemplate")}</button>
                </div>
              </div>
            </article>
            );
          })}
        </div>
      ) : (
        <div className="py-20 text-center">
          <p role="status" className="text-xs text-neutral-400">{t("welcome.community.empty")}</p>
          <button type="button" onClick={() => { setSearchQuery(""); setSelectedCategory("all"); }}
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
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onClose={() => { setActiveModalTemplate(null); setFocusCommentsOnOpen(false); }}
          onUse={handleUse}
        />
      )}
        </>
      )}
    </section>
  );
}
