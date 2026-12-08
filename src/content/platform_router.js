/**
 * Finds or opens the ChatGPT / Gemini tab and hands it one job.
 *
 * The extension owns the tabs. The desktop app only names a platform. A
 * missing content script (tab still loading, or the extension just installed)
 * is retried; a login or composer error from the page is returned as-is.
 */

import { codedError } from "./errors.js";
import { CHATGPT_URL } from "./adapters/chatgpt.js";
import { GEMINI_URL } from "./adapters/gemini.js";

export const PLATFORM_URLS = Object.freeze({
  chatgpt: CHATGPT_URL,
  gemini: GEMINI_URL,
});

const RECEIVER_MISSING = /Receiving end does not exist|Could not establish connection/i;
const pendingTabSelections = new WeakMap();

export function platformFromUrl(url) {
  try {
    const { hostname } = new URL(url ?? "");
    if (hostname === "chatgpt.com" || hostname === "chat.openai.com") return "chatgpt";
    if (hostname === "gemini.google.com") return "gemini";
    return null;
  } catch {
    return null;
  }
}

async function findOrCreatePlatformTab(tabs, platform, { activate, allowCreate, windows }) {
  const matches = (await tabs.query({})).filter((tab) =>
    tab.id != null && platformFromUrl(tab.pendingUrl || tab.url) === platform,
  );
  matches.sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  if (matches.length) return { tabId: matches[0].id, created: false };
  if (!allowCreate) throw codedError("platformTabMissing");

  const url = PLATFORM_URLS[platform];
  const browserWindows = await windows?.getAll({ windowTypes: ["normal"] });
  const tab = browserWindows?.length === 0
    ? (await windows.create({ url, focused: activate, type: "normal" }))?.tabs?.[0]
    : await tabs.create({ url, active: activate });
  if (tab?.id == null) throw codedError("platformTabMissing");
  return { tabId: tab.id, created: true };
}

export async function ensurePlatformTab(tabs, platform, {
  allowCreate = true,
  activate = true,
  windows,
} = {}) {
  if (!Object.hasOwn(PLATFORM_URLS, platform)) throw codedError("noPlatform");
  let selection;
  if (allowCreate) {
    // Overlapping requests must share the lookup as well as the creation.
    let selections = pendingTabSelections.get(tabs);
    if (!selections) {
      selections = new Map();
      pendingTabSelections.set(tabs, selections);
    }
    if (!selections.has(platform)) {
      const pending = findOrCreatePlatformTab(tabs, platform, { activate, allowCreate, windows });
      selections.set(platform, pending.finally(() => selections.delete(platform)));
    }
    selection = await selections.get(platform);
  } else {
    selection = await findOrCreatePlatformTab(tabs, platform, { activate, allowCreate, windows });
  }
  if (activate) await tabs.update(selection.tabId, { active: true });
  return selection;
}

/**
 * A freshly opened chat page is not scriptable until document_end. Waiting
 * here keeps the desktop ack (15s) from firing while Chrome is still loading.
 */
export async function waitForTabLoad(tabs, tabId, {
  timeoutMs = 10000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
} = {}) {
  if (typeof tabs?.get !== "function") return;
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    const tab = await tabs.get(tabId);
    if (!tab || tab.status == null || tab.status === "complete") return;
    await sleep(200);
  }
}

export async function deliverJob(tabs, tabId, message, {
  attempts = 12,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  let last = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const reply = await tabs.sendMessage(tabId, message);
      if (reply?.error) {
        const code = reply.error.code || reply.error.message || "generic";
        throw codedError(code);
      }
      return reply ?? { ok: true };
    } catch (error) {
      if (!RECEIVER_MISSING.test(error?.message || "")) throw error;
      last = error;
      if (attempt + 1 < attempts) await sleep(200);
    }
  }
  throw last?.code ? last : codedError("platformTabNotReady");
}

/**
 * Opens the platform tab and asks its content script to accept the job.
 * Acceptance is the ack; the pictures arrive later as platform.jobDone.
 */
export async function routePlatformJob({ platform, envelope, jobId, activate = true, allowCreate = true }, tabs, {
  sleep,
  onTab,
  windows,
  injectContentScript,
} = {}) {
  if (!platform || !envelope?.method || !jobId) throw codedError("invalidPlatformRequest");
  const { tabId } = await ensurePlatformTab(tabs, platform, { allowCreate, activate, windows });
  const message = { ...envelope, jobId };
  await waitForTabLoad(tabs, tabId, { sleep });
  onTab?.(tabId);
  try {
    return await deliverJob(tabs, tabId, message, { sleep });
  } catch (error) {
    if (!injectContentScript || error?.code !== "platformTabNotReady") throw error;
    try {
      await injectContentScript(tabId);
    } catch {
      throw error;
    }
    return deliverJob(tabs, tabId, message, { sleep });
  }
}
