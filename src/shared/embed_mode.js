/**
 * One embed-mode rule for every surface.
 *
 * The page is embedded when the query carries `embed` or `minimal`; the value
 * is irrelevant (`?embed`, `?embed=1` and `?embed=true` all count). The canvas
 * MCP link and the chrome both read this helper so they cannot disagree.
 */

/**
 * Whether a search string asks for the embedded editor.
 * @param {string} search - `window.location.search` (a leading `?` is optional).
 * @returns {boolean}
 */
export function isEmbedQuery(search) {
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    return params.has("embed") || params.has("minimal");
  } catch {
    return false;
  }
}

/** Embed state for the current page; `false` outside a browser. */
export function isEmbedPage() {
  if (typeof window === "undefined" || !window.location) return false;
  return isEmbedQuery(window.location.search);
}

/**
 * The harness side panel asks for the FULL editor chrome (title bar, mint
 * frame) while still auto-opening a project and linking the canvas. This is
 * separate from `embed`/`minimal`, which keep the minimal webview chrome.
 */
export function isHarnessQuery(search) {
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    return params.has("harness") || params.has("panel");
  } catch {
    return false;
  }
}

/** Harness-panel state for the current page; `false` outside a browser. */
export function isHarnessPage() {
  if (typeof window === "undefined" || !window.location) return false;
  return isHarnessQuery(window.location.search);
}

/**
 * Companion canvas mode (`?mcp=1`, `?companion=1`, or `?no-ai=1`) links the
 * canvas to an external MCP host (Claude Code, Codex, Antigravity) where the
 * conversation already lives in the host app, so VOO runs as a pure canvas.
 */
export function isMcpCompanionQuery(search) {
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    return params.has("mcp") || params.has("companion") || params.has("no-ai");
  } catch {
    return false;
  }
}

/** Companion-canvas state for the current page; `false` outside a browser. */
export function isMcpCompanionPage() {
  if (typeof window === "undefined" || !window.location) return false;
  return isMcpCompanionQuery(window.location.search);
}

/**
 * Hide the in-app AI chat panel and Bot dock whenever VOO is driven by an
 * external host (`embed`, `harness`, `mcp`, `companion`, `no-ai`), unless
 * `?ai=1` explicitly opts back in.
 */
export function shouldHideInAppAiQuery(search) {
  try {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    if (params.get("ai") === "1" || params.get("ai") === "true") return false;
    return isMcpCompanionQuery(search) || isEmbedQuery(search) || isHarnessQuery(search);
  } catch {
    return false;
  }
}

/** Whether the current page should hide the in-app AI chat panel and dock. */
export function shouldHideInAppAiPage() {
  if (typeof window === "undefined" || !window.location) return false;
  return shouldHideInAppAiQuery(window.location.search);
}
