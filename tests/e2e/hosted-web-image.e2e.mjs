import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { chromium } from "playwright";
import UZIP from "uzip";
import { VOO_BRAND_MARK_PATH } from "../../src/shared/voo_brand_mark.js";

const temp = await mkdtemp(join(tmpdir(), "voo-web-image-"));
const extension = join(temp, "extension");
const editorUrl = "https://voo.run/editor/";
const liveEditor = process.env.VOO_WEB_IMAGE_LIVE === "1";
const attachOnDemand = process.env.VOO_TEST_ATTACH_ON_DEMAND === "1";
const providerHeaders = { "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; frame-src 'self'; require-trusted-types-for 'script'" };
const editableMarkup = '<main style="width:260px"><h1>Find your next mile</h1><div style="display:flex;gap:12px"><p>Harbor Road</p><p>$110</p></div><svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3H21V21H3Z" fill="#b2ffd6"/></svg></main>';
let context;
let geminiSignedIn = false;

function providerPage(platform) {
  if (platform === "gemini" && !geminiSignedIn) return '<a aria-label="Sign in">Sign in</a>';
  const gemini = platform === "gemini";
  return `<!doctype html>
    ${gemini
      ? '<rich-textarea><div contenteditable="true" class="ql-editor"></div></rich-textarea><button class="send-button">Send</button>'
      : '<input type="file" aria-label="拍照"><input type="file" aria-label="附加文件"><div contenteditable="true" role="textbox" aria-label="询问 ChatGPT"><p><br></p></div><button aria-label="发送">发送</button>'}
    <script>
      const fileInput = document.querySelector('[aria-label="附加文件"]');
      let attachment = '';
      for (const name of ['paste', 'drop']) {
        document.addEventListener(name, (event) => {
          const file = (event.clipboardData || event.dataTransfer)?.files[0];
          if (file) attachment = file.name;
        });
      }
      fileInput?.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (!file) return;
        const label = document.createElement('button');
        label.setAttribute('aria-label', '移除 ' + file.name);
        document.body.append(label);
        attachment = file.name;
      });
      document.querySelector('button').onclick = () => {
        const composer = document.querySelector('[contenteditable], textarea');
        document.body.dataset.prompt = composer.value ?? composer.innerText;
        window.vooSubmittedPrompts ??= [];
        window.vooSubmittedPrompts.push(document.body.dataset.prompt);
        document.body.dataset.attachment = attachment;
        if (${gemini} && document.body.dataset.prompt.includes('Editable HTML round trip')) {
          const turn = document.createElement('model-response');
          const code = document.createElement('pre');
          code.textContent = ${JSON.stringify(editableMarkup)};
          turn.append(code);
          document.body.append(turn);
          return;
        }
        if (${!gemini}) {
          const upload = document.createElement('canvas');
          upload.width = upload.height = 320;
          const ctx = upload.getContext('2d');
          ctx.fillStyle = '#ff0000';
          ctx.fillRect(0, 0, 320, 320);
          const preview = document.createElement('img');
          preview.alt = '用户附件';
          preview.src = upload.toDataURL();
          document.body.append(preview);
        }
        setTimeout(() => {
        const turn = document.createElement('${gemini ? "model-response" : "article"}');
        ${gemini ? "turn.dataset.turn = 'assistant';" : "turn.dataset.testid = 'generated-image-preview';"}
        const colors = document.body.dataset.prompt.includes('two separate images')
          ? ['#e08062', '#294474'] : ['${gemini ? "#a7ffd4" : "#e5b2ff"}'];
        for (const color of colors) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 320;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 320, 320);
        const img = document.createElement('img');
        img.alt = 'Generated artwork';
        const preview = ${gemini} ? document.createElement('generated-image') : turn;
        preview.append(img);
        if (preview !== turn) turn.append(preview);
        if (${gemini}) canvas.toBlob((blob) => { img.src = URL.createObjectURL(blob); });
        else img.src = canvas.toDataURL();
        }
        document.body.append(turn);
        }, ${gemini ? 0 : 3800});
      };
    </script>`;
}

try {
  let zip;
  if (liveEditor) {
    const response = await fetch(new URL("downloads/voo-chrome-extension.zip", editorUrl), { signal: AbortSignal.timeout(15000) });
    assert.ok(response.ok, `Extension download failed: ${response.status}`);
    zip = await response.arrayBuffer();
  } else {
    const bytes = await readFile("public/downloads/voo-chrome-extension.zip");
    zip = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const entries = UZIP.parse(zip);
  if (attachOnDemand) {
    // Model a conversation that was open before the extension was installed.
    const manifest = JSON.parse(new TextDecoder().decode(entries["manifest.json"]));
    manifest.content_scripts = manifest.content_scripts.filter((script) => !script.js.includes("dist/content.js"));
    entries["manifest.json"] = new TextEncoder().encode(JSON.stringify(manifest));
  }
  for (const [name, bytes] of Object.entries(entries)) {
    if (name.endsWith("/")) continue;
    const file = resolve(extension, name);
    assert.ok(file.startsWith(extension + sep), `Invalid extension file: ${name}`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  context = await chromium.launchPersistentContext(join(temp, "profile"), {
    channel: "chromium",
    executablePath: process.env.VOO_CHROMIUM_EXECUTABLE || undefined,
    ignoreDefaultArgs: ["--disable-extensions"],
    headless: true,
    viewport: { width: 1440, height: 1000 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  await context.route("**/*", (route) => route.abort());
  await context.route("chrome-extension://**", (route) => route.continue());
  await context.route("https://chatgpt.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", headers: providerHeaders, body: providerPage("chatgpt") }));
  await context.route("https://gemini.google.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", headers: providerHeaders, body: providerPage("gemini") }));
  await context.route("http://127.0.0.1:17633/**", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    try { await route.fulfill({ path: join("dist", path || "index.html") }); }
    catch { await route.fulfill({ status: 404 }); }
  });
  await context.route("https://voo.run/editor/**", async (route) => {
    if (liveEditor) return route.continue();
    const path = new URL(route.request().url()).pathname.slice("/editor/".length);
    try { await route.fulfill({ path: join("dist", path || "index.html") }); }
    catch { await route.fulfill({ status: 404 }); }
  });

  const page = context.pages()[0];
  await page.addInitScript(() => {
    localStorage.setItem("voo.onboarding.mode", JSON.stringify("lightweight"));
    localStorage.setItem("voo.lightweight.webPlatform", JSON.stringify("gemini"));
  });
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${editorUrl}?voo-test=1`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.waitForFunction(() => window.__vooEditor?.getDocument());
  await page.waitForFunction(() => document.querySelector("[data-open-guard]")?.getAttribute("data-open-guard") === "off");
  const chatgpt = await context.newPage();
  const chatgptConversation = "https://chatgpt.com/c/voo-existing-chat";
  await chatgpt.goto(chatgptConversation);
  await chatgpt.locator('[contenteditable="true"][aria-label="询问 ChatGPT"]').waitFor({ state: "attached", timeout: 10000 });
  const gemini = await context.newPage();
  const geminiConversation = "https://gemini.google.com/app/voo-existing-chat";
  await gemini.goto(geminiConversation);
  await gemini.getByText("Sign in").waitFor();
  if (attachOnDemand) {
    for (const provider of [chatgpt, gemini]) {
      assert.equal(await provider.getByRole("button", { name: "Voo Create", exact: true }).count(), 0);
    }
  }
  const selectReference = () => page.evaluate(async () => {
    const editor = window.__vooEditor;
    const existing = editor.getDocument().nodes.find((node) => node.kind === "image");
    if (existing) return editor.selectExactly([existing.id]);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    canvas.getContext("2d").fillRect(0, 0, 48, 48);
    await editor.insertImage(canvas.toDataURL());
  });
  const imageCount = () => page.evaluate(() => window.__vooEditor.getDocument().nodes.filter(({ kind }) => kind === "image").length);
  const promptBox = page.getByTestId("editor-taskbar-ai-input");
  const start = async (provider, prompt) => {
    await selectReference();
    await page.getByTestId(`editor-taskbar-${provider}-web`).click();
    await promptBox.fill(prompt);
    await page.getByTestId("editor-taskbar-ai-submit").click();
  };
  const assertImage = async (provider, prompt, color, previousCount) => {
    const matchesProvider = (tab) => new URL(tab.url()).hostname === provider;
    const providerTab = context.pages().find(matchesProvider) ?? await context.waitForEvent("page", { predicate: matchesProvider });
    assert.ok(providerTab, `Expected ${provider} tab`);
    try {
      await providerTab.waitForFunction(() => document.body.dataset.prompt, null, { timeout: 12000 });
      assert.ok((await providerTab.locator("body").getAttribute("data-prompt")).endsWith(prompt));
      await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter(({ kind }) => kind === "image").length === count + 1, previousCount, { timeout: 12000 });
    } catch (error) {
      const feedback = await page.getByTestId("editor-contextual-ai-form").allTextContents();
      const providerText = await providerTab.locator("body").innerText();
      throw new Error(`${provider} did not place a result. Feedback: ${JSON.stringify(feedback)}. Provider text: ${providerText}. Page errors: ${JSON.stringify(pageErrors)}.`, { cause: error });
    }
    const actual = await page.evaluate(() => {
      const editor = window.__vooEditor;
      const node = editor.getDocument().nodes.filter(({ kind }) => kind === "image").at(-1);
      const bitmap = editor.getNodeBitmap(node);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    });
    assert.deepEqual(actual, color);
    await page.evaluate(() => window.__vooEditor.undo());
    assert.equal(await imageCount(), previousCount);
  };

  await start("chatgpt", "a violet lamp");
  await assertImage("chatgpt.com", "a violet lamp", [229, 178, 255, 255], 1);
  assert.equal(await chatgpt.locator("body").getAttribute("data-attachment"), "voo-reference-1.png");
  assert.equal(chatgpt.url(), chatgptConversation);
  assert.deepEqual(context.pages().filter((tab) => new URL(tab.url()).hostname === "chatgpt.com"), [chatgpt]);
  console.log("PASS selected reference, current ChatGPT composer, canvas pixels and undo");

  await start("gemini", "a mint stool");
  const failure = page.getByRole("alert").filter({ hasText: "Sign in to ChatGPT or Gemini" });
  await failure.waitFor();
  assert.equal(await promptBox.inputValue(), "a mint stool");
  assert.equal(await imageCount(), 1);
  geminiSignedIn = true;
  await gemini.reload();
  await page.getByTestId("editor-taskbar-ai-submit").click();
  await assertImage("gemini.google.com", "a mint stool", [167, 255, 212, 255], 1);
  assert.equal(gemini.url(), geminiConversation);
  assert.deepEqual(context.pages().filter((tab) => new URL(tab.url()).hostname === "gemini.google.com"), [gemini]);
  console.log("PASS Gemini sign-in feedback, prompt retry, provider composer, canvas pixels and undo");
  console.log("PASS ChatGPT and Gemini reuse their existing conversation tabs without duplicates");

  for (const [provider, color] of [[chatgpt, [229, 178, 255, 255]], [gemini, [167, 255, 212, 255]]]) {
    const image = provider.getByRole("img", { name: "Generated artwork" });
    const clip = provider.getByRole("button", { name: "Add to VOO canvas" });
    const before = await imageCount();
    await clip.waitFor({ timeout: 5000 });
    assert.equal(await clip.count(), 1, "Only the generated result should have an import button");
    const picture = await image.boundingBox();
    const badge = await clip.boundingBox();
    assert.ok(Math.abs(picture.x + picture.width - (badge.x + badge.width) - 8) < 1);
    assert.ok(Math.abs(picture.y + picture.height - (badge.y + badge.height) - 8) < 1);
    await clip.evaluate((button) => button.click());
    assert.equal(await clip.isEnabled(), true);
    await clip.click();
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter(({ kind }) => kind === "image").length === count + 1, before);
    const pixel = await page.evaluate(() => {
      const editor = window.__vooEditor;
      const layer = editor.getDocument().nodes.filter(({ kind }) => kind === "image").at(-1);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(editor.getNodeBitmap(layer), 0, 0);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    });
    assert.deepEqual(pixel, color);
    assert.equal(context.pages().filter((tab) => tab.url() === page.url()).length, 1);
    await page.evaluate(() => window.__vooEditor.undo());
    assert.equal(await imageCount(), before);
    console.log(`PASS one-click image clip, pixels and undo on ${new URL(provider.url()).hostname}`);
  }

  for (const trigger of ["gemini-web", "ai-redesign"]) {
    await selectReference();
    const priorNodes = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map(({ id }) => id));
    await page.getByTestId(`editor-taskbar-${trigger}`).click();
    await promptBox.fill("Editable HTML round trip");
    await page.getByTestId("editor-taskbar-ai-submit").click();
    await page.waitForFunction((prior) => window.__vooEditor.getDocument().nodes.some(n => !prior.includes(n.id) && n.text === "Find your next mile"), priorNodes);
    assert.equal(await gemini.locator("body").getAttribute("data-attachment"), "voo-reference-1.png");
    assert.match(await gemini.locator("body").getAttribute("data-prompt"), /^Rebuild the attached design/);
    const report = await page.evaluate((prior) => {
      const engine = window.__vooEditor;
      const nodes = engine.getDocument().nodes;
      const added = nodes.filter(n => !prior.includes(n.id));
      const title = added.find(n => n.text === "Find your next mile");
      engine.updateNode(title.id, { text: "A new starting line" });
      return {
        keptReference: prior.every(id => nodes.some(node => node.id === id)),
        frame: added.some(n => n.isFrame),
        vector: added.some(n => n.kind === "path"),
        editable: engine.getDocument().nodes.some(n => n.id === title.id && n.text === "A new starting line"),
      };
    }, priorNodes);
    assert.deepEqual(report, { keptReference: true, frame: true, vector: true, editable: true });
  }
  console.log("PASS Gemini lightweight HTML return for the provider and ReDesign actions");

  for (const [provider, platform] of [[chatgpt, "chatgpt"], [gemini, "gemini"]]) {
    const before = await imageCount();
    const tabCount = context.pages().length;
    await selectReference();
    await page.getByTestId(`editor-taskbar-${platform}-web`).click();
    const size = page.getByTestId("editor-taskbar-prompt-size");
    const submissions = await provider.evaluate(() => window.vooSubmittedPrompts.length);
    await size.click({ timeout: 4000 });
    const brief = "Generate two separate images:\none coral and one navy.";
    await promptBox.fill(brief);
    const chip = await page.getByTestId("editor-contextual-ai-target").boundingBox();
    const field = await promptBox.boundingBox();
    const toggle = await size.boundingBox();
    const send = await page.getByTestId("editor-taskbar-ai-submit").boundingBox();
    assert.ok(chip.y < field.y && field.y + field.height <= toggle.y && toggle.x < send.x);
    await size.click();
    assert.equal(await promptBox.inputValue(), brief);
    await page.getByTestId("editor-taskbar-ai-submit").click();
    await page.waitForFunction((count) => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "image").length === count + 2, before, { timeout: 35000 });
    const sent = await provider.evaluate(start => window.vooSubmittedPrompts.slice(start), submissions);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].endsWith(brief), JSON.stringify(sent));
    assert.equal(context.pages().length, tabCount);
    const images = await page.evaluate(() => {
      const editor = window.__vooEditor;
      return editor.getDocument().nodes.filter(n => n.kind === "image").slice(-2).map(layer => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        ctx.drawImage(editor.getNodeBitmap(layer), 0, 0);
        return { x: layer.x, width: layer.width, pixel: Array.from(ctx.getImageData(0, 0, 1, 1).data) };
      });
    });
    assert.deepEqual(images.map(image => image.pixel), [[224, 128, 98, 255], [41, 68, 116, 255]]);
    assert.ok(images[1].x > images[0].x + images[0].width);
    await page.evaluate(() => window.__vooEditor.undo());
    assert.equal(await imageCount(), before);
    console.log(`PASS expanded layout, retained draft, one multi-image request, non-overlapping images and one undo on ${platform}`);
  }

  for (const provider of [chatgpt, gemini]) {
    const toggle = provider.getByRole("button", { name: "Voo Create", exact: true });
    await toggle.waitFor({ timeout: 5000 });
    const logo = toggle.locator("svg");
    assert.equal(await logo.locator("path").getAttribute("d", { timeout: 4000 }), VOO_BRAND_MARK_PATH);
    const motion = () => logo.evaluate((element) => {
      const [animation] = element.getAnimations();
      if (!animation) return null;
      const { duration, iterations } = animation.effect.getTiming();
      const finalTransform = animation.effect.getKeyframes().at(-1).transform;
      return { duration, iterations, finalTransform };
    });
    assert.deepEqual(await motion(), { duration: 1800, iterations: Infinity, finalTransform: "rotate(360deg)" });
    const launcherAnimation = () => toggle.evaluate((button) => getComputedStyle(button).animationName);
    assert.equal(await launcherAnimation(), "launcher-palette");
    await provider.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await motion(), null);
    assert.equal(await launcherAnimation(), "none");
    await provider.emulateMedia({ reducedMotion: "no-preference" });
    const box = await toggle.boundingBox();
    assert.ok(box.x >= 1360 && Math.abs(box.y + box.height / 2 - 500) < 2);
    const shell = provider.locator('iframe[title="Voo Create"]');
    assert.equal(await shell.count(), 0, "The first reveal must attach the already-addressed frame");
    const canvas = shell.contentFrame().frameLocator('iframe[title="VOO Design canvas"]');
    const originalUrl = provider.url();
    await toggle.hover();
    await shell.waitFor({ state: "visible", timeout: 4000 });
    const pane = await shell.boundingBox();
    assert.equal(pane.x + pane.width, 1372);
    assert.equal(pane.y, 12);
    assert.equal(pane.height, 976);
    const openBox = await toggle.boundingBox();
    assert.ok(Math.abs(openBox.x + openBox.width / 2 - (box.x + box.width / 2)) < 1);
    assert.ok(Math.abs(openBox.y + openBox.height / 2 - (box.y + box.height / 2)) < 1);
    try {
      await canvas.getByTestId("design-editor").waitFor({ timeout: 20000 });
    } catch (error) {
      throw new Error(`Canvas did not open on ${provider.url()}. Frames: ${provider.frames().map((frame) => frame.url()).join(", ")}`, { cause: error });
    }
    const embedded = provider.frames().find(frame => new URL(frame.url()).searchParams.has("chatSession"));
    assert.ok(embedded, "a conversation must open its own project");
    await embedded.waitForFunction(() => window.__vooEditor?.getDocument().nodes.filter(n => n.kind === "image").length === 3, null, { timeout: 20000 });
    const editedId = await embedded.evaluate(async () => {
      const editor = window.__vooEditor;
      const image = editor.getDocument().nodes.find(node => node.kind === "image");
      const name = "VOO-" + new URL(location.href).searchParams.get("chatSession") + ".voo";
      const saved = new Promise(resolve => {
        function onDraft(event) {
          if (event.detail?.name !== name) return;
          window.removeEventListener("voo:draft-updated", onDraft);
          resolve();
        }
        window.addEventListener("voo:draft-updated", onDraft);
      });
      editor.updateNode(image.id, { name: "Edited in this conversation" });
      await saved;
      return image.id;
    });
    await canvas.locator("html").evaluate((html) => { html.dataset.reopenCheck = "retained"; });
    await provider.mouse.move(pane.x + 20, 500);
    assert.equal(await shell.isVisible(), true);
    await provider.mouse.move(pane.x - 100, 500);
    await shell.waitFor({ state: "hidden", timeout: 4000 });
    await toggle.hover();
    await shell.waitFor({ state: "visible", timeout: 4000 });
    assert.equal(await canvas.locator("html").getAttribute("data-reopen-check"), "retained");
    assert.equal(provider.url(), originalUrl);
    // Activating the visible launcher pins the peek until it is activated again.
    await toggle.click();
    await provider.mouse.move(0, 0);
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    assert.equal(await shell.isVisible(), true);
    await toggle.click();
    await shell.waitFor({ state: "hidden", timeout: 4000 });
    await provider.setViewportSize({ width: 390, height: 740 });
    await toggle.focus();
    await provider.keyboard.press("Enter");
    const narrowPane = await shell.boundingBox();
    const narrowButton = await toggle.boundingBox();
    assert.equal(narrowPane.x + narrowPane.width, 322);
    assert.equal(narrowPane.height, 716);
    assert.ok(narrowPane.x >= 12 && narrowButton.x > narrowPane.x + narrowPane.width);
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await provider.keyboard.press("Enter");
    await shell.waitFor({ state: "hidden", timeout: 4000 });
    const otherPath = new URL(originalUrl).pathname.replace(/[^/]+$/, "voo-conversation-b");
    await provider.evaluate(path => history.pushState({}, "", path), otherPath);
    const waitForCanvas = async (session) => {
      const frame = await provider.waitForEvent("framenavigated", {
        predicate: frame => new URL(frame.url()).searchParams.get("chatSession") === session,
        timeout: 12000,
      });
      await frame.waitForFunction(() => !!window.__vooEditor);
      return frame;
    };
    const originalSession = new URL(embedded.url()).searchParams.get("chatSession");
    const otherFrame = waitForCanvas(originalSession.replace(/^(chatgpt|gemini)-.*$/, "$1-voo-conversation-b"));
    await toggle.click();
    const other = await otherFrame;
    await other.waitForTimeout(1700);
    assert.equal(await other.evaluate(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "image").length), 0);
    const returned = waitForCanvas(originalSession);
    await provider.evaluate(url => history.pushState({}, "", url), originalUrl);
    const restored = await returned;
    await restored.waitForFunction(id => window.__vooEditor.getDocument().nodes.some(n => n.id === id && n.name === "Edited in this conversation"), editedId);
    assert.equal(await restored.evaluate(() => window.__vooEditor.getDocument().nodes.filter(n => n.kind === "image").length), 3);
    console.log(`PASS conversation images, route isolation, restored edit and deduplication on ${new URL(originalUrl).hostname}`);
    console.log(`PASS hover reveal, right-edge docking, auto-hide, pin and preserved canvas on ${new URL(originalUrl).hostname}`);
  }
} finally {
  await context?.close();
  await rm(temp, { recursive: true, force: true });
}
