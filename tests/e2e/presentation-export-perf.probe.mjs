import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Measures main-thread stalls during a large PPTX export. Not a release gate:
// it prints the distribution so an optimisation can be compared before/after.
await withEditorBrowser(async ({ page }) => {
  const stageLogs = [];
  page.on("console", (message) => {
    if (message.text().includes("[presentation-export]")) stageLogs.push(message.text());
  });
  const pages = Number(process.env.PERF_PAGES || 8);
  const perPage = Number(process.env.PERF_NODES || 80);
  const setup = await page.evaluate(async ({ pages, perPage }) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createRectNode, createTextNode } = await import("/src/canvas/editor/scene_model.js");
    const width = 1920;
    const height = 1080;
    const pageIds = [];
    const deckPages = [];
    for (let index = 0; index < pages; index += 1) {
      const id = `slide-${index + 1}`;
      pageIds.push(id);
      const doc = createDocument(width, height, "#ffffff");
      for (let node = 0; node < perPage; node += 1) {
        const x = 40 + (node % 10) * 180;
        const y = 40 + Math.floor(node / 10) * 100;
        doc.nodes.push(
          node % 3 === 0
            ? createTextNode({ x, y, text: `Layer ${node} on page ${index + 1}`, fontSize: 20, fill: "#111111" })
            : createRectNode({ x, y, width: 160, height: 80, fill: node % 2 ? "#ff0000" : "#0000ff" }),
        );
      }
      deckPages.push({ id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: doc,
        presentationOwnerId: "owner-1", presentationNotes: `notes ${index + 1}` });
    }
    const owner = { id: "owner-1", label: "deck", canvasType: "design",
      sceneDoc: createDocument(width, height, "#ffffff"),
      presentation: { version: 1, width, height, pageIds } };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width, height, pages: [owner, ...deckPages], editingNodeId: pageIds[0] } },
      fileName: "perf.voo",
    });
    return { editingPresentationId: useDesignStore.getState().editingPresentationId, pages, perPage };
  }, { pages, perPage });
  console.log("setup:", JSON.stringify(setup));

  await page.getByTestId("titlebar-export").click();
  const dialog = page.locator("[data-presentation-overlay]");
  await dialog.waitFor({ timeout: 15000 });

  await page.evaluate(() => {
    const state = { on: true, frames: [], longTasks: [], memory: performance.memory?.usedJSHeapSize ?? null };
    window.__exportPerf = state;
    const tick = (time) => {
      state.frames.push(time);
      if (state.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) state.longTasks.push(entry.duration);
      });
      observer.observe({ entryTypes: ["longtask"] });
      state.observer = observer;
    } catch {
      // longtask is Chromium-only; frame gaps still measure the stall.
    }
  });

  const ready = page.waitForEvent("download", { timeout: 180000 });
  await dialog.getByRole("button", { name: "Export PPTX", exact: true }).click();
  const file = await ready;
  const bytes = await readFile(await file.path());
  const metrics = await page.evaluate(() => {
    const state = window.__exportPerf;
    state.on = false;
    state.observer?.disconnect();
    const gaps = [];
    for (let index = 1; index < state.frames.length; index += 1) {
      gaps.push(state.frames[index] - state.frames[index - 1]);
    }
    gaps.sort((left, right) => left - right);
    const at = (q) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0;
    return {
      frames: gaps.length,
      maxGap: Math.round(gaps.at(-1) ?? 0),
      p95: Math.round(at(0.95)),
      p50: Math.round(at(0.5)),
      longTasks: state.longTasks.map((value) => Math.round(value)).sort((left, right) => right - left).slice(0, 5),
      memoryDelta: state.memory == null ? null : performance.memory.usedJSHeapSize - state.memory,
    };
  });
  console.log("PERF " + JSON.stringify(metrics));
  console.log("STAGES\n" + stageLogs.join("\n"));
  // Cancel during the same large export: measure how quickly the dialog settles.
  const cancelStart = Date.now();
  await dialog.getByRole("button", { name: "Export PPTX", exact: true }).click();
  await page.waitForTimeout(100);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector("[data-presentation-overlay]"), null, { timeout: 10000 });
  console.log("CANCEL " + JSON.stringify({ ms: Date.now() - cancelStart }));
  console.log("PPTX " + JSON.stringify({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }));
}, { mcpLink: true });
