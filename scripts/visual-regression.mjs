#!/usr/bin/env node
/**
 * Visual regression gate for the key editor surfaces (R8 phase 1).
 *
 *   node scripts/visual-regression.mjs            # compare against baselines
 *   node scripts/visual-regression.mjs --update   # accept the current look
 *
 * The gate drives the real editor through the shared Playwright fixture, takes
 * a fixed set of screenshots from one fixed document (desktop plus a 390px
 * mobile page) in both editor themes, and compares them with the PNG
 * baselines in tests/visual-baselines/.
 *
 * Reuse is deliberate: PNG decoding/encoding and the YIQ pixel comparison come
 * from the existing e2e helpers, so this script only adds the gate policy
 * (thresholds, SSIM, diff artifacts, exit code).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "../tests/e2e/editor-browser-fixture.mjs";
import { compareRasterPixels } from "../tests/e2e/canvas-pixel-comparison.mjs";
import { decodePng, encodePng } from "../tests/e2e/ui-screenshot-baseline.mjs";
import { MAX_PIXEL_DIFF_RATIO, MIN_SSIM, compareScreenshots, writeVisualReport } from "./visual-regression-report.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BASELINE_DIR = join(ROOT, "tests/visual-baselines");
const OUTPUT_DIR = process.env.VOO_VISUAL_OUTPUT_DIR || join(tmpdir(), "voo-visual-regression");
const REPORT_DIR = join(ROOT, "visual-report");
const FIXTURE_PATH = join(ROOT, "tests/fixtures/visual-regression/document.json");

const VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const THEMES = ["dark", "light"];
const startedAt = process.hrtime.bigint();

const SETTLE_ATTEMPTS = 12;
const SETTLE_DELAY_MS = 150;

const SCREENSHOT_OPTIONS = { animations: "disabled", caret: "hide" };

// Baselines are captured with one pinned UI font and without platform
// scrollbars. Both are rendering differences, not product changes: keeping
// them out means the same baseline can be replayed on macOS and Linux.
const NORMALIZE_CSS = `
  :root { --font-ui: "Inter", sans-serif !important; }
  html, body { scrollbar-width: none !important; }
  ::-webkit-scrollbar { display: none !important; }
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
  }
`;

// A neutral placeholder for third-party images (community covers). The gate
// must not depend on the network or on remote artwork changing.
const PLACEHOLDER_IMAGE = encodePng({
  width: 64,
  height: 64,
  pixels: (() => {
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const offset = (y * 64 + x) * 4;
        pixels[offset] = 38 + x;
        pixels[offset + 1] = 44 + y;
        pixels[offset + 2] = 74;
        pixels[offset + 3] = 255;
      }
    }
    return pixels;
  })(),
});

const update = process.argv.includes("--update");
if (process.argv.includes("--help")) {
  process.stdout.write("Usage: node scripts/visual-regression.mjs [--update]\n");
  process.exit(0);
}

const waitReady = (page) => page.waitForFunction(
  () => document.querySelector('[data-testid="design-editor"] [data-open-guard]')
    ?.getAttribute("data-open-guard") === "off",
);

const selectByName = (page, name) => page.evaluate((nodeName) => {
  const editor = window.__vooEditor;
  editor.setTool("select");
  editor.selectExactly(nodeName === null ? [] : editor.getDocument().nodes
    .filter((node) => node.name === nodeName)
    .map((node) => node.id));
}, name);

/** Block everything that is not the local editor. Images get a stable stand-in. */
async function isolateNetwork(page) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
    if (route.request().resourceType() === "image") {
      return route.fulfill({ status: 200, contentType: "image/png", body: PLACEHOLDER_IMAGE });
    }
    return route.abort();
  });
}

/**
 * Take screenshots until two consecutive frames agree within the YIQ
 * tolerance. Byte equality is too strict: a focused control can repaint a few
 * sub-tolerance pixels forever.
 */
async function settleScreenshot(page, capture, label) {
  let previous = await capture();
  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt += 1) {
    await page.waitForTimeout(SETTLE_DELAY_MS);
    const current = await capture();
    const before = decodePng(previous);
    const after = decodePng(current);
    if (before.width === after.width && before.height === after.height
      && compareRasterPixels(before.pixels, after.pixels, before.width).matches) {
      return current;
    }
    previous = current;
  }
  throw new Error(`${label} did not settle after ${SETTLE_ATTEMPTS} frames`);
}

async function saveFailure(name, images) {
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(join(OUTPUT_DIR, `${name}.actual.png`), images.actual);
  if (images.diff) await writeFile(join(OUTPUT_DIR, `${name}.diff.png`), images.diff);
}

async function compareShot({ name, screenshot }) {
  const baselinePath = join(BASELINE_DIR, `${name}.png`);
  if (update) {
    await mkdir(BASELINE_DIR, { recursive: true });
    await writeFile(baselinePath, screenshot);
    return { name, status: "updated", baselinePath };
  }
  if (!existsSync(baselinePath)) {
    return {
      name,
      status: "missing",
      reason: `no baseline at ${baselinePath}; run with --update on this platform`,
      images: { actual: screenshot },
    };
  }
  const result = compareScreenshots({ name, baseline: await readFile(baselinePath), actual: screenshot });
  if (result.status === "changed") await saveFailure(name, result.images);
  return result;
}

const sessionOptions = (viewport) => ({
  viewport,
  preparePage: async (page) => {
    await page.addInitScript(() => localStorage.setItem("ciw.locale", "en"));
    await isolateNetwork(page);
  },
});

/** Shared startup: deterministic styles, loaded fonts and a ready editor. */
async function prepareEditor(page) {
  page.setDefaultTimeout(20000);
  await waitReady(page);
  await page.addStyleTag({ content: NORMALIZE_CSS });
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

/** Apply the editor chrome theme and wait until the document reflects it. */
async function setTheme(page, theme) {
  await page.evaluate(async (value) => {
    const { setEditorTheme } = await import("/src/canvas/use_editor_theme.js");
    setEditorTheme(value);
  }, theme);
  await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
}

async function assertFocusVisible(page, label) {
  const visible = await page.evaluate(() => document.activeElement?.matches?.(":focus-visible") ?? false);
  if (!visible) throw new Error(`${label} did not receive :focus-visible`);
}

/**
 * Capture one screen in every theme (dark first, the app default) and leave
 * the editor in dark theme so the next state starts from a known look.
 */
async function captureThemes(page, name, capture, captured) {
  for (const theme of THEMES) {
    await setTheme(page, theme);
    captured.push({
      name: `${name}.${theme}`,
      screenshot: await settleScreenshot(page, capture, `${name}.${theme}`),
    });
  }
  await setTheme(page, "dark");
}

async function captureDesktop(fixture, captured) {
  await withEditorBrowser(async ({ page, tool }) => {
    await prepareEditor(page);
    await tool("build_layout", { nodes: fixture.nodes });
    await page.waitForTimeout(300);
    await selectByName(page, null);
    const parkPointer = () => page.mouse.move(VIEWPORT.width - 2, Math.round(VIEWPORT.height / 2));
    await parkPointer();

    await captureThemes(page, "editor-main", () => page.screenshot(SCREENSHOT_OPTIONS), captured);

    const mainToolbar = page.getByTestId("editor-toolbar");
    await mainToolbar.locator('button[aria-label="Text"]').hover();
    await captureThemes(page, "toolbar-button-hover", () => mainToolbar.screenshot(SCREENSHOT_OPTIONS), captured);
    await parkPointer();

    const layerRow = page.locator("[data-layer-row]").filter({ hasText: "Fixture card" }).first();
    const layerName = layerRow.locator("button").filter({ hasText: "Fixture card" }).first();
    // A keyboard event first makes the programmatic focus match :focus-visible.
    await page.keyboard.press("Shift");
    await layerName.focus();
    await assertFocusVisible(page, "layer row");
    await captureThemes(page, "layer-row-focus-visible", () => layerRow.screenshot(SCREENSHOT_OPTIONS), captured);
    await page.evaluate(() => document.activeElement?.blur?.());

    await selectByName(page, "Fixture card");
    const panel = page.getByTestId("editor-properties-panel");
    await panel.getByText("Fixture card").waitFor();
    await captureThemes(page, "properties-panel", () => panel.screenshot(SCREENSHOT_OPTIONS), captured);

    await page.getByTestId("editor-taskbar-ai-tools").click();
    const toolbar = page.getByTestId("editor-contextual-taskbar");
    await toolbar.waitFor();
    await captureThemes(page, "contextual-ai-toolbar", () => toolbar.screenshot(SCREENSHOT_OPTIONS), captured);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const drawer = page.getByTestId("settings-drawer");
    await drawer.waitFor();
    // Guest avatars are generated per profile, so they are masked rather
    // than baked into the baseline.
    await captureThemes(page, "settings-drawer", () => drawer.screenshot({
      ...SCREENSHOT_OPTIONS,
      mask: [page.getByTestId("profile-avatar")],
      maskColor: "#262626",
    }), captured);
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });

    await page.getByTestId("titlebar-export").click();
    const dialog = page.getByTestId("design-export-dialog");
    await dialog.waitFor();
    await captureThemes(page, "export-dialog", () => dialog.screenshot(SCREENSHOT_OPTIONS), captured);
    const exportFocused = () => page.evaluate(() => document.activeElement?.tagName === "BUTTON"
      && document.activeElement?.textContent?.trim() === "Export");
    for (let attempt = 0; attempt < 40 && !(await exportFocused()); attempt += 1) {
      await page.keyboard.press("Tab");
    }
    if (!(await exportFocused())) throw new Error("Export button never received keyboard focus");
    await assertFocusVisible(page, "export primary button");
    await captureThemes(page, "export-dialog-primary-focus", () => dialog.screenshot(SCREENSHOT_OPTIONS), captured);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    await page.locator('[data-testid="editor-top-bar"] .app-title-brand-row button').first().click();
    await page.locator(".welcome-dashboard").waitFor();
    await page.getByRole("button", { name: "Community", exact: true }).first().click();
    await page.getByTestId("community-tab-styles").click();
    await page.getByTestId("community-styles-gallery").waitFor();
    await page.getByTestId("community-style-stage").first().waitFor();
    await parkPointer();
    await captureThemes(page, "community-gallery", () => page.screenshot(SCREENSHOT_OPTIONS), captured);
  }, sessionOptions(VIEWPORT));
}

async function captureMobile(fixture, captured) {
  // A viewport change after load leaves the WebGL surface stale, so the
  // mobile state gets its own browser page at the target size.
  await withEditorBrowser(async ({ page, tool }) => {
    await prepareEditor(page);
    await tool("build_layout", { nodes: fixture.nodes });
    await page.waitForTimeout(300);
    await selectByName(page, null);
    await page.mouse.move(MOBILE_VIEWPORT.width - 2, Math.round(MOBILE_VIEWPORT.height / 2));
    await captureThemes(page, "editor-mobile-390", () => page.screenshot(SCREENSHOT_OPTIONS), captured);
  }, sessionOptions(MOBILE_VIEWPORT));
}

async function main() {
  const fixture = JSON.parse(await readFile(FIXTURE_PATH, "utf8"));
  const captured = [];
  await captureDesktop(fixture, captured);
  await captureMobile(fixture, captured);

  const results = [];
  for (const shot of captured) results.push(await compareShot(shot));

  for (const result of results) {
    const metrics = result.ratio === undefined
      ? result.reason ?? result.baselinePath ?? ""
      : `pixel ${(result.ratio * 100).toFixed(3)}%  ssim ${result.ssim.toFixed(4)}`;
    process.stdout.write(`${result.name.padEnd(30)} ${result.status.toUpperCase().padEnd(8)} ${metrics}\n`);
  }
  const failed = results.filter((result) => result.status === "changed" || result.status === "missing");
  const reportPath = failed.length ? await writeVisualReport(results, { reportDir: REPORT_DIR }) : null;
  if (failed.length) {
    await mkdir(OUTPUT_DIR, { recursive: true });
    process.stdout.write(`\n${failed.length} of ${results.length} screenshot(s) failed.\n`
      + `Diff artifacts: ${OUTPUT_DIR}\n`
      + (reportPath ? `HTML report: ${reportPath}\n` : "")
      + "Review them, then run `npm run test:visual:update` only for an intentional change.\n");
  } else {
    process.stdout.write(`\n${results.length} screenshot(s) ${update ? "updated" : "passed"}.\n`);
  }
  await mkdir(OUTPUT_DIR, { recursive: true });
  const runtimeSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
  process.stdout.write(`Total runtime: ${runtimeSeconds.toFixed(1)}s for ${results.length} screenshot(s).\n`);
  await writeFile(join(OUTPUT_DIR, "report.json"), JSON.stringify({
    viewports: { desktop: VIEWPORT, mobile: MOBILE_VIEWPORT },
    themes: THEMES,
    thresholds: { maxPixelDiffRatio: MAX_PIXEL_DIFF_RATIO, minSsim: MIN_SSIM },
    runtimeSeconds: Number(runtimeSeconds.toFixed(1)),
    reportPath,
    results,
  }, null, 2));
  if (failed.length) process.exitCode = 1;
}

await main();
