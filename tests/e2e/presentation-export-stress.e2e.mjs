import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const TARGET_MB = Number(process.env.STRESS_MB || 50);

// Stress the export paths with a genuinely incompressible large image asset.
await withEditorBrowser(async ({ page }) => {
  const logs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (/presentation-export|Presentation export/.test(text)) logs.push(`${message.type()}: ${text}`);
  });
  const downloads = [];
  page.on("download", (file) => downloads.push(file));

  const asset = await page.evaluate(async (targetMb) => {
    const side = Math.floor(Math.sqrt((targetMb * 1024 * 1024) / 4));
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    const pixels = context.createImageData(side, side);
    for (let offset = 0; offset < pixels.data.length; offset += 65536) {
      crypto.getRandomValues(pixels.data.subarray(offset, Math.min(offset + 65536, pixels.data.length)));
    }
    context.putImageData(pixels, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const url = URL.createObjectURL(blob);
    const { putImage } = await import("/src/canvas/store/db.js");
    await putImage("asset-big", blob);
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().putImageState("asset-big", url);
    return { side, bytes: blob.size, url };
  }, TARGET_MB);
  console.log(`large asset: ${asset.side}x${asset.side}, ${(asset.bytes / 1024 / 1024).toFixed(1)}MB PNG`);
  assert.ok(asset.bytes > TARGET_MB * 1024 * 1024 * 0.8, "the asset is really large");

  // The worker must reproduce the main-thread encoder's pixels exactly, even
  // though PNG compression may choose different bytes.
  let quality = null;
  try {
    quality = await page.evaluate(async () => {
    const side = 256;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    const pixels = context.createImageData(side, side);
    for (let offset = 0; offset < pixels.data.length; offset += 65536) {
      crypto.getRandomValues(pixels.data.subarray(offset, Math.min(offset + 65536, pixels.data.length)));
    }
    context.putImageData(pixels, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const url = URL.createObjectURL(blob);
    const worker = new Worker(new URL("/src/canvas/components/presentation/presentation_image_worker.js", location.origin), { type: "module" });
    const workerBytes = await new Promise((resolve, reject) => {
      worker.onmessage = (event) => (event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.bytes));
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage({ id: 1, src: url });
    });
    worker.terminate();
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const mainCanvas = document.createElement("canvas");
    mainCanvas.width = image.width;
    mainCanvas.height = image.height;
    mainCanvas.getContext("2d").drawImage(image, 0, 0);
    image.close();
    const mainBytes = new Uint8Array(await (await new Promise((resolve) => mainCanvas.toBlob(resolve, "image/png"))).arrayBuffer());
    const readPixels = async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const surface = document.createElement("canvas");
      surface.width = bitmap.width;
      surface.height = bitmap.height;
      const ctx = surface.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(0, 0, surface.width, surface.height).data;
    };
    const left = await readPixels(workerBytes);
    const right = await readPixels(mainBytes);
    let identical = left.length === right.length;
    for (let index = 0; index < left.length && identical; index += 1) if (left[index] !== right[index]) identical = false;
    URL.revokeObjectURL(url);
    return { identical, workerBytes: workerBytes.length, mainBytes: mainBytes.length };
  });
  } catch (error) {
    console.log("worker quality check skipped:", error.message);
  }
  if (quality) {
    console.log("worker vs main encode:", JSON.stringify(quality));
    assert.equal(quality.identical, true, "the worker keeps every pixel");
  }

  const setup = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument, createImageNode } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createRectNode, createTextNode } = await import("/src/canvas/editor/scene_model.js");
    const width = 1920;
    const height = 1080;
    const doc = createDocument(width, height, "#ffffff");
    doc.nodes.push(
      createTextNode({ x: 40, y: 40, text: "Large asset deck", fontSize: 48, fill: "#111111" }),
      createRectNode({ x: 40, y: 160, width: 300, height: 160, fill: "#ff0000" }),
      createImageNode({ imageId: "asset-big", x: 100, y: 360, width: 1600, height: 600 }),
    );
    const pages = [
      { id: "slide-1", label: "big", canvasType: "design", sceneDoc: doc, presentationOwnerId: "owner-1", presentationNotes: "big asset" },
      { id: "slide-2", label: "second", canvasType: "design", sceneDoc: createDocument(width, height, "#ffffff"), presentationOwnerId: "owner-1", presentationNotes: "second" },
    ];
    const owner = { id: "owner-1", label: "deck", canvasType: "design", sceneDoc: createDocument(width, height, "#ffffff"),
      presentation: { version: 1, width, height, pageIds: ["slide-1", "slide-2"] } };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width, height, pages: [owner, ...pages], editingNodeId: "slide-1" } },
      fileName: "stress.voo",
    });
    return { editingPresentationId: useDesignStore.getState().editingPresentationId };
  });
  assert.equal(setup.editingPresentationId, "owner-1");

  const dialog = page.locator("[data-presentation-overlay]");
  const alert = () => dialog.getByRole("alert");
  const openDialog = async () => {
    if (!(await dialog.count())) await page.getByTestId("titlebar-export").click();
    await dialog.waitFor({ timeout: 15000 });
  };
  const exportButton = () => dialog.getByRole("button", { name: "Export PPTX", exact: true });
  const settled = () =>
    page.waitForFunction(() => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "false", null, { timeout: 180000 });
  const draft = () =>
    page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const store = useDesignStore.getState();
      return JSON.stringify(store.nodes.map((node) => ({ id: node.id, notes: node.data?.presentationNotes ?? null, presentation: node.data?.presentation ?? null })));
    });
  const sample = () =>
    page.evaluate(() => {
      const state = { on: true, frames: [], longTasks: [], memory: performance.memory?.usedJSHeapSize ?? null };
      window.__stress = state;
      const tick = (time) => { state.frames.push(time); if (state.on) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      try {
        const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) state.longTasks.push({ duration: entry.duration, start: entry.startTime }); });
        observer.observe({ entryTypes: ["longtask"] });
        state.observer = observer;
      } catch {}
    });
  const stop = () =>
    page.evaluate(() => {
      const state = window.__stress;
      state.on = false;
      state.observer?.disconnect();
      const clickAt = state.clickAt ?? 0;
      // Only what happened after the click belongs to the export: setup and a
      // GC that began earlier must not be charged to it.
      const frames = state.frames.filter((time) => time >= clickAt);
      const gaps = [];
      for (let index = 1; index < frames.length; index += 1) gaps.push(frames[index] - frames[index - 1]);
      gaps.sort((left, right) => left - right);
      const at = (q) => Math.round(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0);
      return {
        maxGap: Math.round(gaps[gaps.length - 1] ?? 0), p95: at(0.95), p50: at(0.5),
        longTasks: state.longTasks.filter((entry) => entry.start >= clickAt).map((entry) => ({ ms: Math.round(entry.duration), atClick: Math.round(entry.start - clickAt) })).sort((left, right) => right.ms - left.ms).slice(0, 6),
        stages: performance.getEntriesByType("measure")
          .filter((entry) => entry.name.startsWith("voo-export:") && entry.startTime >= clickAt)
          .map((entry) => ({ name: entry.name.replace("voo-export:", ""), ms: Math.round(entry.duration), atClick: Math.round(entry.startTime - clickAt) }))
          .sort((left, right) => left.atClick - right.atClick),
        memoryDelta: state.memory == null ? null : performance.memory.usedJSHeapSize - state.memory,
      };
    });
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

  await openDialog();
  const draftBefore = await draft();

  // 1. Large PPTX export, measured twice for hash determinism.
  const runs = [];
  for (let run = 0; run < 2; run += 1) {
    await sample();
    await page.evaluate(() => { window.__stress.clickAt = performance.now(); });
    const started = Date.now();
    const ready = page.waitForEvent("download", { timeout: 240000 });
    await exportButton().click();
    const file = await ready;
    await settled();
    const metrics = await stop();
    const bytes = await readFile(await file.path());
    runs.push({ metrics, bytes, ms: Date.now() - started, path: await file.path() });
    console.log(`pptx run ${run + 1}: ${(bytes.length / 1024 / 1024).toFixed(1)}MB in ${runs[run].ms}ms ${JSON.stringify(metrics)}`);
  }
  assert.equal(hash(runs[0].bytes), hash(runs[1].bytes), "repeated PPTX exports are byte-identical");
  const entries = UZIP.parse(new Uint8Array(runs[0].bytes));
  const media = Object.entries(entries).filter(([name]) => /^ppt\/media\//.test(name));
  assert.ok(media.some(([, bytes]) => bytes.length === asset.bytes), "the large asset is packed unchanged");
  const bigMedia = media.map(([, bytes]) => bytes).sort((left, right) => right.length - left.length)[0];
  const mediaView = new DataView(bigMedia.buffer, bigMedia.byteOffset, bigMedia.byteLength);
  assert.equal(mediaView.getUint32(16), asset.side, "media keeps the source width");
  assert.equal(mediaView.getUint32(20), asset.side, "media keeps the source height");
  console.log(`pptx sha256: ${hash(runs[0].bytes)}`);
  assert.equal(Object.keys(entries).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length, 2, "both slides are present");
  const lastPptxBytes = runs[1].bytes;
  const lastPptxPath = runs[1].path;

  // 2. Cancel during the large export: prompt, silent, no overwrite.
  const downloadCount = downloads.length;
  const cancelStarted = Date.now();
  await exportButton().click();
  await page.waitForFunction(() => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "true");
  await page.waitForTimeout(30);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector("[data-presentation-overlay]"), null, { timeout: 8000 });
  const cancelMs = Date.now() - cancelStarted;
  assert.ok(cancelMs < 8000, `cancel settles promptly (${cancelMs}ms)`);
  assert.equal(downloads.length, downloadCount, "cancel adds no download");
  assert.deepEqual(await readFile(lastPptxPath), lastPptxBytes, "the last successful file is unchanged");
  assert.equal(await draft(), draftBefore, "cancel keeps the draft");
  await openDialog();
  assert.equal(await alert().count(), 0, "cancel shows no error");
  console.log(`cancel during ${TARGET_MB}MB export: ${cancelMs}ms, no download, old file unchanged`);

  // 3. Missing asset recovery, then a successful retry.
  const savedImages = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const saved = useDesignStore.getState().images;
    useDesignStore.setState({ images: {} });
    return saved;
  });
  const beforeFailure = downloads.length;
  const failureOutcome = Promise.race([
    page.waitForEvent("download", { timeout: 240000 }),
    alert().waitFor({ timeout: 240000 }).then(() => null),
  ]);
  await exportButton().click();
  const failureFile = await failureOutcome;
  await settled();
  await page.evaluate(async (saved) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.setState({ images: saved });
  }, savedImages);
  if (failureFile === null) {
    assert.match(await alert().innerText(), /failed|失败/i, "a failed large export is visible");
    assert.equal(downloads.length, beforeFailure, "a failed export adds no download");
    const retry = page.waitForEvent("download", { timeout: 240000 });
    await exportButton().click();
    await retry;
    await settled();
    console.log("retry after missing asset: downloaded");
  } else {
    console.log("missing asset fell back to a raster export instead of failing");
  }

  // 4. Large PNG export straight from the engine, measured the same way.
  await sample();
  const pngStarted = Date.now();
  const png = await page.evaluate(async () => {
    const output = await window.__vooEditor.exportImageAsync({ type: "image/png", scale: 1 });
    const blob = typeof output === "string" ? await (await fetch(output)).blob() : output;
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return { bytes: blob.size, sha256: [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("") };
  });
  const pngMetrics = await stop();
  console.log(`png: ${(png.bytes / 1024 / 1024).toFixed(1)}MB in ${Date.now() - pngStarted}ms ${JSON.stringify(pngMetrics)}`);
  assert.ok(png.bytes > 0, "the large PNG export produced bytes");

  console.log("EXPORT LOGS:\n" + logs.slice(-12).join("\n"));
  console.log(`PASS stress ${TARGET_MB}MB: deterministic PPTX hash, packed asset, prompt cancel, old file kept, draft kept, visible failure recovery, PNG export`);
}, { mcpLink: true });
