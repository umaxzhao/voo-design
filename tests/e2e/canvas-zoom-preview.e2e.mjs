import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, errors }) => {
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    window.__zoomStore = useDesignStore;
    const e = window.__vooEditor;
    const nodes = Array.from({ length: 600 }, (_, i) => ({ id: `zoom-${i}`, kind: "rect", visible: true,
      x: (i % 30) * 35, y: Math.floor(i / 30) * 28, width: 24, height: 20,
      fill: "#ff8800", fills: [{ fill: "#ff8800", opacity: 1 }], opacity: 1 }));
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 1200, height: 800, nodes });
    e.selectExactly([]); e.setTool("select");
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 300, panY: 180 }, pendingArtboardFitId: null });
  });
  const artwork = page.getByTestId("editor-artwork-fallback");
  await artwork.waitFor();
  const baseline = await page.evaluate(() => {
    const e = window.__vooEditor, original = CanvasRenderingContext2D.prototype.clearRect;
    let measurement;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (!measurement && !this.canvas.isConnected) measurement = this;
      return original.apply(this, args);
    };
    try { e.prepareCanvasReadback(); }
    finally { CanvasRenderingContext2D.prototype.clearRect = original; }
    if (!measurement) throw new Error("No explicit measurement readback context");
    const probe = window.__zoomProbe = { invisiblePaints: 0, artworkPaints: 0, originalDoc: e.getDocument() };
    const clear = measurement.clearRect;
    measurement.clearRect = function (...args) { probe.invisiblePaints++; return clear.apply(this, args); };
    const render = e.renderLayerPass;
    e.renderLayerPass = (...args) => { probe.artworkPaints++; return render(...args); };
    return { zoom: e.getViewport().zoom };
  });
  const box = await page.getByTestId("editor-pages").boundingBox();
  await page.mouse.move(box.x + box.width * .55, box.y + box.height * .55);
  await page.keyboard.down("Control");
  try { await page.mouse.wheel(0, -40); }
  finally { await page.keyboard.up("Control"); }
  await page.waitForFunction(before => window.__vooEditor.getViewport().zoom !== before, baseline.zoom);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => window.__zoomProbe.invisiblePaints), 0,
    "Shared workspace zoom must not repaint the invisible measurement canvas");

  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForFunction(() => {
    const state = document.querySelector('[data-testid="editor-artwork-fallback"]')?.dataset;
    return state?.artworkWarm === "true" && state.artworkState === "exact";
  });
  // The stage can still resize while panels/docks settle; the warm picture
  // must be captured at the settled size or it cannot cover a zoom preview.
  // Require the stage size and warm state to hold across several polls.
  await page.waitForFunction(() => {
    const box = document.querySelector('[data-testid="editor-pages"]')?.getBoundingClientRect();
    const state = document.querySelector('[data-testid="editor-artwork-fallback"]')?.dataset;
    if (!box || state?.artworkWarm !== "true" || state?.artworkState !== "exact") {
      window.__stableStageCount = 0;
      return false;
    }
    const key = [box.width, box.height].join("x");
    if (window.__stableStageKey === key) window.__stableStageCount = (window.__stableStageCount ?? 0) + 1;
    else { window.__stableStageKey = key; window.__stableStageCount = 0; }
    return window.__stableStageCount >= 10;
  }, null, { timeout: 20000, polling: 200 });
  const before = await artwork.evaluate(canvas => {
    const probe = window.__zoomProbe;
    // Capture the paint count while the preview is on screen, even if the
    // automation process resumes after the quiet timer has refined it.
    const observer = new MutationObserver(() => {
      if (canvas.dataset.artworkState === "preview") {
        probe.preview = { zoom: window.__zoomStore.getState().editorCamera.zoom, paints: probe.artworkPaints };
      }
    });
    observer.observe(canvas, { attributes: true, attributeFilter: ["data-artwork-state"] });
    probe.stopObserving = () => observer.disconnect();
    return { zoom: window.__zoomStore.getState().editorCamera.zoom, paints: probe.artworkPaints };
  });
  await page.keyboard.down("Control");
  try {
    // Queue a real wheel burst without automation-induced idle gaps between inputs.
    await Promise.all(Array.from({ length: 4 }, () => page.mouse.wheel(0, -20)));
  } finally { await page.keyboard.up("Control"); }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const { preview, zoom } = await page.evaluate(() => {
    window.__zoomProbe.stopObserving();
    return { preview: window.__zoomProbe.preview, zoom: window.__zoomStore.getState().editorCamera.zoom };
  });
  assert.notEqual(zoom, before.zoom, "The wheel burst must change the camera");
  assert.deepEqual(preview, { zoom, paints: before.paints },
    "The final wheel zoom must present a preview without rasterizing the layer tree");
  await page.waitForFunction(() => document.querySelector('[data-testid="editor-artwork-fallback"]')?.dataset.artworkState === "exact");
  assert.ok(await page.evaluate(() => window.__zoomProbe.artworkPaints) > before.paints,
    "Settling the preview must rasterize exact artwork");
  const pixels = await page.evaluate(async () => {
    const e = window.__vooEditor, canvas = document.querySelector('[data-testid="editor-artwork-fallback"]');
    // CSS serializes fractional offsets with fewer digits than the drawing
    // transform. Reconstruct the reference from the live layout, at full precision.
    const { freeCanvasSurface } = await import("/src/canvas/editor/workspace-free-artwork.js");
    const reference = document.createElement("canvas");
    const workspace = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    const surface = freeCanvasSurface(canvas.parentElement.getBoundingClientRect(), workspace, e.getViewport().zoom);
    e.renderLayerPass(reference, e.getDocument().nodes.map(n => n.id), surface);
    const a = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const b = reference.getContext("2d").getImageData(0, 0, reference.width, reference.height).data;
    return { equal: a.length === b.length && a.every((v, i) => v === b[i]),
      unchanged: window.__zoomProbe.originalDoc === e.getDocument() };
  });
  assert.deepEqual(pixels, { equal: true, unchanged: true });
  await page.keyboard.down("Control");
  try { await page.mouse.wheel(0, -20); }
  finally { await page.keyboard.up("Control"); }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 10, y: 10 }));
  assert.equal(await artwork.getAttribute("data-artwork-state"), "exact", "Pixel readback must flush the preview immediately");
  await page.evaluate(() => window.__vooEditor.updateNode("zoom-0", {
    fill: "#0088ff", fills: [{ fill: "#0088ff", opacity: 1 }],
  }));
  await page.waitForFunction(() => window.__vooEditor.getNode("zoom-0").fill === "#0088ff");
  assert.equal(await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 10, y: 10 })), "#0088ff");
  await page.evaluate(() => window.__vooEditor.undo());
  assert.equal(await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 10, y: 10 })), "#ff8800");
  await page.evaluate(() => window.__vooEditor.redo());
  assert.equal(await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 10, y: 10 })), "#0088ff");

  // Shared free-page zoom also drives the mixed-layer compositor. The page
  // box updates in React immediately; its engine viewport must match before
  // the first paint or its 2D passes briefly use the previous zoom.
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [...e.getDocument().nodes, {
      id: "zoom-missing-instance", kind: "canvasInstance", sourceCanvasId: "missing-zoom-master",
      x: 4, y: 6, width: 40, height: 30, visible: true,
    }] });
  });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="editor-mixed-2d-pass"]').length > 0);
  const mixedZoom = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    const renderedZooms = [];
    const renderLayerPass = e.renderLayerPass;
    e.renderLayerPass = (...args) => {
      renderedZooms.push(args[2]?.viewport?.zoom ?? null);
      return renderLayerPass(...args);
    };
    const target = useDesignStore.getState().editorCamera.zoom + .01;
    useDesignStore.setState(state => ({ editorCamera: { ...state.editorCamera, zoom: target } }));
    return new Promise(resolve => requestAnimationFrame(() => resolve({
      target,
      actual: e.getViewport().zoom,
      renderedZooms,
      passes: document.querySelectorAll('[data-testid="editor-mixed-2d-pass"]').length,
    })));
  });
  assert.ok(mixedZoom.passes > 0, "The mixed-layer zoom fixture should mount its compositor");
  assert.ok(mixedZoom.renderedZooms.includes(mixedZoom.target),
    `Mixed-layer passes must render with the shared zoom before paint: ${mixedZoom.renderedZooms}`);
  await page.waitForFunction(() => {
    const pass = document.querySelector('[data-testid="editor-mixed-2d-pass"]');
    return pass && pass.style.width === `${pass.parentElement.clientWidth}px` &&
      pass.style.height === `${pass.parentElement.clientHeight}px`;
  });
  const mixedSurface = await page.evaluate(() => {
    const pass = document.querySelector('[data-testid="editor-mixed-2d-pass"]');
    return { canvas: [parseFloat(pass.style.width), parseFloat(pass.style.height)],
      frame: [pass.parentElement.clientWidth, pass.parentElement.clientHeight] };
  });
  assert.deepEqual(mixedSurface.canvas, mixedSurface.frame,
    `Each mixed-layer raster must cover its Frame at the current zoom: ${JSON.stringify(mixedSurface)}`);
  const mixedBackground = await page.evaluate(() => {
    const background = document.querySelector('[data-testid="editor-mixed-page-background"]');
    const stage = background?.closest('[data-testid="editor-mixed-layers"]')?.parentElement;
    if (!background || !stage) return null;
    const a = background.getBoundingClientRect(), b = stage.getBoundingClientRect();
    return { background: [a.left, a.top, a.width, a.height], stage: [b.left, b.top, b.width, b.height] };
  });
  assert.ok(mixedBackground, "The mixed-layer page background should be mounted");
  assert.ok(mixedBackground.background.every((value, index) =>
    Math.abs(value - mixedBackground.stage[index]) < 1),
  `The free-page background must cover its whole zoomed stage: ${JSON.stringify(mixedBackground)}`);

  // Small generated Frames used to re-rasterize their labels at every scale.
  // Measure the centre of the dark title on the actual FORM poster, in document
  // coordinates, independently of the label's layout box.
  await page.evaluate(async () => {
    const { decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const file = await fetch("/docs/examples/form-poster.voo");
    const doc = decodeVooBinary(new Uint8Array(await file.arrayBuffer())).document;
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), ...doc, isCanvasRoot: true });
    e.selectExactly([]);
    window.__zoomStore.setState({ editorCamera: { zoom: .72, panX: 250, panY: 100 }, pendingArtboardFitId: null });
    // Wait for the first text pass to actually request the poster's fonts.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
    e.prepareCanvasReadback();
  });
  await page.waitForFunction(() => window.__vooEditor.getViewport().zoom === .72 &&
    document.querySelector('[data-testid="editor-artwork-fallback"]')?.dataset.artworkState === "exact");
  const frame = await artwork.evaluate(async canvas => {
    const e = window.__vooEditor, doc = e.getDocument(), history = e.getCurrentHistoryIndex();
    const ctx = canvas.getContext("2d"), dpr = devicePixelRatio, positions = [];
    const next = () => new Promise(resolve => requestAnimationFrame(resolve));
    let previews = 0;
    for (let step = 1; step <= 24; step++) {
      const zoom = .72 + Math.min(step, 24 - step) * .003;
      window.__zoomStore.setState({ editorCamera: { zoom, panX: 394 - 200 * zoom, panY: 172 - 100 * zoom } });
      await next();
      if (canvas.dataset.artworkState === "preview") previews++;
      const x = -parseFloat(canvas.style.left), y = -parseFloat(canvas.style.top);
      const left = Math.round((x + 30 * zoom) * dpr);
      const width = Math.round(500 * zoom * dpr);
      const { data } = ctx.getImageData(left, Math.round((y + 22 * zoom) * dpr), width, Math.round(58 * zoom * dpr));
      let sum = 0, ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        const weight = Math.max(0, 242 - data[i]);
        sum += weight * ((i / 4) % width + .5);
        ink += weight;
      }
      positions.push(((left + sum / ink) / dpr - x) / zoom);
    }
    return { previews, spread: Math.max(...positions) - Math.min(...positions),
      unchanged: e.getDocument() === doc && e.getCurrentHistoryIndex() === history };
  });
  assert.equal(frame.previews, 24, "The Frame and its labels should share one motion preview through reversal");
  assert.ok(frame.spread < .35, `Title drifted ${frame.spread} document pixels during zoom`);
  assert.ok(frame.unchanged);
  await page.waitForFunction(() => document.querySelector('[data-testid="editor-artwork-fallback"]')?.dataset.artworkState === "exact");
  console.log("FORM Frame zoom", frame);
  assert.deepEqual(errors, []);
  console.log("Real zoom: no invisible painting, motion reuse, exact settled pixels, readback flush, edit invalidation and undo/redo passed.");
});
