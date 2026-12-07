import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const originalPrompt = "A mint lamp\nUse the reference shape.\n\nKeep the lighting soft.";
const revisedPrompt = originalPrompt.replace("mint", "violet");

await withEditorBrowser(async ({ page }) => {
  const referenceId = await page.evaluate(async (prompt) => {
    const editor = window.__vooEditor;
    const pixels = (color) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 48, 48);
      return canvas.toDataURL("image/png");
    };
    window.geminiRequests = [];
    window.vooDesktop = {
      async webImageGenerate(request) {
        window.geminiRequests.push(request);
        return { ok: true, images: [{ dataUrl: pixels("#e5b2ff") }] };
      },
    };
    await editor.insertImage(pixels("#a7ffd4"));
    const doc = editor.getDocument();
    const reference = doc.nodes.find((node) => node.kind === "image");
    editor.setDoc({
      ...doc,
      nodes: [...doc.nodes, { id: "prompt", kind: "text", text: prompt, x: 240, y: 120, width: 280, height: 100 }],
    });
    editor.selectExactly([reference.id, "prompt"]);
    return reference.id;
  }, originalPrompt);

  await page.getByTestId("editor-taskbar-gemini-web").click();
  const draft = page.getByTestId("editor-taskbar-ai-input");
  assert.equal(await draft.inputValue(), originalPrompt);
  assert.deepEqual(await page.evaluate(() => window.geminiRequests), []);
  await draft.fill(revisedPrompt);
  await page.getByTestId("editor-taskbar-ai-submit").click();
  await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.filter(({ kind }) => kind === "image").length === 2);

  const result = await page.evaluate(async (referenceId) => {
    const editor = window.__vooEditor;
    const doc = editor.getDocument();
    const [request] = window.geminiRequests;
    const image = new Image();
    image.src = request.images[0];
    await image.decode();
    const output = editor.getNodeBitmap(doc.nodes.find(({ kind, id }) => kind === "image" && id !== referenceId));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const sample = (bitmap) => {
      ctx.drawImage(bitmap, 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    return {
      provider: request.provider,
      prompt: request.prompt,
      requests: window.geminiRequests.length,
      attachments: request.images.length,
      referencePixel: sample(image),
      resultPixel: sample(output),
      originalText: doc.nodes.find(({ id }) => id === "prompt").text,
    };
  }, referenceId);
  assert.deepEqual(result, {
    provider: "gemini",
    prompt: revisedPrompt,
    requests: 1,
    attachments: 1,
    referencePixel: [167, 255, 212, 255],
    resultPixel: [229, 178, 255, 255],
    originalText: originalPrompt,
  });

  await page.evaluate((id) => window.__vooEditor.selectExactly([id]), referenceId);
  await page.getByTestId("editor-taskbar-gemini-web").click();
  assert.equal(await draft.inputValue(), "");
});
console.log("Gemini mixed selection: editable multiline draft, one request with reference pixels, returned canvas pixels, source text and image-only mode passed.");
