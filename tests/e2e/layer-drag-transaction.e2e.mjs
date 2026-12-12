import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  // Only the initial document and camera are fixtures. All selection, previews,
  // cancellation and history traversal use browser input.
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { createGroupNode } = await import("/src/canvas/editor/scene_model_groups.js");
    const e = window.__vooEditor;
    const box = { x: 150, y: 150, width: 80.4, height: 60.7 };
    const rect = { ...createRectNode({ ...box, fill: "#ff0000" }), ...box, rotation: 22 };
    const group = { ...createGroupNode({ ...box, width: 340 }), rotation: 12 };
    e.setDoc({ ...e.getDocument(), nodes: [
      { ...group, id: "outer", name: "Outer" },
      { ...group, id: "inner", name: "Inner", parentId: "outer", width: 210, rotation: -20 },
      { ...rect, id: "a", name: "A", parentId: "inner" },
      { ...rect, id: "b", name: "B", parentId: "inner", x: 280 },
      { ...rect, id: "c", name: "C", parentId: "outer", x: 410 },
      { ...rect, id: "d", name: "D", y: 320 },
      { ...rect, id: "locked", name: "Locked", locked: true },
      { ...rect, id: "hidden", name: "Hidden", visible: false },
    ] });
    document.addEventListener("gotpointercapture", event => {
      window.releaseDrag = () => event.target.releasePointerCapture(event.pointerId);
    }, true);
  });
  const point = (x, y) => page.evaluate(([x, y]) => window.__vooEditor.toScreenPoint(x, y), [x, y]);
  const state = () => page.evaluate(() => {
    const e = window.__vooEditor;
    return {
      nodes: e.getDocument().nodes.map(({ id, x, y, width, height, rotation, parentId }) =>
        ({ id, x, y, width, height, rotation, parentId })),
      ids: [...e.getSelectedIds()].sort(), group: e.getSelectedGroup()?.id ?? null,
      isolation: e.getIsolationGroupId(), undo: e.canUndo(), redo: e.canRedo(),
    };
  });
  const rows = async (...ids) => {
    await page.waitForFunction(expected => {
      const selected = [...document.querySelectorAll('[id^="layer-row-"][aria-selected="true"]')]
        .map(row => row.id.slice(10)).sort();
      return JSON.stringify(selected) === JSON.stringify(expected);
    }, ids.sort(), { timeout: 5000 }).catch(async error => {
      console.error(ids, await state(), await page.locator('[id^="layer-row-"][aria-selected=true]').evaluateAll(rows => rows.map(row => row.id)));
      throw error;
    });
  };
  const { mouse, keyboard } = page;
  const a = await point(190, 180);
  await page.locator("#layer-row-outer").waitFor();
  await mouse.click(a.x, a.y);
  await rows("outer");
  await mouse.dblclick(a.x, a.y);
  // layer_selection.js highlights both the isolation context and the edited unit.
  await rows("outer", "inner");
  assert.equal((await state()).group, "inner");
  assert.equal((await state()).isolation, "outer");
  await mouse.dblclick(a.x, a.y);
  await rows("inner", "a");
  assert.deepEqual((await state()).ids, ["a"]);
  assert.equal((await state()).isolation, "inner");
  await mouse.click(a.x + 320, a.y + 240);
  for (const key of ["Meta", "Control"]) {
    await page.locator("#layer-row-outer").click();
    await keyboard.down(key);
    await mouse.move(a.x, a.y);
    await mouse.down();
    assert.deepEqual((await state()).ids, ["a"]);
    await keyboard.up(key);
    await mouse.up();
    assert.deepEqual((await state()).ids, ["a"]);
    await rows("a");
    await page.locator("#layer-row-d").click();
    await keyboard.down(key);
    await keyboard.down("Shift");
    await mouse.move(a.x, a.y);
    await mouse.down();
    await keyboard.up("Shift");
    await keyboard.up(key);
    await mouse.up();
    assert.deepEqual((await state()).ids, ["a", "d"]);
    await rows("a", "d");
  }
  const multi = await state();
  await mouse.move(a.x, a.y);
  await mouse.down();
  await keyboard.down("Meta");
  await mouse.move(a.x + 46, a.y + 30);
  await keyboard.down("Alt");
  const copies = await state();
  assert.equal(copies.ids.length, 2);
  assert.deepEqual(copies.nodes.filter(n => !copies.ids.includes(n.id)), multi.nodes);
  assert.deepEqual(copies.nodes.filter(n => copies.ids.includes(n.id)).map(n => [n.x, n.y, n.parentId]),
    [[196, 180, "inner"], [196, 350, undefined]]);
  await rows(...copies.ids);
  await keyboard.press("Escape");
  await mouse.up();
  await keyboard.up("Alt");
  await keyboard.up("Meta");
  await rows("a", "d");
  assert.deepEqual(await state(), multi);
  await page.locator("#layer-row-d").click();
  await rows("d");
  const initial = await state();
  const source = initial.nodes.find(n => n.id === "d");
  const timings = [];
  for (const [zoom, key] of [[0.5, "Control"], [2, "Meta"]]) {
    await page.evaluate(zoom => window.__vooEditor.setViewport({ zoom, panX: 260 - 190 * zoom, panY: 150 - 350 * zoom }), zoom);
    const p = await point(190, 350);
    const begin = async () => {
      await mouse.move(p.x, p.y);
      await mouse.down();
      await keyboard.down(key); // bypass snapping for exact pointer geometry
      await mouse.move(p.x + 56, p.y + 44);
    };
    const end = async () => {
      await mouse.up();
      await keyboard.up("Alt");
      await keyboard.up(key);
    };
    const moved = { ...source, x: source.x + 56 / zoom, y: source.y + 44 / zoom };
    await keyboard.down("Alt");
    await mouse.move(p.x, p.y);
    await mouse.down();
    await mouse.move(p.x + 3, p.y);
    await mouse.up();
    await keyboard.up("Alt");
    assert.deepEqual(await state(), initial, `3px jitter at ${zoom}x`);
    // The original is also a snap target for the copy. Toggle the bypass
    // without moving the pointer and verify one CSS pixel at either zoom.
    await keyboard.down("Alt");
    await mouse.move(p.x, p.y);
    await mouse.down();
    await mouse.move(p.x + 1, p.y + 44);
    await keyboard.down(key);
    const unsnapped = await state();
    assert.equal(unsnapped.nodes.find(n => n.id === unsnapped.ids[0]).x, source.x + 1 / zoom);
    await keyboard.up(key);
    const snapped = await state();
    assert.equal(snapped.nodes.find(n => n.id === unsnapped.ids[0]).x, source.x);
    await keyboard.press("Escape");
    await mouse.up();
    await keyboard.up("Alt");
    assert.deepEqual(await state(), initial);
    await begin();
    assert.equal(await page.evaluate(() => window.__vooEditor.getViewport().zoom), zoom);
    await page.waitForFunction(x => window.__vooEditor.getDocument().nodes.find(n => n.id === "d").x === x, moved.x, { timeout: 5000 });
    await page.evaluate(() => {
      window.altToRowMs = null;
      window.addEventListener("keydown", event => {
        if (event.key !== "Alt") return;
        const start = event.timeStamp;
        const observer = new MutationObserver(() => {
          const [id] = window.__vooEditor.getSelectedIds();
          if (!id || id === "d" || document.getElementById(`layer-row-${id}`)?.ariaSelected !== "true") return;
          window.altToRowMs = performance.now() - start;
          observer.disconnect();
        });
        observer.observe(document.querySelector('[data-testid="editor-layers-panel"]'), {
          childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"],
        });
      }, { capture: true, once: true });
    });
    await keyboard.down("Alt");
    const preview = await state();
    const [copy] = preview.ids;
    assert.equal(preview.nodes.length, initial.nodes.length + 1);
    assert.deepEqual(preview.nodes.find(n => n.id === copy), { ...moved, id: copy });
    assert.deepEqual(preview.nodes.filter(n => n.id !== copy), initial.nodes);
    await rows(copy);
    const altToRowMs = await page.evaluate(() => window.altToRowMs);
    assert.equal(typeof altToRowMs, "number");
    timings.push({ zoom, altToRowMs: Math.round(altToRowMs) });
    await keyboard.up("Alt");
    await rows("d");
    assert.deepEqual((await state()).nodes, initial.nodes.map(n => n.id === "d" ? moved : n));
    await keyboard.down("Alt");
    await end();
    const committed = await state();
    const [id] = committed.ids;
    await rows(id);
    assert.deepEqual(committed.nodes.find(n => n.id === id), { ...moved, id });
    assert.deepEqual(committed.nodes.filter(n => n.id !== id), initial.nodes);
    await keyboard.press(`${key}+z`);
    await rows("d");
    const undone = await state();
    assert.deepEqual(undone, { ...initial, redo: true });
    for (const cancel of ["Escape", "capture"]) {
      await keyboard.down("Alt");
      await begin();
      await page.waitForFunction(count => window.__vooEditor.getDocument().nodes.length === count, committed.nodes.length, { timeout: 5000 });
      if (cancel === "Escape") await keyboard.press("Escape");
      else await page.evaluate(() => window.releaseDrag());
      await mouse.move(p.x + 80, p.y + 60);
      await end();
      await rows("d");
      assert.deepEqual(await state(), undone, `${cancel} restores the redo branch`);
    }
    await keyboard.press(`${key}+Shift+z`);
    await rows(id);
    assert.deepEqual(await state(), committed);
    await keyboard.press(`${key}+z`);
    await rows("d");
    initial.redo = true;
  }
  console.log(JSON.stringify({ browser: page.context().browser().version(), timings }));
});
