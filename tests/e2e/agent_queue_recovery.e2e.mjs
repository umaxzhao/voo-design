// Browser-level recovery for an unreachable model queue:
// Retry re-sends once the queue is back, Cancel stops without new requests.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { setConnectedVooEngineEndpoint } = await import("/src/shared/voo_engine_client.js");
    setConnectedVooEngineEndpoint("http://127.0.0.1:43999");
    // The queue endpoint: down until the test flips __queueUp.
    window.__queueUp = false;
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, init) => {
      if (String(url).includes(":43999/queue")) {
        if (!window.__queueUp) return Promise.reject(new Error("queue down"));
        return Promise.resolve(new Response(JSON.stringify({ running: null, queued: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }));
      }
      return originalFetch(url, init);
    };
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  const streamCalls = () => page.evaluate(() => window.testStreamCalls ?? 0);

  // 1) Start a run while the queue is unreachable: the recovery bar appears.
  await input.fill("Draw a rectangle");
  await input.press("Enter");
  await page.getByText("Inspecting the current canvas…").waitFor();
  await page.getByTestId("agent-queue-unavailable").waitFor();
  assert.equal(await streamCalls(), 1);

  // 2) The queue comes back; Retry aborts the stuck run and re-sends it.
  await page.evaluate(() => { window.__queueUp = true; });
  await page.getByTestId("agent-queue-retry").click();
  await page.getByText("Recovered after retry").waitFor();
  assert.equal(await streamCalls(), 2);
  assert.equal(await page.evaluate(() => window.testPrompts.at(-1)), "Draw a rectangle");
  assert.equal(await page.evaluate(() => window.agentState()), false);

  // 3) A new run with the queue down again: Cancel stops it, no further calls.
  await page.evaluate(() => { window.__queueUp = false; });
  await input.fill("Draw another rectangle");
  await input.press("Enter");
  await page.waitForFunction(() => window.testStreamCalls === 3);
  await page.getByTestId("agent-queue-unavailable").waitFor();
  await page.getByTestId("agent-queue-cancel").click();
  await page.waitForFunction(() => window.agentState() === false);
  const callsAfterCancel = await streamCalls();
  await page.waitForTimeout(2000);
  assert.equal(await streamCalls(), callsAfterCancel);
  assert.equal(callsAfterCancel, 3);

  console.log("Passed: queue-unavailable Retry re-sends and succeeds; Cancel stops with no further requests");
}, { openDocument: false, mcpLink: false, preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    export const customModelGroups = () => [];
    export async function resolveAgentProvider() {
      return { streamStep: async ({ signal, onText, messages }) => {
        window.testStreamCalls = (window.testStreamCalls ?? 0) + 1;
        window.testPrompts ??= [];
        window.testPrompts.push(messages.at(-1).content);
        onText('Inspecting the current canvas…');
        if (window.testStreamCalls === 2) return { text: 'Recovered after retry', toolCalls: [] };
        return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      } };
    }` }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
