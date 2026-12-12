// Double-clicking a group must enter it: children become individually
// selectable, and Escape or a blank click leaves again.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  page.setDefaultTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem("ciw.locale", JSON.stringify("en"));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  // The title-bar button shows "New" but announces itself as "New File".
  await page.getByRole("button", { name: "New File", exact: true }).click();
  await page.waitForFunction(() => !!window.__vooEditor, null, { timeout: 90000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off",
    null,
    { timeout: 90000 },
  );
  await page.waitForTimeout(500);

  const state = () =>
    page.evaluate(() => ({
      nodes: window.__vooEditor.getDocument().nodes.map((node) => ({
        id: node.id, kind: node.kind, parentId: node.parentId ?? null,
        x: node.x, y: node.y, width: node.width, height: node.height,
      })),
      selected: window.__vooEditor.getSelectedIds(),
      isolation: window.__vooEditor.getIsolationGroupId?.() ?? null,
    }));
  const screenOf = (x, y) =>
    page.evaluate(([x, y]) => window.__vooEditor.toScreenPoint(x, y), [x, y]);
  const clickDoc = async (x, y) => {
    const point = await screenOf(x, y);
    await page.mouse.click(point.x, point.y);
  };
  const doubleClickDoc = async (x, y) => {
    const point = await screenOf(x, y);
    await page.mouse.dblclick(point.x, point.y);
    await page.waitForTimeout(150);
  };
  const centreOf = (node) => [node.x + node.width / 2, node.y + node.height / 2];

  await tool("create_shape", { kind: "rect", x: 100, y: 100, width: 80, height: 60, fill: "#ff0000" });
  await tool("create_shape", { kind: "rect", x: 220, y: 100, width: 80, height: 60, fill: "#00ff00" });
  const shapeIds = (await state()).nodes.map((node) => node.id);
  await page.evaluate((ids) => window.__vooEditor.selectExactly(ids), shapeIds);
  await page.keyboard.press("Meta+g");
  await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));

  let current = await state();
  const group = current.nodes.find((node) => node.kind === "group");
  const children = current.nodes.filter((node) => node.parentId === group.id);
  assert.equal(children.length, 2);
  const [first, second] = children;

  await doubleClickDoc(...centreOf(first));
  current = await state();
  assert.equal(current.isolation, group.id, "double-click enters the group");
  assert.deepEqual(current.selected, [first.id], "the clicked child is selected");
  assert.equal(
    current.nodes.find((node) => node.id === first.id).kind,
    "rect",
    "entering the group does not convert the child",
  );

  await clickDoc(...centreOf(second));
  current = await state();
  assert.deepEqual(current.selected, [second.id], "a sibling is selectable inside the group");
  assert.equal(current.isolation, group.id, "selecting a sibling stays inside the group");

  await page.keyboard.press("Escape");
  current = await state();
  assert.equal(current.isolation, null, "Escape leaves the group");

  // Re-enter, then leave by clicking an empty part of the page.
  await clickDoc(...centreOf(group));
  await doubleClickDoc(...centreOf(first));
  assert.equal((await state()).isolation, group.id, "double-click enters again");
  await clickDoc(600, 400);
  assert.equal((await state()).isolation, null, "a blank click leaves the group");

  console.log("PASS: group double-click enters, children select individually, Escape and blank click exit");
});
