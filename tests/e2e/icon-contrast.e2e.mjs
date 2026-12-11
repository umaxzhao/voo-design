import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

/** Resolved foreground/background colour and WCAG contrast ratio for one element. */
async function contrastOf(locator) {
  return locator.evaluate((element) => {
    const parse = (value) => {
      const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(value);
      if (!match) throw new Error(`Unsupported colour: ${value}`);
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

    const foreground = parse(getComputedStyle(element).color);
    let node = element;
    let background = { r: 0, g: 0, b: 0, a: 0 };
    while (node && background.a < 0.999) {
      const layer = parse(getComputedStyle(node).backgroundColor);
      if (layer.a > 0) {
        background = {
          r: layer.r * layer.a + background.r * (1 - layer.a),
          g: layer.g * layer.a + background.g * (1 - layer.a),
          b: layer.b * layer.a + background.b * (1 - layer.a),
          a: layer.a + background.a * (1 - layer.a),
        };
      }
      node = node.parentElement;
    }
    const lighter = Math.max(luminance(foreground), luminance(background));
    const darker = Math.min(luminance(foreground), luminance(background));
    return {
      color: getComputedStyle(element).color,
      background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
      ratio: (lighter + 0.05) / (darker + 0.05),
    };
  });
}

function assertReadable(sample, name) {
  assert.equal(sample.color, "rgb(163, 163, 163)", `${name} uses neutral-400`);
  assert.ok(sample.ratio >= 3, `${name} contrast ${sample.ratio.toFixed(2)}:1 (${sample.background})`);
}

await withEditorBrowser(
  async ({ page }) => {
    await page.evaluate(async () => {
      const { mountIconContrastHarness } = await import("/tests/e2e/icon-contrast-harness.jsx");
      window.__iconContrastHarness = mountIconContrastHarness();
    });
    const hint = page
      .getByTestId("hint-host")
      .getByRole("button", { name: "Explains the control" });
    await hint.waitFor();
    const drag = page.getByTestId("storyboard-drag-0");
    await drag.waitFor();
    assertReadable(await contrastOf(hint), "question-mark hint");
    assertReadable(await contrastOf(drag), "storyboard drag handle");
    await page.evaluate(() => window.__iconContrastHarness.close());
  },
  {
    openDocument: false,
    mcpLink: false,
    viewport: { width: 390, height: 844 },
    preparePage: (page) =>
      page.addInitScript(() => {
        localStorage.setItem("ciw.locale", "en");
      }),
  },
);
console.log(
  "Icon contrast: the ? hint and storyboard drag handle resolve to neutral-400 with >= 3:1 contrast at 390px.",
);
