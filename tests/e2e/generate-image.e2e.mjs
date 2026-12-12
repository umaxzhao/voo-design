/**
 * generate_image in a real editor browser with the real canvas image renderer.
 *
 * Only the provider transport is stubbed (Playwright route for the Google image
 * endpoint). The provider registry/adapter, image decode and persistence, the
 * editor insertion, its undo history and the .voo binary container all run for
 * real. The poster is synthesized in-page, so no network or paid call is used.
 */
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// VOO Cloud catalogue IDs requested by the coordinator. The image model is a
// Google-upstream catalogue entry; its provider is gemini.
const IMAGE_MODEL_ID = "gemini-nano-banana-3";

await withEditorBrowser(async ({ page }) => {
  const requests = { posts: 0, gets: 0, urls: [] };
  let transport = "success";
  let posterBase64 = null;
  page.on("dialog", (dialog) => dialog.accept().catch(() => {}));

  await page.route("**/ai/google/**", async (route) => {
    const request = route.request();
    requests.posts += 1;
    requests.urls.push(request.url());
    if (transport === "delay") await new Promise((resolve) => setTimeout(resolve, 1500));
    if (transport === "failed") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "synthetic provider failure" } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: "image/png", data: posterBase64 } }],
          },
        }],
      }),
    });
  });

  // A synthetic poster: deterministic drawing, real PNG bytes from this browser.
  posterBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 640;
    const context = canvas.getContext("2d");
    const gradient = context.createLinearGradient(0, 0, 0, 640);
    gradient.addColorStop(0, "#1b2a4a");
    gradient.addColorStop(1, "#b2ffd6");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 640);
    context.fillStyle = "#0b1220";
    context.beginPath();
    context.arc(256, 260, 120, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#ffffff";
    context.font = "bold 48px sans-serif";
    context.textAlign = "center";
    context.fillText("Synthetic Poster", 256, 500);
    return canvas.toDataURL("image/png").split(",")[1];
  });

  const nodeCount = () => page.evaluate(() => window.__vooEditor.getDocument().nodes.length);

  // 1. Registration and configuration actually used.
  const registration = await page.evaluate(async (modelId) => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    return {
      named: tools.CANVAS_TOOL_NAMES.includes("generate_image"),
      schema: tools.CANVAS_TOOL_SCHEMAS.some((tool) => tool.function?.name === "generate_image"),
      executor: typeof tools.EXECUTORS.generate_image === "function",
      modelSetting: JSON.parse(localStorage.getItem("agent.imageModelId")),
      providerSetting: JSON.parse(localStorage.getItem("agent.imageProviderId")),
      modelId,
    };
  }, IMAGE_MODEL_ID);
  assert.deepEqual(registration, {
    named: true, schema: true, executor: true,
    modelSetting: IMAGE_MODEL_ID, providerSetting: "gemini", modelId: IMAGE_MODEL_ID,
  });

  const start = (args = {}) => page.evaluate(async (toolArgs) => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    window.__imageRun = tools.EXECUTORS.generate_image(toolArgs).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, code: error?.code ?? null, message: error?.message ?? String(error) }),
    );
    return true;
  }, args);

  const settle = async () => {
    const button = page.getByTestId("confirm-generate-image-confirm");
    const shown = await button.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    if (shown) await button.click();
    return page.evaluate(() => window.__imageRun);
  };

  // 2. Successful generation: real decode, insertion, undo/redo.
  await start({ prompt: "a synthetic poster" });
  assert.equal(requests.posts, 0, "confirmation happens before the paid submit");
  const success = await settle();
  assert.equal(success.ok, true, `generation succeeds: ${success.message ?? ""}`);
  assert.equal(requests.posts, 1);
  assert.match(requests.urls[0], new RegExp(`${IMAGE_MODEL_ID}:generateContent`));
  const inserted = await page.evaluate(() => {
    const nodes = window.__vooEditor.getDocument().nodes;
    const node = nodes[nodes.length - 1];
    return {
      count: nodes.length, kind: node.kind, width: node.width, height: node.height,
      hasAsset: Boolean(node.imageId),
      canUndo: Boolean(window.__vooEditor.canUndo?.() ?? true),
    };
  });
  assert.equal(inserted.count, 1);
  assert.equal(inserted.kind, "image");
  // The editor fits the 512x640 poster into 80% of its 600x400 document.
  assert.deepEqual([inserted.width, inserted.height], [256, 320]);
  assert.equal(inserted.hasAsset, true);
  await page.evaluate(() => { window.__vooEditor.undo(); });
  assert.equal(await nodeCount(), 0, "undo removes the inserted image");
  await page.evaluate(() => { window.__vooEditor.redo(); });
  assert.equal(await nodeCount(), 1, "redo restores the inserted image");

  // 3. .voo save and reopen: asset bytes and dimensions survive.
  const roundtrip = await page.evaluate(async () => {
    const { encodeVooBinary, decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { getImageDataUrl } = await import("/src/canvas/store/db.js");
    const node = window.__vooEditor.getDocument().nodes[0];
    const originalUrl = await getImageDataUrl(node.imageId);
    const clip = Uint8Array.from(atob(originalUrl.split(",")[1]), (char) => char.charCodeAt(0));
    const saved = encodeVooBinary({
      format: "voo-editor", version: 2, kind: "design",
      document: {
        width: 800, height: 600,
        nodes: [{
          id: "poster-node", kind: "image", x: 10, y: 20,
          width: node.width, height: node.height, src: originalUrl,
        }],
      },
      assets: { "poster-1": clip },
    });
    const reopened = decodeVooBinary(saved);
    const dataUrl = reopened.assets["poster-1"];
    const reopenedNode = reopened.document.nodes[0];
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    return {
      mime: dataUrl.slice(5, dataUrl.indexOf(";")),
      sameBytes: dataUrl === originalUrl,
      geometry: [reopenedNode.width, reopenedNode.height],
      decoded: [bitmap.width, bitmap.height],
    };
  });
  assert.equal(roundtrip.mime, "image/png");
  assert.equal(roundtrip.sameBytes, true, "asset bytes survive the .voo round-trip");
  assert.deepEqual(roundtrip.geometry, [256, 320]);
  assert.deepEqual(roundtrip.decoded, [512, 640], "the reopened asset really decodes");

  // 4. Cancellation during submit: no insert, no duplicate submit.
  transport = "delay";
  const postsBeforeCancel = requests.posts;
  await page.evaluate(async () => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    window.__cancelController = new AbortController();
    window.__cancelRun = tools.EXECUTORS.generate_image(
      { prompt: "cancelled poster" },
      { signal: window.__cancelController.signal },
    ).then(
      () => ({ ok: true }),
      (error) => ({ ok: false, name: error?.name ?? null, code: error?.code ?? null }),
    );
  });
  const cancelConfirm = page.getByTestId("confirm-generate-image-confirm");
  if (await cancelConfirm.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) {
    await cancelConfirm.click();
  }
  for (let attempt = 0; attempt < 50 && requests.posts === postsBeforeCancel; attempt += 1) {
    await page.waitForTimeout(100);
  }
  assert.equal(requests.posts, postsBeforeCancel + 1, "the cancelled run submitted once");
  await page.evaluate(() => window.__cancelController.abort());
  const cancelled = await page.evaluate(() => window.__cancelRun);
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.name, "AbortError");
  assert.equal(requests.posts, postsBeforeCancel + 1, "cancellation does not resubmit");
  assert.equal(await nodeCount(), 1);

  // 5. Provider failure: reported, no insert, one submit.
  transport = "failed";
  const postsBeforeFailure = requests.posts;
  await start({ prompt: "failed poster" });
  const failed = await settle();
  assert.equal(failed.ok, false);
  assert.ok(failed.code, "a failure code is reported");
  assert.equal(requests.posts, postsBeforeFailure + 1);
  assert.equal(await nodeCount(), 1);

  console.log(JSON.stringify({
    transport: "stubbed Google image HTTP only",
    model: IMAGE_MODEL_ID,
    requests,
    registration,
    inserted,
    roundtrip,
    cancelled,
    failed: { code: failed.code, message: failed.message },
  }));
}, {
  // Only the provider transport is stubbed. The model/provider selection is the
  // coordinator's fixture target; the base URL is the app's real routing host.
  preparePage: async (page) => page.addInitScript((modelId) => {
    localStorage.setItem("agent.imageProviderId", JSON.stringify("gemini"));
    localStorage.setItem("agent.imageModelId", JSON.stringify(modelId));
    localStorage.setItem("ciw.provider.gemini.local", JSON.stringify({
      apiKey: "e2e-synthetic-key",
    }));
  }, IMAGE_MODEL_ID),
});
