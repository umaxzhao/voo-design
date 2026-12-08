// Hand tool, temporary Space pan and a 400-layer pan benchmark in one real
// browser run. Records frame times and layer-panel renders; it asserts
// behaviour only, so it can gate regressions without failing on jitter.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const camera = (page) => page.evaluate(async () => {
  const { useDesignStore } = await import("/src/store/design_store.js");
  return { viewport: window.__vooEditor.getViewport?.() ?? null, store: useDesignStore.getState().editorCamera };
});
const stats = (frames) => {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
  return { frames: frames.length, p50: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +(sorted.at(-1) ?? 0).toFixed(1) };
};

await withEditorBrowser(async ({ page }) => {
  const checks = [];

  // A pin click focuses its thread; the panel has to be open first.
  await page.evaluate(() => {
    const e = window.__vooEditor;
    const doc = e.getDocument();
    const now = Date.now();
    e.setDoc({ ...doc, comments: [
      { id: "perf-pin-1", x: 400, y: 300, createdAt: now, messages: [{ id: "m1", body: "First pin body", createdAt: now }] },
      { id: "perf-pin-2", x: 560, y: 380, createdAt: now, messages: [{ id: "m2", body: "Second pin body", createdAt: now }] },
    ] });
  });
  await page.getByTestId("editor-comments-toggle").click();
  await page.getByTestId("editor-comments-panel").waitFor();
  await page.getByTestId("editor-comment-pin").first().waitFor();
  const threadActive = (id) => page.evaluate((commentId) =>
    document.querySelector(`[data-testid="editor-comments-list"] [data-comment-id="${commentId}"]`)
      ?.className.includes("bg-neutral-800") ?? false, id);
  await page.locator('[data-testid="editor-comment-pin"][data-comment-id="perf-pin-1"]').click();
  assert.equal(await threadActive("perf-pin-1"), true, "pin 1 selects its thread");
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(540, 320, { steps: 12 });
  await page.mouse.up({ button: "middle" });
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -160);
  await page.keyboard.up("Control");
  assert.equal(await page.getByTestId("editor-comment-pin").count(), 2, "pins survive pan and zoom");
  await page.locator('[data-testid="editor-comment-pin"][data-comment-id="perf-pin-2"]').click();
  assert.equal(await threadActive("perf-pin-2"), true, "pin 2 selects its thread");
  checks.push("comment pins select their thread, switch after pan+zoom, and survive the camera move");
  const pin1 = page.locator('[data-testid="editor-comment-pin"][data-comment-id="perf-pin-1"]');
  const pin2 = page.locator('[data-testid="editor-comment-pin"][data-comment-id="perf-pin-2"]');
  const semantics = await pin1.evaluate((el) => ({ tag: el.tagName, tabIndex: el.tabIndex, label: el.getAttribute("aria-label") }));
  assert.equal(semantics.tag, "BUTTON", "pins are buttons");
  assert.equal(semantics.tabIndex, 0, "pins are in the tab order");
  assert.ok(semantics.label.includes("First pin body"), `pin label carries the summary: ${semantics.label}`);
  await pin1.focus();
  await page.keyboard.press("Enter");
  assert.equal(await threadActive("perf-pin-1"), true, "Enter selects the focused pin's thread");
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(560, 340, { steps: 10 });
  await page.mouse.up({ button: "middle" });
  await pin2.focus();
  await page.keyboard.press("Space");
  assert.equal(await threadActive("perf-pin-2"), true, "Space selects the pin after a pan");
  checks.push("comment pins are keyboard buttons: labelled, focusable, Enter and Space select their thread");
  await page.getByTestId("editor-comments-toggle").click();
  await page.getByTestId("editor-comments-panel").waitFor({ state: "hidden" });


  await page.evaluate(() => {
    const e = window.__vooEditor;
    const doc = e.getDocument();
    const nodes = [...doc.nodes];
    for (let i = 0; i < 400; i += 1) {
      nodes.push({ id: `perf-${i}`, kind: "rect", visible: true,
        x: (i % 25) * 90 + 40, y: Math.floor(i / 25) * 70 + 40, width: 60, height: 44, fill: "#8a8a8a" });
    }
    e.setDoc({ ...doc, width: 2400, height: 1400, nodes });
    e.selectExactly(["perf-0"]);
    window.__frames = [];
    window.__rec = false;
    window.__tick = (time) => {
      if (!window.__rec) return;
      if (window.__last) window.__frames.push(time - window.__last);
      window.__last = time;
      requestAnimationFrame(window.__tick);
    };
    window.__startFrames = () => { window.__frames = []; window.__last = 0; window.__rec = true; requestAnimationFrame(window.__tick); };
    window.__stopFrames = () => { window.__rec = false; return { frames: window.__frames.slice(), renders: window.__vooTestLayerPanelRenders ?? null }; };
  });

  const before = await camera(page);
  await page.evaluate(() => window.__vooEditor.setTool("hand"));
  await page.evaluate(() => window.__startFrames());
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(420, 280, { steps: 24 });
  await page.mouse.up();
  await page.evaluate(() => window.__vooEditor.setTool("select"));
  const panRun = await page.evaluate(() => window.__stopFrames());
  const afterPan = await camera(page);
  assert.notDeepEqual(afterPan, before, "hand-tool drag pans the canvas");
  assert.equal(await page.evaluate(() => window.__vooEditor.getSelectedIds()[0]), "perf-0", "pan keeps the selection");
  checks.push(`pan-400 ${JSON.stringify(stats(panRun.frames))} layerRenders=${panRun.renders}`);

  const zoomOf = async () => { const c = await camera(page); return c.viewport?.zoom ?? c.store?.zoom; };
  const zoomBefore = await zoomOf();
  await page.mouse.move(640, 400);
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i += 1) await page.mouse.wheel(0, -160);
  await page.keyboard.up("Control");
  const zoomAfter = await zoomOf();
  assert.notEqual(zoomAfter, zoomBefore, "Ctrl+wheel zooms");
  checks.push(`ctrl-wheel zoom ${zoomBefore} -> ${zoomAfter}`);

  const spaceBefore = await camera(page);
  await page.mouse.move(640, 400);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(540, 340, { steps: 12 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  const spaceAfter = await camera(page);
  assert.notDeepEqual(spaceAfter, spaceBefore, "Space is a temporary hand");
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "select", "Space pan leaves the tool at Select");
  checks.push("space temporary hand pans and releases");

  console.log(checks.join("\n"));
});
