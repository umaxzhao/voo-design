// Real-user dogfooding flows through the actual editor UI.
// Usage: node tests/e2e/dogfood_flows.e2e.mjs
// Each flow is independent in intent but shares one document session: it only
// uses real pointer/keyboard/menu input and reads engine state for assertions.
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const evidenceDir = await mkdtemp(join(tmpdir(), "voo-dogfood-"));
const results = [];

async function flow(name, run) {
  const started = Date.now();
  try {
    const evidence = await run();
    results.push({ name, status: "PASS", evidence: evidence ?? null, ms: Date.now() - started });
    console.log(`PASS ${name}`, evidence ? JSON.stringify(evidence) : "");
  } catch (error) {
    results.push({ name, status: "FAIL", evidence: String(error?.message ?? error), stack: error?.stack, ms: Date.now() - started });
    console.log(`FAIL ${name}: ${error?.message ?? error}`);
  }
}

/** Fields a user sees in the properties panel and layers list. */
const nodeSummary = (node) => node && ({
  id: node.id, kind: node.kind, name: node.name,
  x: Math.round(node.x * 100) / 100, y: Math.round(node.y * 100) / 100,
  width: Math.round(node.width * 100) / 100, height: Math.round(node.height * 100) / 100,
  parentId: node.parentId ?? null, rotation: node.rotation ?? 0,
  text: node.text, fill: node.fill,
});

await withEditorBrowser(async ({ page, errors }) => {
  page.setDefaultTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem("ciw.locale", JSON.stringify("en"));
    // Force the browser's own hidden <input type=file> fallback so Playwright
    // can drive the same picker a user without the File System Access API sees.
    window.showOpenFilePicker = undefined;
    window.showSaveFilePicker = undefined;
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.waitForFunction(() => !!window.__vooEditor, null, { timeout: 90000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off", null, { timeout: 90000 });
  await page.waitForTimeout(600);
  // window.__vooStore is a snapshot taken at engine mount; page assertions
  // need the live store after page-level mutations.
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    window.__liveStore = useDesignStore;
    // Opening a component master mounts another engine, and the last mount
    // owns window.__vooEditor. Resolve the engine of the focused page instead.
    window.__focusedEngine = () =>
      window.__vooEditors?.[useDesignStore.getState().editingNodeId] ??
      window.__vooEditor;
  });

  const canvas = page.locator("canvas").first();
  const canvasBox = await canvas.boundingBox();
  assert.ok(canvasBox && canvasBox.width > 500, "canvas must be visible");
  const state = () => page.evaluate(() => {
    const engine = window.__focusedEngine?.() ?? window.__vooEditor;
    if (!engine) return null;
    const doc = engine.getDocument();
    return {
      docId: doc?.canvasId ?? doc?.id ?? null,
      nodes: doc?.nodes ?? [],
      selected: engine.getSelectedIds?.() ?? [],
      tool: engine.getTool?.(),
      zoom: engine.getViewport?.().zoom,
      editingTextId: engine.getEditingTextId?.() ?? null,
    };
  });
  const nodeById = async (id) => (await state()).nodes.find((node) => node.id === id) ?? null;
  // The page engine's own viewport has pan 0 in the shared free canvas; the
  // artboard is positioned by the workspace layout and shared camera, so the
  // engine's toScreenPoint alone misses both after pages are reordered.
  const screenOf = (x, y) => page.evaluate(([x, y]) => {
    const stage = document.querySelector('[data-testid="editor-pages"]');
    const rect = stage.getBoundingClientRect();
    const state = window.__liveStore.getState();
    const camera = state.editorCamera ?? { panX: 0, panY: 0, zoom: 1 };
    const layouts = state.editorArtboardLayouts;
    const layout = (layouts instanceof Map ? layouts.get(state.editingNodeId) : layouts?.[state.editingNodeId]) ?? { x: 0, y: 0 };
    return {
      x: rect.left + (x + (layout.x ?? 0)) * camera.zoom + (camera.panX ?? 0),
      y: rect.top + (y + (layout.y ?? 0)) * camera.zoom + (camera.panY ?? 0),
    };
  }, [x, y]);
  const dragDoc = async (x1, y1, x2, y2) => {
    const a = await screenOf(x1, y1);
    const b = await screenOf(x2, y2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
  };
  const clickDoc = async (x, y, options = {}) => {
    const point = await screenOf(x, y);
    await page.mouse.click(point.x, point.y, options);
  };
  const clickNode = async (id, options = {}) => {
    const node = await nodeById(id);
    assert.ok(node, `node ${id} exists`);
    await clickDoc(node.x + node.width / 2, node.y + node.height / 2, options);
  };
  const waitForNode = (predicate, arg) => page.waitForFunction(predicate, arg);
  const press = (keys) => page.keyboard.press(keys);
  const setRotation = async (id, degrees) => {
    await clickNode(id);
    const input = page.locator('input[aria-label="Rotation"]').first();
    await input.waitFor({ state: "visible", timeout: 10000 }).catch(async () => {
      const panel = await page.getByTestId("editor-properties-panel").innerText().catch(() => "");
      throw new Error(`Rotation input not visible for ${id}; panel=${panel.replace(/\s+/g, " ").slice(0, 300)}`);
    });
    // The inspector re-renders after a selection change; typing into the old
    // field would be discarded. Wait until it shows this node's value.
    await page.waitForFunction((id) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      const field = document.querySelector('input[aria-label="Rotation"]');
      return node && field && Math.abs(Number(field.value) - (node.rotation ?? 0)) < 0.01;
    }, id, { timeout: 10000 });
    await input.fill(String(degrees));
    await input.press("Enter");
    await page.waitForFunction(({ id, degrees }) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && Math.abs((node.rotation ?? 0) - degrees) < 0.01;
    }, { id, degrees }, { timeout: 10000 }).catch(async () => {
      const actual = await page.evaluate((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.rotation, id);
      throw new Error(`Rotation did not commit: wanted ${degrees}, got ${actual}, input=${await input.inputValue().catch(() => "?")}`);
    });
  };
  const groupSelected = async () => {
    await press("Meta+g");
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
    return (await state()).nodes.find((node) => node.kind === "group");
  };
  const multiSelect = async (a, b) => {
    await press("v");
    await clickNode(a);
    await page.keyboard.down("Shift");
    await clickNode(b);
    await page.keyboard.up("Shift");
    await page.waitForFunction(() => window.__vooEditor.getSelectedIds().length === 2);
  };

  // ---------------------------------------------------------------- flow 1
  let shapeIds = {};
  await flow("1. create shapes, select, move, undo/redo", async () => {
    const before = (await state()).nodes.length;
    await press("r");
    await dragDoc(100, 100, 260, 220);
    await waitForNode((count) => window.__vooEditor.getDocument().nodes.length === count, before + 1);
    const rect = (await state()).nodes.at(-1);

    await press("o");
    await dragDoc(320, 100, 480, 220);
    await waitForNode((count) => window.__vooEditor.getDocument().nodes.length === count, before + 2);
    const ellipse = (await state()).nodes.at(-1);

    await press("p");
    await clickDoc(120, 300);
    await clickDoc(240, 260);
    await clickDoc(300, 360);
    await press("Enter");
    await waitForNode((count) => window.__vooEditor.getDocument().nodes.length === count, before + 3);
    const path = (await state()).nodes.at(-1);

    await press("t");
    await clickDoc(420, 320);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible" });
    await page.keyboard.type("Hello dogfood 123");
    const textDraft = await overlay.evaluate((el) => ({ value: el.value, caret: el.selectionStart }));
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    await waitForNode((count) => window.__vooEditor.getDocument().nodes.length === count, before + 4);
    const text = (await state()).nodes.at(-1);

    shapeIds = { rect: rect.id, ellipse: ellipse.id, path: path.id, text: text.id };
    assert.equal(rect.kind, "rect");
    assert.equal(ellipse.kind, "ellipse");
    assert.equal(path.kind, "path");
    assert.equal(text.kind, "text");
    assert.equal(textDraft.value, "Hello dogfood 123");
    assert.equal(textDraft.caret, "Hello dogfood 123".length, "caret stays at the end of the typed value");
    assert.equal(text.text, "Hello dogfood 123");

    // Select the rectangle with a real click, then move it by dragging.
    await press("v");
    await clickNode(rect.id);
    await page.waitForFunction((id) => window.__vooEditor.getSelectedIds().length === 1 && window.__vooEditor.getSelectedIds()[0] === id, rect.id);
    const start = await nodeById(rect.id);
    await dragDoc(start.x + start.width / 2, start.y + start.height / 2, start.x + start.width / 2 + 80, start.y + start.height / 2 + 50);
    const moved = await nodeById(rect.id);
    assert.ok(moved.x > start.x + 1 && moved.y > start.y + 1, `drag moved the rectangle (${start.x},${start.y}) -> (${moved.x},${moved.y})`);

    await press("Meta+z");
    await page.waitForFunction(({ id, x, y }) => {
      const n = window.__vooEditor.getDocument().nodes.find((n) => n.id === id);
      return n && Math.abs(n.x - x) < 0.5 && Math.abs(n.y - y) < 0.5;
    }, { id: rect.id, x: start.x, y: start.y });
    const undone = await nodeById(rect.id);
    await press("Meta+Shift+z");
    await page.waitForFunction(({ id, x, y }) => {
      const n = window.__vooEditor.getDocument().nodes.find((n) => n.id === id);
      return n && Math.abs(n.x - x) < 0.5 && Math.abs(n.y - y) < 0.5;
    }, { id: rect.id, x: moved.x, y: moved.y });
    const redone = await nodeById(rect.id);
    // Keyboard nudge is exact and snapping-independent.
    await press("ArrowRight");
    await press("ArrowRight");
    await press("ArrowRight");
    await page.waitForFunction(({ id, x }) => {
      const n = window.__vooEditor.getDocument().nodes.find((n) => n.id === id);
      return n && Math.abs(n.x - x - 3) < 0.01;
    }, { id: rect.id, x: redone.x });
    const nudged = await nodeById(rect.id);
    await press("Meta+z");
    await page.waitForFunction(({ id, x }) => {
      const n = window.__vooEditor.getDocument().nodes.find((n) => n.id === id);
      return n && n.x < x;
    }, { id: rect.id, x: nudged.x });
    const nudgeUndone = await nodeById(rect.id);
    await press("Meta+Shift+z");
    await page.waitForFunction(({ id, x }) => {
      const n = window.__vooEditor.getDocument().nodes.find((n) => n.id === id);
      return n && Math.abs(n.x - x) < 0.01;
    }, { id: rect.id, x: nudged.x });
    const nudgeRedone = await nodeById(rect.id);
    const finalNodes = (await state()).nodes;
    return { created: Object.fromEntries(Object.entries(shapeIds).map(([key, id]) => [key, nodeSummary(finalNodes.find((node) => node.id === id))])), moved: nodeSummary(moved), undone: nodeSummary(undone), redone: nodeSummary(redone), nudgeUndone: nodeSummary(nudgeUndone), nudgeRedone: nodeSummary(nudgeRedone), textDraft };
  });

  // ---------------------------------------------------------------- flow 2
  await flow("2. multi-select, group bbox, ungroup", async () => {
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    await clickNode(rect.id);
    await page.keyboard.down("Shift");
    await clickNode(ellipse.id);
    await page.keyboard.up("Shift");
    await page.waitForFunction(() => window.__vooEditor.getSelectedIds().length === 2, null, { timeout: 10000 }).catch(async () => {
      const selected = await page.evaluate(() => window.__vooEditor?.getSelectedIds?.() ?? []);
      throw new Error(`shift-click multi-select failed; selected=${JSON.stringify(selected)}`);
    });
    await press("Meta+g");
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some((n) => n.kind === "group"));
    const grouped = await state();
    const group = grouped.nodes.find((n) => n.kind === "group");
    const children = grouped.nodes.filter((n) => n.parentId === group.id);
    const left = Math.min(...children.map((n) => n.x));
    const top = Math.min(...children.map((n) => n.y));
    const right = Math.max(...children.map((n) => n.x + n.width));
    const bottom = Math.max(...children.map((n) => n.y + n.height));
    const union = { x: left, y: top, width: right - left, height: bottom - top };
    const layerRow = await page.locator(`[id="layer-row-${group.id}"]`).count();
    const layerRowIds = await page.evaluate(() => [...document.querySelectorAll("[id^='layer-row-']")].map((el) => el.id));
    assert.equal(children.length, 2, "group owns both children");
    assert.ok(Math.abs(group.x - union.x) < 0.01 && Math.abs(group.y - union.y) < 0.01 &&
      Math.abs(group.width - union.width) < 0.01 && Math.abs(group.height - union.height) < 0.01,
      `group box ${JSON.stringify(nodeSummary(group))} must equal child union ${JSON.stringify(union)}`);
    // The layers list is windowed, so a row can legitimately be off-screen;
    // record it as evidence instead of treating virtualization as a bug.
    const groupRowText = layerRow > 0 ? await page.locator(`[id="layer-row-${group.id}"]`).innerText() : null;
    await press("Meta+Shift+g");
    await page.waitForFunction(() => !window.__vooEditor.getDocument().nodes.some((n) => n.kind === "group"));
    const ungrouped = await state();
    assert.ok(ungrouped.nodes.some((n) => n.id === rect.id));
    assert.ok(ungrouped.nodes.some((n) => n.id === ellipse.id));
    return { group: nodeSummary(group), union, groupRowText, layerRowIds, children: children.map(nodeSummary), afterUngroup: ungrouped.nodes.map(nodeSummary) };
  });

  // ---------------------------------------------------------------- flow 2b
  await flow("2b. group bounds with a rotated child", async () => {
    const ellipse = await nodeById(shapeIds.ellipse);
    const rect = await nodeById(shapeIds.rect);
    await setRotation(ellipse.id, 45);
    await multiSelect(rect.id, ellipse.id);
    const group = await groupSelected();
    const grouped = await state();
    const children = grouped.nodes.filter((node) => node.parentId === group.id);
    const boxes = [];
    for (const child of children) {
      boxes.push(await page.evaluate(async (node) => (await import("/src/canvas/editor/scene_geometry.js")).nodeAABB(node), child));
    }
    const union = {
      x: Math.min(...boxes.map((box) => box.x)),
      y: Math.min(...boxes.map((box) => box.y)),
      width: 0, height: 0,
    };
    union.width = Math.max(...boxes.map((box) => box.x + box.width)) - union.x;
    union.height = Math.max(...boxes.map((box) => box.y + box.height)) - union.y;
    const evidence = { group: nodeSummary(group), children: children.map(nodeSummary), union };
    const covers = Math.abs(group.x - union.x) < 0.5 && Math.abs(group.y - union.y) < 0.5 &&
      Math.abs(group.width - union.width) < 0.5 && Math.abs(group.height - union.height) < 0.5;
    // Clean up before asserting so a failure cannot poison later flows.
    await press("Meta+Shift+g");
    await page.waitForFunction(() => !window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
    await page.evaluate((id) => window.__vooEditor.updateNode(id, { rotation: 0 }), ellipse.id);
    assert.ok(covers, `group box must cover the rotated child AABB union: ${JSON.stringify(evidence)}`);
    return evidence;
  });

  // ---------------------------------------------------------------- flow 2c
  await flow("2c. nudging a group moves children once", async () => {
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    await multiSelect(rect.id, ellipse.id);
    const group = await groupSelected();
    const before = (await state()).nodes.filter((node) => node.id === group.id || node.parentId === group.id);
    for (let i = 0; i < 5; i += 1) await press("ArrowRight");
    await page.waitForFunction((id) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && Math.abs(node.x - 5) < 0.6;
    }, group.x).catch(() => {});
    const after = (await state()).nodes.filter((node) => node.id === group.id || node.parentId === group.id);
    const deltas = after.map((node) => Math.round((node.x - before.find((old) => old.id === node.id).x) * 100) / 100);
    await press("Meta+z");
    await page.waitForTimeout(300);
    await press("Meta+Shift+g");
    await page.waitForFunction(() => !window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
    assert.deepEqual(deltas, [5, 5, 5], `group and both children must move by exactly 5, got ${JSON.stringify({ deltas, before: before.map(nodeSummary), after: after.map(nodeSummary) })}`);
    return { deltas };
  });

  // ---------------------------------------------------------------- flow 4
  await flow("4. mixed CJK/English text, caret, exit editing", async () => {
    await press("t");
    await clickDoc(700, 500);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible", timeout: 15000 });
    const evidence = {};
    try {
      const typed = "你好 VOO 世界 123";
      await page.keyboard.type(typed);
      await page.waitForTimeout(300);
      const endState = await overlay.evaluate((el) => ({ value: el.value, start: el.selectionStart, end: el.selectionEnd }));
      evidence.typed = typed;
      evidence.typedLength = typed.length;
      evidence.endState = { ...endState, valueLength: endState.value.length };
      assert.equal(endState.value, typed, `mixed CJK/English input reaches the textarea: ${JSON.stringify(evidence.endState)}`);
      assert.equal(endState.start, typed.length, `caret sits at the end after typing: ${JSON.stringify(evidence.endState)}`);
      await press("ArrowLeft");
      await press("ArrowLeft");
      const moved = await overlay.evaluate((el) => ({ start: el.selectionStart, end: el.selectionEnd }));
      evidence.moved = moved;
      assert.equal(moved.start, typed.length - 2, `arrow keys move the caret by one code point: ${JSON.stringify(moved)}`);
      await page.keyboard.type("X");
      await page.waitForTimeout(200);
      const inserted = "你好 VOO 世界 1X23";
      const afterInsert = await overlay.evaluate((el) => ({ value: el.value, start: el.selectionStart }));
      evidence.afterInsert = afterInsert;
      assert.equal(afterInsert.value, inserted, `typing inserts at the caret, not at the end: ${JSON.stringify(afterInsert)}`);
      assert.equal(afterInsert.start, inserted.indexOf("X") + 1, `caret follows the inserted character: ${JSON.stringify(afterInsert)}`);
      await press("Escape");
      await overlay.waitFor({ state: "detached" });
      const textNode = await page.evaluate(() => {
        const nodes = window.__vooEditor.getDocument().nodes.filter((node) => node.kind === "text");
        return nodes.at(-1);
      });
      evidence.committed = { text: textNode.text, width: textNode.width, height: textNode.height };
      assert.equal(textNode.text, inserted, `committed text keeps the mixed-script value: ${JSON.stringify(evidence.committed)}`);
      assert.ok(textNode.width > 0 && textNode.height > 0, `text box must be measured, got ${textNode.width}x${textNode.height}`);
      return evidence;
    } catch (error) {
      await press("Escape").catch(() => {});
      await overlay.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
      error.message = `${error.message}\nevidence=${JSON.stringify(evidence)}`;
      throw error;
    }
  });

  // ---------------------------------------------------------------- flow 1b
  await flow("1b. undo/redo a second text edit", async () => {
    await press("v");
    const textNode = (await state()).nodes.filter((node) => node.kind === "text").at(-1);
    assert.ok(textNode, "a text layer exists");
    const before = textNode.text;
    const point = await screenOf(textNode.x + 20, textNode.y + textNode.height / 2);
    await page.mouse.dblclick(point.x, point.y);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible", timeout: 15000 });
    const onOpen = await overlay.evaluate((el) => ({ value: el.value, start: el.selectionStart, end: el.selectionEnd }));
    assert.deepEqual(
      { start: onOpen.start, end: onOpen.end },
      { start: before.length, end: before.length },
      `re-editing must not select the whole layer: ${JSON.stringify(onOpen)}`,
    );
    await page.keyboard.type("!");
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    const edited = await nodeById(textNode.id);
    assert.equal(edited.text, `${before}!`, "second edit commits");
    await press("Meta+z");
    await page.waitForFunction(({ id, text }) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && node.text === text;
    }, { id: textNode.id, text: before }).catch(async () => {
      const node = await nodeById(textNode.id);
      throw new Error(`undo of a text edit did not restore the old text: before=${JSON.stringify(before)} now=${JSON.stringify(node?.text)} nodeExists=${Boolean(node)}`);
    });
    await press("Meta+Shift+z");
    await page.waitForFunction(({ id, text }) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && node.text === text;
    }, { id: textNode.id, text: `${before}!` }).catch(async () => {
      const node = await nodeById(textNode.id);
      throw new Error(`redo of a text edit did not restore the new text: expected=${JSON.stringify(`${before}!`)} now=${JSON.stringify(node?.text)} nodeExists=${Boolean(node)}`);
    });
    return { before, onOpen, afterUndoRedo: (await nodeById(textNode.id)).text };
  });

  // ---------------------------------------------------------------- flow 4b
  await flow("4b. multi-line text and cancelling an empty text", async () => {
    await press("t");
    await clickDoc(900, 600);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible", timeout: 15000 });
    await page.keyboard.type("line one");
    await press("Enter");
    await page.keyboard.type("第二行");
    const draft = await overlay.evaluate((el) => ({ value: el.value, start: el.selectionStart }));
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    const textNode = await page.evaluate(() => window.__vooEditor.getDocument().nodes.filter((node) => node.kind === "text").at(-1));
    assert.equal(textNode.text, "line one\n第二行", `multi-line text commits: ${JSON.stringify({ draft, text: textNode.text })}`);
    assert.ok(textNode.height >= 60, `multi-line text box grows, got ${textNode.height}`);

    const count = (await state()).nodes.length;
    await press("t");
    await clickDoc(1000, 650);
    await overlay.waitFor({ state: "visible", timeout: 15000 });
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    const after = (await state()).nodes.length;
    assert.equal(after, count, "cancelling an empty text leaves no empty layer");
    return { draft, committed: nodeSummary(textNode), nodesBeforeEmpty: count, nodesAfterEmpty: after };
  });

  // ---------------------------------------------------------------- flow 4c
  await flow("4c. text auto/fixed width resize", async () => {
    await press("t");
    await clickDoc(300, 700);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible", timeout: 15000 });
    await page.keyboard.type("The quick brown fox jumps over the lazy dog");
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    const text = (await state()).nodes.filter((node) => node.kind === "text").at(-1);
    assert.ok(text.width > 200, `a single-line text layer was created: ${JSON.stringify(nodeSummary(text))}`);
    const autoHeight = text.height;
    await page.getByRole("button", { name: "Fixed width", exact: true }).click();
    await page.waitForFunction((id) => (window.__focusedEngine().getNode(id)?.boxWidth ?? 0) > 0, text.id, { timeout: 10000 });
    const widthInput = page.locator('input[aria-label="Text box width"]');
    await widthInput.fill("120");
    await widthInput.press("Enter");
    await page.waitForFunction((id) => Math.abs((window.__focusedEngine().getNode(id)?.boxWidth ?? 0) - 120) < 1, text.id, { timeout: 10000 });
    const wrapped = await nodeById(text.id);
    assert.ok(wrapped.height > autoHeight, `narrow fixed width wraps the text: ${JSON.stringify({ autoHeight, wrapped: nodeSummary(wrapped) })}`);
    await page.getByRole("button", { name: "Auto width", exact: true }).click();
    await page.waitForFunction((id) => !((window.__focusedEngine().getNode(id)?.boxWidth ?? 0) > 0), text.id, { timeout: 10000 });
    const unwrapped = await nodeById(text.id);
    assert.ok(Math.abs(unwrapped.height - autoHeight) <= 1, `auto width returns to the single-line box: ${JSON.stringify({ autoHeight, unwrapped: nodeSummary(unwrapped) })}`);
    return { autoHeight, wrapped: nodeSummary(wrapped), unwrapped: nodeSummary(unwrapped) };
  });

  // ---------------------------------------------------------------- flow 3
  await flow("3. copy/paste same page and cross page, then undo", async () => {
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    await clickNode(rect.id);
    const countBefore = (await state()).nodes.length;
    await press("Meta+c");
    await press("Meta+v");
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length === count + 1, countBefore);
    const pastedState = await state();
    const pastedNode = pastedState.nodes.find((n) => n.id !== rect.id && n.kind === "rect" && Math.abs(n.width - rect.width) < 0.01);
    assert.ok(pastedNode, "pasted rectangle exists");
    assert.notEqual(pastedNode.id, rect.id, "paste creates a new layer id");
    await press("Meta+z");
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length === count, countBefore);

    // Add a second page from the page switcher and paste the same clipboard there.
    await page.locator("[data-page-switcher-trigger]").click();
    await page.getByRole("button", { name: "+ New page" }).click();
    await page.waitForFunction(() => window.__vooStore?.nodes?.length >= 2 && window.__vooEditor && window.__vooEditor.getDocument().nodes.length === 0, null, { timeout: 20000 }).catch(async () => {
      throw new Error(`new page editor not empty/ready: ${JSON.stringify(await page.evaluate(() => ({ nodes: window.__vooEditor?.getDocument().nodes.length, pages: window.__vooStore?.nodes?.length })))}`);
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off", null, { timeout: 30000 }).catch(() => {});
    // A real user clicks the empty canvas before pasting.
    await clickDoc(600, 400);
    await page.waitForTimeout(500);
    await press("Meta+v");
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.length === 1, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`cross-page Cmd+V did not paste: ${JSON.stringify(await page.evaluate(() => ({ nodes: window.__vooEditor.getDocument().nodes.length, canPaste: window.__vooEditor.canPasteFromInternalClipboard?.(), selected: window.__vooEditor.getSelectedIds?.() })))}`);
    });
    const crossPasted = (await state()).nodes[0];
    assert.equal(crossPasted.kind, "rect");
    assert.equal(crossPasted.width, rect.width);
    await press("Meta+z");
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.length === 0, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`undo of cross-page paste failed: nodes=${await page.evaluate(() => window.__vooEditor.getDocument().nodes.length)}`);
    });
    // Return to the first page for the remaining flows.
    await page.locator("[data-page-switcher-trigger]").click();
    await page.locator("[data-testid='page-switcher'] li").first().click();
    await page.waitForFunction(() => window.__vooEditor && window.__vooEditor.getDocument().nodes.length > 0, null, { timeout: 20000 }).catch(async () => {
      throw new Error(`did not return to page 1: ${JSON.stringify(await page.evaluate(() => ({ nodes: window.__vooEditor?.getDocument().nodes.length, pages: window.__vooStore?.nodes?.length })))}`);
    });
    return { pasted: nodeSummary(pastedNode), crossPage: nodeSummary(crossPasted) };
  });

  // ---------------------------------------------------------------- flow 3b
  await flow("3b. copy/paste a group remaps its children", async () => {
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    await multiSelect(rect.id, ellipse.id);
    const group = await groupSelected();
    const groupCount = (await state()).nodes.filter((node) => node.kind === "group").length;
    await press("Meta+c");
    await press("Meta+v");
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter((node) => node.kind === "group").length === count + 1, groupCount);
    const pastedGroups = (await state()).nodes.filter((node) => node.kind === "group");
    const copy = pastedGroups.find((node) => node.id !== group.id);
    const copyChildren = (await state()).nodes.filter((node) => node.parentId === copy.id);
    const evidence = { original: nodeSummary(group), copy: nodeSummary(copy), copyChildren: copyChildren.map(nodeSummary) };
    await press("Meta+z");
    await page.waitForTimeout(300);
    await press("Meta+Shift+g");
    await page.waitForFunction(() => !window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
    assert.ok(Math.abs(copy.width - group.width) < 0.01 && Math.abs(copy.height - group.height) < 0.01, `pasted group keeps the source size: ${JSON.stringify(evidence)}`);
    assert.equal(copyChildren.length, 2, `pasted group owns two children: ${JSON.stringify(evidence)}`);
    assert.ok(copyChildren.every((node) => node.id !== rect.id && node.id !== ellipse.id), "pasted children are new layers");
    return evidence;
  });

  // ---------------------------------------------------------------- flow 3c
  await flow("3c. undo of a paste leaves no dangling selection", async () => {
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    await clickNode(rect.id);
    const count = (await state()).nodes.length;
    await press("Meta+c");
    await press("Meta+v");
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length === count + 1, count);
    await press("Meta+z");
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length === count, count);
    const snapshot = await page.evaluate(() => ({
      selected: window.__vooEditor.getSelectedIds?.() ?? [],
      ids: window.__vooEditor.getDocument().nodes.map((node) => node.id),
    }));
    const dangling = snapshot.selected.filter((id) => !snapshot.ids.includes(id));
    assert.deepEqual(dangling, [], `selection must not reference undone layers: ${JSON.stringify(snapshot)}`);
    // The editor still responds to a nudge after the undo.
    await press("ArrowRight");
    await page.waitForTimeout(200);
    await press("Meta+z");
    return { selected: snapshot.selected, dangling };
  });

  // ---------------------------------------------------------------- flow 5
  await flow("5. export PNG and SVG, inspect pixels and attributes", async () => {
    const doc = await page.evaluate(() => ({ width: window.__vooEditor.getDocument().width, height: window.__vooEditor.getDocument().height }));
    const exportOnce = async (formatLabel) => {
      await press("Meta+Shift+e");
      const dialog = page.getByTestId("design-export-dialog");
      await dialog.waitFor({ state: "visible" });
      await dialog.getByRole("button", { name: formatLabel }).click();
      const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      const download = await downloadPromise;
      const target = join(evidenceDir, download.suggestedFilename());
      await download.saveAs(target);
      await dialog.waitFor({ state: "detached" }).catch(() => {});
      return { path: target, name: download.suggestedFilename(), bytes: await readFile(target) };
    };
    const png = await exportOnce(/PNG/);
    const svg = await exportOnce(/SVG/);

    assert.ok(png.bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "PNG signature");
    const ihdr = { width: png.bytes.readUInt32BE(16), height: png.bytes.readUInt32BE(20) };
    assert.equal(ihdr.width, doc.width);
    assert.equal(ihdr.height, doc.height);
    const rect = await nodeById(shapeIds.rect);
    const pixels = await page.evaluate(async ({ b64, x, y }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const pixel = (px, py) => [...ctx.getImageData(Math.round(px), Math.round(py), 1, 1).data];
      return { size: [bitmap.width, bitmap.height], inside: pixel(x, y), outside: pixel(5, 5) };
    }, { b64: png.bytes.toString("base64"), x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
    assert.deepEqual(pixels.size, [doc.width, doc.height]);
    assert.ok(pixels.inside[0] > 180 && pixels.inside[1] > 180 && pixels.inside[2] > 180, `exported rect pixel is the shape fill, got ${pixels.inside}`);
    assert.notDeepEqual(pixels.inside, pixels.outside, "shape is distinguishable from the page background");
    await page.screenshot({ path: join(evidenceDir, "05-export.png") });

    const svgText = svg.bytes.toString("utf8");
    assert.match(svgText, /<svg\b/, "SVG root");
    assert.match(svgText, new RegExp(`width="${doc.width}"`), "SVG width");
    assert.match(svgText, new RegExp(`height="${doc.height}"`), "SVG height");
    assert.match(svgText, new RegExp(`viewBox="0 0 ${doc.width} ${doc.height}"`), "SVG viewBox");
    assert.match(svgText, /<rect\b/, "SVG keeps the rectangle as vector");
    assert.match(svgText, /<ellipse\b/, "SVG keeps the ellipse as vector");
    assert.ok(svgText.includes("你好 VOO 世界 1X23") || /<path\b/.test(svgText), "SVG carries the text (editable text or outlined path)");
    return {
      png: { name: png.name, ihdr, bytes: png.bytes.length, pixels },
      svg: { name: svg.name, bytes: svg.bytes.length, elements: { rect: (svgText.match(/<rect\b/g) ?? []).length, ellipse: (svgText.match(/<ellipse\b/g) ?? []).length, path: (svgText.match(/<path\b/g) ?? []).length, text: (svgText.match(/<text\b/g) ?? []).length } },
    };
  });

  // ---------------------------------------------------------------- flow 5b
  await flow("5b. export a selection as PNG at 1x and 2x", async () => {
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    await clickNode(rect.id);
    const exportSelection = async (scale) => {
      await press("Meta+Shift+e");
      const dialog = page.getByTestId("design-export-dialog");
      await dialog.waitFor({ state: "visible" });
      await dialog.getByRole("radio", { name: "Selected layers" }).click();
      await dialog.getByRole("button", { name: /PNG/ }).click();
      if (scale === 2) await dialog.getByRole("button", { name: "2×", exact: true }).click();
      const labelled = await dialog.getByTestId("design-export-dimensions").innerText();
      const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      const download = await downloadPromise;
      const target = join(evidenceDir, `selection-${scale}x-${download.suggestedFilename()}`);
      await download.saveAs(target);
      const bytes = await readFile(target);
      return { labelled, name: download.suggestedFilename(), ihdr: { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }, bytes: bytes.length };
    };
    const one = await exportSelection(1);
    const two = await exportSelection(2);
    const expected = ` ${Math.round(rect.width * 1)} × ${Math.round(rect.height * 1)} px`;
    assert.ok(one.labelled.replace(/\s+/g, " ").includes(`${Math.round(rect.width)} × ${Math.round(rect.height)} px`), `dialog label matches the selection: ${one.labelled} vs ${rect.width}x${rect.height}`);
    assert.equal(one.ihdr.width, Math.round(rect.width), `1x PNG width matches the selected layer: ${JSON.stringify(one)}`);
    assert.equal(one.ihdr.height, Math.round(rect.height), `1x PNG height matches the selected layer: ${JSON.stringify(one)}`);
    assert.equal(two.ihdr.width, Math.round(rect.width) * 2, `2x PNG width: ${JSON.stringify(two)}`);
    assert.equal(two.ihdr.height, Math.round(rect.height) * 2, `2x PNG height: ${JSON.stringify(two)}`);
    return { one, two, rect: { width: rect.width, height: rect.height }, expected };
  });

  // ---------------------------------------------------------------- flow 5c
  await flow("5c. rotated shape survives SVG export", async () => {
    const rect = await nodeById(shapeIds.rect);
    await setRotation(rect.id, 30);
    await press("Meta+Shift+e");
    const dialog = page.getByTestId("design-export-dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("button", { name: /SVG/ }).click();
    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    const target = join(evidenceDir, `rotated-${download.suggestedFilename()}`);
    await download.saveAs(target);
    const svgText = await readFile(target, "utf8");
    await setRotation(rect.id, 0);
    const rectElements = svgText.match(/<rect\b[^>]*>/g) ?? [];
    const rotated = /rotate\(/.test(svgText) || /matrix\(/.test(svgText) || rectElements.some((element) => /transform=/.test(element));
    assert.ok(rotated, `rotated rectangle must keep its rotation in SVG; exported markup: ${svgText.slice(0, 800)}`);
    return { svgBytes: svgText.length, rectElements };
  });

  // ---------------------------------------------------------------- flow 5d
  await flow("5d. selection export bounds of a rotated shape", async () => {
    const rect = await nodeById(shapeIds.rect);
    await setRotation(rect.id, 30);
    const aabb = await page.evaluate(async (node) => (await import("/src/canvas/editor/scene_geometry.js")).nodeAABB(node), rect);
    await press("Meta+Shift+e");
    const dialog = page.getByTestId("design-export-dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("radio", { name: "Selected layers" }).click();
    await dialog.getByRole("button", { name: /PNG/ }).click();
    const labelled = await dialog.getByTestId("design-export-dimensions").innerText();
    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    const target = join(evidenceDir, `rotated-selection-${download.suggestedFilename()}`);
    await download.saveAs(target);
    const bytes = await readFile(target);
    const ihdr = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    await setRotation(rect.id, 0);
    assert.ok(ihdr.width >= Math.floor(aabb.width) && ihdr.height >= Math.floor(aabb.height),
      `selection export must cover the rotated AABB ${JSON.stringify({ ihdr, aabb, labelled, node: { width: rect.width, height: rect.height } })}`);
    return { ihdr, aabb, labelled };
  });

  // ---------------------------------------------------------------- flow 5e
  await flow("5e. SVG export content check", async () => {
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    const text = (await state()).nodes.filter((node) => node.kind === "text").at(-1);
    await press("v");
    await clickNode(rect.id);
    await page.keyboard.down("Shift");
    await clickNode(ellipse.id);
    await clickNode(text.id);
    await page.keyboard.up("Shift");
    await page.waitForFunction(() => window.__focusedEngine().getSelectedIds().length === 3);
    await press("Meta+Shift+e");
    const dialog = page.getByTestId("design-export-dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("radio", { name: "Selected layers" }).click();
    await dialog.getByRole("button", { name: /SVG/ }).click();
    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    const target = join(evidenceDir, `content-${download.suggestedFilename()}`);
    await download.saveAs(target);
    const svg = await readFile(target, "utf8");
    const numberAttr = (element, name) => {
      const match = new RegExp(`\\b${name}="([-0-9.]+)"`).exec(element ?? "");
      return match ? Number(match[1]) : Number.NaN;
    };
    assert.match(svg, /<svg\b/, "SVG root");
    const rectElement = (svg.match(/<rect\b[^>]*>/g) ?? []).find((element) => /fill="#D4D4D4"/.test(element));
    assert.ok(rectElement, `rectangle is exported as a vector rect: ${svg.slice(0, 600)}`);
    assert.ok(Math.abs(numberAttr(rectElement, "width") - rect.width) < 0.6, `rect width ${numberAttr(rectElement, "width")} vs ${rect.width}`);
    assert.ok(Math.abs(numberAttr(rectElement, "height") - rect.height) < 0.6, `rect height ${numberAttr(rectElement, "height")} vs ${rect.height}`);
    const ellipseElement = (svg.match(/<ellipse\b[^>]*>/g) ?? [])[0];
    assert.ok(ellipseElement, "ellipse is exported as a vector ellipse");
    assert.ok(Math.abs(numberAttr(ellipseElement, "rx") - ellipse.width / 2) < 0.6, `ellipse rx ${numberAttr(ellipseElement, "rx")} vs ${ellipse.width / 2}`);
    assert.ok(text.text.split("\n").every((line) => svg.includes(line)), `text content survives (lines may be tspans): ${text.text}`);
    assert.ok(!/<image\b/.test(svg), "vector layers do not fall back to an embedded raster");
    return { bytes: svg.length, rectElement, ellipseElement: ellipseElement.slice(0, 160), text: text.text, textElements: (svg.match(/<text\b/g) ?? []).length };
  });

  // ---------------------------------------------------------------- flow 7
  await flow("7. boolean union/subtract then undo", async () => {
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    const originals = [rect.id, ellipse.id];
    const selectBoth = async () => {
      await press("v");
      await clickNode(rect.id);
      await page.keyboard.down("Shift");
      await clickNode(ellipse.id);
      await page.keyboard.up("Shift");
      await page.waitForFunction(() => window.__vooEditor.getSelectedIds().length === 2);
    };
    const runBoolean = async (shortcut) => {
      await selectBoth();
      const before = (await state()).nodes;
      await press(shortcut);
      await page.waitForFunction(({ ids, count }) => {
        const doc = window.__vooEditor.getDocument();
        return doc.nodes.length === count - 1 && !doc.nodes.some((node) => ids.includes(node.id));
      }, { ids: originals, count: before.length });
      const after = (await state()).nodes;
      const merged = after.find((node) => !before.some((old) => old.id === node.id));
      assert.ok(merged, "boolean result replaces the two operands");
      assert.ok(merged.width > 0 && merged.height > 0, `boolean result has a real box: ${JSON.stringify(nodeSummary(merged))}`);
      await press("Meta+z");
      await page.waitForFunction((ids) => ids.every((id) => window.__vooEditor.getDocument().nodes.some((node) => node.id === id)), originals);
      return { before: before.length, merged: nodeSummary(merged), afterUndo: (await state()).nodes.filter((node) => originals.includes(node.id)).map(nodeSummary) };
    };
    const union = await runBoolean("Meta+Alt+u");
    const subtract = await runBoolean("Meta+Alt+s");
    return { union, subtract };
  });

  // ---------------------------------------------------------------- flow 8
  await flow("8. clipping mask with an image then undo", async () => {
    const before = (await state()).nodes.length;
    const pngDataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 160; canvas.height = 120;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#2f9e8f"; ctx.fillRect(0, 0, 160, 120);
      ctx.fillStyle = "#ffcc00"; ctx.beginPath(); ctx.arc(80, 60, 35, 0, Math.PI * 2); ctx.fill();
      return canvas.toDataURL("image/png");
    });
    const png = Buffer.from(pngDataUrl.split(",")[1], "base64");
    await page.getByTestId("editor-media-file-input").setInputFiles({ name: "dogfood-mask.png", mimeType: "image/png", buffer: png });
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length > count, before, { timeout: 15000 }).catch(async () => {
      throw new Error(`picking a PNG did not place an image: ${JSON.stringify(await page.evaluate(() => ({ nodes: window.__vooEditor.getDocument().nodes.map((node) => node.kind), body: document.body.innerText.replace(/\s+/g, " ").slice(0, 200) })))}`);
    });
    const image = (await state()).nodes.filter((node) => node.kind === "image").at(-1);
    assert.ok(image, "image layer was placed");
    // The file input keeps focus after picking, which mutes single-key tool
    // shortcuts; a real user would click the canvas first.
    await page.evaluate(() => document.activeElement?.blur?.());
    await press("v");
    await clickDoc(1000, 700);
    await press("r");
    assert.equal(await page.evaluate(() => window.__vooEditor.getTool?.()), "rect", "rect tool is armed before drawing the mask shape");
    const afterImage = (await state()).nodes.length;
    await dragDoc(image.x + 10, image.y + 10, image.x + 90, image.y + 70);
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length === count + 1, afterImage, { timeout: 15000 }).catch(async () => {
      throw new Error(`drawing the mask shape did not add a layer: ${JSON.stringify((await state()).nodes.map(nodeSummary))}`);
    });
    const rect = (await state()).nodes.at(-1);
    await press("v");
    await clickNode(rect.id);
    const point = await screenOf(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.click(point.x, point.y, { button: "right" });
    await page.locator('[data-testid="editor-menu-mask-submenu"]').click();
    await page.locator('[data-testid="editor-menu-create-clip-mask"]').click();
    await page.waitForFunction((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.clipTo, rect.id, { timeout: 15000 }).catch(async () => {
      throw new Error(`clip mask was not created: ${JSON.stringify(await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => ({ kind: node.kind, name: node.name, clipTo: node.clipTo }))))}`);
    });
    const clipped = await nodeById(rect.id);
    const evidence = { image: nodeSummary(image), rect: nodeSummary(rect), clipTo: clipped.clipTo };
    await press("Meta+z");
    await page.waitForFunction((id) => !window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.clipTo, rect.id);
    assert.equal(clipped.clipTo, image.id, `the shape clips into the image below it: ${JSON.stringify(evidence)}`);
    assert.equal((await nodeById(rect.id)).clipTo ?? null, null, "undo releases the clipping mask");
    return evidence;
  });

  // ---------------------------------------------------------------- flow 9
  await flow("9. auto layout add, resize and remove", async () => {
    const rect = await nodeById(shapeIds.rect);
    const ellipse = await nodeById(shapeIds.ellipse);
    await multiSelect(rect.id, ellipse.id);
    const group = await groupSelected();
    const segments = page.locator('[data-inspector-control="segments"]').first();
    await segments.getByRole("button", { name: "Horizontal", exact: true }).click();
    await page.waitForFunction((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.autoLayout?.direction === "horizontal", group.id);
    const laid = await state();
    const packed = laid.nodes.filter((node) => node.parentId === group.id).sort((a, b) => a.x - b.x);
    assert.equal(packed.length, 2);
    assert.ok(packed[1].x >= packed[0].x + packed[0].width - 0.5, `children pack horizontally: ${JSON.stringify(packed.map(nodeSummary))}`);

    const widthInput = page.locator('[data-transform-dimensions] input[aria-label="W"]');
    const targetWidth = Math.round(group.width + 140);
    await widthInput.fill(String(targetWidth));
    await widthInput.press("Enter");
    await page.waitForFunction(({ id, width }) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && Math.abs(node.width - width) < 0.6;
    }, { id: group.id, width: targetWidth });
    const resized = (await state()).nodes.find((node) => node.id === group.id);
    const resizedChildren = (await state()).nodes.filter((node) => node.parentId === group.id);
    assert.ok(resizedChildren.every((node) => node.x + node.width <= resized.x + resized.width + 0.5), "resize keeps children inside the layout box");

    await segments.getByRole("button", { name: "None", exact: true }).click();
    await page.waitForFunction((id) => !window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.autoLayout, group.id);
    // Undo remove, resize and add, in that order, then ungroup.
    await press("Meta+z");
    await page.waitForFunction((id) => Boolean(window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.autoLayout), group.id);
    await press("Meta+z");
    await page.waitForFunction(({ id, width }) => {
      const node = window.__vooEditor.getDocument().nodes.find((node) => node.id === id);
      return node && Math.abs(node.width - width) < 0.6;
    }, { id: group.id, width: group.width });
    await press("Meta+z");
    await page.waitForFunction((id) => !window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.autoLayout, group.id);
    await press("Meta+Shift+g");
    await page.waitForFunction(() => !window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
    return { group: nodeSummary(group), packed: packed.map(nodeSummary), resized: nodeSummary(resized), resizedChildren: resizedChildren.map(nodeSummary) };
  });

  // ---------------------------------------------------------------- flow 10
  await flow("10. text styles applied and undone", async () => {
    await press("v");
    const text = (await state()).nodes.filter((node) => node.kind === "text").at(-1);
    await clickNode(text.id);
    const original = { fontWeight: text.fontWeight ?? null, italic: Boolean(text.italic), fontSize: text.fontSize };
    const weightTrigger = page.locator('button[data-inspector-control="select"][aria-label="Font weight"]');
    await weightTrigger.waitFor({ state: "visible", timeout: 10000 }).catch(async () => {
      const panel = await page.getByTestId("editor-properties-panel").innerText().catch(() => "");
      const labels = await page.locator("[aria-label]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")).filter(Boolean).slice(0, 60));
      throw new Error(`Font weight trigger missing; panel=${panel.replace(/\s+/g, " ").slice(0, 300)} labels=${JSON.stringify(labels)}`);
    });
    await weightTrigger.click();
    await page.getByRole("option", { name: "Bold", exact: true }).click({ timeout: 10000 }).catch(async () => {
      const options = await page.getByRole("option").allInnerTexts().catch(() => []);
      throw new Error(`Bold option not found; options=${JSON.stringify(options)}`);
    });
    await page.waitForFunction((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.fontWeight === "700", text.id);
    await page.getByRole("button", { name: "Italic", exact: true }).click({ timeout: 10000 }).catch(async () => {
      const buttons = await page.locator("button[aria-label]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
      throw new Error(`Italic button not found; buttons=${JSON.stringify(buttons)}`);
    });
    await page.waitForFunction((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.italic === true, text.id);
    const sizeInput = page.locator('input[aria-label^="Font size"]').first();
    await sizeInput.fill("48");
    await sizeInput.press("Enter");
    await page.waitForFunction((id) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.fontSize === 48, text.id);
    const styled = await nodeById(text.id);
    await press("Meta+z");
    await page.waitForFunction(({ id, size }) => window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.fontSize === size, { id: text.id, size: original.fontSize });
    await press("Meta+z");
    await page.waitForFunction((id) => !window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.italic, text.id);
    await press("Meta+z");
    await page.waitForFunction(({ id, weight }) => (window.__vooEditor.getDocument().nodes.find((node) => node.id === id)?.fontWeight ?? null) === weight, { id: text.id, weight: original.fontWeight });
    return { original, styled: nodeSummary(styled), afterUndo: nodeSummary(await nodeById(text.id)) };
  });

  // ---------------------------------------------------------------- flow 11
  await flow("11. export PDF", async () => {
    const doc = await page.evaluate(() => ({ width: window.__vooEditor.getDocument().width, height: window.__vooEditor.getDocument().height }));
    await press("Meta+Shift+e");
    const dialog = page.getByTestId("design-export-dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("radio", { name: "Page / Entire frame" }).click();
    await dialog.getByRole("button", { name: /PDF/ }).click();
    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    const target = join(evidenceDir, download.suggestedFilename());
    await download.saveAs(target);
    const bytes = await readFile(target);
    const text = bytes.toString("latin1");
    assert.equal(text.slice(0, 5), "%PDF-", "PDF header");
    assert.ok(text.trimEnd().endsWith("%%EOF"), "PDF trailer");
    const mediaBox = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(text);
    assert.ok(mediaBox, `PDF has a MediaBox: ${text.slice(0, 400)}`);
    const [, , , boxWidth, boxHeight] = mediaBox.map(Number);
    // PDF user units are points: 96 CSS px per inch -> 72 pt per inch.
    const expected = { width: doc.width * 0.75, height: doc.height * 0.75 };
    assert.ok(Math.abs(boxWidth - expected.width) < 1 && Math.abs(boxHeight - expected.height) < 1, `PDF page is ${boxWidth}x${boxHeight}, expected ${expected.width}x${expected.height} pt for ${doc.width}x${doc.height} px`);
    return { name: download.suggestedFilename(), bytes: bytes.length, mediaBox: [boxWidth, boxHeight], pages: (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length };
  });

  // ---------------------------------------------------------------- flow 11b
  await flow("11b. PDF export page structure", async () => {
    const doc = await page.evaluate(() => ({ width: window.__vooEditor.getDocument().width, height: window.__vooEditor.getDocument().height }));
    const exportPdf = async ({ selection = false } = {}) => {
      await press("Meta+Shift+e");
      const dialog = page.getByTestId("design-export-dialog");
      await dialog.waitFor({ state: "visible" });
      await dialog.getByRole("radio", { name: selection ? "Selected layers" : "Page / Entire frame" }).click();
      await dialog.getByRole("button", { name: /PDF/ }).click();
      const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      const download = await downloadPromise;
      const target = join(evidenceDir, `pages-${selection ? "selection-" : ""}${download.suggestedFilename()}`);
      await download.saveAs(target);
      const text = (await readFile(target)).toString("latin1");
      const mediaBox = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(text);
      return {
        name: download.suggestedFilename(),
        bytes: text.length,
        pageObjects: (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length,
        countField: Number(/\/Count\s+(\d+)/.exec(text)?.[1] ?? Number.NaN),
        hasPagesTree: /\/Type\s*\/Pages\b/.test(text),
        hasContents: /\/Contents\s+\d+\s+0\s+R/.test(text),
        hasXref: /startxref\s+\d+/.test(text),
        hasEof: text.trimEnd().endsWith("%%EOF"),
        mediaBox: mediaBox ? mediaBox.slice(1).map(Number) : null,
      };
    };
    const full = await exportPdf();
    assert.equal(full.pageObjects, 1, `one PDF page object: ${JSON.stringify(full)}`);
    assert.equal(full.countField, 1, `page tree counts one page: ${JSON.stringify(full)}`);
    assert.ok(full.hasPagesTree && full.hasContents && full.hasXref && full.hasEof, `complete PDF structure: ${JSON.stringify(full)}`);
    assert.deepEqual(full.mediaBox, [0, 0, doc.width * 0.75, doc.height * 0.75]);

    const rect = await nodeById(shapeIds.rect);
    await press("v");
    await clickNode(rect.id);
    const selection = await exportPdf({ selection: true });
    assert.equal(selection.pageObjects, 1, `selection PDF has one page: ${JSON.stringify(selection)}`);
    assert.ok(Math.abs(selection.mediaBox[2] - rect.width * 0.75) < 2 && Math.abs(selection.mediaBox[3] - rect.height * 0.75) < 2,
      `selection PDF page matches the selection ${rect.width}x${rect.height}: ${JSON.stringify(selection.mediaBox)}`);
    return { full, selection, expectedSelectionPt: [rect.width * 0.75, rect.height * 0.75] };
  });

  // ---------------------------------------------------------------- flow 15
  await flow("15. prototype link creation", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    await press("v");
    await press("f");
    await dragDoc(100, 600, 350, 780);
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter((node) => node.isFrame).length >= count, 1, { timeout: 10000 }).catch(async () => {
      throw new Error(`first frame was not created: ${JSON.stringify(await page.evaluate(() => ({ tool: window.__vooEditor.getTool(), nodes: window.__vooEditor.getDocument().nodes.map((node) => ({ kind: node.kind, isFrame: node.isFrame, name: node.name })) })))}`);
    });
    // The frame tool stays armed after a draw; pressing F again would toggle
    // back to the previous tool.
    await dragDoc(450, 600, 700, 780);
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter((node) => node.isFrame).length >= count, 2, { timeout: 10000 });
    const frames = (await state()).nodes.filter((node) => node.isFrame);
    const [sourceFrame, targetFrame] = frames;
    await press("v");
    await clickNode(sourceFrame.id);
    const prototypeTab = page.getByRole("tab", { name: "Prototype", exact: true });
    if (await prototypeTab.count()) await prototypeTab.click();
    else await page.getByTestId("editor-prototype-trigger").click({ timeout: 10000 });
    await page.getByRole("button", { name: "Add interaction", exact: true }).click({ timeout: 10000 }).catch(async () => {
      const panel = await page.getByTestId("editor-properties-panel").innerText().catch(() => "");
      throw new Error(`Add interaction not found; panel=${panel.replace(/\s+/g, " ").slice(0, 400)}`);
    });
    await page.waitForFunction(() => (window.__vooEditor.getDocument().prototype?.interactions ?? []).length === 1, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`no prototype interaction was stored: ${JSON.stringify(await page.evaluate(() => window.__vooEditor.getDocument().prototype))}`);
    });
    const interaction = await page.evaluate(() => window.__vooEditor.getDocument().prototype.interactions[0]);
    const evidence = { source: nodeSummary(sourceFrame), target: nodeSummary(targetFrame), interaction };
    await press("Meta+z");
    await page.waitForFunction(() => (window.__vooEditor.getDocument().prototype?.interactions ?? []).length === 0, null, { timeout: 10000 });
    assert.equal(interaction.sourceId, sourceFrame.id, `interaction starts from the selected frame: ${JSON.stringify(evidence)}`);
    assert.equal(interaction.targetId, targetFrame.id, `interaction points at the other frame: ${JSON.stringify(evidence)}`);
    assert.equal(interaction.trigger, "click");
    assert.equal(interaction.action, "navigate");
    return evidence;
  });

  // ---------------------------------------------------------------- flow 15b
  await flow("15b. prototype playback", async () => {
    await press("v");
    const frames = (await state()).nodes.filter((node) => node.isFrame);
    assert.ok(frames.length >= 2, "two frames exist from flow 15");
    const [source, target] = frames;
    await clickNode(source.id);
    const prototypeTab = page.getByRole("tab", { name: "Prototype", exact: true });
    if (await prototypeTab.count() && (await prototypeTab.getAttribute("aria-selected")) !== "true") await prototypeTab.click();
    const add = page.getByRole("button", { name: "Add interaction", exact: true });
    if (await add.count()) await add.click();
    await page.waitForFunction(() => (window.__vooEditor.getDocument().prototype?.interactions ?? []).length === 1, null, { timeout: 10000 });
    await page.getByRole("button", { name: "Run prototype", exact: true }).click();
    const runner = page.getByTestId("frame-preview");
    await runner.waitFor({ state: "visible", timeout: 15000 });
    const hotspots = runner.getByRole("button", { name: "Prototype hotspot" });
    const hotspotCount = await hotspots.count();
    assert.ok(hotspotCount > 0, "the runner exposes a clickable hotspot");
    const backBefore = await runner.getByRole("button", { name: "Back", exact: true }).count();
    await hotspots.first().click();
    await runner.getByRole("button", { name: "Back", exact: true }).waitFor({ state: "visible", timeout: 10000 });
    const backAfter = await runner.getByRole("button", { name: "Back", exact: true }).count();
    await runner.getByRole("button", { name: "Close prototype" }).click();
    await runner.waitFor({ state: "detached" });
    await press("Meta+z");
    await page.waitForFunction(() => (window.__vooEditor.getDocument().prototype?.interactions ?? []).length === 0, null, { timeout: 10000 });
    assert.equal(backBefore, 0, "playback starts on the source frame without history");
    assert.equal(backAfter, 1, "clicking the hotspot navigates and enables Back");
    return { source: source.id, target: target.id, hotspotCount, backBefore, backAfter };
  });

  // ---------------------------------------------------------------- flow 16
  await flow("16. image crop then undo", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    const before = (await state()).nodes.map((node) => node.id);
    const pngDataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 160; canvas.height = 120;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#2f9e8f"; ctx.fillRect(0, 0, 160, 120);
      ctx.fillStyle = "#ffcc00"; ctx.beginPath(); ctx.arc(80, 60, 35, 0, Math.PI * 2); ctx.fill();
      return canvas.toDataURL("image/png");
    });
    await page.getByTestId("editor-media-file-input").setInputFiles({ name: "dogfood-crop.png", mimeType: "image/png", buffer: Buffer.from(pngDataUrl.split(",")[1], "base64") });
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.length > count, before.length, { timeout: 15000 });
    // The picker leaves the new image selected, so the crop tool arms on it.
    const image = (await state()).nodes.filter((node) => node.kind === "image" && !before.includes(node.id)).at(-1);
    assert.ok(image, "the picked image is the new layer");
    await page.evaluate(() => document.activeElement?.blur?.());
    await press("c");
    await page.waitForFunction(() => window.__vooEditor.isImageCrop?.() === true, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`crop did not arm on the selected image: ${JSON.stringify(await page.evaluate(() => ({ tool: window.__vooEditor.getTool(), selected: window.__vooEditor.getSelectedIds(), crop: window.__vooEditor.getCropRect(), isImage: window.__vooEditor.isImageCrop?.() })))}`);
    });
    const cropBefore = await page.evaluate(() => window.__vooEditor.getCropRect());
    const corner = await screenOf(cropBefore.x + cropBefore.width, cropBefore.y + cropBefore.height);
    const inward = await screenOf(cropBefore.x + cropBefore.width * 0.6, cropBefore.y + cropBefore.height * 0.6);
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    await page.mouse.move(inward.x, inward.y, { steps: 10 });
    await page.mouse.up();
    const cropDragged = await page.evaluate(() => window.__vooEditor.getCropRect());
    assert.ok(cropDragged.width < cropBefore.width - 1 && cropDragged.height < cropBefore.height - 1, `dragging the corner shrinks the crop: ${JSON.stringify({ cropBefore, cropDragged })}`);
    await press("Enter");
    await page.waitForFunction(({ id, width, height }) => {
      const node = window.__vooEditor.getNode(id);
      return node && node.width < width - 1 && node.height < height - 1 && node.crop;
    }, { id: image.id, width: image.width, height: image.height }, { timeout: 10000 });
    const cropped = await nodeById(image.id);
    await press("v");
    await press("Meta+z");
    await page.waitForFunction(({ id, width, height }) => {
      const node = window.__vooEditor.getNode(id);
      return node && Math.abs(node.width - width) < 0.5 && Math.abs(node.height - height) < 0.5 && !node.crop;
    }, { id: image.id, width: image.width, height: image.height }, { timeout: 10000 });
    return { before: nodeSummary(image), cropBefore, cropDragged, cropped: nodeSummary(cropped), restored: nodeSummary(await nodeById(image.id)) };
  });

  // ---------------------------------------------------------------- flow 17
  await flow("17. layer hide and lock then undo", async () => {
    await clickDoc(1100, 750);
    await press("v");
    const text = (await state()).nodes.filter((node) => node.kind === "text").at(-1);
    await clickNode(text.id);
    const row = page.locator(`[id="layer-row-${text.id}"]`);
    await row.waitFor({ state: "visible", timeout: 15000 });
    await row.getByRole("button", { name: "Hide layer", exact: true }).click();
    await page.waitForFunction((id) => window.__vooEditor.getNode(id)?.visible === false, text.id, { timeout: 10000 });
    const hidden = await nodeById(text.id);
    await press("Meta+z");
    await page.waitForFunction((id) => window.__vooEditor.getNode(id)?.visible !== false, text.id, { timeout: 10000 });
    await row.getByRole("button", { name: "Lock layer", exact: true }).click();
    await page.waitForFunction((id) => window.__vooEditor.getNode(id)?.locked === true, text.id, { timeout: 10000 });
    const locked = await nodeById(text.id);
    await press("Meta+z");
    await page.waitForFunction((id) => !window.__vooEditor.getNode(id)?.locked, text.id, { timeout: 10000 });
    return { hidden: hidden.visible, locked: locked.locked, restored: nodeSummary(await nodeById(text.id)) };
  });

  // ---------------------------------------------------------------- flow 18
  await flow("18. zoom/pan restore after page switch", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    await press("v");
    const activePage = () => page.evaluate(() => window.__liveStore.getState().editingNodeId);
    const camera = () => page.evaluate(() => window.__liveStore.getState().editorCamera);
    const viewport = () => page.evaluate(() => window.__vooEditor.getViewport());
    const firstPage = await activePage();
    const initial = await camera();
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page.waitForTimeout(300);
    // Space-drag pans the shared camera that positions the artboards.
    const box = await canvas.boundingBox();
    await page.keyboard.down("Space");
    await page.mouse.move(box.x + box.width / 3, box.y + box.height / 3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 3 + 120, box.y + box.height / 3 + 80, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.up("Space");
    await page.waitForTimeout(300);
    const changed = await camera();
    assert.ok(changed.zoom > initial.zoom, `zoom changed: ${JSON.stringify({ initial, changed })}`);
    assert.ok(Math.abs(changed.panX - initial.panX) > 1 || Math.abs(changed.panY - initial.panY) > 1, `pan changed: ${JSON.stringify({ initial, changed })}`);
    const otherPage = await page.evaluate((id) => window.__liveStore.getState().nodes.find((node) => node.id !== id)?.id, firstPage);
    const switchTo = async (id) => {
      if (!(await page.locator("[data-page-id]").first().isVisible().catch(() => false))) {
        await page.locator("[data-page-switcher-trigger]").click();
      }
      await page.locator(`[data-page-id="${id}"] button`).first().click();
      await page.waitForFunction((id) => window.__liveStore.getState().editingNodeId === id, id, { timeout: 15000 });
      await page.waitForFunction(() => window.__vooEditor && document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off", null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(500);
    };
    await switchTo(otherPage);
    const otherView = await viewport();
    await switchTo(firstPage);
    const restored = await viewport();
    const restoredCamera = await camera();
    const sameCamera = (a, b) => Math.abs(a.zoom - b.zoom) < 0.01 && Math.abs(a.panX - b.panX) < 1 && Math.abs(a.panY - b.panY) < 1;
    assert.ok(sameCamera(restoredCamera, changed),
      `page camera (zoom and pan) is restored: ${JSON.stringify({ initial, changed, otherView, restoredCamera })}`);
    assert.ok(Math.abs(restored.zoom - changed.zoom) < 0.01,
      `page engine mirrors the restored zoom: ${JSON.stringify({ changed, restored })}`);
    return { initial, changed, otherView, restoredCamera, restored };
  });

  // ---------------------------------------------------------------- flow 14
  await flow("14. comment pin add and reply", async () => {
    const commentList = () => page.evaluate(async () => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      return normalizeComments(window.__vooEditor.getDocument().comments);
    });
    const before = await commentList();
    await page.getByTestId("editor-comments-toggle").click();
    const addMode = page.getByTestId("editor-comments-add-mode");
    await addMode.click();
    const pinPoint = await screenOf(300, 650);
    await page.mouse.click(pinPoint.x, pinPoint.y);
    const composer = page.getByTestId("editor-comment-composer");
    await composer.waitFor({ state: "visible", timeout: 15000 });
    await composer.locator("textarea").fill("Dogfood comment");
    await composer.getByRole("button", { name: "Post", exact: true }).click();
    await page.locator('[data-testid="editor-comment-pin"]').first().waitFor({ state: "visible", timeout: 15000 });
    const created = (await commentList()).at(-1);
    assert.equal((await commentList()).length, before.length + 1, "one comment is added");
    assert.equal(created.body ?? created.messages?.[0]?.body, "Dogfood comment");
    assert.ok(Math.abs(created.x - 300) < 6 && Math.abs(created.y - 650) < 6, `pin lands where the user clicked: ${JSON.stringify({ x: created.x, y: created.y })}`);

    const thread = page.getByTestId("editor-comment-thread");
    if (!(await thread.isVisible().catch(() => false))) {
      await page.locator('[data-testid="editor-comment-pin"]').first().click();
    }
    await thread.waitFor({ state: "visible", timeout: 15000 });
    await thread.locator("textarea").fill("Dogfood reply");
    await thread.getByRole("button", { name: "Reply", exact: true }).click();
    await page.waitForFunction(async (id) => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      const comment = normalizeComments(window.__vooEditor.getDocument().comments).find((entry) => entry.id === id);
      return (comment?.messages?.length ?? 0) >= 2;
    }, created.id, { timeout: 15000 }).catch(async () => {
      throw new Error(`reply was not stored: ${JSON.stringify((await commentList()).map((entry) => entry.messages?.map((message) => message.body)))}`);
    });
    const afterReply = (await commentList()).find((entry) => entry.id === created.id);
    // Leave comment mode and close the thread so later flows get canvas input.
    const addModeButton = page.getByTestId("editor-comments-add-mode");
    if ((await addModeButton.getAttribute("aria-pressed").catch(() => "false")) === "true") await addModeButton.click();
    await press("Escape");
    return { before: before.length, created: { x: created.x, y: created.y, messages: afterReply.messages.map((message) => message.body) } };
  });

  // ---------------------------------------------------------------- flow 14b
  await flow("14b. comment resolve and reopen", async () => {
    const resolvedOf = () => page.evaluate(async () => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      return normalizeComments(window.__vooEditor.getDocument().comments).map((comment) => ({ id: comment.id, resolved: Boolean(comment.resolved) }));
    });
    const panel = page.getByTestId("editor-comments-panel");
    const toggle = page.getByTestId("editor-comments-toggle");
    const visible = () => panel.isVisible().catch(() => false);
    if (!(await visible())) await toggle.click({ timeout: 10000 });
    await panel.waitFor({ state: "visible", timeout: 15000 });
    let resolved;
    let reopened;
    let resolvedBadge = 0;
    const click = (locator, label) => locator.click({ timeout: 10000 }).catch(async () => {
      const panelText = (await panel.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
      const threadText = (await page.getByTestId("editor-comment-thread").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
      throw new Error(`${label} not clickable; panel=${panelText} thread=${threadText}`);
    });
    try {
      const row = panel.getByRole("button").filter({ hasText: "Dogfood comment" }).first();
      await click(row, "comment row");
      const thread = page.getByTestId("editor-comment-thread");
      await thread.waitFor({ state: "visible", timeout: 15000 });
      await click(thread.getByRole("button", { name: "Resolve", exact: true }), "Resolve");
      await page.waitForFunction(async () => {
        const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
        return normalizeComments(window.__vooEditor.getDocument().comments)[0]?.resolved === true;
      }, null, { timeout: 10000 });
      resolved = await resolvedOf();
      // Back to the list: the default filter hides resolved threads, so the
      // user has to switch to "All" to see and reopen it.
      const back = thread.getByRole("button", { name: /Back to comments/ });
      if (await back.count()) await click(back, "back to comments");
      else await press("Escape");
      await click(panel.getByRole("button", { name: /^All/ }), "All filter");
      await page.waitForFunction(() => document.querySelector('[data-testid="editor-comments-panel"]')?.innerText.includes("Resolved"), null, { timeout: 10000 }).catch(() => {});
      resolvedBadge = await panel.getByText("Resolved", { exact: true }).count();
      await click(row, "resolved comment row");
      await thread.waitFor({ state: "visible", timeout: 15000 });
      await click(thread.getByRole("button", { name: "Reopen", exact: true }), "Reopen");
      await page.waitForFunction(async () => {
        const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
        return normalizeComments(window.__vooEditor.getDocument().comments)[0]?.resolved !== true;
      }, null, { timeout: 10000 });
      reopened = await resolvedOf();
    } finally {
      for (let attempt = 0; attempt < 3 && await visible(); attempt += 1) {
        await press("Escape");
        await page.waitForTimeout(200);
      }
      if (await visible()) {
        await toggle.click({ timeout: 5000 }).catch(() => {});
        await panel.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      }
    }
    assert.equal(resolved[0]?.resolved, true, "the comment is resolved");
    assert.ok(resolvedBadge > 0, "the list shows the Resolved badge");
    assert.equal(reopened[0]?.resolved, false, "the comment is reopened");
    return { resolved, resolvedBadge, reopened };
  });

  // ---------------------------------------------------------------- flow 19
  await flow("19. variable and mode switching", async () => {
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    const originalFill = rect.fill;
    await clickNode(rect.id);
    await page.getByTestId("editor-variables-add").click({ timeout: 10000 }).catch(async () => {
      throw new Error(`variables reveal button missing; panel=${(await page.getByTestId("editor-properties-panel").innerText()).replace(/\s+/g, " ").slice(0, 400)}`);
    });
    await page.getByTestId("editor-variables-manage").click({ timeout: 10000 }).catch(async () => {
      throw new Error(`variables manage button missing; panel=${(await page.getByTestId("editor-properties-panel").innerText()).replace(/\s+/g, " ").slice(0, 400)}`);
    });
    const panel = page.getByTestId("editor-variables-panel");
    await panel.waitFor({ state: "visible", timeout: 15000 });
    const wait = (label, fn, arg) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(async () => {
      const snapshot = await page.evaluate(() => ({
        v2: window.__vooEditor.getDocument().variablesV2,
        panel: document.querySelector('[data-testid="editor-variables-panel"]')?.innerText.replace(/\s+/g, " ").slice(0, 400),
      }));
      throw new Error(`${label} timed out: ${JSON.stringify(snapshot)}`);
    });
    await panel.getByRole("button", { name: "Add collection", exact: true }).click({ timeout: 10000 }).catch(async () => {
      throw new Error(`Add collection missing; panel=${(await panel.innerText()).replace(/\s+/g, " ").slice(0, 500)}`);
    });
    const collectionId = await page.evaluate(() => window.__vooEditor.getDocument().variablesV2?.collections?.[0]?.id);
    await wait("add collection", () => window.__vooEditor.getDocument().variablesV2?.collections?.length === 1);
    await panel.getByRole("button", { name: "Add mode", exact: true }).click();
    await wait("add mode", () => window.__vooEditor.getDocument().variablesV2?.collections?.[0]?.modes?.length === 2);
    const modeIds = await page.evaluate(() => window.__vooEditor.getDocument().variablesV2.collections[0].modes.map((mode) => ({ id: mode.id, name: mode.name })));
    await panel.getByRole("button", { name: /Add variable/ }).click();
    await wait("add variable", () => window.__vooEditor.getDocument().variablesV2?.collections?.[0]?.variables?.length === 1);
    const variable = await page.evaluate(() => { const v = window.__vooEditor.getDocument().variablesV2.collections[0].variables[0]; return { id: v.id, name: v.name, values: v.valuesByMode }; });
    const secondMode = modeIds[1];
    await panel.getByRole("button", { name: secondMode.name, exact: true }).click();
    await wait("switch to second mode", ({ collectionId, modeId }) => window.__vooEditor.getDocument().variablesV2?.activeModeByCollection?.[collectionId] === modeId, { collectionId, modeId: secondMode.id });
    await page.waitForFunction((name) => {
      const button = [...document.querySelectorAll('[data-testid="editor-variables-panel"] button')].find((candidate) => candidate.textContent?.trim() === name && candidate.hasAttribute("aria-pressed"));
      return button?.getAttribute("aria-pressed") === "true";
    }, secondMode.name, { timeout: 10000 }).catch(async () => {
      throw new Error(`mode tab did not become active; panel=${(await panel.innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
    });
    const valueInput = panel.locator(`input[aria-label="Value ${variable.name}"]`);
    await page.waitForFunction((name) => document.querySelector(`input[aria-label="Value ${name}"]`)?.value.toUpperCase() === "#000000", variable.name, { timeout: 10000 }).catch(async () => {
      throw new Error(`value field did not follow the active mode; panel=${(await panel.innerText()).replace(/\s+/g, " ").slice(0, 300)} value=${await valueInput.inputValue().catch(() => "?")}`);
    });
    await valueInput.fill("#ff0000");
    await valueInput.press("Enter");
    await wait("edit mode value", ({ variableId, modeId }) => window.__vooEditor.getDocument().variablesV2?.collections?.[0]?.variables?.find((v) => v.id === variableId)?.valuesByMode?.[modeId] === "#ff0000", { variableId: variable.id, modeId: secondMode.id });
    await panel.getByRole("button", { name: "Bind to selection", exact: true }).click();
    await wait("bind resolves red", () => window.__vooEditor.getDocument().nodes.some((node) => node.fill === "#ff0000"));
    const boundFill = (await nodeById(rect.id)).fill;
    await panel.getByRole("button", { name: modeIds[0].name, exact: true }).click();
    await wait("switch to default mode", ({ collectionId, modeId }) => window.__vooEditor.getDocument().variablesV2?.activeModeByCollection?.[collectionId] === modeId, { collectionId, modeId: modeIds[0].id });
    const defaultFill = (await nodeById(rect.id)).fill;
    await panel.getByRole("button", { name: secondMode.name, exact: true }).click();
    await wait("switch back to second mode", () => window.__vooEditor.getDocument().nodes.some((node) => node.fill === "#ff0000"));
    const switchedBackFill = (await nodeById(rect.id)).fill;
    await panel.getByRole("button", { name: "Close variables", exact: true }).click().catch(async () => {
      await press("Escape");
    });
    await panel.waitFor({ state: "hidden" }).catch(() => {});
    assert.notEqual(boundFill, defaultFill, `switching modes changes the bound fill: ${JSON.stringify({ boundFill, defaultFill })}`);
    assert.equal(boundFill, "#ff0000");
    assert.equal(switchedBackFill, "#ff0000");
    assert.equal(defaultFill, "#000000");
    assert.notEqual(defaultFill, originalFill);
    return { collectionId, modes: modeIds, variable, originalFill, boundFill, defaultFill, switchedBackFill };
  });

  // ---------------------------------------------------------------- flow 14c
  await flow("14c. comment delete then undo", async () => {
    const commentList = () => page.evaluate(async () => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      return normalizeComments(window.__vooEditor.getDocument().comments).map((comment) => ({ id: comment.id, body: comment.messages?.[0]?.body }));
    });
    const before = await commentList();
    assert.ok(before.length >= 1, "the comment from flow 14 exists");
    const panel = page.getByTestId("editor-comments-panel");
    if (!(await panel.isVisible().catch(() => false))) await page.getByTestId("editor-comments-toggle").click();
    await panel.waitFor({ state: "visible", timeout: 15000 });
    await panel.getByRole("button").filter({ hasText: "Dogfood comment" }).first().click();
    const thread = page.getByTestId("editor-comment-thread");
    await thread.waitFor({ state: "visible", timeout: 15000 });
    await thread.getByRole("button", { name: "Delete comment", exact: true }).click();
    // Record whether deletion asks first; today it does not.
    const confirmVisible = await page.getByTestId("confirm-action").isVisible().catch(() => false);
    await page.waitForFunction(async () => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      return normalizeComments(window.__vooEditor.getDocument().comments).length === 0;
    }, null, { timeout: 10000 });
    const after = await commentList();
    await press("Meta+z");
    await page.waitForFunction(async (count) => {
      const { normalizeComments } = await import("/src/canvas/comments/comment_model.js");
      return normalizeComments(window.__vooEditor.getDocument().comments).length === count;
    }, before.length, { timeout: 10000 });
    const restored = await commentList();
    for (let attempt = 0; attempt < 3 && await panel.isVisible().catch(() => false); attempt += 1) {
      await press("Escape");
      await page.waitForTimeout(200);
    }
    assert.equal(after.length, before.length - 1, "delete removes the comment");
    assert.equal(restored.length, before.length, "undo restores the deleted comment");
    return { before: before.length, confirmVisible, after: after.length, restored: restored.length };
  });

  // ---------------------------------------------------------------- flow 20
  await flow("20. pen path editing", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    const countBefore = (await state()).nodes.length;
    await press("p");
    await clickDoc(200, 500);
    await clickDoc(320, 450);
    await clickDoc(400, 560);
    await press("Enter");
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.length === count + 1, countBefore, { timeout: 10000 });
    const path = (await state()).nodes.at(-1);
    assert.equal(path.kind, "path");
    assert.ok(path.points.length >= 3, `pen path has anchors: ${JSON.stringify(nodeSummary(path))}`);
    await press("v");
    const anchorDoc = (node, index) => ({ x: node.x + node.points[index].x, y: node.y + node.points[index].y });
    const start = anchorDoc(path, 0);
    const startScreen = await screenOf(start.x, start.y);
    await page.mouse.dblclick(startScreen.x, startScreen.y);
    await page.waitForFunction(() => Boolean(window.__vooEditor.penEdit), null, { timeout: 10000 }).catch(async () => {
      throw new Error(`double-click did not enter pen editing: selected=${JSON.stringify(await page.evaluate(() => window.__vooEditor.getSelectedIds()))} tool=${await page.evaluate(() => window.__vooEditor.getTool())}`);
    });
    await page.mouse.move(startScreen.x, startScreen.y);
    await page.mouse.down();
    await page.mouse.move(startScreen.x + 40, startScreen.y + 30, { steps: 8 });
    await page.mouse.up();
    const moved = await nodeById(path.id);
    assert.ok(Math.abs(moved.points[0].x - path.points[0].x) + Math.abs(moved.points[0].y - path.points[0].y) > 1, `dragging an anchor moves it: ${JSON.stringify({ before: path.points[0], after: moved.points[0] })}`);
    const mid = { x: moved.x + (moved.points[0].x + moved.points[1].x) / 2, y: moved.y + (moved.points[0].y + moved.points[1].y) / 2 };
    const midScreen = await screenOf(mid.x, mid.y);
    await page.mouse.click(midScreen.x, midScreen.y);
    const inserted = await nodeById(path.id);
    assert.equal(inserted.points.length, moved.points.length + 1, `clicking a segment inserts an anchor: ${JSON.stringify({ moved: moved.points.length, inserted: inserted.points.length })}`);
    await press("Escape");
    await press("Meta+z");
    await page.waitForFunction(({ id, count }) => window.__focusedEngine().getNode(id)?.points?.length === count, { id: path.id, count: moved.points.length }, { timeout: 10000 });
    await press("Meta+z");
    await page.waitForFunction(({ id, point }) => {
      const current = window.__focusedEngine().getNode(id)?.points?.[0];
      return current && Math.abs(current.x - point.x) < 0.5 && Math.abs(current.y - point.y) < 0.5;
    }, { id: path.id, point: path.points[0] }, { timeout: 10000 });
    return { path: nodeSummary(path), moved: moved.points[0], insertedPoints: inserted.points.length, restored: (await nodeById(path.id)).points[0] };
  });

  // ---------------------------------------------------------------- flow 21
  await flow("21. text on a path", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    const countBefore = (await state()).nodes.length;
    await press("p");
    await clickDoc(150, 700);
    await clickDoc(300, 620);
    await clickDoc(450, 720);
    await press("Enter");
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.length === count + 1, countBefore, { timeout: 10000 });
    const path = (await state()).nodes.at(-1);
    const onPath = { x: path.x + path.points[0].x, y: path.y + path.points[0].y };
    const point = await screenOf(onPath.x, onPath.y);
    await press("v");
    await page.mouse.click(point.x, point.y);
    await page.waitForFunction((id) => window.__vooEditor.getSelectedIds().includes(id), path.id, { timeout: 10000 });
    await page.mouse.click(point.x, point.y, { button: "right" });
    await page.locator('[data-testid="editor-menu-path-submenu"]').click({ timeout: 10000 }).catch(async () => {
      const items = await page.locator('[role="menuitem"]').allInnerTexts().catch(() => []);
      throw new Error(`Paths submenu missing; items=${JSON.stringify(items)}`);
    });
    await page.getByRole("menuitem", { name: /Type on Path/i }).click({ timeout: 10000 });
    await page.waitForFunction(() => window.__focusedEngine().getDocument().nodes.some((node) => node.kind === "text" && node.textPath), null, { timeout: 10000 }).catch(async () => {
      throw new Error(`Type on Path created no text layer: ${JSON.stringify((await state()).nodes.map((node) => ({ kind: node.kind, textPath: Boolean(node.textPath) })))}`);
    });
    const draft = await page.evaluate(() => window.__focusedEngine().getDocument().nodes.find((node) => node.kind === "text" && node.textPath));
    // The command selects the new layer; double-click it to edit the text.
    const draftPoint = await screenOf(draft.x + draft.width / 2, draft.y + draft.height / 2);
    await page.mouse.dblclick(draftPoint.x, draftPoint.y);
    const overlay = page.locator("textarea[data-canvas-text-overlay]");
    await overlay.waitFor({ state: "visible", timeout: 15000 }).catch(async () => {
      throw new Error(`double-click did not open the text editor: selected=${JSON.stringify(await page.evaluate(() => window.__vooEditor.getSelectedIds()))}`);
    });
    await page.keyboard.press("Meta+a");
    await page.keyboard.type("Dogfood on path");
    await press("Escape");
    await overlay.waitFor({ state: "detached" });
    const text = await page.evaluate(() => window.__focusedEngine().getDocument().nodes.find((node) => node.kind === "text" && node.textPath));
    assert.ok(text, "a text-on-path layer exists");
    assert.equal(text.text, "Dogfood on path");
    assert.ok(text.textPath.points?.length >= 2, `the text carries the path geometry: ${JSON.stringify(text.textPath)}`);
    await press("Meta+z");
    await page.waitForFunction((id) => window.__focusedEngine().getDocument().nodes.find((node) => node.id === id)?.text !== "Dogfood on path", text.id, { timeout: 10000 });
    await press("Meta+z");
    await page.waitForFunction((id) => !window.__focusedEngine().getDocument().nodes.some((node) => node.id === id), text.id, { timeout: 10000 });
    return { path: nodeSummary(path), text: { id: text.id, text: text.text, fontSize: text.fontSize, points: text.textPath.points.length } };
  });

  // ---------------------------------------------------------------- flow 22
  await flow("22. image crop combined with a mask", async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    const before = (await state()).nodes.map((node) => node.id);
    const pngDataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 160; canvas.height = 120;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#2f9e8f"; ctx.fillRect(0, 0, 160, 120);
      return canvas.toDataURL("image/png");
    });
    await page.getByTestId("editor-media-file-input").setInputFiles({ name: "dogfood-crop-mask.png", mimeType: "image/png", buffer: Buffer.from(pngDataUrl.split(",")[1], "base64") });
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.length > count, before.length, { timeout: 15000 });
    const image = (await state()).nodes.filter((node) => node.kind === "image" && !before.includes(node.id)).at(-1);
    assert.ok(image, "the picked image is the new layer");
    await page.evaluate(() => document.activeElement?.blur?.());

    // 1. Crop the image.
    await press("c");
    await page.waitForFunction(() => window.__vooEditor.isImageCrop?.() === true, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`crop did not arm: ${JSON.stringify(await page.evaluate(() => ({ tool: window.__vooEditor.getTool(), selected: window.__vooEditor.getSelectedIds(), isImage: window.__vooEditor.isImageCrop?.() })))}`);
    });
    const cropBefore = await page.evaluate(() => window.__vooEditor.getCropRect());
    const corner = await screenOf(cropBefore.x + cropBefore.width, cropBefore.y + cropBefore.height);
    const inward = await screenOf(cropBefore.x + cropBefore.width * 0.65, cropBefore.y + cropBefore.height * 0.65);
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    await page.mouse.move(inward.x, inward.y, { steps: 10 });
    await page.mouse.up();
    await press("Enter");
    await page.waitForFunction(({ id, width, height }) => {
      const node = window.__focusedEngine().getNode(id);
      return node && node.crop && node.width < width - 1 && node.height < height - 1;
    }, { id: image.id, width: image.width, height: image.height }, { timeout: 10000 });
    const cropped = await nodeById(image.id);

    // 2. Add a layer mask on top of the crop.
    await page.getByTestId("editor-layers-panel").getByRole("button", { name: "Mask", exact: true }).click({ timeout: 10000 });
    await page.waitForFunction((id) => Boolean(window.__focusedEngine().getNode(id)?.maskId), image.id, { timeout: 10000 }).catch(async () => {
      throw new Error(`mask was not added: ${JSON.stringify(await page.evaluate((id) => { const node = window.__focusedEngine().getNode(id); return { maskId: node?.maskId, mask: node?.mask, crop: node?.crop }; }, image.id))}`);
    });
    const combined = await nodeById(image.id);
    assert.ok(combined.crop && combined.maskId, "crop and mask coexist on the layer");

    // 3. Undo the mask, then the crop.
    await press("Meta+z");
    await page.waitForFunction(({ id, width, height }) => {
      const node = window.__focusedEngine().getNode(id);
      return node && !node.maskId && node.crop && Math.abs(node.width - width) < 0.5 && Math.abs(node.height - height) < 0.5;
    }, { id: image.id, width: cropped.width, height: cropped.height }, { timeout: 10000 });
    const maskUndone = await nodeById(image.id);
    await press("Meta+z");
    await page.waitForFunction(({ id, width, height }) => {
      const node = window.__focusedEngine().getNode(id);
      return node && !node.crop && Math.abs(node.width - width) < 0.5 && Math.abs(node.height - height) < 0.5;
    }, { id: image.id, width: image.width, height: image.height }, { timeout: 10000 });
    return { before: nodeSummary(image), cropBefore, cropped: nodeSummary(cropped), combined: nodeSummary(combined), maskUndone: nodeSummary(maskUndone), restored: nodeSummary(await nodeById(image.id)) };
  });

  // ---------------------------------------------------------------- flow 13
  await flow("13. component create and instance override", async () => {
    await press("Escape");
    // Earlier flows may have switched pages; the rectangle lives on one page
    // and the shortcut hook only runs for the focused, visible page.
    const ownerPage = await page.evaluate((rectId) => window.__liveStore.getState().nodes.find((node) => node.data?.editorDoc?.nodes?.some((entry) => entry.id === rectId))?.id, shapeIds.rect);
    assert.ok(ownerPage, "the rectangle still belongs to an open page");
    if (!(await page.locator("[data-page-id]").first().isVisible().catch(() => false))) {
      await page.locator("[data-page-switcher-trigger]").click();
    }
    await page.locator(`[data-page-id="${ownerPage}"] button`).first().click();
    await page.waitForFunction((id) => window.__liveStore.getState().editingNodeId === id, ownerPage, { timeout: 15000 });
    await page.waitForFunction((rectId) => window.__focusedEngine().getDocument().nodes.some((entry) => entry.id === rectId), shapeIds.rect, { timeout: 15000 });
    await press("v");
    const rect = await nodeById(shapeIds.rect);
    await clickNode(rect.id);
    const beforeSnapshot = await page.evaluate(() => ({
      pages: window.__liveStore.getState().nodes.length,
      selected: window.__focusedEngine().getSelectedIds(),
      components: Object.keys(window.__focusedEngine().getDocument().components ?? {}).length,
      focusedLabel: window.__liveStore.getState().nodes.find((node) => node.id === window.__liveStore.getState().editingNodeId)?.data?.label,
    }));
    // The shortcut listener only sees the focused page, so give the click a
    // beat to move focus before sending the chord.
    await page.waitForTimeout(300);
    await press("Meta+Alt+k");
    await page.waitForFunction(() => window.__focusedEngine().getDocument().nodes.some((node) => node.kind === "canvasInstance"), null, { timeout: 30000 }).catch(async () => {
      const after = await page.evaluate(() => ({
        pages: window.__liveStore.getState().nodes.length,
        selected: window.__focusedEngine().getSelectedIds(),
        components: Object.keys(window.__focusedEngine().getDocument().components ?? {}).length,
        kinds: window.__focusedEngine().getDocument().nodes.map((node) => node.kind),
        focusedLabel: window.__liveStore.getState().nodes.find((node) => node.id === window.__liveStore.getState().editingNodeId)?.data?.label,
        activeElement: { tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute?.("aria-label") },
      }));
      throw new Error(`creating a component left no instance: before=${JSON.stringify(beforeSnapshot)} after=${JSON.stringify(after)}`);
    });
    const instance = (await state()).nodes.find((node) => node.kind === "canvasInstance");
    const pagesAfter = await page.evaluate(() => window.__liveStore.getState().nodes.length);
    assert.equal(pagesAfter, beforeSnapshot.pages + 1, "the component master gets its own page");

    const rows = page.locator('[data-testid="editor-instance-override-row"]');
    await rows.first().waitFor({ state: "visible", timeout: 20000 });
    const rowCount = await rows.count();
    await rows.first().locator('[data-testid="editor-instance-override-visible"]').click();
    await page.waitForFunction((id) => Object.keys(window.__focusedEngine().getNode(id)?.instance?.overrides?.nodes ?? {}).length > 0, instance.id, { timeout: 10000 });
    const overridden = await nodeById(instance.id);
    await page.locator('[data-testid="editor-instance-reset-overrides"]').click();
    await page.waitForFunction((id) => Object.keys(window.__focusedEngine().getNode(id)?.instance?.overrides?.nodes ?? {}).length === 0, instance.id, { timeout: 10000 });
    // No Cmd+Z here: the component-creation store entry deliberately outranks
    // the following engine edits, so undo would remove the master page that
    // flow 13b needs.
    return { instance: nodeSummary(instance), masterPagesAdded: pagesAfter - beforeSnapshot.pages, overrideRows: rowCount, overrides: overridden.instance?.overrides };
  });

  // ---------------------------------------------------------------- flow 13b
  await flow("13b. component variant create and switch", async () => {
    const openSwitcher = async () => {
      if (await page.locator("[data-page-id]").first().isVisible().catch(() => false)) return;
      await page.locator("[data-page-switcher-trigger]").click();
      await page.locator("[data-page-id]").first().waitFor({ state: "visible" });
    };
    const focusPage = async (id) => {
      await openSwitcher();
      await page.locator(`[data-page-id="${id}"] button`).first().click();
      await page.waitForFunction((id) => window.__liveStore.getState().editingNodeId === id, id, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off", null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(300);
    };
    // Variants belong to frame-based components: build a frame with a child,
    // turn it into a component, then edit it on its master page.
    const variablesPanel = page.getByTestId("editor-variables-panel");
    if (await variablesPanel.isVisible().catch(() => false)) {
      await variablesPanel.getByRole("button", { name: "Close variables", exact: true }).click().catch(() => {});
      await variablesPanel.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }
    await page.evaluate(() => document.activeElement?.blur?.());
    await press("v");
    await press("f");
    const beforeFrame = (await state()).nodes.map((node) => node.id);
    await dragDoc(100, 400, 300, 550);
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.length === count + 1, beforeFrame.length, { timeout: 10000 }).catch(async () => {
      const point = await screenOf(120, 420);
      const hit = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return { tag: el?.tagName, testid: el?.getAttribute?.("data-testid"), cls: String(el?.className).slice(0, 100) }; }, [point.x, point.y]);
      throw new Error(`drawing the component frame added no node; hit=${JSON.stringify(hit)} variablesPanel=${await variablesPanel.isVisible().catch(() => false)} nodes=${JSON.stringify((await state()).nodes.map((node) => ({ kind: node.kind, isFrame: node.isFrame })))} tool=${await page.evaluate(() => window.__focusedEngine().getTool())}`);
    });
    const frame = (await state()).nodes.find((node) => !beforeFrame.includes(node.id));
    assert.ok(frame?.isFrame, `a frame was drawn: ${JSON.stringify(nodeSummary(frame))}`);
    await press("r");
    await dragDoc(frame.x + 60, frame.y + 80, frame.x + 150, frame.y + 150);
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.length === count + 2, beforeFrame.length, { timeout: 10000 }).catch(async () => {
      throw new Error(`drawing the child rect added no node; frame=${JSON.stringify(nodeSummary((await state()).nodes.find((node) => node.id === frame.id)))} nodes=${JSON.stringify((await state()).nodes.map((node) => ({ kind: node.kind, parent: node.parentId })))} tool=${await page.evaluate(() => window.__focusedEngine().getTool())}`);
    });
    await press("v");
    const frameRow = page.locator(`[id="layer-row-${frame.id}"]`);
    if (await frameRow.count()) await frameRow.click();
    else await clickDoc(frame.x + 20, frame.y - 10);
    await page.waitForFunction((id) => window.__focusedEngine().getSelectedIds().includes(id), frame.id, { timeout: 10000 }).catch(async () => {
      throw new Error(`the frame could not be selected; selected=${JSON.stringify(await page.evaluate(() => window.__focusedEngine().getSelectedIds()))} rows=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("[id^=layer-row-]")].map((el) => el.id.slice(0, 24))))}`);
    });
    const instancesBefore = (await state()).nodes.filter((node) => node.kind === "canvasInstance").map((node) => node.id);
    await press("Meta+Alt+k");
    await page.waitForFunction((count) => window.__focusedEngine().getDocument().nodes.filter((node) => node.kind === "canvasInstance").length === count + 1, instancesBefore.length, { timeout: 30000 }).catch(async () => {
      throw new Error(`creating the frame component left no instance; nodes=${JSON.stringify((await state()).nodes.map((node) => node.kind))}`);
    });
    const instance = (await state()).nodes.find((node) => node.kind === "canvasInstance" && !instancesBefore.includes(node.id));
    const masterCanvasId = instance.sourceCanvasId;
    const componentPage = await page.evaluate((masterId) => window.__liveStore.getState().nodes.find((node) => node.data?.editorDoc?.canvasId === masterId)?.id, masterCanvasId);
    assert.ok(componentPage, "the master component page is in the workspace");
    // "Edit shared master" opens the master beside the host instead of
    // replacing it, which is what makes the master count as in use.
    await clickNode(instance.id);
    await page.getByText("Edit shared master", { exact: true }).click({ timeout: 10000 });
    await page.waitForFunction((id) => window.__liveStore.getState().editingNodeId === id, componentPage, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off", null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(300);
    const masterNodes = (await state()).nodes;
    const masterFrame = masterNodes.find((node) => node.isFrame) ?? masterNodes.find((node) => !node.parentId);
    assert.ok(masterFrame, `the master keeps the frame: ${JSON.stringify(masterNodes.map((node) => ({ kind: node.kind, isFrame: node.isFrame, parentId: node.parentId, name: node.name })))}`);
    const masterRow = page.locator(`[id="layer-row-${masterFrame.id}"]`);
    if (await masterRow.count()) await masterRow.click();
    else await clickDoc(masterFrame.x + 20, masterFrame.y - 10);
    const section = page.getByTestId("editor-variants-section");
    await section.waitFor({ state: "visible", timeout: 15000 }).catch(async () => {
      const text = await page.getByTestId("editor-properties-panel").innerText().catch(() => "");
      throw new Error(`variants section is not reachable on the master frame; master=${JSON.stringify(masterNodes.map((node) => ({ kind: node.kind, isFrame: node.isFrame, name: node.name })))} selected=${JSON.stringify(await page.evaluate(() => window.__focusedEngine().getSelectedIds()))} row=${await masterRow.count().catch(() => "?")} panel=${text.replace(/\s+/g, " ").slice(0, 300)}`);
    });
    await section.getByRole("textbox", { name: "Property", exact: true }).fill("State");
    await section.getByRole("textbox", { name: "Value, value", exact: true }).fill("Default, Hover");
    await section.getByRole("button", { name: "Add variant property", exact: true }).click();
    await page.waitForFunction((masterId) => {
      const doc = window.__focusedEngine().getDocument();
      const master = doc.canvasId === masterId ? doc : doc.components?.[masterId];
      return Object.values(master?.components ?? {}).some((component) => component.variantName?.includes("State=Hover"));
    }, masterCanvasId, { timeout: 15000 }).catch(async () => {
      throw new Error(`no Hover variant was created: ${JSON.stringify(await page.evaluate((masterId) => {
        const doc = window.__focusedEngine().getDocument();
        const master = doc.canvasId === masterId ? doc : doc.components?.[masterId];
        return { group: master?.variantGroupId, variants: Object.values(master?.components ?? {}).map((component) => component.variantName) };
      }, masterCanvasId))}`);
    });
    const variants = await page.evaluate((masterId) => {
      const doc = window.__focusedEngine().getDocument();
      const master = doc.canvasId === masterId ? doc : doc.components?.[masterId];
      return Object.values(master?.components ?? {}).filter((component) => component.variantGroupId === master?.variantGroupId).map((component) => ({ canvasId: component.canvasId, variantName: component.variantName }));
    }, masterCanvasId);
    const hostPage = await page.evaluate((instanceId) => window.__liveStore.getState().nodes.find((node) => node.data?.editorDoc?.nodes?.some((entry) => entry.id === instanceId))?.id, instance.id);
    assert.ok(hostPage, "the instance host page exists");
    const returnToInstance = page.getByTestId("editor-return-to-instance");
    if (await returnToInstance.count()) await returnToInstance.click({ timeout: 10000 });
    else await focusPage(hostPage);
    await page.waitForFunction((id) => window.__liveStore.getState().editingNodeId === id, hostPage, { timeout: 15000 });
    await page.waitForTimeout(500);
    // Drop and re-take the selection so the instance panel re-resolves its
    // source document instead of keeping a stale render.
    await clickDoc(1100, 750);
    await clickNode(instance.id);
    await page.waitForTimeout(500);
    const sourceBefore = (await nodeById(instance.id)).sourceCanvasId;
    const variantResolution = await page.evaluate(async (sourceId) => {
      const { componentVariants } = await import("/src/canvas/editor/component_variants.js");
      const state = window.__liveStore.getState();
      const master = state.nodes.find((node) => node.data?.editorDoc?.canvasId === sourceId)?.data?.editorDoc;
      const host = window.__focusedEngine().getDocument();
      const engines = Object.values(window.__vooEditors ?? {});
      const componentLoop = engines.map((engine) => engine.getDocument?.()?.components?.[sourceId]).find(Boolean) ?? null;
      const livePage = window.__vooEditors?.[sourceId]?.getDocument?.() ?? null;
      return {
        storeVariants: Object.values(master?.components ?? {}).map((component) => component.variantName).filter(Boolean),
        masterGroup: master?.variantGroupId ?? null,
        masterName: master?.variantName ?? null,
        fromMaster: master ? componentVariants(master, master).map((document) => document.variantName) : [],
        fromHost: master ? componentVariants(host, master).map((document) => document.variantName) : [],
        openEngineIds: Object.keys(window.__vooEditors ?? {}),
        hostComponentKeys: Object.keys(host.components ?? {}),
        componentLoopVariants: componentLoop ? Object.values(componentLoop.components ?? {}).map((document) => document.variantName) : null,
        componentLoopName: componentLoop?.variantName ?? null,
        livePageOpen: Boolean(livePage),
        livePageVariants: livePage ? Object.values(livePage.components ?? {}).map((document) => document.variantName) : null,
        livePageName: livePage?.variantName ?? null,
      };
    }, sourceBefore);
    const storeVariants = variantResolution.storeVariants;
    const variantSelect = page.locator('[data-inspector-control="select"][aria-label="State"]');
    await variantSelect.click({ timeout: 10000 });
    const options = await page.locator('[role="listbox"][aria-label="State"] [role="option"]').allInnerTexts();
    await press("Escape");
    let switched = null;
    if (options.includes("Hover")) {
      await variantSelect.click({ timeout: 10000 });
      await page.getByRole("option", { name: "Hover", exact: true }).click();
      await page.waitForFunction(({ id, source }) => window.__focusedEngine().getNode(id)?.sourceCanvasId !== source, { id: instance.id, source: sourceBefore }, { timeout: 10000 });
      switched = await nodeById(instance.id);
      await page.locator('[data-inspector-control="select"][aria-label="State"]').click();
      await page.getByRole("option", { name: "Default", exact: true }).click();
      await page.waitForFunction(({ id, source }) => window.__focusedEngine().getNode(id)?.sourceCanvasId === source, { id: instance.id, source: sourceBefore }, { timeout: 10000 });
    }
    assert.ok(options.includes("Hover"), `the Hover variant is switchable from the instance: options=${JSON.stringify(options)} masterEngineVariants=${JSON.stringify(variants.map((variant) => variant.variantName))} resolution=${JSON.stringify(variantResolution)}`);
    assert.ok(switched && switched.sourceCanvasId !== sourceBefore, "the instance source changes when the variant is switched");
    return { variants, storeVariants, options, sourceBefore, switchedTo: switched.sourceCanvasId };
  });

  // ---------------------------------------------------------------- flow 12
  await flow("12. multi-page create/rename/reorder/delete with undo", async () => {
    const pagesOf = () => page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const state = useDesignStore.getState();
      return {
        list: state.nodes.map((node) => ({ id: node.id, label: node.data?.label })),
        active: state.editingNodeId,
        canUndo: state.canUndo(),
      };
    });
    const step = async (name, run) => {
      try { return await run(); } catch (error) { error.message = `${name}: ${error.message}`; throw error; }
    };
    const openSwitcher = async () => {
      if (await page.locator("[data-page-id]").first().isVisible().catch(() => false)) return;
      await page.locator("[data-page-switcher-trigger]").click();
      await page.locator("[data-page-id]").first().waitFor({ state: "visible" });
    };
    const before = await pagesOf();
    const newPage = await step("create page", async () => {
      await openSwitcher();
      await page.getByRole("button", { name: "+ New page" }).click();
      await page.waitForFunction((count) => window.__vooStore.nodes.length === count + 1, before.list.length, { timeout: 10000 });
      return (await pagesOf()).list.at(-1);
    });
    await step("rename page", async () => {
      await openSwitcher();
      const row = page.locator(`[data-page-id="${newPage.id}"]`);
      await row.getByRole("button").first().dblclick();
      const rename = page.locator('input[aria-label="Rename page"]');
      await rename.fill("Dogfood Renamed");
      await rename.press("Enter");
      await page.waitForFunction((id) => window.__liveStore.getState().nodes.find((node) => node.id === id)?.data?.label === "Dogfood Renamed", newPage.id, { timeout: 10000 }).catch(async () => {
        const now = await pagesOf();
        const renameStillOpen = await page.locator('input[aria-label="Rename page"]').count();
        throw new Error(`rename did not stick; pages=${JSON.stringify(now.list)} renameInput=${renameStillOpen}`);
      });
    });
    const firstId = before.list[0].id;
    await step("reorder page", async () => {
      await openSwitcher();
      const row = page.locator(`[data-page-id="${newPage.id}"]`);
      const firstBox = await page.locator(`[data-page-id="${firstId}"]`).boundingBox();
      const renamedBox = await row.boundingBox();
      await page.mouse.move(renamedBox.x + 24, renamedBox.y + renamedBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(firstBox.x + 24, firstBox.y + 3, { steps: 12 });
      await page.mouse.up();
      await page.waitForFunction(({ id, firstId }) => {
        const list = window.__liveStore.getState().nodes;
        return list[0]?.id === id && list[1]?.id === firstId;
      }, { id: newPage.id, firstId }, { timeout: 10000 });
    });
    await step("delete page", async () => {
      await openSwitcher();
      await page.locator(`[data-page-id="${newPage.id}"] button[aria-label*="Delete page"]`).click();
      // A dirty page asks in-app before it is deleted.
      const confirm = page.getByTestId("confirm-delete-canvas");
      if (await confirm.isVisible().catch(() => false)) {
        await page.getByTestId("confirm-delete-canvas-confirm").click();
      }
      await page.waitForFunction((id) => !window.__liveStore.getState().nodes.some((node) => node.id === id), newPage.id, { timeout: 10000 });
    });
    await step("undo delete", async () => {
      await press("Meta+z");
      await page.waitForFunction((id) => window.__liveStore.getState().nodes.some((node) => node.id === id), newPage.id, { timeout: 5000 }).catch(async () => {
        const now = await pagesOf();
        throw new Error(`deleting a page is not undoable with Cmd+Z: before=${JSON.stringify(before.list.map((page) => page.label))} after=${JSON.stringify(now.list.map((page) => page.label))}`);
      });
    });
    return { created: newPage, renamed: "Dogfood Renamed", reorderedToFront: true, deleteUndone: true };
  });

  // ---------------------------------------------------------------- flow 6
  await flow("6. import FIG and PSD fixtures, check layers and names", async () => {
    page.on("dialog", (dialog) => dialog.accept().catch(() => {}));
    const layerNames = () => page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => node.name).filter(Boolean));
    const waitForImport = async (fileName) => {
      await page.waitForFunction((name) => window.__vooStore?.fileName === name && window.__vooEditor?.getDocument()?.nodes?.length > 0, fileName, { timeout: 120000 });
      await page.getByTestId("loading-modal").waitFor({ state: "detached", timeout: 120000 }).catch(() => {});
      await page.waitForTimeout(500);
    };

    const psdInput = page.getByTestId("editor-media-file-input");
    await psdInput.setInputFiles("tests/fixtures/roundtrip/poster-1.psd");
    await waitForImport("poster-1.psd");
    const psdNames = await layerNames();
    const psdNodes = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
    for (const expected of ["Artwork", "Accent", "Caption", "Masked"]) {
      assert.ok(psdNames.includes(expected), `PSD layer ${expected} survives import; got ${JSON.stringify(psdNames)}`);
    }
    const psdCaptionNodes = await page.evaluate(() => window.__vooEditor.getDocument().nodes.filter((node) => node.name === "Caption").map((node) => ({ kind: node.kind, name: node.name, text: node.text, x: node.x, y: node.y, width: node.width, height: node.height })));
    // The PSD importer currently rasterises text layers; record it as an
    // observation instead of treating the documented importer shape as a bug.
    const psdCaption = psdCaptionNodes[0]?.text ?? null;
    await page.screenshot({ path: join(evidenceDir, "06-psd-import.png") });

    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 15000 }),
      page.getByRole("button", { name: /Import project file/ }).click(),
    ]);
    await chooser.setFiles("tests/fixtures/roundtrip/layout-1.fig");
    await page.waitForTimeout(8000);
    await page.screenshot({ path: join(evidenceDir, "06-fig-after-import.png") });
    await page.waitForFunction(() => window.__vooEditor?.getDocument()?.nodes?.some((node) => node.name === "Card"), null, { timeout: 120000 }).catch(async () => {
      throw new Error(`FIG import did not produce the fixture layers: ${JSON.stringify(await page.evaluate(() => ({ fileName: window.__vooStore?.fileName, nodes: window.__vooEditor?.getDocument?.().nodes?.length, body: document.body.innerText.replace(/\s+/g, " ").slice(0, 300) })))}`);
    });
    const figNames = await layerNames();
    const figNodeDetail = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => ({ kind: node.kind, name: node.name, parentId: node.parentId ?? null, x: Math.round(node.x), y: Math.round(node.y), width: Math.round(node.width), height: Math.round(node.height), text: node.text })));
    const figNodes = figNodeDetail.length;
    for (const expected of ["Card", "Content", "Accent", "Badge", "Heading", "Triangle"]) {
      assert.ok(figNames.includes(expected), `FIG layer ${expected} survives import; got ${JSON.stringify(figNames)}`);
    }
    const figHeading = await page.evaluate(() => window.__vooEditor.getDocument().nodes.find((node) => node.name === "Heading")?.text);
    assert.equal(figHeading, "Design 1", "FIG editable text is preserved");
    await page.screenshot({ path: join(evidenceDir, "06-fig-import.png") });
    return { psd: { nodes: psdNodes, names: psdNames, caption: psdCaption }, fig: { nodes: figNodes, names: figNames, heading: figHeading, detail: figNodeDetail } };
  });

  console.log("\nSYNOPSIS", JSON.stringify(results.map(({ name, status, evidence }) => ({ name, status, evidence })), null, 2));
  console.log("evidence dir", evidenceDir);
  if (errors.length) console.log("page errors", errors);
});

const failed = results.filter((row) => row.status === "FAIL");
console.log(`\n${results.length - failed.length}/${results.length} flows passed`);
if (failed.length) {
  console.log(failed.map((row) => `FAIL ${row.name}: ${row.evidence}`).join("\n"));
  process.exitCode = 1;
}
