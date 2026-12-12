import { createContext, useContext, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useI18n } from "../use_i18n.js";
import { getModelForBot } from "../agent/agent-model-selection.js";

export const CommunityPromptAction = createContext(null);

export default function CommunityImagePrompt({ src }) {
  const applyPrompt = useContext(CommunityPromptAction);
  const { locale, t } = useI18n();
  const zh = locale === "zh";
  const request = useRef(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  if (!src) return null;
  const infer = async () => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const { inferImagePrompt } = await import("./community-image-prompt.js");
      setPrompt(await inferImagePrompt(src, locale, controller.signal));
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err.message === "vision"
        ? (zh ? "请先选择支持图片的云端模型" : "Select a cloud vision model first")
        : (zh ? "反推失败，请检查图片和模型连接后重试" : "Check the image and model connection, then retry"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 text-[11px] text-neutral-300">
      {prompt ? <>
        <div className="flex items-center justify-between gap-2">
          <span>{zh ? "AI 反推提示词" : "AI-inferred prompt"}</span>
          {applyPrompt && <button type="button" className="ml-auto hover:text-white" onClick={() => applyPrompt({ prompt })}>{t("welcome.community.useTemplate")}</button>}
          <button type="button" className="hover:text-white" onClick={async () => {
            try { await navigator.clipboard.writeText(prompt); setCopied(true); }
            catch { setError(t("welcome.community.copyFailed")); }
          }}>{t(copied ? "welcome.community.copied" : "welcome.community.copyContent")}</button>
        </div>
        <p className="mt-2 select-text whitespace-pre-wrap break-words leading-relaxed">{prompt}</p>
      </> : <button type="button" disabled={busy} onClick={infer}
        title={getModelForBot()} data-testid="community-reverse-prompt"
        className="rounded-lg bg-white/[0.06] px-3 py-2 hover:bg-white/10 disabled:opacity-50">
        {busy ? t("node.reversePrompt.analyzing") : zh ? "反推提示词" : "Infer prompt"}
      </button>}
      {error && <p role="alert" className="mt-1 text-rose-300">{error}</p>}
    </div>
  );
}

CommunityImagePrompt.propTypes = { src: PropTypes.string };
