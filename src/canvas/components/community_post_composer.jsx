import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ImagePlus, Layers, MessageSquare, Sparkle, Type, X } from "lucide-react";
import { useDesignStore } from "../../store/design_store.js";
import {
  COMMUNITY_POST_KIND,
  DISCUSSION_CATEGORIES,
  createUserCommunityPost,
} from "./community_posts.js";
import { nextTabIndex } from "./tab_roving.js";

export const KIND_TABS = [
  { id: COMMUNITY_POST_KIND.DESIGN, labelKey: "welcome.community.postKindDesign", Icon: Layers },
  { id: COMMUNITY_POST_KIND.SKILL, labelKey: "welcome.community.postKindSkill", Icon: Sparkle },
  { id: COMMUNITY_POST_KIND.PROMPT, labelKey: "welcome.community.postKindPrompt", Icon: Type },
  { id: COMMUNITY_POST_KIND.DISCUSSION, labelKey: "welcome.community.postKindDiscussion", Icon: MessageSquare },
];

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Roving index for the post-kind tablist; an unknown kind starts from the first tab. */
export function communityKindTabIndex(kind, key) {
  const index = KIND_TABS.findIndex((tab) => tab.id === kind);
  const target = nextTabIndex(key, Math.max(index, 0), KIND_TABS.length);
  return target === null ? null : KIND_TABS[target].id;
}

/** Arrow keys, Home and End move the kind selection and its focus; true when handled. */
export function handleCommunityKindKeyDown(event, kind, onSelect) {
  const targetId = communityKindTabIndex(kind, event.key);
  if (targetId === null) return false;
  event.preventDefault();
  onSelect(targetId);
  const targetIndex = KIND_TABS.findIndex((tab) => tab.id === targetId);
  event.currentTarget.querySelectorAll('[role="tab"]')[targetIndex]?.focus();
  return true;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

function captureActiveCanvasDocument() {
  try {
    const store = useDesignStore.getState();
    const nodeId = store.editingNodeId || store.nodes?.[0]?.id;
    if (!nodeId) return null;
    const editor = typeof window !== "undefined" ? window.__vooEditors?.[nodeId] : null;
    const doc = editor?.serialise?.() || store.nodes?.find((n) => n.id === nodeId)?.data?.editorDoc || null;
    if (!doc) return null;
    return {
      document: structuredClone(doc),
      title: String(store.fileName || "").replace(/\.voo$/i, "") || "",
      width: Number(doc.width) || 1440,
      height: Number(doc.height) || 900,
    };
  } catch {
    return null;
  }
}

export default function CommunityPostComposer({ initialKind = COMMUNITY_POST_KIND.DESIGN, t, onClose, onPublished }) {
  const dialogRef = useRef(null);
  const fileInputRef = useRef(null);
  const [kind, setKind] = useState(initialKind);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [promptBody, setPromptBody] = useState("");
  const [skillContent, setSkillContent] = useState("");
  const [discussionCategory, setDiscussionCategory] = useState("general");
  const [preview, setPreview] = useState("");
  const [attachedDoc, setAttachedDoc] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const handleImagePick = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setError(t("welcome.community.postImageTooLarge"));
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPreview(dataUrl);
      setError("");
    } catch {
      setError(t("welcome.community.postImageError"));
    }
  };

  const handleImportCurrentCanvas = () => {
    const captured = captureActiveCanvasDocument();
    if (!captured) {
      setError(t("welcome.community.postNoCanvas"));
      return;
    }
    setAttachedDoc(captured);
    if (!title.trim() && captured.title) setTitle(captured.title);
    setError("");
  };

  const canSubmit =
    title.trim().length > 0 &&
    (kind === COMMUNITY_POST_KIND.DESIGN ||
      (kind === COMMUNITY_POST_KIND.SKILL && skillContent.trim().length > 0) ||
      ((kind === COMMUNITY_POST_KIND.PROMPT || kind === COMMUNITY_POST_KIND.DISCUSSION) &&
        promptBody.trim().length > 0));

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    const created = createUserCommunityPost({
      kind,
      title,
      description: kind === COMMUNITY_POST_KIND.DISCUSSION ? "" : description,
      body:
        kind === COMMUNITY_POST_KIND.PROMPT || kind === COMMUNITY_POST_KIND.DISCUSSION
          ? promptBody
          : "",
      skillContent: kind === COMMUNITY_POST_KIND.SKILL ? skillContent : "",
      preview: kind === COMMUNITY_POST_KIND.DISCUSSION ? "" : preview,
      document: kind === COMMUNITY_POST_KIND.DESIGN ? attachedDoc?.document ?? null : null,
      width: attachedDoc?.width ?? 1440,
      height: attachedDoc?.height ?? 900,
      category:
        kind === COMMUNITY_POST_KIND.DISCUSSION
          ? discussionCategory
          : kind === COMMUNITY_POST_KIND.SKILL
            ? "skill"
            : kind === COMMUNITY_POST_KIND.PROMPT
              ? "prompt"
              : "web",
    });
    if (created) {
      onPublished?.(created);
      onClose?.();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="community-composer-title"
      data-testid="community-post-composer"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl bg-neutral-900 p-0 text-white backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
        <h2 id="community-composer-title" className="text-xs font-medium text-neutral-100">
          {t("welcome.community.newPostTitle")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("welcome.community.close")}
          className="rounded-md p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
        >
          <X size={15} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5">
        {/* 4 post kinds: Design / Skill / Prompt / Discussion */}
        <div
          className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.04] p-1"
          role="tablist"
          onKeyDown={(event) =>
            handleCommunityKindKeyDown(event, kind, (id) => {
              setKind(id);
              setError("");
            })
          }
        >
          {KIND_TABS.map(({ id, labelKey, Icon }) => {
            const active = kind === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-testid={`community-composer-kind-${id}`}
                onClick={() => {
                  setKind(id);
                  setError("");
                }}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs transition-colors ${
                  active
                    ? "bg-white/[0.12] font-medium text-white"
                    : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
                }`}
              >
                <Icon size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>{t(labelKey)}</span>
              </button>
            );
          })}
        </div>

        <label className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
          <span>{t("welcome.community.postTitleLabel")}</span>
          <input
            type="text"
            required
            autoFocus
            maxLength={80}
            data-testid="community-composer-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("welcome.community.postTitlePlaceholder")}
            className="w-full rounded-xl bg-neutral-800 px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          />
        </label>

        {kind === COMMUNITY_POST_KIND.DISCUSSION ? (
          <>
            <div className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
              <span>{t("welcome.community.postDiscussionCategory")}</span>
              <div className="flex flex-wrap gap-1.5" role="group">
                {DISCUSSION_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={discussionCategory === cat.id}
                    onClick={() => setDiscussionCategory(cat.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
                      discussionCategory === cat.id
                        ? "bg-white/15 font-medium text-white"
                        : "bg-white/[0.04] text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-200"
                    }`}
                  >
                    {t(cat.labelKey)}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
              <span>{t("welcome.community.postDiscussionBody")}</span>
              <textarea
                rows={6}
                required
                data-testid="community-composer-discussion-input"
                value={promptBody}
                onChange={(e) => setPromptBody(e.target.value)}
                placeholder={t("welcome.community.postDiscussionPlaceholder")}
                className="w-full rounded-xl bg-neutral-800 px-3 py-2 text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              />
            </label>
          </>
        ) : (
          <label className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
            <span>{t("welcome.community.postDescLabel")}</span>
            <input
              type="text"
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("welcome.community.postDescPlaceholder")}
              className="w-full rounded-xl bg-neutral-800 px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            />
          </label>
        )}

        {kind === COMMUNITY_POST_KIND.SKILL && (
          <label className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
            <span>{t("welcome.community.postSkillLabel")}</span>
            <textarea
              rows={5}
              required
              data-testid="community-composer-skill-input"
              value={skillContent}
              onChange={(e) => setSkillContent(e.target.value)}
              placeholder={t("welcome.community.postSkillPlaceholder")}
              className="w-full rounded-xl bg-neutral-800 px-3 py-2 font-mono text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            />
          </label>
        )}

        {kind === COMMUNITY_POST_KIND.PROMPT && (
          <label className="flex flex-col gap-1.5 text-[11px] text-neutral-400">
            <span>{t("welcome.community.postPromptLabel")}</span>
            <textarea
              rows={5}
              required
              data-testid="community-composer-prompt-input"
              value={promptBody}
              onChange={(e) => setPromptBody(e.target.value)}
              placeholder={t("welcome.community.postPromptPlaceholder")}
              className="w-full rounded-xl bg-neutral-800 px-3 py-2 text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            />
          </label>
        )}

        {/* Cover image upload & optional current-canvas import for non-discussion posts */}
        {kind !== COMMUNITY_POST_KIND.DISCUSSION && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImagePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs text-neutral-200 transition-colors hover:bg-white/[0.12]"
            >
              <ImagePlus size={13} strokeWidth={1.6} aria-hidden="true" />
              <span>{preview ? t("welcome.community.postChangeImage") : t("welcome.community.postUploadImage")}</span>
            </button>
            {kind === COMMUNITY_POST_KIND.DESIGN && (
              <button
                type="button"
                onClick={handleImportCurrentCanvas}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs text-neutral-200 transition-colors hover:bg-white/[0.12]"
              >
                <Layers size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>
                  {attachedDoc
                    ? t("welcome.community.postCanvasAttached")
                    : t("welcome.community.postImportCanvas")}
                </span>
              </button>
            )}
          </div>
          {preview ? (
            <div className="relative overflow-hidden rounded-xl bg-neutral-950">
              <img src={preview} alt="" className="max-h-44 w-full object-cover" />
              <button
                type="button"
                onClick={() => setPreview("")}
                aria-label={t("welcome.community.close")}
                className="absolute right-2 top-2 rounded-full bg-black/70 p-1 text-neutral-200 hover:bg-black"
              >
                <X size={12} />
              </button>
            </div>
          ) : null}
        </div>
        )}

        {error ? <p role="alert" className="text-[11px] text-rose-400">{error}</p> : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/[0.06] px-3.5 py-2 text-xs text-neutral-300 transition-colors hover:bg-white/[0.12]"
          >
            {t("welcome.community.postCancel")}
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            data-testid="community-composer-submit"
            className="rounded-lg bg-white px-4 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:bg-white/10 disabled:text-neutral-400"
          >
            {t("welcome.community.postPublish")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

CommunityPostComposer.propTypes = {
  initialKind: PropTypes.string,
  t: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onPublished: PropTypes.func.isRequired,
};
