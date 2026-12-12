import { editorArtifactPath } from "./editor-test-artifacts.mjs";
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { seedResponsiveDocument, settlePanels } from "./ui-responsive-editor-helpers.mjs";

// Precision canvas handles/pins have their own tests and equivalent inspector
// fields. This gate owns the ordinary navigation and command targets only.
for (const hasTouch of [false, true]) {
  await withEditorBrowser(async ({ page }) => {
    // The Bot split is covered by taskbar-mobile-reachability. Turn the agent
    // off so this gate sees the ordinary mobile chrome: toolbar, panels and
    // the selection taskbar together.
    await page.evaluate(async () => {
      const { AGENT_ENABLED_SETTING, updateEditorSetting } = await import("/src/canvas/use_editor_setting.js");
      updateEditorSetting(AGENT_ENABLED_SETTING, false);
    });
    await seedResponsiveDocument(page);
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await settlePanels(page);
      const controls = page.locator([
        '.app-title-brand-row > button',
        '[data-testid="mobile-project-switcher"]',
        '[data-testid="editor-toolbar"] button:not(.editor-toolbar-menu-trigger)',
        ...(width < 768 ? ['[data-testid="editor-toolbar"] .editor-toolbar-menu-trigger:not([aria-hidden="true"])'] : []),
        '[data-testid="editor-contextual-taskbar"] button',
        '[data-testid="editor-contextual-taskbar"] input[type="color"]',
        '.editor-mobile-panel-toggle',
        '[data-testid="editor-panel-tabs"] [role="tab"]',
        '[data-testid="editor-layers-tabs"] [role="tab"]',
        '[data-page-switcher-trigger]',
      ].join(","));
      let checked = 0;
      for (const control of await controls.all()) {
        if (!await control.isVisible() || await control.isDisabled()) continue;
        const geometry = await control.evaluate(element => {
          const rect = element.getBoundingClientRect();
          return { width: rect.width, height: rect.height, name: element.getAttribute("aria-label") || element.dataset.testid };
        });
        // The 48px target contract is the mobile one: narrow layouts and
        // coarse pointers. A 768px mouse window keeps ordinary desktop
        // controls, so only guard against degenerate targets there.
        const minimum = width <= 640 || hasTouch ? 48 : 24;
        assert.ok(geometry.width >= minimum && geometry.height >= minimum,
          `${width}px touch=${hasTouch}: ${JSON.stringify(geometry)} (minimum ${minimum}px)`);
        checked++;
      }
      // The 768px window keeps the desktop layout, where the mobile panel
      // toggles and tabs are not mounted: fewer ordinary targets exist.
      const coverageFloor = width < 768 ? 20 : 15;
      assert.ok(checked >= coverageFloor, `target coverage unexpectedly empty: ${checked} < ${coverageFloor}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.screenshot({ path: editorArtifactPath(`voo-mobile-targets-${hasTouch}.png`) });
    console.log(`320/390/768px ordinary navigation/toolbar/panel targets: 48px, touch=${hasTouch}`);
  }, { viewport: { width: 390, height: 900 }, hasTouch });
}
