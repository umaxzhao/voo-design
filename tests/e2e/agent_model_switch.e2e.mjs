// Switching the model mid-run: a stalled request is aborted and re-sent on the
// new model; a live run keeps going and the switch applies to the next message.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

process.env.VITE_MODEL_SWITCH_STALL_MS = "500";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  await page.evaluate(() => {
    window.__textListener = null;
    window.__advances = [];
    window.__cancelCalls = 0;
    window.__mode = "stalled";
    window.__fakeBridge = {
      isOpen: () => true,
      open: async () => true,
      close: () => {},
      onText: (listener) => { window.__textListener = listener; return () => { window.__textListener = null; }; },
      cancel: async (options) => {
        window.__cancelCalls += 1;
        (window.__cancelledRequestIds ??= []).push(options?.requestId);
      },
      advance: (options) => {
        window.__advances.push({ model: options.model, requestId: options.requestId });
        const n = window.__advances.length;
        if (n >= 4) return Promise.resolve({ ok: true, text: "Follow-up answered", done: true });
        if (window.__mode === "normal" && n === 3) {
          let i = 0;
          let streamed = "";
          const timer = setInterval(() => {
            i += 1;
            streamed += `working ${i} `;
            window.__textListener?.({ requestId: options.requestId, text: streamed, offset: 0 });
          }, 100);
          return new Promise((resolve) => setTimeout(() => {
            clearInterval(timer);
            resolve({ ok: true, text: n === 3 ? `${streamed}Normal run finished` : "Follow-up answered", done: true });
          }, n === 3 ? 1200 : 100));
        }
        if (n === 2) return Promise.resolve({ ok: true, text: "Second model answered", done: true });
        return new Promise(() => {});
      },
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  const switchModel = async () => {
    const pill = page.getByTestId("agent-composer-model-pill");
    const current = (await pill.innerText()).trim();
    await pill.click();
    await page.waitForTimeout(600);
    const options = page.locator('[role="menuitemradio"]');
    const count = await options.count();
    for (let index = 0; index < count; index += 1) {
      const label = (await options.nth(index).innerText()).trim();
      if (label && label !== current) {
        await options.nth(index).click();
        await page.waitForTimeout(300);
        return label;
      }
    }
    throw new Error("no other model option in the menu");
  };

  // 1) Stalled request: the switch aborts it and starts the new one.
  await input.fill("Draw a stalled request");
  await input.press("Enter");
  await page.getByTestId("agent-cancel").waitFor();
  await page.waitForTimeout(700);
  const switchedTo = await switchModel();
  await page.getByText("Second model answered").waitFor({ timeout: 15000 });
  const stalledResult = await page.evaluate(() => ({
    advances: window.__advances.map((entry) => entry.model),
    cancelCalls: window.__cancelCalls,
    cancelledFirstRequest: (window.__cancelledRequestIds ?? []).includes(window.__advances[0]?.requestId),
    agentState: window.agentState(),
    cancelVisible: Boolean(document.querySelector('[data-testid="agent-cancel"]')),
  }));
  assert.equal(stalledResult.advances.length, 2, "exactly one retried request");
  assert.notEqual(stalledResult.advances[1], stalledResult.advances[0], "the retry uses the new model");
  assert.equal(stalledResult.cancelledFirstRequest, true, "the stalled request was cancelled");
  assert.equal(stalledResult.agentState, false);
  assert.equal(stalledResult.cancelVisible, false, "no leftover spinner");

  // 2) Live run: the switch queues a note and does not abort.
  await page.evaluate(() => { window.__mode = "normal"; });
  await input.fill("Draw a normal run");
  await input.press("Enter");
  await page.waitForTimeout(450);
  const cancelsBefore = await page.evaluate(() => window.__cancelCalls);
  const nextModel = await switchModel();
  await page.getByText(/applies to the next message/).waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__cancelCalls), cancelsBefore, "a live run is not aborted");
  await page.getByText("Normal run finished").waitFor({ timeout: 15000 });

  console.log(`Passed: stalled switch aborted and retried on ${switchedTo}; live switch queued a note without aborting`);
}, { openDocument: false, mcpLink: false, preparePage: async (page) => {
  // Keep every model on the mocked CLI transport so the switch itself is what
  // the test observes; the selected model id still reaches `advance`.
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    import { streamCliStep } from "/src/canvas/agent/cli_agent_step.js";
    export const customModelGroups = () => [];
    export async function resolveAgentProvider(selected) {
      // The mocked transport is the CLI bridge, so give it a CLI-shaped id
      // that still carries the user's selection.
      const chosen = String(selected || "claude-opus-5-5").replace(/^(credits|local)::/, "");
      return { streamStep: streamCliStep, config: { model: "claude:" + chosen } };
    }` }));
  await page.route("**/src/canvas/components/agent-panel/web-cli-bridge.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "export function createWebCliBridge() { return window.__fakeBridge; }",
  }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
