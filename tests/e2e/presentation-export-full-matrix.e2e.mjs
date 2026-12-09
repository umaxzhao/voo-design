import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Full export matrix over one 22-page presentation: PPTX and PDF through the
// presentation dialog, then SVG and PNG through the ordinary page export.
await withEditorBrowser(async ({ page }) => {
  const rasterLogs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.includes("[presentation-export] raster")) rasterLogs.push(text);
  });
  const downloads = [];
  page.on("download", (file) => downloads.push(file));

  const setup = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument, createImageNode } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createRectNode, createTextNode, createGroupNode } = await import("/src/canvas/editor/scene_model.js");
    const { putImage } = await import("/src/canvas/store/db.js");
    const width = 600;
    const height = 400;
    const source = document.createElement("canvas");
    source.width = 48;
    source.height = 36;
    const context = source.getContext("2d");
    context.fillStyle = "#00aa55";
    context.fillRect(0, 0, 48, 36);
    const dataUrl = source.toDataURL("image/png");
    await putImage("asset-1", await (await fetch(dataUrl)).blob());
    const pages = [];
    const pageIds = [];
    const blends = [];
    for (let index = 0; index < 22; index += 1) {
      const id = `slide-${index + 1}`;
      pageIds.push(id);
      const doc = createDocument(width, height, "#ffffff");
      const group = { ...createGroupNode({ x: 30, y: 300, width: 160, height: 60 }), id: `group-${index + 1}` };
      doc.nodes.push(
        createTextNode({ x: 30, y: 30, text: `Page ${index + 1} title`, fontSize: 24, fill: "#111111" }),
        createRectNode({ x: 30, y: 100, width: 140, height: 100, fill: "#ff0000" }),
        createImageNode({ imageId: "asset-1", x: 300, y: 100, width: 96, height: 72 }),
        group,
        { ...createRectNode({ x: 40, y: 310, width: 60, height: 30, fill: "#0000ff" }), parentId: group.id },
      );
      if ([2, 10, 18].includes(index)) {
        blends.push(id);
        doc.nodes.push({ ...createRectNode({ x: 380, y: 30, width: 100, height: 60, fill: "#00ff00" }), blendMode: "multiply" });
      }
      if (index === 4) {
        const clip = { ...createGroupNode({ x: 360, y: 250, width: 100, height: 70 }), id: "clip-1", clipContent: true };
        doc.nodes.push(clip, { ...createRectNode({ x: 380, y: 270, width: 160, height: 100, fill: "#ffaa00" }), parentId: clip.id });
      }
      pages.push({ id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: doc,
        presentationOwnerId: "owner-1", presentationNotes: `notes ${index + 1}` });
    }
    const owner = { id: "owner-1", label: "deck", canvasType: "design",
      sceneDoc: createDocument(width, height, "#ffffff"),
      presentation: { version: 1, width, height, pageIds } };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width, height, pages: [owner, ...pages], editingNodeId: pageIds[0] }, images: { "asset-1": dataUrl } },
      fileName: "full-matrix.voo",
    });
    return { editingPresentationId: useDesignStore.getState().editingPresentationId, blends, pages: 22 };
  });
  assert.equal(setup.editingPresentationId, "owner-1");

  const overlay = page.locator("[data-presentation-overlay]");
  const designDialog = page.getByTestId("design-export-dialog");
  const alert = () => overlay.getByRole("alert");
  const openPresentation = async () => {
    if (!(await overlay.count())) await page.getByTestId("titlebar-export").click();
    await overlay.waitFor({ timeout: 15000 });
  };
  const settled = () =>
    page.waitForFunction(() => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "false", null, { timeout: 180000 });
  const sample = () =>
    page.evaluate(() => {
      const state = { on: true, frames: [], longTasks: [], peak: performance.memory?.usedJSHeapSize ?? null, start: performance.memory?.usedJSHeapSize ?? null };
      window.__matrix = state;
      const tick = (time) => {
        state.frames.push(time);
        if (performance.memory) state.peak = Math.max(state.peak, performance.memory.usedJSHeapSize);
        if (state.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      try {
        const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) state.longTasks.push(entry.duration); });
        observer.observe({ entryTypes: ["longtask"] });
        state.observer = observer;
      } catch {}
    });
  const stop = async () => {
    const metrics = await page.evaluate(() => {
      const state = window.__matrix;
      state.on = false;
      state.observer?.disconnect();
      const gaps = [];
      for (let index = 1; index < state.frames.length; index += 1) gaps.push(state.frames[index] - state.frames[index - 1]);
      gaps.sort((left, right) => left - right);
      return {
        maxGap: Math.round(gaps[gaps.length - 1] ?? 0),
        p95: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
        longTasks: state.longTasks.map((value) => Math.round(value)).sort((left, right) => right - left).slice(0, 4),
        peakHeap: state.peak,
        heapDelta: state.peak == null || state.start == null ? null : state.peak - state.start,
      };
    });
    return metrics;
  };

  const chooseFormat = async (format) => {
    await overlay.getByRole("button", { name: format === "pdf" ? "PDF Document (.pdf)" : "PowerPoint (.pptx)", exact: true }).click();
  };
  // Blob/ArrayBuffer backing store is not in performance.memory; CDP reports it.
  const cdp = await page.context().newCDPSession(page);
  const withExternalMemory = async (action) => {
    let peakBackingBytes = 0;
    const baseBackingBytes =
      (await cdp.send("Runtime.getHeapUsage").catch(() => ({}))).backingStorageSize ?? 0;
    let running = true;
    const poll = (async () => {
      while (running) {
        try {
          const usage = await cdp.send("Runtime.getHeapUsage");
          peakBackingBytes = Math.max(peakBackingBytes, usage.backingStorageSize ?? 0);
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    })();
    const value = await action();
    running = false;
    await poll;
    return { value, peakBackingBytes, baseBackingBytes, deltaBytes: Math.max(0, peakBackingBytes - baseBackingBytes) };
  };
  const summary = {};
  await openPresentation();
  for (const [format, button] of [["pptx", "PowerPoint (.pptx)"], ["pdf", "PDF Document (.pdf)"]]) {
    await chooseFormat(format);
    await sample();
    const started = Date.now();
    const external = await withExternalMemory(async () => {
      const ready = page.waitForEvent("download", { timeout: 180000 });
      await overlay.getByRole("button", { name: /^Export (PPTX|PDF)$/ }).click();
      const file = await ready;
      await settled();
      return file;
    });
    const file = external.value;
    const metrics = await stop();
    metrics.externalPeakBytes = external.peakBackingBytes;
    metrics.externalDeltaBytes = external.deltaBytes;
    const bytes = await readFile(await file.path());
    summary[format] = { ms: Date.now() - started, bytes: bytes.length, ...metrics };
    if (format === "pptx") {
      const entries = UZIP.parse(new Uint8Array(bytes));
      summary.pptx.slides = Object.keys(entries).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length;
      summary.pptx.media = Object.keys(entries).filter((name) => /^ppt\/media\//.test(name)).length;
      summary.pptx.notes = Object.keys(entries).filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)).length;
      const reasons = rasterLogs.map((line) => line.match(/raster (slide-\d+): (\S+)/)).filter(Boolean).map((match) => ({ page: match[1], reason: match[2] }));
      summary.pptx.fallbacks = reasons;
      assert.equal(reasons.length, setup.blends.length, "only the blend pages fall back");
      for (const blend of setup.blends) assert.ok(reasons.some((entry) => entry.page === blend && entry.reason === "blend-mode"), `${blend} reports blend-mode`);
    } else {
      const text = bytes.toString("latin1");
      assert.match(text, /^%PDF-/);
      summary.pdf.pages = (text.match(/\/Type\s*\/Page\b/g) || []).length;
      assert.equal(summary.pdf.pages, 22, "one PDF page per slide");
      const box = text.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
      assert.ok(Math.abs(Number(box[1]) / Number(box[2]) - 600 / 400) < 0.05, "PDF keeps the deck aspect");
      assert.doesNotMatch(text, /notes 1/, "PDF does not carry speaker notes (recorded boundary)");
    }
    console.log(`${format}: ${JSON.stringify(summary[format])}`);
  }
  await overlay.getByRole("button", { name: "Cancel", exact: true }).click();
  await overlay.waitFor({ state: "hidden" });

  // SVG and PNG through the ordinary page export, on the focused page.
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.setState({ editingPresentationId: null });
  });
  for (const format of ["PNG", "SVG"]) {
    const label = format === "PNG" ? "PNG (lossless)" : format;
    await page.getByTestId("titlebar-export").click();
    await designDialog.waitFor({ timeout: 15000 });
    await designDialog.getByRole("button", { name: label, exact: true }).click();
    await sample();
    const started = Date.now();
    const external = await withExternalMemory(async () => {
      const ready = page.waitForEvent("download", { timeout: 60000 });
      await designDialog.getByRole("button", { name: "Export", exact: true }).click();
      return ready;
    });
    const file = external.value;
    const metrics = await stop();
    metrics.externalPeakBytes = external.peakBackingBytes;
    metrics.externalDeltaBytes = external.deltaBytes;
    const bytes = await readFile(await file.path());
    summary[format.toLowerCase()] = { ms: Date.now() - started, bytes: bytes.length, ...metrics };
    if (format === "SVG") {
      const text = bytes.toString("utf8");
      assert.match(text, /<svg\b/, "SVG export is vector");
      assert.match(text, /Page 1 title/, "SVG keeps the page text");
    } else {
      assert.equal(bytes.subarray(1, 4).toString(), "PNG", "PNG export is a real PNG");
    }
    console.log(`${format}: ${JSON.stringify(summary[format.toLowerCase()])}`);
    await designDialog.getByRole("button", { name: "Cancel", exact: true }).click().catch(() => {});
    await designDialog.waitFor({ state: "hidden" }).catch(() => {});
  }

  // No path may hang: every measured path settled above its own timeout.
  for (const [name, entry] of Object.entries(summary))
    assert.ok(entry.ms < 180000, `${name} settles (${entry.ms}ms)`);
  console.log("FULL_MATRIX " + JSON.stringify(summary));
  console.log("PASS full export matrix: 22 pages, PPTX/PDF/SVG/PNG settled, fallbacks reported, no hang");
}, { mcpLink: true });
