// After Stop, Resume/继续 continues the kept partial reply: the same
// conversation is sent with the partial as context and the new answer is
// appended to the same assistant message, persisted once.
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
        window.__advances.push({ model: options.model, requestId: options.requestId, messages: options.messages });
        if (window.__advances.length === 1) {
          setTimeout(() => window.__textListener?.({ requestId: options.requestId, text: "partial one ", offset: 0 }), 50);
          return new Promise(() => {});
        }
        return Promise.resolve({ ok: true, text: "and the rest", done: true });
      },
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  await input.fill("Draw something");
  await input.press("Enter");
  await page.getByText("partial one").first().waitFor({ timeout: 10000 });
  await page.getByTestId("agent-cancel").click();
  await page.waitForFunction(() => window.agentState() === false, null, { timeout: 3000 });

  // The stopped reply is kept and Resume is offered.
  const stopped = page.getByText("partial one", { exact: false });
  assert.ok(await stopped.count() > 0, "the partial reply is kept after Stop");
  const resume = page.getByTestId("agent-resume");
  await resume.waitFor({ timeout: 5000 });
  await resume.click();
  await page.getByText("and the rest", { exact: false }).waitFor({ timeout: 10000 });
  await page.waitForFunction(() => window.agentState() === false, null, { timeout: 3000 });

  // The continuation carried the partial as context.
  const secondMessages = await page.evaluate(() => window.__advances[1].messages);
  assert.ok(
    secondMessages.some((message) => message.role === "assistant" && String(message.content).includes("partial one")),
    "the partial reply is part of the continued conversation",
  );

  // One merged assistant message, persisted once.
  const stored = await page.evaluate(() => {
    const sessions = JSON.parse(localStorage.getItem("voo_design_agent_sessions_v1") || "[]");
    const session = sessions[0];
    return (session?.messages ?? []).filter((item) => item.kind === "text" && item.role === "assistant");
  });
  const matching = stored.filter((item) => String(item.content).includes("partial one"));
  assert.equal(matching.length, 1, "exactly one assistant message holds the partial");
  assert.match(matching[0].content, /partial one[\s\S]*and the rest/, "the new answer is appended to the same message");
  assert.equal(await page.getByText("partial one", { exact: false }).count(), 1, "no duplicate partial in the transcript");

  console.log("Passed: Resume continued the kept partial reply in the same assistant message");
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
