import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, errors }) => {
  // 1. Desktop viewport (1440px): sidebar is always visible and has no floating toggle icon
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().setWelcomeOpen(true);
  });
  await page.waitForTimeout(400);

  const toggleBtn = page.getByTestId("welcome-sidebar-toggle");
  const sidebar = page.getByTestId("welcome-sidebar");
  assert.equal(await sidebar.isVisible(), true, "1440px desktop: sidebar is visible by default");
  assert.equal(await toggleBtn.count(), 0, "1440px desktop: no floating nav icon in top-left");

  const searchInput = page.locator("[data-search-field]");
  const searchBox1440 = await searchInput.boundingBox();
  const searchCenterTarget = await page.evaluate(({ x, y }) => {
    return document.elementFromPoint(x, y)?.getAttribute("data-search-field");
  }, { x: searchBox1440.x + searchBox1440.width / 2, y: searchBox1440.y + searchBox1440.height / 2 });
  assert.equal(searchCenterTarget, "true", "Center of search box hits search input itself");

  // 2. Mobile viewport (390px): one drawer, no editor file-tab strip on welcome.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);

  assert.equal(await sidebar.isVisible(), false, "390px: sidebar is collapsed by default");
  assert.equal(
    await page.getByTestId("mobile-project-switcher").count(),
    0,
    "390px welcome: the editor project/file tab strip is not rendered",
  );
  assert.equal(
    await page.locator(".canvas-tab-bar-desktop").isVisible(),
    false,
    "390px welcome: desktop file tabs are not visible",
  );

  await toggleBtn.waitFor();
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "false", "Collapsed toggle reports aria-expanded=false");
  assert.equal(await toggleBtn.getAttribute("aria-controls"), "welcome-sidebar", "Toggle controls the navigation drawer");
  const btnBox = await toggleBtn.boundingBox();
  assert.ok(btnBox.width >= 44 && btnBox.height >= 44, "Toggle button touch target is >= 44px on mobile/narrow screen");

  // Verify file cards width in content area is >= 120px and not squeezed
  const card = page.locator(".welcome-home-projects .grid > div").first();
  if (await card.count()) {
    const cardBox = await card.boundingBox();
    assert.ok(cardBox.width >= 120, `Card width must be >= 120px without vertical distortion (got ${cardBox.width}px)`);
  }

  // Open the drawer.
  await toggleBtn.click();
  await page.waitForTimeout(250);
  assert.equal(await sidebar.isVisible(), true, "Sidebar drawer opens as an overlay on click");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "true", "Open toggle reports aria-expanded=true");
  const drawer = page.locator(".welcome-sidebar-drawer");
  assert.equal(await drawer.getAttribute("role"), "dialog", "Drawer exposes dialog semantics");
  assert.equal(await drawer.getAttribute("aria-modal"), "true", "Drawer is modal while open");
  const backdrop = page.getByTestId("welcome-sidebar-backdrop");
  assert.equal(await backdrop.isVisible(), true, "Backdrop is visible when overlay drawer is open");

  // The toggle must not sit on top of drawer content.
  const openBtnBox = await toggleBtn.boundingBox();
  const searchBox390 = await searchInput.boundingBox();
  const overlaps = (a, b) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  assert.equal(overlaps(openBtnBox, searchBox390), false, "Toggle does not overlap drawer content");

  // Opening moves focus into the drawer.
  const focusInDrawer = () =>
    page.evaluate(() =>
      Boolean(document.activeElement?.closest?.('.welcome-sidebar-drawer')),
    );
  assert.equal(await focusInDrawer(), true, "Focus moves into the drawer on open");

  // Tab cycles inside the drawer instead of escaping to the page behind it.
  for (let index = 0; index < 18; index += 1) {
    await page.keyboard.press("Tab");
    assert.equal(await focusInDrawer(), true, `Tab ${index + 1} stays trapped in the drawer`);
  }
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focusInDrawer(), true, "Shift+Tab stays trapped in the drawer");

  // Navigation targets are at least 44px tall.
  const navButton = page.getByTestId("welcome-sidebar").getByRole("button", { name: /Drafts|草稿/i });
  const navBox = await navButton.boundingBox();
  assert.ok(navBox.height >= 44, `Drawer navigation target is >= 44px (got ${navBox.height}px)`);

  // Press Escape to dismiss overlay.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  assert.equal(await sidebar.isVisible(), false, "Sidebar closes on Escape");
  assert.equal(await backdrop.isVisible(), false, "Backdrop disappears on Escape");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "false", "Closed toggle reports aria-expanded=false");

  // Focus restored to toggle button.
  const focusedTestId = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  assert.equal(focusedTestId, "welcome-sidebar-toggle", "Focus is restored to toggle button after closing");

  // Click toggle again and click backdrop to close.
  await toggleBtn.click();
  await page.waitForTimeout(200);
  await page.mouse.click(380, 400);
  await page.waitForTimeout(200);
  assert.equal(await sidebar.isVisible(), false, "Sidebar closes when backdrop is clicked");

  // Click toggle again and select a navigation item to auto-close.
  await toggleBtn.click();
  await page.waitForTimeout(200);
  await page.getByTestId("welcome-sidebar").getByRole("button", { name: /Drafts|草稿/i }).click();
  await page.waitForTimeout(200);
  assert.equal(await sidebar.isVisible(), false, "Sidebar automatically closes after selecting a nav item on narrow screen");

  assert.deepEqual(errors, []);
  console.log("Welcome sidebar: 1440px desktop, 390px drawer, file-tab separation, focus trap and Escape passed.");
});
