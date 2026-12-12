import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const state = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const square = engine.addRectAt({ x: 20, y: 40 });
    engine.updateNode(square.id, {
      x: 20, y: 40, width: 60, height: 40, fill: "#ff0000",
      animations: [{ property: "x", keyframes: [
        { time: 0, value: 20, easing: "linear" },
        { time: 0.8, value: 340, easing: "linear" },
      ] }],
    });
    const source = document.createElement("canvas");
    source.width = source.height = 12;
    const ctx = source.getContext("2d");
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(0, 0, 12, 12);
    await engine.insertImage(source.toDataURL(), { x: 450, y: 200 });
    engine.setDoc({ ...engine.getDocument(), timeline: { duration: 0.8, fps: 24 } });
    return JSON.stringify(engine.getDocument());
  });
  const dialog = page.getByTestId("design-export-dialog");
  const open = async () => {
    await page.getByTestId("titlebar-export").click();
    await dialog.waitFor();
    await dialog.getByTestId("file-mode-export").click();
  };
  const start = () => dialog.getByRole("button", { name: "Export", exact: true }).click();
  const download = async () => {
    const ready = page.waitForEvent("download", { timeout: 12000 });
    await start();
    const file = await ready;
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
  };

  await open();
  await dialog.getByRole("button", { name: "HTML project (ZIP)", exact: true }).click();
  const zip = await download();
  assert.match(zip.name, /\.zip$/i);
  const files = UZIP.parse(new Uint8Array(zip.bytes));
  const asset = Object.keys(files).find((path) => /^assets\/.+\.png$/.test(path));
  assert.ok(asset);
  const html = Buffer.from(files["index.html"]).toString();
  assert.match(html, /href="styles\.css"/);
  assert.ok(html.includes(`src="${asset}"`));
  assert.ok(!html.includes("data:image"));

  // Serve only the ZIP contents and verify the browser can render the page and its relative assets.
  const offline = await page.context().browser().newPage();
  await offline.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    const file = files[path];
    if (!file) return route.abort();
    const mime = path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css" : "image/png";
    return route.fulfill({ contentType: mime, body: Buffer.from(file) });
  });
  await offline.goto("https://export.test/index.html");
  const rendered = await offline.evaluate(async () => {
    const image = document.querySelector("img");
    await image.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return {
      pixel: [...ctx.getImageData(0, 0, 1, 1).data],
      width: getComputedStyle(document.querySelector(".voo-design")).width,
    };
  });
  assert.deepEqual(rendered, { pixel: [0, 255, 0, 255], width: "600px" });
  await offline.close();
  await page.bringToFront();
  console.log(`PASS HTML ZIP opens using its own CSS and image (${zip.bytes.length} bytes)`);

  let videoDownloads = 0;
  let completedVideos = 0;
  page.on("download", () => { videoDownloads += 1; });
  await open();
  await dialog.getByRole("button", { name: "WebM", exact: true }).click();
  await start();
  await dialog.getByRole("status").waitFor();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });

  for (const [format, label] of [["webm", "WebM"], ["mp4", "MP4"]]) {
    await open();
    const option = dialog.getByRole("button", { name: label, exact: true });
    if (format === "mp4" && await option.count() === 0) {
      console.log("SKIP MP4: this browser does not expose an MP4 recorder");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      continue;
    }
    await option.click();
    const file = await download();
    completedVideos += 1;
    assert.ok(file.name.endsWith(`.${format}`));
    if (format === "mp4") assert.equal(file.bytes.subarray(4, 8).toString(), "ftyp");
    else assert.equal(file.bytes.subarray(0, 4).toString("hex"), "1a45dfa3");
    const frames = await page.evaluate(async ({ data, format }) => {
      const video = document.createElement("video");
      video.muted = true;
      video.src = `data:video/${format};base64,${data}`;
      const surface = document.createElement("canvas");
      surface.width = 600;
      surface.height = 400;
      const ctx = surface.getContext("2d");
      await video.play();
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          video.pause();
          reject(new Error("Exported video did not expose a late frame"));
        }, 4000);
        function sample(_, frame) {
          if (frame.mediaTime < 0.52) {
            video.requestVideoFrameCallback(sample);
            return;
          }
          clearTimeout(timeout);
          ctx.drawImage(video, 0, 0);
          video.pause();
          resolve({
            width: video.videoWidth, height: video.videoHeight,
            start: [...ctx.getImageData(40, 55, 1, 1).data],
            later: [...ctx.getImageData(Math.round(40 + 400 * frame.mediaTime), 55, 1, 1).data],
          });
        }
        video.requestVideoFrameCallback(sample);
      });
    }, { data: file.bytes.toString("base64"), format });
    assert.equal(frames.width, 600);
    assert.equal(frames.height, 400);
    assert.ok(frames.later[0] > 210 && frames.later[1] < 70 && frames.later[2] < 70, JSON.stringify(frames));
    assert.ok(frames.start[0] < 100 || frames.start[1] > 100, JSON.stringify(frames));
    console.log(`PASS ${label} download decodes with the red layer in its animated position (${file.bytes.length} bytes)`);
  }
  assert.equal(videoDownloads, completedVideos, "cancel must not deliver a partial video");
  assert.equal(await page.evaluate(() => JSON.stringify(window.__vooEditor.getDocument())), state);
});
