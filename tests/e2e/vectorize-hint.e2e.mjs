// Real-browser check for the Vectorize Fill/Line hint: at the narrow and
// desktop taskbar widths, a photo source in Line mode and a line-art source in
// Fill mode must both show the matching hint, and the screenshots are kept as
// evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { editorArtifactPath } from "./editor-test-artifacts.mjs";

const HINT_USE_FILL = "Looks photo-like. Fill usually gives cleaner results.";
const HINT_USE_LINE = "Looks like flat line art. Line keeps it editable as strokes.";

/** Reads a binary PGM fixture so the browser can paint it as a real image layer. */
function readPgm(name) {
  const buffer = readFileSync(
    fileURLToPath(new URL(`../fixtures/centerline/${name}.pgm`, import.meta.url)),
  );
  const header = buffer.toString("latin1", 0, 64).match(/^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  const width = Number(header[1]);
  const height = Number(header[2]);
  const max = Number(header[3]);
  const offset = header[0].length;
  const pixels = new Uint8Array(width * height);
  for (let index = 0; index < pixels.length; index += 1) {
    pixels[index] = Math.round((buffer[offset + index] * 255) / max);
  }
  return { width, height, pixels: Array.from(pixels) };
}

/** Inserts one image layer and waits until its bitmap is decoded. */
async function insertImage(page, makeSource) {
  const id = await page.evaluate(async (source) => {
    const { createImageNode } = await import("/src/canvas/editor/scene_model.js");
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (source.pixels) {
      const image = context.createImageData(source.width, source.height);
      source.pixels.forEach((value, index) => {
        image.data[index * 4] = value;
        image.data[index * 4 + 1] = value;
        image.data[index * 4 + 2] = value;
        image.data[index * 4 + 3] = 255;
      });
      context.putImageData(image, 0, 0);
    } else {
      const picture = new Image();
      picture.crossOrigin = "anonymous";
      picture.src = source.url;
      await picture.decode();
      context.drawImage(picture, 0, 0, source.width, source.height);
    }
    const node = createImageNode({
      x: 40,
      y: 40,
      width: 200,
      height: 200,
      src: source.url ?? canvas.toDataURL("image/png"),
    });
    const editor = window.__vooEditor;
    editor.setDoc({
      ...editor.getDocument(),
      nodes: [...editor.getDocument().nodes, node],
    });
    editor.select(node.id);
    return node.id;
  }, makeSource);
  await page.waitForFunction((nodeId) => {
    const editor = window.__vooEditor;
    const node = editor?.getNode?.(nodeId);
    const bitmap = node ? editor.getNodeBitmap?.(node) : null;
    return Boolean(
      bitmap &&
        !bitmap.__assetPlaceholder &&
        (bitmap.naturalWidth ?? bitmap.width) > 0,
    );
  }, id, { timeout: 30000 });
  return id;
}

async function setVectorizeMode(page, mode) {
  await page.evaluate(async (value) => {
    const { VECTORIZE_MODE_SETTING, updateEditorSetting } = await import(
      "/src/canvas/use_editor_setting.js"
    );
    updateEditorSetting(VECTORIZE_MODE_SETTING, value);
  }, mode);
}

/** Opens More, asserts the hint text, screenshots it, then closes the menu. */
async function expectHint(page, { width, height, kind, text }) {
  await page.getByTestId("editor-taskbar-more").click();
  await page.getByTestId("editor-taskbar-more-menu").waitFor();
  const hint = page.getByTestId("editor-taskbar-vectorize-hint");
  await hint.waitFor();
  assert.equal(await hint.innerText(), text, `${kind} hint at ${width}px`);
  const box = await hint.boundingBox();
  assert.ok(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= width &&
      box.y + box.height <= height,
    `${kind} hint must be inside the ${width}px viewport, got ${JSON.stringify(box)}`,
  );
  await page.screenshot({
    path: editorArtifactPath(`voo-vectorize-hint-${width}-${kind}.png`),
  });
  await page.keyboard.press("Escape");
  await page.getByTestId("editor-taskbar-more-menu").waitFor({ state: "detached" });
}

await withEditorBrowser(
  async ({ page, origin }) => {
    // The 390px layout deliberately hides the contextual taskbar behind the
    // mobile bot split; turn the agent off so both widths exercise the same bar.
    await page.evaluate(async () => {
      const { AGENT_ENABLED_SETTING, updateEditorSetting } = await import(
        "/src/canvas/use_editor_setting.js"
      );
      updateEditorSetting(AGENT_ENABLED_SETTING, false);
    });
    const lineArt = readPgm("text");
    for (const width of [390, 1440]) {
      const height = width === 390 ? 844 : 1000;
      await page.setViewportSize({ width, height });

      await insertImage(page, {
        url: `${origin}/website/assets/moments/_demo/photo-855.jpg`,
        width: 320,
        height: 240,
      });
      await setVectorizeMode(page, "line");
      await expectHint(page, { width, height, kind: "photo", text: HINT_USE_FILL });

      await insertImage(page, lineArt);
      await setVectorizeMode(page, "fill");
      await expectHint(page, { width, height, kind: "line-art", text: HINT_USE_LINE });
    }
    console.log("vectorize hint browser check passed at 390 and 1440");
  },
  {
    preparePage: async (page) => {
      await page.addInitScript(() => localStorage.setItem("ciw.locale", "en"));
    },
  },
);
