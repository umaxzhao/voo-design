import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { editorArtifactPath } from "./editor-test-artifacts.mjs";

/** Everything the sidebar renders, in DOM order, with hidden entries excluded. */
function collectSidebarEntries(page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector('[data-testid="welcome-sidebar"]');
    if (!sidebar) return null;
    const text = (element) => (element?.innerText || "").replace(/\s+/g, " ").trim();
    const visible = (element) => Boolean(element && element.getClientRects().length);
    const entries = [];
    const push = (kind, value, element) => {
      if (visible(element)) entries.push([kind, value]);
    };
    const search = sidebar.querySelector(".welcome-sidebar-search input");
    push("search", search?.getAttribute("placeholder") || "", search);
    for (const button of sidebar.querySelectorAll(".welcome-sidebar-primary-nav > button")) {
      push("nav", text(button), button);
    }
    for (const separator of sidebar.querySelectorAll('[role="separator"]')) {
      push("separator", "", separator);
    }
    const foldersTitle = sidebar.querySelector(".welcome-sidebar-folders > div:first-child span");
    push("group", text(foldersTitle), foldersTitle);
    for (const folder of sidebar.querySelectorAll('[data-testid="sidebar-folder"]')) {
      push("folder", text(folder.querySelector("button")), folder);
    }
    const libraryTitle = sidebar.querySelector(".welcome-sidebar-library > div:first-child");
    push("group", text(libraryTitle), libraryTitle);
    for (const button of sidebar.querySelectorAll(".welcome-sidebar-library > button")) {
      push("nav", text(button), button);
    }
    return entries;
  });
}

function frameRect(page, selector) {
  return page.evaluate((frameSelector) => {
    const frame = document.querySelector(frameSelector);
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    const style = getComputedStyle(frame);
    return {
      x: rect.x,
      y: rect.y,
      right: rect.right,
      bottom: rect.bottom,
      borderLeft: parseFloat(style.borderLeftWidth) || 0,
      borderTop: parseFloat(style.borderTopWidth) || 0,
      borderRight: parseFloat(style.borderRightWidth) || 0,
      borderBottom: parseFloat(style.borderBottomWidth) || 0,
    };
  }, selector);
}

function rect(page, selector) {
  return page.evaluate((target) => {
    const element = document.querySelector(target);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
  }, selector);
}

function assertInsideFrame(box, frame, label) {
  assert.ok(box, `${label} must exist`);
  assert.ok(frame, `${label}: mint frame must exist`);
  const epsilon = 0.5;
  assert.ok(
    box.x >= frame.x + frame.borderLeft - epsilon,
    `${label} must start inside the mint frame's left border (got ${box.x}, frame content ${frame.x + frame.borderLeft})`,
  );
  assert.ok(
    box.y >= frame.y + frame.borderTop - epsilon,
    `${label} must start inside the mint frame's top border (got ${box.y}, frame content ${frame.y + frame.borderTop})`,
  );
  assert.ok(
    box.right <= frame.right - frame.borderRight + epsilon,
    `${label} must end inside the mint frame's right border (got ${box.right}, frame content ${frame.right - frame.borderRight})`,
  );
  assert.ok(
    box.bottom <= frame.bottom - frame.borderBottom + epsilon,
    `${label} must end inside the mint frame's bottom border (got ${box.bottom}, frame content ${frame.bottom - frame.borderBottom})`,
  );
}

await withEditorBrowser(async ({ page, errors }) => {
  // Desktop reference: the sidebar is part of the page and every entry is visible.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setWelcomeOpen(true);
    const { workspaceStorage } = await import("/src/services/workspace_storage.js");
    await workspaceStorage.createFolder("Parity Folder");
    window.dispatchEvent(new Event("voo:workspace-changed"));
  });
  await page.getByTestId("welcome-sidebar").waitFor();
  await page.locator('[data-testid="sidebar-folder"]').first().waitFor();
  await page.waitForTimeout(200);

  const desktopEntries = await collectSidebarEntries(page);
  assert.ok(desktopEntries.length > 0, "desktop sidebar must render entries");
  assert.equal(await page.getByTestId("welcome-sidebar-toggle").count(), 0, "1440px: no floating toggle");
  assert.equal(await page.getByTestId("welcome-sidebar").isVisible(), true, "1440px: sidebar visible by default");
  const desktopFrame = await frameRect(page, '[data-testid="editor-shell"]');
  assertInsideFrame(await rect(page, '[data-testid="welcome-sidebar"]'), desktopFrame, "1440px sidebar");

  // 390px: the same sidebar content floats inside the mint frame.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const toggle = page.getByTestId("welcome-sidebar-toggle");
  await toggle.waitFor();
  assert.equal(await page.getByTestId("welcome-sidebar").isVisible(), false, "390px: drawer starts collapsed");

  const frame390 = await frameRect(page, '[data-testid="editor-workspace-layout"]');
  assert.ok(frame390 && frame390.borderLeft === 2, "390px: the workspace layout paints the 2px mint frame");
  const toggleBox = await rect(page, '[data-testid="welcome-sidebar-toggle"]');
  assert.ok(toggleBox.width >= 44 && toggleBox.height >= 44, "390px: toggle keeps a 44px touch target");
  assertInsideFrame(toggleBox, frame390, "390px toggle");
  assert.equal(await toggle.getAttribute("aria-controls"), "welcome-sidebar", "toggle controls the sidebar");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false", "toggle reports the collapsed state");

  await toggle.click();
  await page.getByTestId("welcome-sidebar").waitFor();
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("welcome-sidebar").isVisible(), true, "390px: drawer opens");
  assert.equal(await page.getByTestId("welcome-sidebar-toggle").count(), 0, "390px: toggle hides while open");

  const drawerBox = await rect(page, '[data-testid="welcome-sidebar"]');
  const backdropBox = await rect(page, '[data-testid="welcome-sidebar-backdrop"]');
  assertInsideFrame(drawerBox, frame390, "390px drawer");
  assertInsideFrame(backdropBox, frame390, "390px backdrop");

  const mobileEntries = await collectSidebarEntries(page);
  assert.deepEqual(mobileEntries, desktopEntries, "390px drawer entries must match the PC sidebar (count and text)");

  // Focus moves into the drawer and Tab/Shift+Tab stay trapped there.
  await page.waitForFunction(() => document.activeElement?.closest('[data-testid="welcome-sidebar"]'));
  const focusWrap = await page.evaluate(() => {
    const drawer = document.querySelector('[data-testid="welcome-sidebar"]');
    const focusable = Array.from(drawer.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0);
    focusable[focusable.length - 1].focus();
    return { count: focusable.length, lastIsActive: document.activeElement === focusable[focusable.length - 1] };
  });
  assert.ok(focusWrap.count > 1 && focusWrap.lastIsActive, "390px: drawer has a focusable cycle");
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement === document.querySelector(".welcome-sidebar-search input")),
    true,
    "Tab from the last drawer control wraps to the first",
  );
  await page.keyboard.press("Shift+Tab");
  assert.equal(
    await page.evaluate(() => {
      const drawer = document.querySelector('[data-testid="welcome-sidebar"]');
      const focusable = Array.from(drawer.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0);
      return document.activeElement === focusable[focusable.length - 1];
    }),
    true,
    "Shift+Tab from the first drawer control wraps to the last",
  );

  await page.screenshot({ path: editorArtifactPath("welcome-sidebar-drawer-390.png") });

  // Escape closes and returns focus to the toggle.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("welcome-sidebar").isVisible(), false, "Escape closes the drawer");
  await toggle.waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
    "welcome-sidebar-toggle",
    "Escape returns focus to the toggle",
  );
  assert.equal(await toggle.getAttribute("aria-expanded"), "false", "toggle is collapsed again");

  // Selecting an entry also closes and returns focus.
  await toggle.click();
  await page.getByTestId("welcome-sidebar").waitFor();
  await page.getByRole("button", { name: /Drafts|草稿/i }).click();
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("welcome-sidebar").isVisible(), false, "Selecting an entry closes the drawer");
  await toggle.waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
    "welcome-sidebar-toggle",
    "Selecting an entry returns focus to the toggle",
  );

  assert.deepEqual(errors, []);
  console.log("Welcome drawer: PC content parity, mint-frame containment at 390px, focus trap and 1440px baseline passed.");
}, { openDocument: false, mcpLink: false });
