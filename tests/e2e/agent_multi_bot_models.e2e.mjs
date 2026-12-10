// Two editor windows, two Design Bots and two different models.
// Usage: node tests/e2e/agent_multi_bot_models.e2e.mjs
// Cloud models are mocked through the local fallback catalog and a routed
// /v1/ai/models response: no model is called and no credits are spent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startEditorBrowserServer } from "./editor-browser-server.mjs";

const SHARED_MODELS = Object.freeze({
  general: "credits::voo-trial",
  designer: "credits::deepseek-v4-flash",
});
const NEXT_MODELS = Object.freeze({
  general: "credits::gpt-6-luna",
  designer: "credits::qwen4-max",
});
const MOCK_USER = {
  id: "qa-user",
  name: "QA",
  email: "",
  avatarUrl: "",
  bio: "",
  badge: "Creator",
  role: "user",
  isLoggedIn: true,
  createdAt: 1,
};
const MOCK_CATALOG = {
  items: [
    { id: "voo-trial", label: "Test Model", kind: "text", upstream: "opencode" },
    { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", kind: "text", upstream: "deepseek" },
    { id: "gpt-6-luna", label: "GPT-6 Luna", kind: "text", upstream: "openai" },
    { id: "qwen4-max", label: "Qwen4 Max", kind: "text", upstream: "dashscope" },
  ],
  updatedAt: "2026-12-11T00:00:00Z",
};

const environment = await startEditorBrowserServer();
const { origin } = environment;
let browser;
const pageErrors = [];

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return chromium.launch({ headless: true });
  }
}

/** One window: own storage, one active bot, mocked cloud catalog. */
async function openWindow(botId) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.route("https://voo.run/**", (route) =>
    route.request().url().includes("/v1/ai/models")
      ? route.fulfill({ json: MOCK_CATALOG })
      : route.fulfill({ status: 404, body: "" }),
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("404")) {
      pageErrors.push(message.text());
    }
  });
  await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.evaluate(({ models, botId, user }) => {
    localStorage.setItem("agent.modelByBot", JSON.stringify(models));
    localStorage.setItem("voo.agent.activePersonaId", botId);
    localStorage.setItem("voo.agent.dockBotIds", JSON.stringify([botId]));
    localStorage.setItem("voo.user.account", JSON.stringify(user));
  }, { models: SHARED_MODELS, botId, user: MOCK_USER });
  await page.reload({ waitUntil: "domcontentloaded" });
  await openEditorAndPanel(page);
  return { context, page };
}

async function openEditorAndPanel(page) {
  const newButton = page.getByRole("button", { name: "New", exact: true });
  if (await newButton.count()) await newButton.click();
  await page.waitForFunction(() => Boolean(window.__vooEditor), null, { timeout: 90000 });
  await page.waitForTimeout(2000);
  if (!(await page.locator('[data-testid="agent-panel"]').count())) {
    await page.locator('[data-testid="design-bot-fab"]').click();
  }
  await page.locator('[data-testid="agent-composer-model-pill"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
}

const panelModel = (page) =>
  page.locator('[data-testid="agent-composer-model-pill"]').getAttribute("title");

const setActiveBot = (page, botId) =>
  page.evaluate(async (id) => {
    const { setActiveDesignBot } = await import("/src/shared/agent_persona.js");
    setActiveDesignBot(id);
  }, botId);

const setModel = (page, botId, modelId) =>
  page.evaluate(async ({ botId: id, modelId: model }) => {
    const { setModelForBot } = await import("/src/canvas/agent/agent-model-selection.js");
    await setModelForBot(id, model);
  }, { botId, modelId });

const layerNames = (page) =>
  page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => node.name));


/**
 * Cross-bot handoff on one document: Voo creates a shape, Hex reads it with
 * inspect_layer_tree/find_layers, recolours it, both bots see the result and
 * one undo restores the original colour.
 */
async function runCrossBotHandoff(page) {
  await setActiveBot(page, "general");
  const created = await page.evaluate(async () => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const result = await executeCanvasTool(
      "create_shape",
      { kind: "ellipse", x: 140, y: 140, width: 64, height: 64, fill: "#3b82f6", name: "Handoff-dot" },
      { editor },
    );
    return { result, id: result.layerId ?? result.id };
  });
  assert.ok(created.id, "Voo should create a shape");

  await setActiveBot(page, "designer");
  await page.waitForTimeout(800);
  const readByHex = await page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const tree = await executeCanvasTool("inspect_layer_tree", { layerId: id }, { editor });
    const found = await executeCanvasTool("find_layers", { name: "Handoff-dot" }, { editor });
    return { count: tree.totalCount, ids: found.layers.map((layer) => layer.id) };
  }, created.id);
  assert.equal(readByHex.count, 1, "Hex should see one layer in the shared document");
  assert.deepEqual(readByHex.ids, [created.id], "Hex should find Voo's layer by name");

  const mutated = await page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const result = await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#ef4444" } }, { editor });
    return { result, fill: editor.getNode(id)?.fill };
  }, created.id);
  assert.equal(mutated.result?.ok, true, "Hex should recolour the layer");
  assert.equal(mutated.fill, "#ef4444");

  const readFills = (id) => page.evaluate(async (layerId) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const tree = await executeCanvasTool("inspect_layer_tree", { layerId }, { editor });
    return tree.root?.fills ?? [];
  }, id);

  for (const botId of ["general", "designer"]) {
    await setActiveBot(page, botId);
    await page.waitForTimeout(600);
    assert.deepEqual(await readFills(created.id), ["#ef4444"], `${botId} should see the final colour`);
  }

  await page.evaluate(async () => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    await executeCanvasTool("undo", {}, { editor: resolveToolEditor() });
  });
  for (const botId of ["general", "designer"]) {
    await setActiveBot(page, botId);
    await page.waitForTimeout(600);
    assert.deepEqual(await readFills(created.id), ["#3b82f6"], `${botId} should see the undone colour`);
  }
  console.log("PASS cross-bot handoff: Hex read and recoloured Voo's shape, one undo restored it");
}

try {
  browser = await launchBrowser();
  const windowA = await openWindow("general");
  const windowB = await openWindow("designer");

  // 1. Each panel shows the model of its own bot from the same stored map.
  assert.equal(await panelModel(windowA.page), SHARED_MODELS.general, "window A should show Voo's model");
  assert.equal(await panelModel(windowB.page), SHARED_MODELS.designer, "window B should show Hex's model");
  console.log(`PASS each panel shows its own model: A=${await panelModel(windowA.page)} B=${await panelModel(windowB.page)}`);

  // 2. Switching bots inside one window switches the model too.
  await setActiveBot(windowA.page, "designer");
  await windowA.page.waitForTimeout(1200);
  assert.equal(await panelModel(windowA.page), SHARED_MODELS.designer, "window A should follow the active bot");
  await setActiveBot(windowA.page, "general");
  await windowA.page.waitForTimeout(1200);
  assert.equal(await panelModel(windowA.page), SHARED_MODELS.general, "window A should switch back");
  console.log("PASS switching bots in one window switches the panel model");

  // 3. A canvas tool call from window A edits A's document, never B's.
  const created = await windowA.page.evaluate(async () => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const result = await executeCanvasTool(
      "create_shape",
      { kind: "rect", x: 40, y: 40, width: 80, height: 60, fill: "#ff0000", name: "BotA-only" },
      { editor },
    );
    return { result, names: editor.getDocument().nodes.map((node) => node.name) };
  });
  assert.equal(created.result?.ok, true);
  assert.ok(created.names.includes("BotA-only"), "window A document should contain the new layer");
  assert.ok(!(await layerNames(windowB.page)).includes("BotA-only"), "window B document must not change");
  console.log("PASS canvas tool edits window A only");

  // 4. Both models survive a reload after being changed in their own window.
  await setModel(windowA.page, "general", NEXT_MODELS.general);
  await setModel(windowB.page, "designer", NEXT_MODELS.designer);
  for (const { page } of [windowA, windowB]) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await openEditorAndPanel(page);
  }
  assert.equal(await panelModel(windowA.page), NEXT_MODELS.general, "window A model should survive reload");
  assert.equal(await panelModel(windowB.page), NEXT_MODELS.designer, "window B model should survive reload");
  console.log(`PASS models survive reload: A=${await panelModel(windowA.page)} B=${await panelModel(windowB.page)}`);

  // 5. Cross-bot handoff on the same document.
  await runCrossBotHandoff(windowA.page);

  assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("\n")}`);
  console.log("agent_multi_bot_models: PASS");
} finally {
  await browser?.close();
  await environment.close();
}
