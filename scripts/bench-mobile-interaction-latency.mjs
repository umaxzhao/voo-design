// Interaction latency at phone width: long-press canvas menu and edit-sheet
// open/close. Measures gesture -> first painted frame and dropped frames.
//
// Usage: node scripts/bench-mobile-interaction-latency.mjs
//   VOO_LATENCY_WIDTH=390    viewport width (default 390)
//   VOO_LATENCY_LABEL        label printed with the result
//
// The long-press menu is measured cold (first open, includes loading the lazy
// menu chunk) and warm (second open). The edit sheet is measured opening and
// closing, twice each.
import assert from "node:assert/strict";
import { withEditorBrowser } from "../tests/e2e/editor-browser-fixture.mjs";

const WIDTH = Number(process.env.VOO_LATENCY_WIDTH || 390);
const LAYERS = Number(process.env.VOO_LATENCY_LAYERS || 0);
const HEIGHT = 844;
const LABEL = process.env.VOO_LATENCY_LABEL || "current";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DROPPED_FRAME_MS = 20;
const SCROLL_SAMPLE_MS = 2000;

const round = (value) => (value === null || value === undefined ? null : +Number(value).toFixed(1));

await withEditorBrowser(async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  const touch = (type, points = []) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: Math.round(point.x), y: Math.round(point.y), id: index + 1 })),
  });

  if (LAYERS > 0) {
    await page.evaluate(async ({ count }) => {
      const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
      const editor = window.__vooEditor;
      const columns = Math.ceil(Math.sqrt(count));
      const nodes = [];
      for (let index = 0; index < count; index += 1) {
        nodes.push(createRectNode({
          x: (index % columns) * 24 + 8,
          y: Math.floor(index / columns) * 24 + 8,
          width: 18,
          height: 18,
          fill: index % 2 ? "#3366ff" : "#ff6633",
        }));
      }
      editor.setDoc({ ...editor.getDocument(), width: columns * 24, height: Math.ceil(count / columns) * 24, nodes }, { commit: false });
      editor.selectExactly([nodes[0].id]);
      editor.zoomToFit();
    }, { count: LAYERS });
    await page.waitForTimeout(1000);
  }

  await page.evaluate(() => {
    window.__latency = null;
    window.__startLatency = ({ selector, until = "present", event = "pointerdown" }) => {
      const state = { selector, until, start: null, hitAt: null, frames: [], done: false };
      window.__latency = state;
      const hit = () => {
        const found = Boolean(document.querySelector(selector));
        return until === "absent" ? !found : found;
      };
      const loop = (now) => {
        if (window.__latency !== state) return;
        state.frames.push(now);
        if (state.hitAt === null && hit()) state.hitAt = now;
        if (!state.done) requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      const mark = () => {
        if (state.start === null) state.start = performance.now();
      };
      window.addEventListener(event, mark, { capture: true, once: true });
    };
    window.__stopLatency = () => {
      const state = window.__latency;
      if (!state) return null;
      state.done = true;
      const windowStart = state.start ?? state.frames[0] ?? 0;
      const deltas = [];
      for (let index = 1; index < state.frames.length; index += 1) {
        if (state.frames[index] >= windowStart) deltas.push(state.frames[index] - state.frames[index - 1]);
      }
      const sorted = [...deltas].sort((a, b) => a - b);
      const firstFrame = state.frames.find((time) => time >= windowStart);
      return {
        startToHitMs: state.start !== null && state.hitAt !== null ? Math.max(0, state.hitAt - state.start) : null,
        startToFirstFrameMs: firstFrame !== undefined ? firstFrame - windowStart : null,
        frames: deltas.length,
        droppedFrames: deltas.filter((delta) => delta > 20).length,
        p95FrameMs: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null,
        worstFrameMs: sorted.length ? sorted.at(-1) : null,
        frameMs: deltas.map((delta) => +delta.toFixed(1)),
      };
    };
  });

  const measure = async ({ selector, until = "present", event, act, settleMs = 350 }) => {
    await page.evaluate(({ selector, until, event }) => window.__startLatency({ selector, until, event }), { selector, until, event });
    await act();
    await page.waitForFunction(({ selector, until }) => {
      const found = Boolean(document.querySelector(selector));
      return until === "absent" ? !found : found;
    }, { selector, until }, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(settleMs);
    const result = await page.evaluate(() => window.__stopLatency());
    return {
      startToHitMs: round(result?.startToHitMs),
      startToFirstFrameMs: round(result?.startToFirstFrameMs),
      frames: result?.frames,
      droppedFrames: result?.droppedFrames,
      p95FrameMs: round(result?.p95FrameMs),
      worstFrameMs: round(result?.worstFrameMs),
      frameMs: result?.frameMs,
    };
  };

  // A canvas point that is not covered by a panel or control.
  const center = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]');
    const rect = stage.getBoundingClientRect();
    const obstacles = [...document.querySelectorAll('button, input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')]
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0);
    const margin = 20;
    const clear = (x, y) => obstacles.every((box) => x < box.left - margin || x > box.right + margin || y < box.top - margin || y > box.bottom + margin);
    for (let gy = 0.2; gy <= 0.81; gy += 0.1) {
      for (let gx = 0.2; gx <= 0.81; gx += 0.1) {
        const x = rect.x + rect.width * gx;
        const y = rect.y + rect.height * gy;
        const element = document.elementFromPoint(x, y);
        if (element && stage.contains(element) && clear(x, y)) return { x, y };
      }
    }
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  const longPress = () => measure({
    selector: '[data-editor-context-surface="root"]',
    event: "pointerdown",
    act: async () => {
      await touch("touchStart", [center]);
      await page.waitForFunction(() => Boolean(document.querySelector('[data-editor-context-surface="root"]')), null, { timeout: 5000 }).catch(() => {});
      await touch("touchEnd", []);
    },
    settleMs: 150,
  });
  const closeMenu = async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  };

  const results = { label: LABEL, viewport: `${WIDTH}x${HEIGHT}`, layers: LAYERS, theme: await page.evaluate(() => document.documentElement.dataset.theme || "dark"), center: { x: Math.round(center.x), y: Math.round(center.y) } };
  results.longPressCold = await longPress();
  await closeMenu();
  results.longPressWarm = await longPress();
  await closeMenu();

  const openSheet = () => measure({
    selector: '[data-testid="mobile-edit-sheet"]',
    event: "click",
    act: async () => {
      await page.locator('[data-testid="mobile-tools-toggle"]').focus();
      await page.keyboard.press("Enter");
    },
    settleMs: 400,
  });
  const closeSheet = () => measure({
    selector: '[data-testid="mobile-edit-sheet"]',
    until: "absent",
    event: "keydown",
    act: async () => {
      await page.keyboard.press("Escape");
    },
    settleMs: 400,
  });
  const repeats = Number(process.env.VOO_LATENCY_REPEATS || 2);
  results.sheet = [];
  for (let index = 0; index < repeats; index += 1) {
    results.sheet.push({ open: await openSheet(), close: await closeSheet() });
  }

  // Scroll FPS and selection correctness in the windowed list.
  await page.locator('[data-testid="mobile-tools-toggle"]').focus();
  await page.keyboard.press("Enter");
  await page.locator('[data-testid="mobile-edit-sheet"]').waitFor();
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.__scrollFrames = [];
    window.__scrollOn = true;
    const loop = (now) => {
      window.__scrollFrames.push(now);
      if (!window.__scrollOn) return;
      const list = document.querySelector('[data-testid="mobile-edit-layers"] .ui-scroll');
      if (list) list.scrollTop = Math.min(list.scrollHeight - list.clientHeight, list.scrollTop + 12);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.waitForTimeout(SCROLL_SAMPLE_MS);
  const scrollFrames = await page.evaluate(() => {
    window.__scrollOn = false;
    const deltas = window.__scrollFrames.slice(1).map((time, index) => time - window.__scrollFrames[index]);
    const sorted = [...deltas].sort((a, b) => a - b);
    const total = window.__scrollFrames.at(-1) - window.__scrollFrames[0];
    return {
      frames: deltas.length,
      avgFps: +(deltas.length * 1000 / total).toFixed(2),
      p95FrameMs: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
      worstFrameMs: +sorted.at(-1).toFixed(2),
      droppedFrames: deltas.filter((delta) => delta > 20).length,
    };
  });
  const selection = await page.evaluate(async () => {
    const list = document.querySelector('[data-testid="mobile-edit-layers"] .ui-scroll');
    const rows = () => [...list.querySelectorAll('[data-testid="mobile-layer-select"]')];
    const oldRow = rows()[2]?.dataset.layerId;
    list.scrollTop = Math.round((list.scrollHeight - list.clientHeight) / 2);
    list.dispatchEvent(new Event("scroll"));
    const deadline = performance.now() + 3000;
    while (rows()[2]?.dataset.layerId === oldRow && performance.now() < deadline) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const newRow = rows()[2]?.dataset.layerId;
    rows()[2]?.click();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const selected = window.__vooEditor.getSelectedIds();
    return { oldRow, newRow, selected, rowChanged: oldRow !== newRow, correct: selected.includes(newRow) };
  });
  results.scroll = scrollFrames;
  results.selection = selection;
  assert.equal(selection.rowChanged, true, `the row under the old offset did not change after scrolling: ${JSON.stringify(selection)}`);
  assert.equal(selection.correct, true, `tapping the row selected the wrong layer: ${JSON.stringify(selection)}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  console.log(JSON.stringify(results, null, 1));
}, { viewport: { width: WIDTH, height: HEIGHT }, hasTouch: true, isMobile: true });
