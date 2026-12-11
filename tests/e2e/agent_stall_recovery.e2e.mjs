// A CLI turn that stops emitting events after a couple of chunks must end with
// the agent_cli_stall diagnostic and a readable error, and Retry must resend.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Short watchdog so the test does not wait the production three minutes.
process.env.VITE_CLI_STALL_TIMEOUT_MS = "700";

await withEditorBrowser(async ({ page }) => {
  const stallLogs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (!text.includes("agent_cli_stall")) return;
    try { stallLogs.push(JSON.parse(text)); } catch { /* not the diagnostic line */ }
  });

  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  await page.evaluate(() => {
    let textListener = null;
    window.__advanceCount = 0;
    window.__fakeBridge = {
      isOpen: () => true,
      open: async () => true,
      close: () => {},
      onText: (listener) => { textListener = listener; return () => { textListener = null; }; },
      advance: (options) => {
        window.__advanceCount += 1;
        if (window.__advanceCount === 1) {
          // Two chunks, then silence: the transport is stalled.
          setTimeout(() => textListener?.({ requestId: options.requestId, text: "chunk 1", offset: 0 }), 30);
          setTimeout(() => textListener?.({ requestId: options.requestId, text: "chunk 2", offset: 7 }), 90);
          return new Promise(() => {});
        }
        return Promise.resolve({ ok: true, text: "Recovered after stall retry", done: true });
      },
      cancel: async () => {},
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  await input.fill("Draw a rectangle");
  await input.press("Enter");

  // Readable error, not a silent hang.
  try {
    await page.getByText(/stopped responding before it started/i).waitFor({ timeout: 15000 });
  } catch (error) {
    console.log("DEBUG:", JSON.stringify(await page.evaluate(() => ({
      advanceCount: window.__advanceCount,
      fakeBridge: Boolean(window.__fakeBridge),
      panel: document.querySelector('[data-testid="agent-panel"]')?.innerText?.slice(-900),
    })), null, 1));
    throw error;
  }
  await page.getByText("Retry last prompt", { exact: true }).click();
  await page.getByText("Recovered after stall retry").waitFor({ timeout: 15000 });

  assert.equal(await page.evaluate(() => window.__advanceCount), 2);
  assert.equal(stallLogs.length, 1, "one agent_cli_stall diagnostic");
  const diagnostic = stallLogs[0];
  assert.equal(diagnostic.event, "agent_cli_stall");
  assert.equal(diagnostic.cliId, "claude");
  assert.equal(diagnostic.lastEventType, "text");
  assert.ok(diagnostic.lastEventAgeMs >= 600, `last event is stale: ${diagnostic.lastEventAgeMs}`);
  assert.equal(diagnostic.cliChild.observable, false);
  assert.equal(diagnostic.cliChild.pendingAdvance, true);
  assert.equal(diagnostic.bridge.open, true);
  assert.equal(diagnostic.signalAborted, false);

  console.log("Passed: stalled CLI turn produced agent_cli_stall, showed the error, and Retry recovered");
}, { openDocument: true, mcpLink: true, preparePage: async (page) => {
  await page.route("**/src/canvas/components/agent-panel/web-cli-bridge.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "export function createWebCliBridge() { return window.__fakeBridge; }",
  }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
