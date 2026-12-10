// confirmAction host is a complete modal: dialog semantics, focus trap,
// Escape cancel and focus return.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const TITLE = "Delete this page?";

await withEditorBrowser(async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Settings" }).first();
  await trigger.focus();
  const snapshot = () => page.evaluate(() =>
    [...document.body.children]
      .filter((node) => !["SCRIPT", "STYLE"].includes(node.tagName))
      .map((node) => ({ tag: node.tagName, overlay: Boolean(node.querySelector?.('[role="dialog"]')), inert: node.inert, ariaHidden: node.getAttribute("aria-hidden") })));
  const before = await snapshot();
  await page.evaluate(async (title) => {
    const { confirmAction } = await import("/src/canvas/components/confirm_action_service.js");
    window.__confirmResult = null;
    confirmAction({ title, body: "This page and its content will be removed.", confirmLabel: "Delete", cancelLabel: "Cancel" })
      .then((value) => { window.__confirmResult = value; });
  }, TITLE);
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(200);

  const semantics = await page.evaluate((title) => {
    const dialog = document.querySelector('[role="dialog"]');
    const labelledby = dialog?.getAttribute("aria-labelledby");
    const labelNode = labelledby ? document.getElementById(labelledby) : null;
    return {
      role: dialog?.getAttribute("role"),
      modal: dialog?.getAttribute("aria-modal"),
      labelledby,
      labelText: labelNode?.textContent?.trim(),
      title,
    };
  }, TITLE);
  console.log("SEMANTICS", JSON.stringify(semantics));
  if (semantics.role !== "dialog") throw new Error("Confirm host is not a dialog");
  if (semantics.modal !== "true") throw new Error("Confirm host is not aria-modal");
  if (!semantics.labelledby || semantics.labelText !== TITLE) throw new Error(`Dialog is not labelled by its title: ${JSON.stringify(semantics)}`);

  const during = (await snapshot()).filter((entry) => !entry.overlay);
  console.log("ISOLATION", JSON.stringify(during));
  if (!during.length) throw new Error("No background nodes to check");
  if (!during.every((entry) => entry.inert && entry.ariaHidden === "true")) throw new Error("Background is not inert and aria-hidden while the confirm host is open");
  const escaped = await page.evaluate(() => {
    const target = [...document.querySelectorAll("button")].find((button) => !button.closest('[role="dialog"]'));
    target?.focus();
    return document.activeElement === target;
  });
  if (escaped) throw new Error("Background content is still focusable while the confirm host is open");

  const stops = new Set();
  for (let step = 0; step < 20; step += 1) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return { inside: Boolean(dialog && dialog.contains(document.activeElement)), active: document.activeElement?.textContent?.trim().slice(0, 20) || document.activeElement?.tagName };
    });
    if (!inside.inside) throw new Error(`Tab escaped the confirm host at step ${step}: ${inside.active}`);
    stops.add(inside.active);
  }
  console.log("TAB_STOPS", JSON.stringify([...stops]));
  if (stops.size < 2) throw new Error(`Focus trap cycles too few controls: ${JSON.stringify([...stops])}`);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    result: window.__confirmResult,
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 20) || document.activeElement?.tagName,
  }));
  console.log("AFTER", JSON.stringify(after));
  if (after.open) throw new Error("Escape did not close the confirm host");
  if (after.result !== false) throw new Error(`Escape did not cancel: ${after.result}`);
  if (after.active !== "Settings") throw new Error(`Focus did not return to the trigger: ${after.active}`);
  const restored = await snapshot();
  console.log("RESTORED", JSON.stringify(restored));
  if (JSON.stringify(restored.map(({ tag, inert, ariaHidden }) => ({ tag, inert, ariaHidden }))) !== JSON.stringify(before.map(({ tag, inert, ariaHidden }) => ({ tag, inert, ariaHidden })))) {
    throw new Error("Background isolation was not restored after closing");
  }
  console.log("confirm action modal e2e passed");
}, { mcpLink: false, openDocument: false });
