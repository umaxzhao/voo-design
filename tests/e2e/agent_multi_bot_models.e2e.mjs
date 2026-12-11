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
  const ready = () => page.evaluate(() => Boolean(window.__vooEditor));
  if (!(await ready())) {
    const newButton = page.getByRole("button", { name: "New", exact: true });
    if (await newButton.isVisible().catch(() => false)) {
      await newButton.click({ timeout: 60000 });
    } else {
      // Narrow layouts hide New behind the project switcher; open the
      // workspace through the same store action the welcome screen uses.
      await page.evaluate(async () => {
        const { useDesignStore } = await import("/src/store/design_store.js");
        const store = useDesignStore.getState();
        if (store?.welcomeOpen) store.newVooProject?.({ label: "QA" });
        else store?.setWelcomeOpen?.(false);
      });
    }
  }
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

/**
 * Both bots edit at once: two tool calls are fired without awaiting the first.
 * Pins what the editor actually does: concurrent edits on different properties
 * both survive (no conflict prompt), concurrent creates both land, and two
 * writes to the same property end with one value (last writer wins).
 */
async function runConcurrentBotEdits(page) {
  const targetId = await page.evaluate(async () => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const editor = resolveToolEditor();
    const base = await executeCanvasTool(
      "create_shape",
      { kind: "rect", x: 200, y: 500, width: 70, height: 70, fill: "#3b82f6", name: "Race-target" },
      { editor },
    );
    return base.layerId ?? base.id;
  });

  // Fire both without awaiting the first: A recolours, B moves.
  const styleCall = page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    return executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#ef4444" } }, { editor: resolveToolEditor() });
  }, targetId);
  const layoutCall = page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    return executeCanvasTool("mutate_layer_layout", { layerId: id, patch: { x: 520 } }, { editor: resolveToolEditor() });
  }, targetId);
  const settledEdits = await Promise.allSettled([styleCall, layoutCall]);
  for (const settled of settledEdits) {
    assert.equal(settled.status, "fulfilled", "concurrent edit should not reject");
    assert.equal(settled.value?.ok, true, "concurrent edit should not report a conflict");
  }
  const merged = await page.evaluate((id) => {
    const node = window.__vooEditor.getNode(id);
    return { fill: node?.fill, x: node?.x };
  }, targetId);
  assert.deepEqual(merged, { fill: "#ef4444", x: 520 }, "both concurrent changes should be present");

  // Two creates fired together both land.
  const createCall = (args) => page.evaluate(async (shape) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    return executeCanvasTool("create_shape", shape, { editor: resolveToolEditor() });
  }, args);
  const settledCreates = await Promise.allSettled([
    createCall({ kind: "ellipse", x: 40, y: 620, width: 30, height: 30, fill: "#22c55e", name: "Race-Voo" }),
    createCall({ kind: "ellipse", x: 90, y: 620, width: 30, height: 30, fill: "#f59e0b", name: "Race-Hex" }),
  ]);
  assert.ok(settledCreates.every((settled) => settled.status === "fulfilled" && settled.value?.ok));
  const names = await layerNames(page);
  assert.ok(names.includes("Race-Voo") && names.includes("Race-Hex"), "both concurrent creates should land");

  // Same property from two bots that captured the same base: the second write
  // must report a stale base instead of silently overwriting the first.
  const guarded = await page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const { readDocumentRevision } = await import("/src/canvas/agent/document_revision.js");
    const editor = resolveToolEditor();
    const base = readDocumentRevision(editor);
    const vooContext = { editor, documentRevision: base };
    const hexContext = { editor, documentRevision: base };
    await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#ef4444" } }, vooContext);
    const entriesBeforeConflict = editor.getHistoryEntries().length;
    let conflict = null;
    try {
      await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#22c55e" } }, hexContext);
    } catch (error) {
      conflict = { code: error.code, message: error.message };
    }
    const afterConflict = editor.getNode(id)?.fill;
    const entriesAfterConflict = editor.getHistoryEntries().length;
    const actualRevision = hexContext.documentRevision;
    await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#22c55e" } }, hexContext);
    const entriesAfterRetry = editor.getHistoryEntries().length;
    // One undo goes back to the state before the retried write, not to a
    // duplicate entry left by the rejected attempt.
    await executeCanvasTool("undo", {}, { editor });
    const afterUndo = editor.getNode(id)?.fill;
    const canRedo = Boolean(editor.canRedo?.());
    await executeCanvasTool("redo", {}, { editor });
    return {
      base, conflict, afterConflict, actualRevision,
      entriesBeforeConflict, entriesAfterConflict, entriesAfterRetry,
      afterUndo, canRedo, afterRedo: editor.getNode(id)?.fill, final: editor.getNode(id)?.fill,
    };
  }, targetId);
  assert.equal(guarded.conflict?.code, "agentStaleDocument", "the second bot should get a readable conflict");
  assert.match(guarded.conflict?.message ?? "", /Re-inspect the layer tree/);
  assert.equal(guarded.afterConflict, "#ef4444", "the conflicting write must not overwrite");
  assert.equal(guarded.final, "#22c55e", "the retry after the conflict should apply");
  assert.equal(guarded.entriesAfterConflict, guarded.entriesBeforeConflict, "the rejected write must not add a history entry");
  assert.equal(guarded.entriesAfterRetry, guarded.entriesBeforeConflict + 1, "the retry should add exactly one history entry");
  assert.equal(guarded.afterUndo, "#ef4444", "one undo should return to the state before the retried write");
  assert.equal(guarded.canRedo, true, "the retried write should still be redoable");
  assert.equal(guarded.afterRedo, "#22c55e", "redo should restore the retried write");

  const notice = page.locator('[data-testid="agent-stale-document-notice"]');
  await notice.waitFor({ timeout: 5000 });
  assert.equal(await notice.getAttribute("data-revision"), guarded.actualRevision);
  assert.match(await notice.innerText(), /document changed|文档已被其他窗口修改/i);
  await notice.getByRole("button").click();
  await notice.waitFor({ state: "detached", timeout: 5000 });

  // A save from this same window is not a stale base: revision stays put and
  // the next mutation in the turn goes through without a notice.
  const ownSave = await page.evaluate(async (id) => {
    const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
    const { readDocumentRevision } = await import("/src/canvas/agent/document_revision.js");
    const editor = resolveToolEditor();
    const base = readDocumentRevision(editor);
    editor.markApplied?.();
    editor.commitEditorDocument?.({ message: "Manual save" });
    const afterSave = readDocumentRevision(editor);
    let conflict = null;
    try {
      await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { opacity: 0.9 } }, { editor, documentRevision: base });
    } catch (error) {
      conflict = error.code;
    }
    return { base, afterSave, conflict, opacity: editor.getNode(id)?.opacity };
  }, targetId);
  assert.equal(ownSave.afterSave, ownSave.base, "a same-window save should not move the revision");
  assert.equal(ownSave.conflict, null, "a same-window save must not report a conflict");
  assert.equal(ownSave.opacity, 0.9);
  assert.equal(await page.locator('[data-testid="agent-stale-document-notice"]').count(), 0, "an own save must not show the stale notice");
  console.log("PASS concurrent edits: both changes present, both creates landed, stale base reported with a dismissible notice and one clean undo entry");
}

/**
 * The stale-document notice on a 390px viewport: polite live region, no focus
 * steal, readable without horizontal clipping, labelled dismiss button and a
 * single notice when several conflicts arrive.
 */
async function runStaleNoticeAccessibility(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);

    const targetId = await page.evaluate(async () => {
      const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
      const editor = resolveToolEditor();
      const result = await executeCanvasTool(
        "create_shape",
        { kind: "rect", x: 40, y: 40, width: 60, height: 60, fill: "#3b82f6", name: "A11y-target" },
        { editor },
      );
      return result.layerId ?? result.id;
    });

    const focusBefore = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
    const conflict = await page.evaluate(async (id) => {
      const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
      const { readDocumentRevision } = await import("/src/canvas/agent/document_revision.js");
      const editor = resolveToolEditor();
      const base = readDocumentRevision(editor);
      const vooContext = { editor, documentRevision: base };
      const hexContext = { editor, documentRevision: base };
      await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#ef4444" } }, vooContext);
      try {
        await executeCanvasTool("mutate_layer_style", { layerId: id, patch: { fill: "#22c55e" } }, hexContext);
        return { code: null, actualRevision: hexContext.documentRevision };
      } catch (error) {
        return { code: error.code, actualRevision: hexContext.documentRevision };
      }
    }, targetId);
    assert.equal(conflict.code, "agentStaleDocument");

    const notice = page.locator('[data-testid="agent-stale-document-notice"]');
    await notice.waitFor({ timeout: 5000 });
    assert.equal(await notice.count(), 1);
    const a11y = await notice.evaluate((element) => {
      const button = element.querySelector("button");
      const text = element.querySelector("span");
      const box = element.getBoundingClientRect();
      return {
        role: element.getAttribute("role"),
        live: element.getAttribute("aria-live"),
        atomic: element.getAttribute("aria-atomic"),
        revision: element.getAttribute("data-revision"),
        dismissLabel: button?.getAttribute("aria-label") ?? "",
        buttonVisible: Boolean(button && button.getBoundingClientRect().width > 0),
        box: { x: box.x, width: box.width, height: box.height },
        textClipped: text ? text.scrollWidth > text.clientWidth + 1 : true,
        textHeight: text?.getBoundingClientRect().height ?? 0,
      };
    });
    assert.equal(a11y.role, "status");
    assert.equal(a11y.live, "polite");
    assert.equal(a11y.atomic, "true");
    assert.equal(a11y.revision, conflict.actualRevision);
    assert.ok(a11y.dismissLabel, "dismiss button should be labelled");
    assert.ok(a11y.buttonVisible, "dismiss button should be visible");
    assert.ok(a11y.box.x >= 0 && a11y.box.x + a11y.box.width <= 390.5, `notice should fit 390px, got ${JSON.stringify(a11y.box)}`);
    assert.equal(a11y.textClipped, false, "notice text should wrap instead of clipping");
    const focusAfter = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
    assert.equal(focusAfter, focusBefore, "the notice must not steal focus");

    // Several conflicts replace each other instead of stacking.
    await page.evaluate(() => {
      for (const actualRevision of ["h_many_1", "h_many_2", "h_many_3"]) {
        window.dispatchEvent(new CustomEvent("voo:agent-stale-document", { detail: { expectedRevision: "h_base", actualRevision } }));
      }
    });
    await page.waitForTimeout(300);
    assert.equal(await notice.count(), 1, "conflicts must not stack notices");
    assert.equal(await notice.getAttribute("data-revision"), "h_many_3");

    await notice.getByRole("button").click();
    await notice.waitFor({ state: "detached", timeout: 5000 });
    console.log(`PASS stale notice accessibility at 390px: role=status aria-live=polite, no focus steal, labelled dismiss, single notice (${a11y.box.width}px wide)`);
  } finally {
    await context.close();
  }
}

/** Unsend text must survive closing the tab, even with a notice pending. */
async function runDraftRecovery(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    let page = await context.newPage();
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent("voo:agent-stale-document", { detail: { expectedRevision: "h_base", actualRevision: "h_conflict" } }));
    });
    await page.locator('[data-testid="agent-stale-document-notice"]').waitFor({ timeout: 5000 });
    const draft = `unsent draft ${Date.now()}`;
    await page.locator('[data-testid="agent-panel"] textarea').fill(draft);
    await page.waitForTimeout(300);
    await page.close();

    page = await context.newPage();
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);
    const restored = await page.locator('[data-testid="agent-panel"] textarea').inputValue();
    assert.equal(restored, draft, "the composer draft should survive closing the tab");
    await page.locator('[data-testid="agent-panel"] textarea').fill("");
    console.log("PASS draft survives closing the tab while a conflict notice is pending");
  } finally {
    await context.close();
  }
}

/** Two bots keep two drafts; a successful send clears only the sender's. */
async function runDraftIsolation(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    await context.addInitScript((user) => {
      localStorage.setItem("voo.auth.token", "qa-mock-token");
      localStorage.setItem("voo.credits.available", "true");
      localStorage.setItem("voo.user.account", JSON.stringify(user));
      localStorage.setItem("agent.modelByBot", JSON.stringify({ general: "credits::gpt-6-luna", designer: "credits::qwen4-max" }));
      localStorage.setItem("voo.agent.activePersonaId", "general");
      localStorage.setItem("voo.agent.dockBotIds", JSON.stringify(["general", "designer"]));
    }, MOCK_USER);
    await context.route("https://voo.run/**", (route) => route.fulfill({ status: 404, body: "" }));
    // Mock the cloud model: no credits are spent and the turn still completes.
    await context.route("https://voo.run/v1/ai/openai/**", (route) =>
      route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: 'data: {"id":"mock","choices":[{"index":0,"delta":{"content":"mock reply"}}]}\n\ndata: [DONE]\n\n',
      }),
    );

    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);
    const textarea = page.locator('[data-testid="agent-panel"] textarea');

    await textarea.fill("draft for Voo");
    await setActiveBot(page, "designer");
    await page.waitForTimeout(800);
    assert.equal(await textarea.inputValue(), "", "Hex starts without Voo's draft");
    await textarea.fill("draft for Hex");
    await setActiveBot(page, "general");
    await page.waitForTimeout(800);
    assert.equal(await textarea.inputValue(), "draft for Voo", "Voo keeps its own draft");
    await setActiveBot(page, "designer");
    await page.waitForTimeout(800);
    assert.equal(await textarea.inputValue(), "draft for Hex", "Hex keeps its own draft");
    await setActiveBot(page, "general");
    await page.waitForTimeout(800);

    await page.locator('[data-testid="agent-panel"] form button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]'), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const drafts = await page.evaluate(() => ({
      general: localStorage.getItem("voo.agent.composerDraft.general"),
      designer: localStorage.getItem("voo.agent.composerDraft.designer"),
    }));
    assert.equal(await textarea.inputValue(), "", "sending clears the composer");
    assert.equal(drafts.general, null, "sending clears only the sender's draft");
    assert.equal(drafts.designer, "draft for Hex", "the other bot keeps its draft");
    await setActiveBot(page, "designer");
    await page.waitForTimeout(800);
    assert.equal(await textarea.inputValue(), "draft for Hex");
    console.log("PASS per-bot drafts stay isolated and sending clears only the sender");
  } finally {
    await context.close();
  }
}

/**
 * One conversation, two bots: the session list is panel-level (no per-bot
 * namespace), so switching bots keeps the history while the canvas stays
 * shared. This pins that intended behaviour.
 */
async function runSharedHistory(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await context.addInitScript((user) => {
      localStorage.setItem("voo.auth.token", "qa-mock-token");
      localStorage.setItem("voo.credits.available", "true");
      localStorage.setItem("voo.user.account", JSON.stringify(user));
      localStorage.setItem("agent.modelByBot", JSON.stringify({ general: "credits::gpt-6-luna", designer: "credits::gpt-6-luna" }));
      localStorage.setItem("voo.agent.activePersonaId", "general");
      localStorage.setItem("voo.agent.dockBotIds", JSON.stringify(["general", "designer"]));
    }, MOCK_USER);
    await context.route("https://voo.run/**", (route) => route.fulfill({ status: 404, body: "" }));
    await context.route("https://voo.run/v1/ai/openai/**", (route) =>
      route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: 'data: {"id":"mock","choices":[{"index":0,"delta":{"content":"mock reply"}}]}\n\ndata: [DONE]\n\n',
      }),
    );

    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);
    const panel = page.locator('[data-testid="agent-panel"]');
    const textarea = panel.locator("textarea");
    const send = async (text) => {
      await textarea.fill(text);
      await panel.locator('form button[type="submit"]').click();
      await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]'), null, { timeout: 60000 });
      await page.waitForTimeout(400);
    };

    const composerBot = () => page.locator('[data-testid="agent-composer-bot-identity"]').getAttribute("data-bot-id");
    const badgeBotIds = () => page.locator('[data-testid="message-bot-badge"]').evaluateAll((badges) => badges.map((badge) => badge.getAttribute("data-bot-id")));

    await send("message from Voo");
    await setActiveBot(page, "designer");
    await page.waitForTimeout(800);
    assert.match(await panel.innerText(), /message from Voo/, "Hex sees the shared conversation");
    assert.equal(await composerBot(), "designer", "the composer names the bot that will answer");
    const vooBadge = page.locator('[data-testid="message-bot-badge"][data-bot-id="general"]').first();
    assert.equal(await vooBadge.count(), 1, "Voo's message keeps Voo as its author after switching");
    assert.match(await vooBadge.getAttribute("aria-label"), /Voo/);
    await send("message from Hex");
    const hexHistory = await panel.innerText();
    assert.match(hexHistory, /message from Voo/);
    assert.match(hexHistory, /message from Hex/);
    assert.ok((await badgeBotIds()).includes("designer"), "Hex's message is attributed to Hex");
    await setActiveBot(page, "general");
    await page.waitForTimeout(800);
    const vooHistory = await panel.innerText();
    assert.match(vooHistory, /message from Voo/);
    assert.match(vooHistory, /message from Hex/);
    assert.equal(await composerBot(), "general");
    assert.deepEqual([...new Set(await badgeBotIds())].sort(), ["designer", "general"], "authors do not change with the active bot");

    // The canvas is shared too: a layer created under Voo is visible to Hex.
    await page.evaluate(async () => {
      const { executeCanvasTool, resolveToolEditor } = await import("/src/canvas/agent/canvas_tools.js");
      await executeCanvasTool("create_shape", { kind: "rect", x: 30, y: 30, width: 40, height: 40, fill: "#3b82f6", name: "Shared-layer" }, { editor: resolveToolEditor() });
    });
    await setActiveBot(page, "designer");
    await page.waitForTimeout(800);
    const sharedLayer = await page.evaluate(() => window.__vooEditor.getDocument().nodes.some((node) => node.name === "Shared-layer"));
    assert.equal(sharedLayer, true, "the canvas is shared across bots");
    console.log("PASS conversation history is shared across bots while the canvas is shared too");
  } finally {
    await context.close();
  }
}

/** Attribution at 390px with a maximum-length custom bot name. */
const LONG_BOT_ID = "custom-bot-qa-long";
const LONG_BOT_NAME = "超长名称测试机器人用于验证归属标签在窄屏下能否干净截断而不溢出";

async function runAttributionNarrow(browser, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  try {
    await context.addInitScript(({ botId, botName }) => {
      localStorage.setItem("voo.agent.customPersonas", JSON.stringify([{
        id: botId,
        name: botName,
        desc: "QA",
        instructions: "",
        bot: { codename: botName, role: "QA", shape: "hexagon", color: "#FF6B00", eyeStyle: "square" },
      }]));
      localStorage.setItem("voo.agent.activePersonaId", botId);
      localStorage.setItem("voo.agent.dockBotIds", JSON.stringify([botId]));
      localStorage.setItem("agent.modelByBot", JSON.stringify({ [botId]: "credits::voo-trial" }));
      localStorage.setItem("voo_design_agent_sessions_v1", JSON.stringify([{
        id: "session_qa", title: "QA", createdAt: 1, updatedAt: 1, history: [],
        messages: [{ kind: "text", role: "assistant", content: "hello", botId }],
      }]));
    }, { botId: LONG_BOT_ID, botName: LONG_BOT_NAME });

    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);

    const measured = await page.evaluate((botId) => {
      const badge = document.querySelector(`[data-testid="message-bot-badge"][data-bot-id="${botId}"]`);
      const badgeName = badge?.querySelector("span");
      const avatar = badge?.querySelector("svg");
      const composer = document.querySelector('[data-testid="agent-composer-bot-identity"]');
      const composerName = composer?.querySelector("span");
      const panel = document.querySelector('[data-testid="agent-panel"]');
      const rect = (element) => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { x: box.x, right: box.right, width: box.width };
      };
      const style = (element) => {
        if (!element) return null;
        const computed = getComputedStyle(element);
        return { overflow: computed.overflow, textOverflow: computed.textOverflow, whiteSpace: computed.whiteSpace };
      };
      return {
        badgeAria: badge?.getAttribute("aria-label") ?? "",
        badgeText: badgeName?.textContent ?? "",
        badgeNameStyle: style(badgeName),
        badgeNameTruncated: badgeName ? badgeName.scrollWidth > badgeName.clientWidth : false,
        badgeBox: rect(badge),
        avatarWidth: avatar?.getBoundingClientRect().width ?? 0,
        composerAria: composer?.getAttribute("aria-label") ?? "",
        composerBox: rect(composer),
        composerNameStyle: style(composerName),
        composerNameTruncated: composerName ? composerName.scrollWidth > composerName.clientWidth : false,
        panelBox: rect(panel),
        panelOverflow: panel ? panel.scrollWidth - panel.clientWidth : null,
        overflowing: panel
          ? [...panel.querySelectorAll("*")]
              .map((element) => ({ element, box: element.getBoundingClientRect() }))
              .filter(({ box }) => box.right > rect(panel).right + 1 || box.width > rect(panel).width + 1)
              .slice(0, 8)
              .map(({ element, box }) => ({
                tag: element.tagName,
                testid: element.getAttribute("data-testid"),
                className: String(element.getAttribute("class") ?? "").slice(0, 80),
                right: Math.round(box.right),
                width: Math.round(box.width),
              }))
          : [],
        viewport: window.innerWidth,
      };
    }, LONG_BOT_ID);

    const expectedName = LONG_BOT_NAME.slice(0, 40);
    assert.match(measured.badgeAria, new RegExp(expectedName), "aria-label keeps the full name");
    assert.equal(measured.badgeNameStyle.textOverflow, "ellipsis");
    assert.equal(measured.badgeNameStyle.overflow, "hidden");
    assert.equal(measured.badgeNameStyle.whiteSpace, "nowrap");
    assert.equal(measured.badgeNameTruncated, true, "the codename should truncate");
    assert.ok(measured.avatarWidth > 0, "the avatar should stay visible");
    assert.ok(measured.badgeBox.right <= measured.panelBox.right + 0.5, "the badge should stay inside the panel");
    assert.match(measured.composerAria, new RegExp(expectedName), "the composer aria-label keeps the full name");
    assert.ok(measured.composerBox.x >= 0 && measured.composerBox.right <= measured.viewport + 0.5, `the composer indicator should stay in the viewport: ${JSON.stringify(measured.composerBox)}`);
    assert.equal(measured.composerNameStyle.textOverflow, "ellipsis");
    assert.equal(measured.composerNameTruncated, true, "the composer name should truncate");
    if (measured.panelOverflow > 1) console.log("OVERFLOW DIAG", JSON.stringify(measured.overflowing, null, 1));
    assert.ok(measured.panelOverflow <= 1, `the panel should not scroll horizontally: ${measured.panelOverflow}`);
    console.log(`PASS attribution at ${width}px: badge and composer truncate "${measured.badgeText.slice(0, 12)}…", aria keeps ${expectedName.length} chars`);
  } finally {
    await context.close();
  }
}

/** The welcome-page model picker with a long model name at a narrow width. */
async function runWelcomePickerNarrow(browser, width = 320) {
  const context = await browser.newContext({ viewport: { width, height: 700 } });
  try {
    await context.addInitScript(({ botId, botName, user }) => {
      localStorage.setItem("voo.user.account", JSON.stringify(user));
      localStorage.setItem("voo.agent.customPersonas", JSON.stringify([{
        id: botId, name: botName, desc: "QA", instructions: "",
        bot: { codename: botName, role: "QA", shape: "hexagon", color: "#FF6B00", eyeStyle: "square" },
      }]));
      localStorage.setItem("voo.agent.activePersonaId", botId);
      localStorage.setItem("voo.agent.dockBotIds", JSON.stringify([botId]));
      localStorage.setItem("agent.modelByBot", JSON.stringify({ [botId]: "credits::gemini-3.1-flash-lite" }));
    }, { botId: LONG_BOT_ID, botName: LONG_BOT_NAME, user: MOCK_USER });
    await context.route("https://voo.run/**", (route) =>
      route.request().url().includes("/v1/ai/models")
        ? route.fulfill({ json: { items: [
            { id: "voo-trial", label: "Test Model", kind: "text", upstream: "opencode" },
            { id: "gemini-3.1-flash-lite", label: LONG_BOT_NAME, kind: "text", upstream: "opencode", releaseDate: "2026-12-01" },
          ], updatedAt: "2026-12-11T00:00:00Z" } })
        : route.fulfill({ status: 404, body: "" }),
    );
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(4000);
    const trigger = page.locator('button[aria-label="Model"]').first();
    await trigger.waitFor({ timeout: 30000 });
    await trigger.click();
    await page.waitForTimeout(800);

    const measured = await page.evaluate((expected) => {
      const triggerElement = document.querySelector('button[aria-label="Model"]');
      const triggerLabel = triggerElement?.querySelector("span.truncate");
      const panel = document.querySelector('[role="listbox"]');
      const option = [...(panel?.querySelectorAll('[role="option"]') ?? [])]
        .find((entry) => entry.textContent?.includes(expected.slice(0, 8)));
      const optionLabel = option?.querySelector("span.truncate");
      const box = (element) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: rect.x, right: rect.right, width: rect.width };
      };
      return {
        triggerAria: triggerElement?.getAttribute("aria-label") ?? "",
        triggerHaspopup: triggerElement?.getAttribute("aria-haspopup") ?? "",
        triggerBox: box(triggerElement),
        triggerText: triggerLabel?.textContent ?? "",
        triggerTruncated: triggerLabel ? triggerLabel.scrollWidth > triggerLabel.clientWidth : false,
        triggerTextOverflow: triggerLabel ? getComputedStyle(triggerLabel).textOverflow : "",
        panelAria: panel?.getAttribute("aria-label") ?? "",
        panelBox: box(panel),
        optionText: optionLabel?.textContent ?? "",
        optionTruncated: optionLabel ? optionLabel.scrollWidth > optionLabel.clientWidth : false,
        optionTextOverflow: optionLabel ? getComputedStyle(optionLabel).textOverflow : "",
        viewport: window.innerWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    }, LONG_BOT_NAME);

    assert.equal(measured.triggerAria, "Model");
    assert.equal(measured.triggerHaspopup, "listbox");
    assert.equal(measured.triggerTextOverflow, "ellipsis");
    assert.equal(measured.triggerTruncated, true, "the selected long name should truncate in the trigger");
    assert.ok(measured.triggerBox.right <= measured.viewport + 0.5 && measured.triggerBox.x >= 0);
    assert.equal(measured.panelAria, "Model");
    assert.ok(measured.panelBox.x >= 0 && measured.panelBox.right <= measured.viewport + 0.5, `panel should fit: ${JSON.stringify(measured.panelBox)}`);
    assert.equal(measured.optionText, LONG_BOT_NAME.slice(0, 40), "the option keeps the full name in the DOM");
    assert.equal(measured.optionTextOverflow, "ellipsis");
    assert.ok(measured.pageOverflow <= 1, `the welcome page should not scroll horizontally: ${measured.pageOverflow}`);
    console.log(`PASS welcome model picker at ${width}px: trigger and option truncate, full name kept, no overflow`);
  } finally {
    await context.close();
  }
}

/** Enter/Shift+Enter/Escape/Cmd+K and focus return, against a mocked model. */
async function runKeyboardModel(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await context.addInitScript((user) => {
      localStorage.setItem("voo.auth.token", "qa-mock-token");
      localStorage.setItem("voo.credits.available", "true");
      localStorage.setItem("voo.user.account", JSON.stringify(user));
      localStorage.setItem("agent.modelByBot", JSON.stringify({ general: "credits::gpt-6-luna" }));
      localStorage.setItem("voo.agent.activePersonaId", "general");
      localStorage.setItem("voo.agent.dockBotIds", JSON.stringify(["general"]));
    }, MOCK_USER);
    await context.route("https://voo.run/**", (route) => route.fulfill({ status: 404, body: "" }));
    let mockReplies = 0;
    await context.route("https://voo.run/v1/ai/openai/**", async (route) => {
      // Keep the turn running long enough to exercise Escape.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      mockReplies += 1;
      if (mockReplies === 4) {
        await route.fulfill({ status: 500, headers: { "content-type": "application/json" }, body: '{"error":"mock failure"}' });
        return;
      }
      const reply = mockReplies === 1 ? "mock reply" : `mock reply ${mockReplies}`;
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: `data: {"id":"mock","choices":[{"index":0,"delta":{"content":"${reply}"}}]}\n\ndata: [DONE]\n\n`,
      }).catch(() => {});
    });

    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);
    const panel = page.locator('[data-testid="agent-panel"]');
    const textarea = panel.locator("textarea");
    const cancel = page.locator('[data-testid="agent-cancel"]');
    const focusedTag = () => page.evaluate(() => document.activeElement?.tagName ?? "");

    // Shift+Enter keeps a newline and does not send.
    await textarea.click();
    await textarea.type("line one");
    await page.keyboard.press("Shift+Enter");
    await textarea.type("line two");
    assert.equal(await textarea.inputValue(), "line one\nline two");
    assert.equal(await cancel.count(), 0, "Shift+Enter must not send");

    // Cmd+K focuses the composer from elsewhere in the panel.
    // Chrome reserves the real Cmd/Ctrl+K for its address bar, so the page
    // handler is exercised with a dispatched event (it is not reserved in the
    // desktop shell).
    for (const modifier of ["metaKey", "ctrlKey"]) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.evaluate((modifierName) => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", [modifierName]: true, bubbles: true, cancelable: true }));
      }, modifier);
      assert.equal(await focusedTag(), "TEXTAREA", `${modifier}+K should focus the composer`);
    }

    // Enter sends, and focus comes back after the reply.
    await textarea.fill("keyboard send");
    await page.keyboard.press("Enter");
    await cancel.waitFor({ timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]'), null, { timeout: 60000 });
    await page.waitForTimeout(400);
    assert.match(await panel.innerText(), /mock reply/);
    assert.equal(await focusedTag(), "TEXTAREA", "focus should return to the composer after a reply");

    // Copy is reachable by keyboard and announces politely.
    const copyButton = page.locator('[data-testid="assistant-message-copy"]').last();
    await page.evaluate(() => {
      window.__copied = null;
      const writeText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
      if (!navigator.clipboard || !writeText) return;
      navigator.clipboard.writeText = async (text) => {
        window.__copied = text;
        return writeText(text);
      };
    });
    await copyButton.focus();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "assistant-message-copy");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const status = [...document.querySelectorAll('[data-testid="assistant-copy-status"]')].pop();
      return status?.getAttribute("data-status") === "copied";
    }, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__copied), "mock reply");

    // Retry replaces the last answer in place instead of appending a new turn.
    const canvasHistoryBefore = await page.evaluate(() => window.__vooEditor.getHistoryEntries().length);
    await page.locator('[data-testid="assistant-message-retry"]').last().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]'), null, { timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="agent-panel"]')?.innerText.includes("mock reply 2"), null, { timeout: 30000 });
    const retried = await page.evaluate(() => {
      const session = JSON.parse(localStorage.getItem("voo_design_agent_sessions_v1") || "[]")[0];
      return {
        text: (session?.messages ?? []).filter((item) => item.kind === "text").map((item) => [item.role, item.content]),
        historyRoles: (session?.history ?? []).map((entry) => entry.role),
        canvasHistory: window.__vooEditor.getHistoryEntries().length,
      };
    });
    assert.deepEqual(retried.text, [["user", "keyboard send"], ["assistant", "mock reply 2"]], "the answer is replaced, not appended");
    assert.deepEqual(retried.historyRoles, ["user", "assistant"], "conversation history keeps one pair");
    assert.ok(retried.canvasHistory - canvasHistoryBefore <= 1, "a retry is at most one canvas undo step");

    // Edit the last user prompt and resend it in place.
    const canvasHistoryBeforeEdit = await page.evaluate(() => window.__vooEditor.getHistoryEntries().length);
    const readSession = () => page.evaluate(() => {
      const session = JSON.parse(localStorage.getItem("voo_design_agent_sessions_v1") || "[]")[0];
      return {
        text: (session?.messages ?? []).filter((item) => item.kind === "text").map((item) => [item.role, item.content]),
        historyRoles: (session?.history ?? []).map((entry) => entry.role),
        canvasHistory: window.__vooEditor.getHistoryEntries().length,
      };
    });
    const editButton = page.locator('[data-testid="user-message-edit"]').last();
    await editButton.click();
    const editInput = page.locator('[data-testid="user-message-edit-input"]');
    assert.equal(await editInput.inputValue(), "keyboard send");
    await editInput.fill("keyboard send edited");
    await page.locator('[data-testid="user-message-edit-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]') && document.querySelector('[data-testid="agent-panel"]')?.innerText.includes("mock reply 3"), null, { timeout: 60000 });
    const edited = await readSession();
    assert.deepEqual(edited.text, [["user", "keyboard send edited"], ["assistant", "mock reply 3"]], "the edited prompt replaces the old pair");
    assert.deepEqual(edited.historyRoles, ["user", "assistant"]);
    assert.ok(edited.canvasHistory - canvasHistoryBeforeEdit <= 1, "an edited resend is at most one canvas undo step");

    // A failed edit restores both the prompt and the answer.
    await page.locator('[data-testid="user-message-edit"]').last().click();
    await editInput.fill("this edit will fail");
    await page.locator('[data-testid="user-message-edit-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="agent-cancel"]'), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const afterFailedEdit = await panel.innerText();
    assert.match(afterFailedEdit, /keyboard send edited/, "the previous prompt is restored");
    assert.match(afterFailedEdit, /mock reply 3/, "the previous answer is restored");
    assert.doesNotMatch(afterFailedEdit, /this edit will fail/);
    const restored = await readSession();
    assert.deepEqual(restored.text, [["user", "keyboard send edited"], ["assistant", "mock reply 3"]]);
    assert.deepEqual(restored.historyRoles, ["user", "assistant"]);

    // Up/Down recall: only at the caret edges, and the draft comes back down.
    await textarea.fill("my draft");
    await page.keyboard.press("ArrowUp");
    assert.equal(await textarea.inputValue(), "my draft", "Up at the end must not recall");
    await page.keyboard.press("ArrowUp");
    assert.equal(await textarea.inputValue(), "keyboard send edited", "Up at the start recalls the last prompt");
    await page.keyboard.press("ArrowDown");
    assert.equal(await textarea.inputValue(), "my draft", "Down restores the draft");
    await textarea.fill("");

    // Escape cancels a running turn instead of closing the panel.
    await textarea.fill("cancel this one");
    await page.keyboard.press("Enter");
    await cancel.waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await cancel.waitFor({ state: "detached", timeout: 5000 });
    await page.waitForTimeout(1600);
    assert.match(await panel.innerText(), /Cancelled/i, "the turn should be reported as cancelled");
    assert.equal(await panel.count(), 1, "Escape during a turn must not close the panel");

    // Escape when idle closes the panel.
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached", timeout: 5000 });
    console.log("PASS keyboard model: Enter sends, Shift+Enter newlines, copy announces, retry/edit replace, Up/Down recall, Escape cancels/closes, Cmd+K and reply focus");
  } finally {
    await context.close();
  }
}

/** Conversations list: search, rename, delete confirmation, keyboard paths. */
async function runConversationManagement(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    await context.addInitScript(() => {
      localStorage.setItem("voo_design_agent_sessions_v1", JSON.stringify([
        { id: "qa-s1", title: "Alpha design", createdAt: 1, updatedAt: 3, messages: [], history: [] },
        { id: "qa-s2", title: "Beta poster", createdAt: 2, updatedAt: 2, messages: [], history: [] },
        { id: "qa-s3", title: "Gamma layout", createdAt: 3, updatedAt: 1, messages: [], history: [] },
      ]));
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);

    await page.getByRole("button", { name: "Conversations" }).click();
    const list = page.locator('[data-testid="agent-session-history"]');
    await list.waitFor({ timeout: 10000 });
    const opens = page.locator('[data-testid="agent-session-open"]');
    assert.equal(await opens.count(), 3);

    // Search filters, reports no matches and clears.
    const search = page.locator('[data-testid="agent-session-search"]');
    await search.fill("beta");
    assert.equal(await opens.count(), 1);
    assert.match(await opens.first().innerText(), /Beta poster/);
    await search.fill("zzz");
    await page.locator('[data-testid="agent-session-no-matches"]').waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();
    assert.equal(await opens.count(), 3);

    // Rename with Enter; Escape cancels.
    await page.locator('[data-testid="agent-session-rename"]').nth(1).click();
    const renameInput = page.locator('[data-testid="agent-session-rename-input"]');
    assert.equal(await renameInput.inputValue(), "Beta poster");
    await renameInput.fill("Beta renamed");
    await renameInput.press("Enter");
    assert.match(await opens.nth(1).innerText(), /Beta renamed/);
    await page.locator('[data-testid="agent-session-rename"]').nth(0).click();
    await page.locator('[data-testid="agent-session-rename-input"]').press("Escape");
    assert.equal(await page.locator('[data-testid="agent-session-rename-input"]').count(), 0);

    // Delete asks first: Escape, cancel, then confirm.
    await page.locator('[data-testid="agent-session-delete"]').nth(2).click();
    const confirm = page.locator('[data-testid="agent-session-delete-confirm"]');
    await confirm.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "agent-session-delete-confirm-button");
    await page.keyboard.press("Escape");
    assert.equal(await confirm.count(), 0);
    assert.equal(await opens.count(), 3);
    await page.locator('[data-testid="agent-session-delete"]').nth(2).click();
    await page.locator('[data-testid="agent-session-delete-cancel"]').click();
    assert.equal(await opens.count(), 3);
    await page.locator('[data-testid="agent-session-delete"]').nth(2).click();
    await page.locator('[data-testid="agent-session-delete-confirm-button"]').click();
    assert.equal(await opens.count(), 2);
    const storedTitles = await page.evaluate(() => JSON.parse(localStorage.getItem("voo_design_agent_sessions_v1") || "[]").map((session) => session.title));
    assert.deepEqual(storedTitles, ["Alpha design", "Beta renamed"]);

    // Escape clears the query, then closes the list.
    await search.fill("alpha");
    await search.press("Escape");
    assert.equal(await search.inputValue(), "");
    assert.equal(await opens.count(), 2);
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached", timeout: 5000 });
    console.log("PASS conversation management: search, rename (Enter/Escape), delete with confirm (Escape/cancel/confirm)");
  } finally {
    await context.close();
  }
}

/** Conversations list at 390px with 100 sessions and very long titles. */
async function runConversationStress(browser, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  try {
    await context.addInitScript(() => {
      const longTitle = "超长会话标题用于验证在窄屏下的截断表现".repeat(3);
      const sessions = Array.from({ length: 100 }, (_, index) => ({
        id: `qa-bulk-${index}`,
        title: `${String(index).padStart(3, "0")} ${longTitle}`,
        createdAt: index,
        updatedAt: 100 - index,
        messages: [],
        history: [],
      }));
      localStorage.setItem("voo_design_agent_sessions_v1", JSON.stringify(sessions));
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
    await page.goto(`${origin}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(2500);
    await openEditorAndPanel(page);

    const startedAt = Date.now();
    await page.getByRole("button", { name: "Conversations" }).click();
    const list = page.locator('[data-testid="agent-session-history"]');
    await list.waitFor({ timeout: 10000 });
    const opens = page.locator('[data-testid="agent-session-open"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="agent-session-open"]').length === 100, null, { timeout: 15000 });
    const openMs = Date.now() - startedAt;
    assert.ok(openMs < 5000, `the 100-row list should open quickly, took ${openMs}ms`);

    const layout = await page.evaluate(() => {
      const listElement = document.querySelector('[data-testid="agent-session-history"]');
      const title = document.querySelector('[data-testid="agent-session-open"]');
      const listBox = listElement.getBoundingClientRect();
      const controls = [...listElement.querySelectorAll("button, input")]
        .filter((element) => element.getBoundingClientRect().width > 0)
        .map((element) => {
          const box = element.getBoundingClientRect();
          return { testid: element.getAttribute("data-testid"), tag: element.tagName, width: box.width, height: box.height };
        });
      const scrollStart = performance.now();
      listElement.scrollTop = listElement.scrollHeight;
      const scrollMs = performance.now() - scrollStart;
      const last = [...document.querySelectorAll('[data-testid="agent-session-open"]')].pop();
      const lastBox = last.getBoundingClientRect();
      return {
        viewport: window.innerWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        listBox: { left: listBox.left, right: listBox.right },
        titleTruncated: title.scrollWidth > title.clientWidth,
        titleEllipsis: getComputedStyle(title).textOverflow,
        scrollMs,
        scrollable: listElement.scrollHeight > listElement.clientHeight,
        lastVisible: lastBox.top < listBox.bottom && lastBox.bottom > listBox.top,
        tooSmall: controls.filter((control) => Math.min(control.width, control.height) < 43.5).slice(0, 8),
        controlCount: controls.length,
      };
    });
    assert.ok(layout.pageOverflow <= 1, `no horizontal page overflow, got ${layout.pageOverflow}`);
    assert.ok(layout.listBox.left >= 0 && layout.listBox.right <= layout.viewport + 0.5);
    assert.equal(layout.titleEllipsis, "ellipsis");
    assert.equal(layout.titleTruncated, true, "long titles should truncate");
    assert.equal(layout.scrollable, true);
    assert.ok(layout.scrollMs < 100, `scrolling should stay cheap, took ${layout.scrollMs}ms`);
    assert.equal(layout.lastVisible, true, "the last conversation should be reachable by scrolling");
    assert.deepEqual(layout.tooSmall, [], `controls below 44px: ${JSON.stringify(layout.tooSmall)}`);

    // Search over 100 rows, then clear it.
    const search = page.locator('[data-testid="agent-session-search"]');
    await search.fill("050");
    assert.equal(await opens.count(), 1);
    assert.match(await opens.first().innerText(), /^050 /);
    await search.fill("zzz");
    await page.locator('[data-testid="agent-session-no-matches"]').waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();
    assert.equal(await opens.count(), 100);

    // Rename and delete stay reachable at the top of the long list.
    await page.locator('[data-testid="agent-session-rename"]').first().click();
    const renameInput = page.locator('[data-testid="agent-session-rename-input"]');
    await renameInput.fill("Renamed at 390px");
    await renameInput.press("Enter");
    assert.match(await opens.first().innerText(), /Renamed at 390px/);
    await page.locator('[data-testid="agent-session-delete"]').first().click();
    const confirm = page.locator('[data-testid="agent-session-delete-confirm"]');
    await confirm.waitFor();
    const confirmSmall = await page.evaluate(() => [...document.querySelectorAll('[data-testid="agent-session-delete-confirm"] button')]
      .map((button) => ({ testid: button.getAttribute("data-testid"), height: button.getBoundingClientRect().height, width: button.getBoundingClientRect().width }))
      .filter((box) => Math.min(box.width, box.height) < 43.5));
    assert.deepEqual(confirmSmall, []);
    await page.locator('[data-testid="agent-session-delete-confirm-button"]').click();
    assert.equal(await opens.count(), 99);
    console.log(`PASS conversations at ${width}px x100: opens in ${openMs}ms, scroll ${layout.scrollMs.toFixed(1)}ms, truncation/search/rename/delete ok, ${layout.controlCount} controls >= 44px`);
  } finally {
    await context.close();
  }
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

  // 6. Both bots edit at the same time.
  await runConcurrentBotEdits(windowA.page);

  // 7. The conflict notice stays accessible on a narrow viewport.
  await runStaleNoticeAccessibility(browser);

  // 8. A pending-notice tab close keeps the composer draft.
  await runDraftRecovery(browser);

  // 9. Drafts are per bot, and a send clears only its own.
  await runDraftIsolation(browser);

  // 10. Conversation history is panel-level and shared across bots.
  await runSharedHistory(browser);

  // 11. Attribution at narrow widths with a maximum-length bot name.
  await runAttributionNarrow(browser, 390);
  await runAttributionNarrow(browser, 320);

  // 12. The welcome model picker with the same long name.
  await runWelcomePickerNarrow(browser, 320);

  // 13. The composer keyboard model.
  await runKeyboardModel(browser);

  // 14. Conversation management.
  await runConversationManagement(browser);

  // 15. Conversations list under stress at narrow widths.
  await runConversationStress(browser, 390);
  await runConversationStress(browser, 320);

  assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("\n")}`);
  console.log("agent_multi_bot_models: PASS");
} finally {
  await browser?.close();
  await environment.close();
}
