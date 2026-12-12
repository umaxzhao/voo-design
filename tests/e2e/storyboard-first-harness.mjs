/**
 * Shared harness for the isolated Storyboard-first end-to-end check.
 *
 * Contract source: tmp/storyboard-contract.txt v2 (state/UI/persistence owner).
 * This file owns no production behavior: it only drives the real editor through
 * window.__vooStoryboard, mocks the media transport and records evidence.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const CONTRACT = Object.freeze({
  boardSchema: "voo.storyboard.board",
  boardVersion: 2,
  modes: Object.freeze({ llm: "llm_animation", video: "video_model" }),
  ops: Object.freeze({
    setMode: "set_mode",
    approve: "approve",
    submit: "submit",
    cancel: "cancel",
  }),
});

const manifest = JSON.parse(
  readFileSync(new URL("../fixtures/storyboard-first/manifest.json", import.meta.url), "utf8"),
);

export const NOIR = Object.freeze({
  manifest,
  clips: manifest.shots.map((shot) => ({
    ...shot,
    base64: readFileSync(new URL(`../fixtures/storyboard-first/${shot.file}`, import.meta.url)).toString("base64"),
  })),
});

NOIR.clips.forEach((clip) => { clip.dataUrl = `data:video/mp4;base64,${clip.base64}`; });

/** Every scenario is recorded; one failure never hides the rest of the matrix. */
export function createReport(name) {
  const entries = [];
  return {
    name,
    entries,
    async run(scenario, fn) {
      const started = Date.now();
      try {
        const evidence = await fn();
        entries.push({ scenario, status: "passed", ms: Date.now() - started, evidence });
      } catch (error) {
        entries.push({
          scenario,
          status: "failed",
          ms: Date.now() - started,
          error: error?.stack ?? String(error),
          code: error?.code ?? null,
        });
      }
    },
    summary() {
      const failed = entries.filter((entry) => entry.status === "failed");
      return {
        name,
        total: entries.length,
        passed: entries.length - failed.length,
        failed: failed.length,
        entries,
      };
    },
  };
}

/** Print the report and fail the process only after every scenario ran. */
export function finish(report) {
  const summary = report.summary();
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed) {
    const names = summary.entries.filter((entry) => entry.status === "failed").map((entry) => entry.scenario);
    throw new Error(`Storyboard-first e2e: ${summary.failed}/${summary.total} scenarios failed: ${names.join(", ")}`);
  }
}

/** Select a node and wait for the real Storyboard bridge. The bridge mounts
 *  for any selection, independent of which AI action opened the prompt. */
export async function openStoryboard(page) {
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    const nodes = editor?.getDocument?.().nodes ?? [];
    const id = nodes[0]?.id ?? editor.addRectAt({ x: 100, y: 100 }).id;
    editor.selectExactly([id]);
  });
  await page.waitForFunction(() => Boolean(window.__vooStoryboard?.read), null, { timeout: 15000 });
}

/** Close the AI popover if a previous scenario left it open. */
async function closeAiPrompt(page) {
  const popover = page.getByTestId("editor-taskbar-ai-popover");
  if (!(await popover.count())) return;
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

/** Open the gen-video AI prompt through the visible toolbar (multi-context). */
export async function openGenVideoPrompt(page) {
  await closeAiPrompt(page);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    const isVideo = (node) => node?.type === "video" || node?.mediaType === "video" || node?.kind === "video";
    const picks = (editor?.getDocument?.().nodes ?? []).filter((node) => !isVideo(node)).slice(0, 2);
    while (picks.length < 2) picks.push(editor.addRectAt({ x: 40 * picks.length, y: 40 }));
    editor.selectExactly(picks.map((node) => node.id));
  });
  // The AI actions live in the More menu: open it from the bar, then activate
  // the storyboard item through its own click handler (the canvas overlay
  // swallows pointer events on the popover layer). A saved board may open the
  // popover on its own while the taskbar re-renders, so re-check between steps.
  await page.waitForTimeout(300);
  if (!(await page.getByTestId("editor-taskbar-ai-popover").count())) {
    const item = page.getByTestId("editor-taskbar-ai-gen-video");
    for (let attempt = 0; attempt < 3 && !(await item.count()); attempt += 1) {
      await page.getByTestId("editor-taskbar-more").click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
    if (await item.count()) await item.first().evaluate((element) => element.click()).catch(() => {});
  }
  await page.getByTestId("editor-taskbar-ai-popover").waitFor({ timeout: 15000 });
}

/** Open the real gen-video prompt and wait for the visible Storyboard panel. */
export async function openStoryboardReview(page) {
  await openGenVideoPrompt(page);
  const review = page.getByTestId("storyboard-review");
  await review.waitFor({ timeout: 15000 });
  return review;
}

export function bridgeRead(page) {
  return page.evaluate(() => {
    const bridge = window.__vooStoryboard;
    if (!bridge?.read) throw new Error("no storyboard bridge");
    return bridge.read();
  });
}

/** Bridge edit with the error code preserved for assertions. */
export function bridgeEdit(page, operation) {
  return page.evaluate(async (op) => {
    const bridge = window.__vooStoryboard;
    if (!bridge?.edit) return { ok: false, code: "noBridge" };
    try {
      return { ok: true, value: await bridge.edit(op) };
    } catch (error) {
      return { ok: false, code: error?.code ?? null, message: error?.message ?? String(error) };
    }
  }, operation);
}

/** The contract must be present before behavior scenarios mean anything. */
export async function readContract(page) {
  const read = await bridgeRead(page);
  const first = read?.shots?.[0];
  return {
    read,
    hasBoardId: typeof read?.boardId === "string" && read.boardId.length > 0,
    hasMode: Object.hasOwn(read ?? {}, "mode") && Object.hasOwn(read ?? {}, "modeChosen"),
    hasPricing: Boolean(read?.pricing && typeof read.pricing === "object"),
    hasSubmission: Boolean(read?.submission && typeof read.submission === "object"),
    shotFields: first
      ? ["state", "versionHash", "approval", "quote"].filter((field) => Object.hasOwn(first, field))
      : [],
  };
}

/** Seed the five-shot NOIR board through the bridge. Failures are returned,
 *  never thrown, so one broken op cannot hide the rest of the matrix. */
export async function seedNoirBoard(page, mode = CONTRACT.modes.video) {
  const setMode = await bridgeEdit(page, { op: CONTRACT.ops.setMode, mode });
  const adds = [];
  for (const clip of NOIR.clips) {
    adds.push(await bridgeEdit(page, {
      op: "add",
      videoUrl: clip.dataUrl,
      duration: clip.duration,
      width: 1280,
      height: 720,
      caption: clip.caption,
      action: clip.action,
      imagePrompt: clip.imagePrompt,
      motionPrompt: clip.motionPrompt,
    }));
  }
  // React commits the shot list asynchronously; wait for the board to settle
  // so the read reflects every accepted add instead of a stale ref.
  await page.waitForFunction(
    (count) => (window.__vooStoryboard?.read?.().shots ?? []).length === count,
    NOIR.clips.length,
    { timeout: 5000 },
  ).catch(() => {});
  return { setMode, adds, read: await bridgeRead(page) };
}

/**
 * Human-only approval. The bridge deliberately refuses `approve`/`submit`, so a
 * shot is approved by real clicks on the visible review controls, and the
 * keyframe still comes from the canvas selection through the editor's own
 * exportSelectionPng path.
 */
export async function approveShotInReview(page, index) {
  const current = await bridgeRead(page);
  if (current.shots?.[index]?.approval?.valid && current.shots[index].state === "approved") return current;
  const card = page.getByTestId(`storyboard-shot-${index}`);
  await card.getByRole("button", { name: /Use current selection as keyframe|\u4f7f\u7528\u5f53\u524d\u9009\u533a/ }).click();
  // The approve control toggles: a shot that still holds an approval from a
  // failed generation is unapproved first, so click at most twice until the
  // shot is approved again.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.getByTestId(`storyboard-approve-shot-${index}`).click();
    const board = await bridgeRead(page);
    const shot = board.shots?.[index];
    if (shot?.state === "approved" && shot.approval?.valid) return board;
    if (shot?.approval) return board;
  }
  return bridgeRead(page);
}

/** Approve every shot through real clicks and return the board after each. */
export async function approveAll(page) {
  const results = [];
  for (let index = 0; index < NOIR.clips.length; index += 1) {
    results.push(await approveShotInReview(page, index));
  }
  return { results, read: await bridgeRead(page) };
}

/** Wait until no shot is generating and no receipt is still submitting. */
export async function waitForIdle(page, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const board = await bridgeRead(page);
    const generating = (board.shots ?? []).some((shot) => shot.state === "generating");
    const submitting = (board.receipts ?? []).some((receipt) => receipt.outcome === "submitting");
    if (!generating && !submitting) return board;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return bridgeRead(page);
}

/** The agent may ask for a review; the ticket never comes back through this call. */
export function requestReview(page, shotId) {
  return page.evaluate(async (id) => {
    const result = await window.__vooStoryboard.requestReview({ shotId: id });
    return { gate: result?.gate ?? null, submitted: result?.submitted ?? null };
  }, shotId);
}

/** A real click on the review confirm control (the only source of authority). */
export async function confirmReview(page) {
  const button = page.getByTestId("storyboard-review-confirm");
  await button.waitFor({ timeout: 5000 });
  await button.click();
}

/**
 * Outbound network is blocked except the local editor origin. Only the media
 * provider host set in prepareStoryboardPage is answered, and every request is
 * counted so a hidden submit is visible.
 */
export async function installTransportMock(page, { providerHost = "ark.test.local", clipUrl } = {}) {
  const stats = { posts: [], gets: [], blocked: [], imagePosts: [], llmPosts: [] };
  const state = { video: "success", delayMs: 0, failShot: false };
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    if (/^(data|blob):/.test(url) || /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url)) {
      return route.continue();
    }
    if (url.includes(providerHost)) {
      if (method === "POST") {
        stats.posts.push(url);
        if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
        const id = `cgt-e2e-${stats.posts.length}`;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id }) });
      }
      stats.gets.push(url);
      if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
      if (state.video === "failed") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ status: "failed", error: { message: "synthetic provider failure" } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "succeeded", content: { video_url: clipUrl } }),
      });
    }
    if (method === "POST" && /image|gemini|banana|flux/i.test(url)) stats.imagePosts.push(url);
    if (method === "POST") stats.llmPosts.push(url);
    stats.blocked.push({ method, url });
    return route.abort();
  });
  return { stats, state };
}

/** Provider/model settings for the real adapter path; credentials are synthetic. */
export async function prepareStoryboardPage(page) {
  await page.addInitScript(() => {
    localStorage.setItem("agent.video.providerId", JSON.stringify("volcengine"));
    localStorage.setItem("agent.video.modelId", JSON.stringify("doubao-seedance-2-5-260628"));
    localStorage.setItem("ciw.provider.volcengine.local", JSON.stringify({ apiKey: "e2e-key", baseUrl: "https://ark.test.local/api/v3" }));
    // A price is only usable while its cache is fresh: seed a mock catalogue
    // with an explicit per-second credit price and a current timestamp.
    localStorage.setItem("voo.cloud_models.cached_catalog", JSON.stringify({
      items: [{ id: "doubao-seedance-2-5-260628", name: "Seedance mock", priceUnit: "second", priceCredits: 2 }],
      updatedAt: new Date().toISOString(),
      cachedAt: Date.now(),
    }));
  });
}

/** Replace the cached catalogue to prove an unknown price stays unavailable. */
export function seedCatalog(page, catalog) {
  return page.evaluate((value) => {
    if (value === null) localStorage.removeItem("voo.cloud_models.cached_catalog");
    else localStorage.setItem("voo.cloud_models.cached_catalog", JSON.stringify(value));
  }, catalog);
}

/** Decode an exported MP4 in the page and hash frames at several timestamps. */
export function decodeMovieFrames(page, mp4Base64, times = [0.5, 4, 8, 12, 14.5]) {
  return page.evaluate(async ({ base64, times: requested }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = url;
    try {
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("exported movie does not decode"));
      });
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const frames = [];
      for (const requestedTime of requested) {
        const time = Math.max(0, Math.min(requestedTime, (video.duration || 0) - 0.05));
        await new Promise((resolve) => {
          video.onseeked = resolve;
          video.currentTime = time;
        });
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 4) {
          hash ^= data[index];
          hash = Math.imul(hash, 16777619);
        }
        frames.push({ time, hash: hash >>> 0 });
      }
      return { duration: video.duration, frames, distinctFrames: new Set(frames.map((frame) => frame.hash)).size };
    } finally {
      URL.revokeObjectURL(url);
    }
  }, { base64: mp4Base64, times });
}

/** Pricing shape: never a silent zero for an unavailable quote. */
export function assertPricingShape(pricing) {
  assert.ok(pricing && typeof pricing === "object", "pricing exists");
  assert.equal(typeof pricing.currency, "string");
  for (const key of ["image", "video", "total"]) {
    const entry = pricing[key];
    assert.ok(entry && typeof entry === "object", `pricing.${key} exists`);
    assert.equal(typeof entry.available, "boolean", `pricing.${key}.available is boolean`);
    if (entry.available) assert.equal(typeof entry.amount, "number", `pricing.${key}.amount is a number`);
    else {
      assert.equal(entry.amount, null, `pricing.${key}.amount is null when unavailable`);
      assert.ok(entry.reason, `pricing.${key}.reason is present when unavailable`);
    }
  }
}

/** An in-flight receipt saved with the board must not survive as spending authority. */
export async function saveAndReopenBoard(page) {
  return page.evaluate(async () => {
    const state = await import("/src/canvas/storyboard/storyboard_state.js");
    const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
    const read = window.__vooStoryboard.read();
    const projectId = read.boardId ?? "storyboard-first-e2e";
    const pending = {
      id: "receipt-in-flight", shotId: "interrupted-shot", versionHash: "interrupted-version",
      mode: read.mode, kind: "video", submittedAt: Date.now(), settledAt: null,
      outcome: "submitting", providerTaskId: "cgt-interrupted", cost: null, authorizationId: "auth-interrupted",
    };
    const board = state.normalizeBoard({
      id: projectId,
      mode: read.mode,
      shots: [{ id: "interrupted-shot", state: "generating", receiptId: "receipt-in-flight" }],
      receipts: [pending],
      recovery: { pending: [pending] },
    }, { id: projectId });
    const saved = store.saveStoryboardBoard(projectId, board);
    const reopened = store.readStoryboardBoard(projectId);
    return {
      saved,
      savedPending: board.recovery.pending.length,
      reopenedPending: reopened?.recovery?.pending?.length ?? null,
      reopenedOutcomes: (reopened?.receipts ?? []).map((receipt) => receipt.outcome),
      reopenedShotStates: (reopened?.shots ?? []).map((shot) => shot.state),
    };
  });
}

/** Two projects must not leak boards, modes or approvals into each other. */
export function projectIsolation(page) {
  return page.evaluate(async () => {
    const state = await import("/src/canvas/storyboard/storyboard_state.js");
    const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
    const a = "storyboard-first-project-a", b = "storyboard-first-project-b";
    store.clearStoryboardBoard(a); store.clearStoryboardBoard(b);
    const boardA = state.createBoard({ id: a, mode: "video_model", shots: [{ id: "a1", action: "A" }] });
    const boardB = state.createBoard({ id: b, mode: "llm_animation", shots: [{ id: "b1", action: "B" }, { id: "b2", action: "B2" }] });
    store.saveStoryboardBoard(a, boardA);
    store.saveStoryboardBoard(b, boardB);
    // Editing project A must not touch B.
    store.saveStoryboardBoard(a, state.normalizeBoard({ ...store.readStoryboardBoard(a), shots: [{ id: "a1" }, { id: "a2" }] }, { id: a }));
    const readA = store.readStoryboardBoard(a), readB = store.readStoryboardBoard(b);
    return {
      ids: [readA?.id, readB?.id],
      modes: [readA?.mode, readB?.mode],
      shotCounts: [readA?.shots?.length, readB?.shots?.length],
    };
  });
}
