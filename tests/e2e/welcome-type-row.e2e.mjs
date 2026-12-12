import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), "voo-type-row-"));
let server, browser;
try {
  server = await createServer({
    root,
    cacheDir,
    logLevel: "error",
    server: { port: 0, host: "127.0.0.1" },
    optimizeDeps: { entries: [] },
    plugins: [
      {
        name: "type-row-fixture",
        configureServer(vite) {
          vite.middlewares.use("/__type-row", async (_request, response, next) => {
            try {
              const html = await vite.transformIndexHtml(
                "/__type-row",
                '<html><body style="margin:0"><div id="root"></div></body></html>',
              );
              response.setHeader("Content-Type", "text/html");
              response.end(html);
            } catch (error) {
              next(error);
            }
          });
        },
      },
    ],
  });
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls.local[0]}__type-row`);
  await page.evaluate(async () => {
    const { mountTypeRowRegression } = await import("/tests/e2e/welcome-type-row-harness.jsx");
    mountTypeRowRegression();
  });
  const container = page.locator(".welcome-prompt-type-options");
  await container.waitFor();
  await page.waitForFunction(() => {
    const row = document.querySelector(".welcome-prompt-type-options");
    return row && getComputedStyle(row).display === "flex" && row.querySelectorAll('[role="radio"]').length === 8;
  });

  const measure = () =>
    container.evaluate((row) => {
      const options = [...row.querySelectorAll('[role="radio"]')];
      const rowRect = row.getBoundingClientRect();
      return {
        flexWrap: getComputedStyle(row).flexWrap,
        overflowX: getComputedStyle(row).overflowX,
        scrollbarWidth: getComputedStyle(row).scrollbarWidth,
        clientWidth: row.clientWidth,
        scrollWidth: row.scrollWidth,
        clientHeight: row.clientHeight,
        scrollHeight: row.scrollHeight,
        offsetTops: options.map((option) => option.offsetTop),
        fullyVisible: options.map((option) => {
          const rect = option.getBoundingClientRect();
          return rect.left >= rowRect.left - 1 && rect.right <= rowRect.right + 1;
        }),
      };
    });

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await measure();
    assert.equal(layout.flexWrap, "nowrap", `${width}px: the type row must never wrap`);
    assert.equal(layout.overflowX, "auto", `${width}px: overflow must scroll horizontally`);
    assert.equal(layout.scrollbarWidth, "none", `${width}px: the scrollbar stays hidden`);
    assert.equal(new Set(layout.offsetTops).size, 1, `${width}px: every option shares one row, got ${layout.offsetTops}`);
    assert.ok(layout.scrollHeight <= layout.clientHeight, `${width}px: the row must not scroll vertically`);
    if (width === 390) {
      assert.ok(layout.scrollWidth > layout.clientWidth, "390px: the 8 options must overflow into horizontal scroll");
      assert.ok(layout.fullyVisible.some((visible) => !visible), "390px: the row starts partially off-screen");
    } else {
      assert.ok(layout.scrollWidth <= layout.clientWidth + 1, "1440px: all options fit without scrolling");
      assert.ok(layout.fullyVisible.every(Boolean), "1440px: all options are visible");
    }
  }

  // Keyboard: one Tab stop, then the whole row is reachable with arrows and
  // each focused option is scrolled fully into view at phone width.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.keyboard.press("Tab");
  const waitForActive = (index) =>
    page.waitForFunction(
      (expected) => {
        const options = [...document.querySelectorAll('.welcome-prompt-type-options [role="radio"]')];
        return (
          options.indexOf(document.activeElement) === expected &&
          options[expected]?.getAttribute("aria-checked") === "true"
        );
      },
      index,
    );
  await waitForActive(0);
  const visited = new Set([0]);
  let maxScrollLeft = 0;
  for (let step = 1; step <= 8; step += 1) {
    await page.keyboard.press("ArrowRight");
    const expected = step % 8;
    await waitForActive(expected);
    visited.add(expected);
    const focused = await page.evaluate(() => {
      const row = document.querySelector(".welcome-prompt-type-options");
      const rowRect = row.getBoundingClientRect();
      const rect = document.activeElement.getBoundingClientRect();
      return {
        scrollLeft: row.scrollLeft,
        checked: document.activeElement.getAttribute("aria-checked"),
        visible: rect.left >= rowRect.left - 1 && rect.right <= rowRect.right + 1,
        row: { left: rowRect.left, right: rowRect.right, width: rowRect.width },
        option: { left: rect.left, right: rect.right, width: rect.width },
      };
    });
    assert.equal(focused.checked, "true", `arrow key selects option ${expected}`);
    assert.ok(focused.visible, `option ${expected} is scrolled fully into view: ${JSON.stringify(focused)}`);
    maxScrollLeft = Math.max(maxScrollLeft, focused.scrollLeft);
  }
  assert.equal(visited.size, 8, "every option is reachable from the keyboard");
  assert.ok(maxScrollLeft > 0, "reaching later options actually scrolls the narrow row");

  // Enter activates the focused option through the native button click.
  await page.keyboard.press("End");
  await waitForActive(7);
  const activations = Number(await page.locator("#type-row-regression").getAttribute("data-activations"));
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (expected) => Number(document.querySelector("#type-row-regression").dataset.activations) === expected,
    activations + 1,
  );
  assert.equal(await page.locator("#type-row-regression").getAttribute("data-selected"), "other");

  assert.deepEqual(errors, []);
  console.log("welcome type row: nowrap, one line, horizontally scrollable, keyboard reachable at 390px and 1440px");
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}
