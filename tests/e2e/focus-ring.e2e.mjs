import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

/**
 * Reads the resolved focus indicator of every enabled, visible icon-only
 * button in the given scopes: outline (or box-shadow) colour, the background
 * it is painted on, and the WCAG contrast ratio. Transitions are disabled so
 * the computed style is the settled one.
 */
async function auditIconButtons(page, label, scopes) {
  // Keyboard modality makes programmatic focus match :focus-visible.
  await page.keyboard.press("Tab");
  const rows = await page.evaluate(async (selectors) => {
    const parse = (value) => {
      const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(value);
      if (!match) return null;
      return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
        a: match[4] === undefined ? 1 : Number(match[4]),
      };
    };
    const luminance = ({ r, g, b }) => {
      const channel = (value) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const composite = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: top.a + bottom.a * (1 - top.a),
    });

    const buttons = [
      ...new Set(selectors.flatMap((selector) => [...document.querySelectorAll(selector)])),
    ].filter(
      (button) =>
        button.tagName === "BUTTON" &&
        !button.disabled &&
        button.getClientRects().length &&
        // Decorative, pointer-only shortcuts (layer thumbnails) are both hidden
        // from assistive tech and out of the tab order, so they never take a
        // keyboard focus ring. Anything reachable by keyboard still must.
        !(button.tabIndex < 0 && button.closest('[aria-hidden="true"]')) &&
        button.textContent.trim() === "" &&
        (button.querySelector("svg,img") || button.getAttribute("aria-label")),
    );

    const output = [];
    for (const button of buttons) {
      button.focus();
      const style = getComputedStyle(button);
      // An offset outline sits outside the element, on its parent's surface.
      let node = parseFloat(style.outlineOffset) >= 1 ? button.parentElement : button;
      let background = { r: 0, g: 0, b: 0, a: 0 };
      while (node && background.a < 0.999) {
        const layer = parse(getComputedStyle(node).backgroundColor);
        if (layer && layer.a > 0) background = composite(layer, background);
        node = node.parentElement;
      }

      const hasOutline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 1;
      const shadowColors = style.boxShadow === "none"
        ? []
        : [...style.boxShadow.matchAll(/rgba?\([^)]+\)/g)].map((match) => parse(match[0]));
      const ring = hasOutline
        ? parse(style.outlineColor)
        : shadowColors.length
          ? shadowColors[shadowColors.length - 1]
          : null;
      const paintedRing = ring
        ? {
            r: ring.r * ring.a + background.r * (1 - ring.a),
            g: ring.g * ring.a + background.g * (1 - ring.a),
            b: ring.b * ring.a + background.b * (1 - ring.a),
          }
        : null;
      const lighter = paintedRing
        ? Math.max(luminance(paintedRing), luminance(background))
        : 0;
      const darker = paintedRing
        ? Math.min(luminance(paintedRing), luminance(background))
        : 1;
      output.push({
        id: button.dataset.testid || button.getAttribute("aria-label")?.slice(0, 30),
        tabIndex: button.tabIndex,
        focusVisible: button.matches(":focus-visible"),
        ring: paintedRing ? `rgb(${Math.round(paintedRing.r)}, ${Math.round(paintedRing.g)}, ${Math.round(paintedRing.b)})` : null,
        background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
        ratio: Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2)),
      });
    }
    return output;
  }, scopes);

  const failures = rows.filter(
    (row) => !row.focusVisible || !row.ring || row.ratio < 3,
  );
  assert.deepEqual(failures, [], `${label}: every icon button needs a >= 3:1 focus ring`);
  return rows;
}

await withEditorBrowser(async ({ page, tool }) => {
  await tool("build_layout", {
    nodes: [
      { type: "rect", name: "Audit card", x: 60, y: 60, width: 220, height: 140, fill: "#4F7CFF" },
      { type: "text", name: "Audit title", text: "Quarterly report", x: 60, y: 230, width: 260, height: 40, fontSize: 24 },
    ],
  });
  await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.length > 0);
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.selectExactly(editor.getDocument().nodes.map((node) => node.id));
  });
  await page.waitForTimeout(300);
  // Settled styles only: no transition can make a ring look briefly wrong.
  await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}" });

  const editorRows = await auditIconButtons(page, "toolbar and panels", ["button"]);
  assert.ok(editorRows.length >= 30, `audited ${editorRows.length} editor icon buttons`);
  // The light zoom bar needed a dark ring; all four controls carry it now.
  for (const id of ["Undo", "Zoom out", "Zoom in", "editor-more-menu-trigger"]) {
    const row = editorRows.find((entry) => entry.id === id);
    assert.ok(row, `${id} is audited`);
    assert.equal(row.ring, "rgb(23, 23, 23)", `${id} uses the dark ring`);
  }

  await page.getByTestId("editor-select-menu-trigger").click();
  await page.getByTestId("editor-select-menu-list").waitFor();
  await auditIconButtons(page, "tool menus", [
    '[data-testid="editor-select-menu-list"] button',
    '[data-testid="editor-select-menu-list"] [role="menuitem"]',
  ]);
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:open-agent-panel")));
  await page.getByTestId("agent-panel").waitFor();
  const agentRows = await auditIconButtons(page, "agent panel", ['[data-testid="agent-panel"] button']);
  assert.ok(agentRows.length >= 3, `audited ${agentRows.length} agent icon buttons`);

  // Narrow layout: a different control set is visible at 390px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const narrowRows = await auditIconButtons(page, "390px controls", ["button"]);
  assert.ok(narrowRows.length >= 10, `audited ${narrowRows.length} icon buttons at 390px`);

  // Welcome page and the settings drawer.
  await page.locator('[data-testid="editor-top-bar"] .app-title-brand-row button').first().click();
  await page.locator(".welcome-dashboard").waitFor();
  await page.waitForTimeout(300);
  const welcomeRows = await auditIconButtons(page, "welcome page", [".welcome-dashboard button"]);
  assert.ok(welcomeRows.length >= 5, `audited ${welcomeRows.length} welcome icon buttons`);

  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await page.getByTestId("settings-drawer").waitFor();
  await page.waitForTimeout(300);
  const settingsRows = await auditIconButtons(page, "settings drawer", [
    '[data-testid="settings-drawer"] button',
  ]);
  assert.ok(settingsRows.length >= 3, `audited ${settingsRows.length} settings icon buttons`);
}, {
  viewport: { width: 1440, height: 1000 },
  preparePage: (page) =>
    page.addInitScript(() => {
      localStorage.setItem("ciw.locale", "en");
    }),
});
console.log(
  "Focus rings at 1440px and 390px: editor, menus, agent panel, welcome page and settings drawer all resolve icon buttons to a >= 3:1 ring; the 4 light-bar controls use the dark ring.",
);
