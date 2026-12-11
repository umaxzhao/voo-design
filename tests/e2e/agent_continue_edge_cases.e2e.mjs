// Continue edge cases: no partial -> no button; two stops -> continue the
// latest partial; continue after a model switch -> the new model is used.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  await page.evaluate(() => {
    window.__textListener = null;
    window.__advances = [];
    window.__fakeBridge = {
      isOpen: () => true,
      open: async () => true,
      close: () => {},
      onText: (listener) => { window.__textListener = listener; return () => { window.__textListener = null; }; },
      cancel: async () => {},
      advance: (options) => {
        window.__advances.push({ model: options.model, requestId: options.requestId });
        const n = window.__advances.length;
        const emit = (text, delay = 40) => setTimeout(() => window.__textListener?.({ requestId: options.requestId, text, offset: 0 }), delay);
        if (n === 1) return new Promise(() => {}); // no partial at all
        if (n === 2) { emit("first chunk "); return new Promise(() => {}); }
        if (n === 3) { emit("second chunk "); return new Promise(() => {}); }
        if (n === 4) return Promise.resolve({ ok: true, text: "tail after two stops", done: true });
        if (n === 5) { emit("third chunk "); return new Promise(() => {}); }
        if (n === 6) return Promise.resolve({ ok: true, text: "tail after switch", done: true });
        return Promise.resolve({ ok: true, text: "done", done: true });
      },
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  const stop = async () => {
    await page.getByTestId("agent-cancel").click();
    await page.waitForFunction(() => window.agentState() === false, null, { timeout: 3000 });
  };
  const start = async (text) => { await input.fill(text); await input.press("Enter"); await page.getByTestId("agent-cancel").waitFor(); };

  // A) Stop with no partial text: the continue button is hidden.
  await start("Draw nothing");
  await page.waitForTimeout(300);
  await stop();
  assert.equal(await page.getByTestId("agent-resume").count(), 0, "no partial -> no continue button");

  // B) Two stops in a row: continue resumes the LATEST partial.
  await start("Draw the first partial");
  await page.getByText("first chunk").first().waitFor({ timeout: 10000 });
  await stop();
  await start("Draw the second partial");
  await page.getByText("second chunk").first().waitFor({ timeout: 10000 });
  await stop();
  await page.getByTestId("agent-resume").click();
  await page.getByText("tail after two stops").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => window.agentState() === false, null, { timeout: 3000 });
  const afterTwoStops = await page.evaluate(() => {
    const sessions = JSON.parse(localStorage.getItem("voo_design_agent_sessions_v1") || "[]");
    return (sessions[0]?.messages ?? []).filter((item) => item.kind === "text" && item.role === "assistant").map((item) => item.content);
  });
  assert.ok(afterTwoStops.some((content) => /second chunk[\s\S]*tail after two stops/.test(content)), "continue merged into the latest partial");
  assert.ok(afterTwoStops.some((content) => content.includes("first chunk")), "the first partial is untouched");

  // C) Continue after switching model: the new model is used.
  await start("Draw a third partial");
  await page.getByText("third chunk").first().waitFor({ timeout: 10000 });
  await stop();
  const pill = page.getByTestId("agent-composer-model-pill");
  const current = (await pill.innerText()).trim();
  await pill.click();
  await page.waitForTimeout(600);
  const options = page.locator('[role="menuitemradio"]');
  let switched = null;
  for (let index = 0; index < await options.count(); index += 1) {
    const label = (await options.nth(index).innerText()).trim();
    if (label && label !== current) { await options.nth(index).click(); switched = label; break; }
  }
  assert.ok(switched, "another model was selectable");
  await page.waitForTimeout(400);
  await page.getByTestId("agent-resume").click();
  await page.getByText("tail after switch").waitFor({ timeout: 10000 });
  const lastAdvance = await page.evaluate(() => window.__advances.at(-1)?.model);
  const selected = await page.evaluate(() => JSON.parse(localStorage.getItem("agent.model") || '""'));
  assert.equal(lastAdvance, String(selected).replace(/^(credits|local)::/, ""), `the continuation used the switched model (${switched})`);

  console.log("Passed: empty partial hides continue, two stops continue the latest partial, model switch applies to continue");
}, { openDocument: false, mcpLink: false, preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    import { streamCliStep } from "/src/canvas/agent/cli_agent_step.js";
    export const customModelGroups = () => [];
    export async function resolveAgentProvider(selected) {
      (window.__providerModels ??= []).push(selected);
      const chosen = String(selected || "claude-opus-5-5").replace(/^(credits|local)::/, "");
      return { streamStep: streamCliStep, config: { model: "claude:" + chosen } };
    }` }));
  await page.route("**/src/canvas/components/agent-panel/web-cli-bridge.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "export function createWebCliBridge() { return window.__fakeBridge; }",
  }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
