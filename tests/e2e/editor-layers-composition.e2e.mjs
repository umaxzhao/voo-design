import assert from "node:assert/strict";
import { checkLayerOrderContracts } from "./layer-order-contract-checks.mjs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  const checks = [];
  const panel = page.getByTestId("editor-layers-panel");
  await panel.waitFor();
  assert.equal(await panel.getByRole("button", { name: "Check design", exact: true }).count(), 0,
    "the default Layers panel has no manual design check");
  await panel.getByRole("tab", { name: "Assets", exact: true }).click();
  await panel.getByRole("tab", { name: "Layers", exact: true }).click();
  assert.equal(await panel.getByRole("button", { name: "Check design", exact: true }).count(), 0);
  checks.push("the Layers panel omits the manual design check on open and after returning from Assets");
  const row = id => panel.locator(`#layer-row-${id}`);
  const selected = () => page.evaluate(() => window.__vooEditor.getSelectedIds());
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), width: 600, height: 400, isCanvasRoot: true, backgroundColor: "#ffffff", nodes: [
      { id: "base", kind: "rect", visible: true, name: "White backdrop", x: 0, y: 0, width: 600, height: 400, fill: "#ffffff", strokeWidth: 0 },
      { id: "folder", kind: "group", visible: true, name: "Folder", x: 40, y: 40, width: 200, height: 160 },
      { id: "red", kind: "rect", parentId: "folder", visible: true, name: "Red child", x: 50, y: 50, width: 70, height: 60, fill: "#ff0000", strokeWidth: 0 },
      { id: "green", kind: "rect", parentId: "folder", visible: true, name: "Green child", x: 150, y: 50, width: 70, height: 60, fill: "#00ff00", strokeWidth: 0 },
      { id: "top", kind: "rect", visible: true, name: "Top rectangle", x: 300, y: 80, width: 70, height: 60, fill: "#0000ff", strokeWidth: 0 },
      { id: "bottom", kind: "rect", visible: true, name: "Bottom rectangle", x: 300, y: 180, width: 70, height: 60, fill: "#ffff00", strokeWidth: 0 },
    ] }); e.selectExactly([]); e.setTool("select");
  });
  await row("red").getByText("Red child", { exact: true }).waitFor();
  await row("red").getByText("Red child", { exact: true }).click();
  assert.deepEqual(await selected(), ["red"]);
  const sideSwitch = panel.locator(".editor-panel-side-swap");
  await sideSwitch.click();
  const properties = page.getByTestId("editor-properties-panel");
  assert.ok((await panel.boundingBox()).x > (await properties.boundingBox()).x);
  assert.equal(await panel.getByRole("button", { name: /check design|检查设计/i }).count(), 0);
  const edges = await panel.locator("[data-layers-list]").evaluate(list => [
    getComputedStyle(list.previousElementSibling).borderBottomWidth,
    getComputedStyle(list.nextElementSibling).borderTopWidth,
  ]);
  assert.deepEqual(edges, ["1px", "1px"], "layer rows are separated from controls and footer");
  const sections = properties.locator("[data-inspector-section] + [data-inspector-section]");
  assert.ok(await sections.count() > 0);
  assert.ok(await sections.evaluateAll(items => items.every(item => getComputedStyle(item).borderTopWidth === "1px")),
    "adjacent inspector groups have a single divider");
  assert.equal(await sections.first().evaluate(item => getComputedStyle(item).borderTopColor), "rgba(255, 255, 255, 0.06)");
  await sideSwitch.click();
  checks.push("both dock positions omit Check design and delimit layer controls, rows, footer and inspector groups");
  await row("green").getByText("Green child", { exact: true }).click({ modifiers: ["Meta"] });
  assert.deepEqual(new Set(await selected()), new Set(["red", "green"]));
  await row("folder").getByText("Folder", { exact: true }).click();
  assert.deepEqual(new Set(await selected()), new Set(["red", "green"]));
  checks.push("real tree clicks select one child, Cmd-toggle siblings and select a complete folder");

  await row("folder").getByRole("button", { name: "Collapse group", exact: true }).click();
  await row("red").waitFor({ state: "hidden" });
  await panel.getByRole("button", { name: "Toggle layer search", exact: true }).click();
  const search = panel.getByRole("textbox", { name: "Filter layers", exact: true });
  await search.fill("Red child");
  await row("red").waitFor();
  assert.equal(await row("folder").count(), 1);
  assert.equal(await row("green").count(), 0);
  await search.press("Escape");
  await row("red").waitFor({ state: "hidden" });
  await search.press("Escape");
  await search.waitFor({ state: "hidden" });
  await row("folder").getByRole("button", { name: "Expand group", exact: true }).click();
  await row("red").waitFor();
  checks.push("search exposes matching descendants without losing the folder's stored collapsed state");

  await row("red").getByText("Red child", { exact: true }).dblclick();
  let rename = row("red").getByRole("textbox", { name: "Rename layer", exact: true });
  await rename.fill("Discarded rename"); await rename.press("Escape");
  assert.equal(await page.evaluate(() => window.__vooEditor.getNode("red").name), "Red child");
  await row("red").getByText("Red child", { exact: true }).dblclick();
  rename = row("red").getByRole("textbox", { name: "Rename layer", exact: true });
  await rename.fill("Renamed red"); await rename.press("Enter");
  await row("red").getByText("Renamed red", { exact: true }).waitFor();
  await tool("undo");
  await row("red").getByText("Red child", { exact: true }).waitFor();
  checks.push("inline rename Escape cancels and Enter commits one undoable layer edit");

  await row("red").getByRole("button", { name: "Hide layer", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 80, y: 80 })), "#ffffff");
  await tool("undo");
  assert.equal(await page.evaluate(() => window.__vooEditor.sampleColorAt({ x: 80, y: 80 })), "#ff0000");
  await row("red").hover();
  await row("red").getByRole("button", { name: "Lock layer", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__vooEditor.getNode("red").locked), true);
  await tool("undo");
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor.getNode("red").locked)), false);
  checks.push("visibility changes real pixels and locking changes the actual node; each undoes once");

  const originalOrder = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id));
  const source = await row("bottom").boundingBox(), destination = await row("top").boundingBox();
  // Grab the row body (its label), not the trailing visibility/lock controls.
  const dragStart = { x: source.x + 80, y: source.y + source.height / 2 };
  await page.mouse.move(dragStart.x, dragStart.y); await page.mouse.down();
  await page.mouse.move(dragStart.x, destination.y + destination.height - 1, { steps: 8 });
  await settle(); await page.mouse.up(); await settle();
  const order = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id));
  assert.notDeepEqual(order, originalOrder);
  assert.equal(await page.evaluate(() => window.__vooEditor.getNode("bottom").clipTo ?? null), null);
  await tool("undo");
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id)), originalOrder);
  checks.push("a real row pointer drag reorders root layers without accidental clipping and undoes once");

  await row("top").getByText("Top rectangle", { exact: true }).click();
  // Design (editor-shortcut-target.js, beta.6): single-key canvas shortcuts,
  // brackets included, are paused while focus is inside the layers/properties
  // panels so they cannot steal keys from the panel. Prove that first...
  await page.keyboard.press("]");
  await settle();
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id)), originalOrder,
    "bracket shortcuts stay paused while the layers panel owns focus");
  // ...then hand focus back to the canvas (selection is unchanged) and use them.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("]");
  await settle();
  const afterForward = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id));
  assert.deepEqual(afterForward, ["base", "folder", "red", "green", "bottom", "top"]);
  await page.keyboard.press("[");
  await settle();
  const afterBackward = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id));
  assert.deepEqual(afterBackward, originalOrder);

  await page.evaluate(() => {
    window.__vooEditor.bringToFront(["folder"]);
  });
  const afterFolderFront = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id));
  assert.deepEqual(afterFolderFront.slice(-3), ["folder", "red", "green"]);
  await tool("undo");
  assert.deepEqual(await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(node => node.id)), originalOrder);
  checks.push("bracket shortcuts and bringToFront reorder layers and intact group blocks with single-step undo");

  await page.evaluate(async () => {
    const { mountLayerCompositionAudit } = await import("/tests/e2e/editor-layers-composition-harness.jsx");
    window.__layerComposition = mountLayerCompositionAudit();
  });
  const host = page.locator("#layers-composition-audit");
  await host.getByText("Second blue", { exact: true }).waitFor();
  await host.getByText("Second blue", { exact: true }).click();
  await page.waitForFunction(() => window.__layerComposition.active === "second");
  assert.deepEqual(await page.evaluate(() => window.__layerComposition.second.getSelectedIds()), ["second-blue"]);
  await host.locator("#layer-row-second-blue").getByRole("button", { name: "Hide layer", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__layerComposition.second.sampleColorAt({ x: 50, y: 50 })), "#ffffff");
  assert.equal(await page.evaluate(() => window.__layerComposition.first.getNode("red").visible), true);
  await page.evaluate(async () => { await window.__layerComposition.second.undo(); window.__layerComposition.render(); });
  assert.equal(await page.evaluate(() => window.__layerComposition.second.sampleColorAt({ x: 50, y: 50 })), "#0000ff");
  await host.getByText("First canvas", { exact: true }).click();
  await page.waitForFunction(() => window.__layerComposition.active === "first");
  assert.deepEqual(await page.evaluate(() => window.__layerComposition.focusEvents), ["second", "first"]);
  await page.evaluate(() => window.__layerComposition.close());
  checks.push("inactive-canvas rows focus their own real engine and subsequent layer edits stay on that canvas");
  await checkLayerOrderContracts(page, checks);
  console.log(JSON.stringify({ passed: checks }, null, 2));
});
