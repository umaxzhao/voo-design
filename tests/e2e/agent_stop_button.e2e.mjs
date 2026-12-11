// The Stop button: prompt abort during a stalled request (no spinner, no
// dangling request) and partial-reply retention during normal streaming.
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
    window.__cancelledRequestIds = [];
    window.__mode = "stalled";
    window.__fakeBridge = {
      isOpen: () => true,
      open: async () => true,
      close: () => {},
      onText: (listener) => { window.__textListener = listener; return () => { window.__textListener = null; }; },
      cancel: async (options) => { (window.__cancelledRequestIds ??= []).push(options?.requestId); },
      advance: (options) => {
        window.__advances.push({ model: options.model, requestId: options.requestId });
        if (window.__mode === "streaming") {
          let i = 0;
          const timer = setInterval(() => {
            i += 1;
            window.__textListener?.({ requestId: options.requestId, text: `working ${i} `, offset: 0 });
          }, 100);
          window.__stopStream = () => clearInterval(timer);
          return new Promise(() => {});
        }
        return new Promise(() => {});
      },
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });

  // 1) Stalled request: Stop aborts promptly and leaves no dangling request.
  await input.fill("Draw a stalled request");
  await input.press("Enter");
  await page.getByTestId("agent-cancel").waitFor();
  await page.waitForTimeout(500);
  const stalledRequestId = await page.evaluate(() => window.__advances[0].requestId);
  const stoppedAt = Date.now();
  await page.getByTestId("agent-cancel").click();
  await page.waitForFunction(() => window.agentState() === false, null, { timeout: 2000 });
  const stalledSettleMs = Date.now() - stoppedAt;
  assert.ok(stalledSettleMs < 2000, `stalled stop settled in ${stalledSettleMs}ms`);
  const stalled = await page.evaluate(() => ({
    cancelVisible: Boolean(document.querySelector('[data-testid="agent-cancel"]')),
    cancelled: window.__cancelledRequestIds,
    advances: window.__advances.length,
    busyText: Boolean(document.querySelector('[data-testid="agent-panel"]')?.innerText.match(/working|thinking|placing/i)),
  }));
  assert.equal(stalled.cancelVisible, false, "spinner is cleared");
  assert.ok(stalled.cancelled.includes(stalledRequestId), "the pending request was cancelled");
  assert.equal(stalled.advances, 1, "no retry was started");
  assert.equal(stalled.busyText, false, "no leftover busy line");

  // 2) Normal streaming: Stop ends the run and keeps the partial reply.
  await page.evaluate(() => { window.__mode = "streaming"; });
  await input.fill("Draw a streaming request");
  await input.press("Enter");
  await page.waitForFunction(() => window.advances === undefined || true);
  await page.getByText(/working \d/).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(350);
  await page.getByTestId("agent-cancel").click();
  await page.waitForFunction(() => window.agentState() === false, null, { timeout: 2000 });
  await page.evaluate(() => window.__stopStream?.());
  await page.waitForTimeout(500);
  const partialVisible = await page.getByText(/working \d/).count();
  assert.ok(partialVisible > 0, "the partial reply is kept after Stop");
  assert.equal(await page.getByRole("alert").count(), 0, "Stop is not an error");

  console.log(`Passed: stalled Stop settled in ${stalledSettleMs}ms with the request cancelled; streaming Stop kept the partial reply`);
}, { openDocument: false, mcpLink: false, preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    import { streamCliStep } from "/src/canvas/agent/cli_agent_step.js";
    export const customModelGroups = () => [];
    export async function resolveAgentProvider(selected) {
      return { streamStep: streamCliStep, config: { model: selected || "claude:claude-opus-5-5" } };
    }` }));
  await page.route("**/src/canvas/components/agent-panel/web-cli-bridge.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "export function createWebCliBridge() { return window.__fakeBridge; }",
  }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
