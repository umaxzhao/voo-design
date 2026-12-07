/**
 * Renderer client for web image generation.
 *
 * Electron uses its local bridge and the hosted editor uses Chrome messaging.
 */

import { abortable } from "./abortable.js";
import { detectBridge } from "../bridge.js";
import { BG, EVENTS } from "../../shared/messages.js";

export const DESKTOP_REQUIRED_MESSAGE =
  "Web image generation needs the Voo Create Chrome extension or the desktop app.";

const PROVIDER_NAME = { chatgpt: "ChatGPT", gemini: "Gemini" };

export function isEditableWebDesignPrompt(prompt) {
  return /(?:可编辑.{0,8}(?:设计|图层|画布)|(?:生成|转成|转为|还原成)\s*成?\s*设计稿?(?:[。！!,.，\s]|$)|\beditable\s+(?:html|design|layers)\b|\b(?:return|output|generate|write)\b.{0,22}\bhtml\b)/i.test(prompt);
}

let hostedBridgeProbe;

export function detectHostedWebImageBridge() {
  hostedBridgeProbe ??= detectBridge({ requireWebImage: true }).then((bridge) => {
    if (!bridge) {
      hostedBridgeProbe = undefined;
      return null;
    }
    bridge.onEvent(EVENTS.BRIDGE_INVALIDATED, () => { hostedBridgeProbe = undefined; });
    return {
      onWebImageProgress: (listener) => bridge.onEvent(EVENTS.RUN_PROGRESS, listener),
      async webImageGenerate({ provider, prompt, count, images, jobId, medium }) {
        try {
          const outcome = await bridge.callJob(
            BG.ROUTE_PLATFORM_REQUEST,
            {
              platform: provider,
              prompt,
              count,
              ...(Array.isArray(images) && images.length ? { images } : {}),
              ...(medium === "html" ? { medium } : {}),
            },
            BG.PLATFORM_JOB_DONE,
            { jobId },
          );
          return { ok: true, ...outcome.result };
        } catch (error) {
          if (["extensionReloaded", "bridgeUnreachable"].includes(error?.code)) hostedBridgeProbe = undefined;
          return { ok: false, code: error?.code, error: error?.message };
        }
      },
    };
  }, () => {
    hostedBridgeProbe = undefined;
    return null;
  });
  return hostedBridgeProbe;
}

export function resolveWebImageBridge(desktop = globalThis.window?.vooDesktop) {
  return desktop?.webImageGenerate ? desktop : detectHostedWebImageBridge();
}

/** Status line shown on the in-progress tool card. */
export function webImageStatusLine(provider, stage) {
  const name = PROVIDER_NAME[provider] || "Chrome";
  switch (stage) {
    case "launching":
      return "Opening Chrome…";
    case "opening":
      return `Connecting the ${name} extension…`;
    case "login_required":
      return `Please sign in to ${name} in the Chrome window`;
    case "submitting":
      return `${name}: submitting…`;
    case "generating":
      return `${name}: generating…`;
    case "downloading":
      return `${name}: downloading…`;
    case "done":
      return `${name}: done`;
    case "error":
      return `${name}: failed`;
    default:
      return `${name}: ${stage || "working"}…`;
  }
}

export async function generateImageWeb(
  { provider, prompt, count, images, medium },
  { bridge = globalThis.window?.vooDesktop, onProgress, jobId, signal } = {},
) {
  if (!bridge?.webImageGenerate) bridge = await resolveWebImageBridge(bridge);
  signal?.throwIfAborted();
  if (!bridge?.webImageGenerate) {
    return { ok: false, code: "needsDesktopApp", error: DESKTOP_REQUIRED_MESSAGE };
  }
  const id = jobId || `webimg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let unsubscribe = () => {};
  if (onProgress && typeof bridge.onWebImageProgress === "function") {
    unsubscribe = bridge.onWebImageProgress((event) => {
      if (!event?.jobId || event.jobId === id) onProgress(event);
    }) ?? (() => {});
  }
  try {
    const requestPayload = {
      provider,
      prompt,
      count,
      ...(Array.isArray(images) && images.length ? { images } : {}),
      ...(medium === "html" ? { medium } : {}),
      jobId: id,
    };
    const result = await abortable(() => bridge.webImageGenerate(requestPayload), signal);
    if (result?.ok === false) {
      return {
        ok: false,
        code: result.code || "generic",
        error: result.error || result.code || "generic",
        jobId: id,
      };
    }
    return { ...result, jobId: id };
  } finally {
    unsubscribe();
  }
}
