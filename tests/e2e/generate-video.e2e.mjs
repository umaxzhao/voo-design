/**
 * generate_video in a real editor browser with the actual JS Storyboard bridge.
 *
 * Only the provider transport is stubbed (Playwright route for the Ark task
 * endpoints). The provider adapter, registry, video decode, Storyboard bridge,
 * its undo history and the .voo binary container all run for real. The clip is
 * the checked-in synthetic fixture served as a data URL, so no network or paid
 * call is involved.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const clipBase64 = readFileSync(
  new URL("../fixtures/media/tiny-1s.mp4", import.meta.url),
).toString("base64");
const clipUrl = `data:video/mp4;base64,${clipBase64}`;

await withEditorBrowser(async ({ page }) => {
  const requests = { posts: 0, gets: 0 };
  let transport = "success";
  page.on("dialog", (dialog) => dialog.accept().catch(() => {}));

  await page.route("https://ark.test.local/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      requests.posts += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: `cgt-e2e-${requests.posts}` }),
      });
      return;
    }
    requests.gets += 1;
    if (transport === "delay") await new Promise((resolve) => setTimeout(resolve, 1500));
    if (transport === "failed") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "failed", error: { message: "synthetic provider failure" } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "succeeded", content: { video_url: clipUrl } }),
    });
  });

  // The taskbar owns the bridge; an empty document has no taskbar, so place
  // and select one node first.
  await page.evaluate(() => {
    if (window.__vooStoryboard) return;
    const editor = window.__vooEditor;
    const nodes = editor?.getDocument?.().nodes ?? [];
    const id = nodes[0]?.id ?? editor.addRectAt({ x: 100, y: 100 }).id;
    editor.selectExactly([id]);
  });
  await page.waitForFunction(() => Boolean(window.__vooStoryboard?.edit), null, { timeout: 15000 });

  const registration = await page.evaluate(async () => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    return {
      named: tools.CANVAS_TOOL_NAMES.includes("generate_video"),
      schema: tools.CANVAS_TOOL_SCHEMAS.some((tool) => tool.function?.name === "generate_video"),
      executor: typeof tools.EXECUTORS.generate_video === "function",
      bridge: typeof window.__vooStoryboard.read === "function",
    };
  });
  assert.deepEqual(registration, { named: true, schema: true, executor: true, bridge: true });

  /** Start the real tool without blocking, so the confirmation UI can be clicked. */
  const start = (args = {}) => page.evaluate(async (toolArgs) => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    window.__videoRun = tools.EXECUTORS.generate_video(toolArgs).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, code: error?.code ?? null, message: error?.message ?? String(error), videoUrl: error?.videoUrl ?? null }),
    );
    return true;
  }, args);

  const settle = async () => {
    const button = page.getByTestId("confirm-generate-video-confirm");
    const shown = await button.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    if (shown) await button.click();
    return page.evaluate(() => window.__videoRun);
  };

  // 1. Successful generation: real decode, insert, undo/redo.
  await start({ generationMode: "video_model", prompt: "synthetic local clip" });
  assert.equal(requests.posts, 0, "confirmation happens before the paid submit");
  const success = await settle();
  assert.equal(success.ok, true, `generation succeeds: ${success.message ?? ""}`);
  assert.equal(requests.posts, 1);
  const inserted = await page.evaluate(() => {
    const read = window.__vooStoryboard.read();
    return { shots: read.shots, canUndo: read.canUndo, canRedo: read.canRedo };
  });
  assert.equal(inserted.shots.length, 1);
  assert.equal(inserted.shots[0].hasVideo, true);
  assert.equal(inserted.shots[0].duration, 1, "duration comes from the real decoded clip");
  assert.equal(inserted.canUndo, true);
  const reverted = await page.evaluate(() => {
    const undone = window.__vooStoryboard.edit({ op: "undo" });
    const redone = window.__vooStoryboard.edit({ op: "redo" });
    return { undone: undone.shots.length, redone: redone.shots.length, canRedoAfter: undone.canRedo };
  });
  assert.deepEqual(reverted, { undone: 0, redone: 1, canRedoAfter: true });

  // 2. A missing bridge is rejected before any submit.
  const bridgeSaved = await page.evaluate(() => {
    window.__bridgeSaved = window.__vooStoryboard;
    delete window.__vooStoryboard;
    return true;
  });
  assert.equal(bridgeSaved, true);
  const beforeNoBridge = requests.posts;
  const noBridge = await page.evaluate(async () => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    return tools.EXECUTORS.generate_video({ prompt: "no bridge" }).then(
      () => ({ ok: true }),
      (error) => ({ ok: false, code: error?.code ?? null }),
    );
  });
  assert.deepEqual(noBridge, { ok: false, code: "generateVideoNoStoryboard" });
  assert.equal(requests.posts, beforeNoBridge, "no submit without a Storyboard");
  await page.evaluate(() => { window.__vooStoryboard = window.__bridgeSaved; });

  // 3. Cancellation during polling: no insert, still one submit.
  transport = "delay";
  const postsBeforeCancel = requests.posts;
  await page.evaluate(async () => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    window.__cancelController = new AbortController();
    window.__cancelRun = tools.EXECUTORS.generate_video(
      { generationMode: "video_model", prompt: "cancelled clip" },
      { signal: window.__cancelController.signal },
    ).then(
      () => ({ ok: true }),
      (error) => ({ ok: false, name: error?.name ?? null }),
    );
  });
  const cancelConfirm = page.getByTestId("confirm-generate-video-confirm");
  if (await cancelConfirm.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) {
    await cancelConfirm.click();
  }
  for (let attempt = 0; attempt < 50 && requests.posts === postsBeforeCancel; attempt += 1) {
    await page.waitForTimeout(100);
  }
  assert.equal(requests.posts, postsBeforeCancel + 1, "the cancelled run submitted once");
  await page.evaluate(() => window.__cancelController.abort());
  const cancelled = await page.evaluate(() => window.__cancelRun);
  assert.deepEqual(cancelled, { ok: false, name: "AbortError" });
  assert.equal(requests.posts, postsBeforeCancel + 1, "cancellation does not resubmit");
  assert.equal((await page.evaluate(() => window.__vooStoryboard.read().shots.length)), 1);

  // 4. Provider failure: reported, no insert, one submit.
  transport = "failed";
  await start({ generationMode: "video_model", prompt: "failed clip" });
  const failed = await settle();
  assert.equal(failed.ok, false);
  assert.equal(failed.code, "generateVideoFailed");
  assert.equal(requests.posts, 3);
  assert.equal((await page.evaluate(() => window.__vooStoryboard.read().shots.length)), 1);

  // 5. Insert failure after a successful job: no second submit.
  transport = "success";
  await page.evaluate(() => {
    const bridge = window.__vooStoryboard;
    window.__bridgeRestore = () => { window.__vooStoryboard = bridge; };
    window.__vooStoryboard = {
      ...bridge,
      edit(operation) {
        if (operation?.op === "add") throw new Error("synthetic insert failure");
        return bridge.edit(operation);
      },
    };
  });
  await start({ generationMode: "video_model", prompt: "insert failure" });
  const insertFailed = await settle();
  await page.evaluate(() => window.__bridgeRestore());
  assert.equal(insertFailed.ok, false);
  assert.equal(insertFailed.code, "generateVideoInsertFailed");
  assert.equal(insertFailed.videoUrl, clipUrl);
  assert.equal(requests.posts, 4, "a failed insert never resubmits the paid job");

  // 6. .voo save and reopen: bytes, geometry and duration survive.
  const roundtrip = await page.evaluate(async (url) => {
    const { encodeVooBinary, decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const bytesToBase64 = (bytes) => {
      let text = "";
      for (let index = 0; index < bytes.length; index += 8192) {
        text += String.fromCharCode(...bytes.subarray(index, index + 8192));
      }
      return btoa(text);
    };
    const decode = (source) => new Promise((resolve) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => resolve({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => resolve({ error: true });
      video.src = source;
    });
    const clip = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const meta = await decode(url);
    const saved = encodeVooBinary({
      format: "voo-editor", version: 2, kind: "design",
      document: {
        width: 800, height: 600,
        nodes: [{
          id: "video-node", kind: "video", x: 12, y: 34,
          width: meta.width, height: meta.height, duration: meta.duration,
          timeline: { duration: meta.duration },
        }],
      },
      assets: { "clip-1": clip },
    });
    const reopened = decodeVooBinary(saved);
    const dataUrl = reopened.assets["clip-1"];
    const reopenedBytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (char) => char.charCodeAt(0));
    const node = reopened.document.nodes[0];
    const reopenedMeta = await decode(dataUrl);
    // Seeking decodes a real frame, proving the reopened bytes play.
    const playback = await new Promise((resolve) => {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      const timer = setTimeout(() => resolve(null), 5000);
      video.onseeked = () => {
        clearTimeout(timer);
        resolve({ currentTime: video.currentTime, readyState: video.readyState });
      };
      video.onerror = () => { clearTimeout(timer); resolve(null); };
      video.onloadedmetadata = () => { video.currentTime = 0.5; };
      video.src = dataUrl;
    });
    return {
      mime: dataUrl.slice(5, dataUrl.indexOf(";")),
      sameBytes: bytesToBase64(reopenedBytes) === bytesToBase64(clip),
      geometry: [node.width, node.height],
      duration: node.duration,
      reopenedMeta,
      playback,
    };
  }, clipUrl);
  assert.equal(roundtrip.mime, "video/mp4");
  assert.equal(roundtrip.sameBytes, true, "asset bytes survive the .voo round-trip");
  assert.deepEqual(roundtrip.geometry, [64, 64]);
  assert.equal(roundtrip.duration, 1);
  assert.deepEqual(roundtrip.reopenedMeta, { duration: 1, width: 64, height: 64 });
  assert.ok(roundtrip.playback, "the reopened clip plays");
  assert.ok(Math.abs(roundtrip.playback.currentTime - 0.5) < 0.2);
  assert.ok(roundtrip.playback.readyState >= 2, "a frame was decoded while seeking");

  console.log(JSON.stringify({
    transport: "stubbed Ark HTTP only",
    requests,
    registration,
    inserted: { shots: inserted.shots.length, duration: inserted.shots[0].duration, hasVideo: inserted.shots[0].hasVideo },
    undoRedo: reverted,
    noBridge,
    cancelled,
    failed: { code: failed.code },
    insertFailed: { code: insertFailed.code, videoUrl: insertFailed.videoUrl === clipUrl },
    roundtrip,
  }));
}, {
  // Only the provider transport is stubbed. The route and credential come
  // from the same settings/credential stores the app uses; the base URL points
  // at the routed test host so no real endpoint is reachable.
  preparePage: async (page) => page.addInitScript(() => {
    localStorage.setItem("agent.video.providerId", JSON.stringify("volcengine"));
    localStorage.setItem("agent.video.modelId", JSON.stringify("doubao-seedance-2-5-260628"));
    localStorage.setItem("ciw.provider.volcengine.local", JSON.stringify({
      apiKey: "e2e-synthetic-key",
      baseUrl: "https://ark.test.local",
    }));
  }),
});
