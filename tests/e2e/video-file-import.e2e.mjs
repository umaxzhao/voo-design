import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// One second of silent VP9, 96×64 at 8 fps, red for four frames then blue.
const clip = Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAK3EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggE0TbuMU6uEHFO7a1OsggKh7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjMuMTYuMTAwV0GNTGF2ZjYzLjE2LjEwMESJiECPQAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYifKdp0ppwcPJyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAdzWUDgkLCBYLqBQJqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNnQIBzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYzLjE2LjEwMHNz2mPAi2PFiJ8p2nSmnBw8Z8ilRaOHRU5DT0RFUkSHmExhdmM2My4yNC4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnVA4eeBAKOwgQAAgIJJg0IABfAD9gA4JBwYSgAAMGAAABO///hzEAAI////9xTb/////qx1kecAo5SBAH0AhgBAkpwAUAAAAyAAAFj2AKOUgQD6AIYAQJKcAE7gAAMgAABY9gCjlIEBdwCGAECSnABQAAADIAAAWPYAo6aBAfQAhgBAkpwATUAAA2AAAAEz//9TAAAEf///++8R///8LKW+AKOUgQJxAIYAQJKcAFAAAAMgAABY9gCjlIEC7gCGAECSnABO4AADIAAAWPYAo5SBA2sAhgBAkpwAUAAAAyAAAFj2ABxTu2uRu4+zgQC3iveBAfGCAbrwgQM=", "base64");
const dir = await mkdtemp(join(tmpdir(), "voo-video-"));
const clipPath = join(dir, "clip.webm");
const archivePath = join(dir, "project.zip");
await writeFile(clipPath, clip);
let clipId;

async function expectPlayback(page, id, expected = ["blue", "red"], { capturePng = false } = {}) {
  const { colors, png } = await page.evaluate(async ({ id, expected, capturePng }) => {
    const engine = window.__vooEditor;
    const node = engine.getDocument().nodes.find(node => node.id === id);
    const canvas = document.createElement("canvas");
    const colors = new Set();
    let png;
    const until = performance.now() + (expected.length === 1 ? 1300 : 8000);
    while (performance.now() < until && colors.size < 2) {
      engine.renderLayerPass(canvas, [id], {
        stageWidth: node.width, stageHeight: node.height, viewport: { zoom: 1, panX: -node.x, panY: -node.y },
      });
      const [r, g, b, a] = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
      if (a === 255 && g < 40 && r > 200 && b < 40) {
        colors.add("red");
        // Export the decoded frame in this same turn, before the short trim
        // loop can seek and leave the video temporarily without a current frame.
        if (capturePng && !png) png = engine.exportSelectionPng([id], { scale: 1 }).dataUrl;
      }
      if (a === 255 && g < 40 && r < 40 && b > 200) colors.add("blue");
      await new Promise(requestAnimationFrame);
    }
    return { colors: [...colors].sort(), png };
  }, { id, expected, capturePng });
  assert.deepEqual(colors, expected, "the painted colors match the video and its trim interval");
  return png;
}

async function drop(page, name, type, bytes, includeImage = false) {
  await page.locator("[data-editor-artboard]").first().evaluate((stage, data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data.bytes)], data.name, { type: data.type }));
    if (data.includeImage) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      const png = Uint8Array.from(atob(canvas.toDataURL().split(",")[1]), c => c.charCodeAt(0));
      transfer.items.add(new File([png], "companion.png", { type: "image/png" }));
    }
    const box = stage.getBoundingClientRect();
    stage.dispatchEvent(new DragEvent("drop", {
      bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.left + 80, clientY: box.top + 80,
    }));
  }, { name, type, bytes: Array.from(bytes), includeImage });
}

try {
  await withEditorBrowser(async ({ page }) => {
    const chooserInput = page.getByTestId("editor-media-file-input");
    const accept = await chooserInput.getAttribute("accept");
    assert.match(accept, /video\/\*/);
    assert.match(accept, /\.glb/);
    assert.doesNotMatch(accept, /audio|\.obj/);
    const artboard = page.locator("[data-editor-artboard]").first();
    await artboard.click({ button: "right", position: { x: 150, y: 100 } });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("editor-menu-import-media").click()]);
    await chooser.setFiles(clipPath);
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some(n => n.kind === "video"));
    const node = await page.evaluate(() => window.__vooEditor.getDocument().nodes.find(n => n.kind === "video"));
    clipId = node.id;
    assert.equal(node.name, "clip.webm");
    assert.deepEqual([node.width, node.height], [96, 64]);
    assert.ok(node.assetId);
    await expectPlayback(page, clipId);
    await page.evaluate(() => window.__vooEditor.undo());
    assert.equal(await page.evaluate(id => window.__vooEditor.getDocument().nodes.some(n => n.id === id), clipId), false);
    await page.evaluate(() => window.__vooEditor.redo());
    await expectPlayback(page, clipId);

    // Sample the mounted artwork canvas while only the clip is present.
    await page.waitForFunction(() => {
      const canvas = document.querySelector('[data-testid="editor-artwork-fallback"]');
      if (!canvas?.width || !canvas.height) return false;
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = window.__videoStageColors ??= new Set();
      for (let y = 4; y < canvas.height; y += 12) for (let x = 4; x < canvas.width; x += 12) {
        const i = (y * canvas.width + x) * 4;
        if (data[i + 3] !== 255 || data[i + 1] >= 40) continue;
        if (data[i] > 200 && data[i + 2] < 40) colors.add("red");
        if (data[i + 2] > 200 && data[i] < 40) colors.add("blue");
      }
      return colors.size === 2;
    }, null, { polling: 80, timeout: 10000 });

    await page.evaluate(id => window.__vooEditor.selectExactly([id]), clipId);
    const out = page.getByRole("spinbutton", { name: "Trim out", exact: true });
    await out.fill("0.25"); await out.press("Enter");
    const speed = page.getByRole("spinbutton", { name: "Speed", exact: true });
    assert.equal(Number(await speed.getAttribute("min")), 1 / 16);
    await speed.fill("0.0625"); await speed.press("Enter");
    await speed.fill("0.01"); await speed.press("Enter");
    assert.equal(await speed.inputValue(), "0.0625");
    const rate = await page.evaluate(async id => {
      const editor = window.__vooEditor;
      const node = editor.getDocument().nodes.find(n => n.id === id);
      const { createVideoLayerRuntime } = await import("/src/canvas/editor/video-layer-runtime.js");
      const runtime = createVideoLayerRuntime(() => {}, (_id, error) => { throw error; });
      try {
        runtime.ensure(node);
        const until = performance.now() + 5000;
        while (!runtime.frame(node) && performance.now() < until) await new Promise(requestAnimationFrame);
        return [node.media.speed, runtime.frame(node)?.playbackRate];
      } finally { runtime.dispose(); }
    }, clipId);
    assert.deepEqual(rate, [1 / 16, 1 / 16]);
    await speed.fill("2"); await speed.press("Enter");
    const png = await expectPlayback(page, clipId, ["red"], { capturePng: true });
    const pixels = await page.evaluate(async dataUrl => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return [...ctx.getImageData(48, 32, 1, 1).data];
    }, png);
    assert.ok(pixels[0] > 200 && pixels[1] < 40 && pixels[2] < 40 && pixels[3] === 255,
      `the PNG contains the decoded red video frame, received RGBA ${pixels.join(",")}`);
    await drop(page, "extension-only.WEBM", "", clip, true);
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "video").length === 2);
    const dropped = await page.evaluate(() => window.__vooEditor.getDocument().nodes.find(n => n.name === "extension-only.WEBM"));
    await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.some(n => n.kind === "image"));
    assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "image").length), 1);
    assert.notEqual(dropped.assetId, node.assetId);
    await expectPlayback(page, dropped.id);
    for (const [name, type] of [["audio.wav", "audio/wav"], ["triangle.obj", "model/obj"]]) {
      await drop(page, name, type, [0]);
      await page.getByRole("alert").filter({ hasText: "Choose an image, PSD or video file" }).waitFor();
      assert.equal(await page.evaluate(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "video").length), 2);
    }
    await page.getByTestId("editor-pages").click({ position: { x: 20, y: 20 } });
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
    await palette.getByRole("combobox").fill("portable .zip snapshot");
    const [download] = await Promise.all([
      page.waitForEvent("download"), palette.getByRole("option").filter({ hasText: /portable \.zip snapshot/i }).click(),
    ]);
    await download.saveAs(archivePath);
    console.log("Video picker, mounted stage playback, undo/redo, trim, still export, mixed extension-only drop and unsupported formats passed.");
  });
  await withEditorBrowser(async ({ page }) => {
    const open = page.getByTestId("editor-top-bar").getByRole("button", { name: "Import project file (⌘O / Ctrl+O)", exact: true });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), open.click()]);
    await chooser.setFiles(archivePath);
    await page.waitForFunction(id => window.__vooEditor?.getDocument().nodes.some(n => n.id === id), clipId);
    const nodes = await page.evaluate(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "video"));
    assert.equal(nodes.length, 2);
    for (const node of nodes) await expectPlayback(page, node.id, node.id === clipId ? ["red"] : ["blue", "red"]);
    assert.equal(nodes.find(node => node.id === clipId).media.speed, 2);
    const exports = await page.evaluate(async () => {
      const { buildEditorHtml } = await import("/src/canvas/editor/editor_html_clipboard.js");
      const { resolveCodegenAssets } = await import("/src/canvas/components/editor_code_export_dialog.jsx");
      const { generateCode } = await import("/src/canvas/codegen/index.js");
      const doc = window.__vooEditor.getDocument();
      const assets = await resolveCodegenAssets(doc, { scope: "page" });
      const html = await buildEditorHtml(doc);
      const code = generateCode({ doc, format: "html", scope: "page", ...assets }).code;
      return [html, code].map(source => [...source.matchAll(/<video[^>]*src="data:video\/webm;base64,/g)].length);
    });
    assert.deepEqual(exports, [2, 2], "both HTML handoff paths embed both persisted clips");
    console.log(`Cold portable reopen with both videos playing passed (${(await readFile(archivePath)).length} ZIP bytes).`);
  }, { openDocument: false, mcpLink: false });
} finally {
  await rm(dir, { recursive: true, force: true });
}
