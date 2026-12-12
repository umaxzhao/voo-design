import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const round = (value) => Math.round(value * 10) / 10;

/** Current composer action geometry from the real welcome page. */
function measurePromptActions(page) {
  return page.evaluate(() => {
    const row = document.querySelector(".welcome-prompt-controls-row");
    const actions = document.querySelector(".welcome-prompt-control-actions");
    if (!row || !actions) throw new Error("welcome prompt controls are not mounted");
    const settings = actions.querySelector("button.ml-auto");
    const submit = actions.querySelector('button[type="submit"]');
    const model = actions.querySelector(".welcome-composer-model-select");
    const plus = row.querySelector(":scope > button");
    const rect = (element) => {
      const box = element.getBoundingClientRect();
      return {
        x: box.x, y: box.y, width: box.width, height: box.height,
        right: box.right, bottom: box.bottom,
      };
    };
    return {
      viewport: window.innerWidth,
      row: rect(row),
      actions: rect(actions),
      plus: rect(plus),
      model: rect(model),
      settings: rect(settings),
      submit: rect(submit),
      rowWrap: getComputedStyle(row).flexWrap,
      actionsWrap: getComputedStyle(actions).flexWrap,
      actionsGap: Number.parseFloat(getComputedStyle(actions).columnGap) || 0,
    };
  });
}

function assertActionLayout(layout, label) {
  const { row, actions, settings, submit } = layout;
  assert.equal(layout.rowWrap, "nowrap", `${label}: controls row must stay on one line`);
  assert.equal(layout.actionsWrap, "nowrap", `${label}: action group must stay on one line`);
  // Same line: the vertical spans overlap instead of stacking.
  assert.ok(
    settings.y < submit.bottom && submit.y < settings.bottom,
    `${label}: settings and send are not on the same line: ${JSON.stringify({ settings, submit })}`,
  );
  // Settings sits immediately left of send, with only the group gap between them.
  assert.ok(
    settings.right <= submit.x + 0.5,
    `${label}: settings overlaps send: ${JSON.stringify({ settings, submit })}`,
  );
  const gap = submit.x - settings.right;
  assert.ok(
    gap >= 0 && gap <= layout.actionsGap + 1,
    `${label}: settings is not adjacent to send (gap ${round(gap)}px, group gap ${layout.actionsGap}px)`,
  );
  // The pair is flush with the right edge of the action group and the row.
  assert.ok(
    Math.abs(submit.right - actions.right) <= 1,
    `${label}: send is not flush with the action group (${round(submit.right)} vs ${round(actions.right)})`,
  );
  assert.ok(
    Math.abs(actions.right - row.right) <= 1,
    `${label}: action group is not flush with the row (${round(actions.right)} vs ${round(row.right)})`,
  );
  assert.ok(row.right <= layout.viewport + 0.5, `${label}: controls overflow the viewport`);
  // A split auto margin would center settings; it must stay in the right half.
  assert.ok(
    settings.x >= actions.x + actions.width / 2,
    `${label}: settings drifted toward the middle: ${JSON.stringify({ settings, actions })}`,
  );
}

await withEditorBrowser(async ({ page }) => {
  await page.locator(".welcome-prompt-controls-row").waitFor();
  const mobile = await measurePromptActions(page);
  assert.equal(mobile.viewport, 390);
  assertActionLayout(mobile, "390px");
  console.log("390px", JSON.stringify({
    row: mobile.row, actions: mobile.actions, settings: mobile.settings, submit: mobile.submit,
    rowWrap: mobile.rowWrap, actionsWrap: mobile.actionsWrap, gap: mobile.actionsGap,
  }));

  await page.setViewportSize({ width: 1440, height: 900 });
  const desktop = await measurePromptActions(page);
  assert.equal(desktop.viewport, 1440);
  assertActionLayout(desktop, "1440px");
  console.log("1440px", JSON.stringify({
    row: desktop.row, actions: desktop.actions, settings: desktop.settings, submit: desktop.submit,
    rowWrap: desktop.rowWrap, actionsWrap: desktop.actionsWrap, gap: desktop.actionsGap,
  }));
  console.log("Welcome prompt actions: settings stays beside send and the row stays right-aligned at 390px and 1440px.");
}, { openDocument: false, mcpLink: false, viewport: { width: 390, height: 844 } });
