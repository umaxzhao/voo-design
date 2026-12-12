// A Gemini/Vertex stream that stops emitting must end with the readable stall
// error in the panel and a working Retry.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Short stream-idle timeout so the test does not wait the production three minutes.
process.env.VITE_STREAM_IDLE_TIMEOUT_MS = "700";

await withEditorBrowser(async ({ page }) => {
  const stallLogs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (!text.includes("agent_stream_stall")) return;
    try { stallLogs.push(JSON.parse(text)); } catch { /* not the diagnostic line */ }
  });

  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  await page.evaluate(() => {
    window.__geminiCalls = 0;
    const originalFetch = window.fetch.bind(window);
    const sse = (text, close) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n`));
        if (close) controller.close();
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
    window.fetch = (url, init) => {
      if (String(url).includes("/gemini/")) {
        window.__geminiCalls += 1;
        // First call: one chunk then silence. The retry: a complete answer.
        return Promise.resolve(window.__geminiCalls === 1 ? sse("partial", false) : sse("Recovered after gemini retry", true));
      }
      return originalFetch(url, init);
    };
  });

  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  await input.fill("Draw a Gemini poster");
  await input.press("Enter");

  await page.getByText(/stopped responding before it started/i).waitFor({ timeout: 15000 });
  await page.getByText("Retry last prompt", { exact: true }).click();
  await page.getByText("Recovered after gemini retry").waitFor({ timeout: 15000 });

  assert.equal(await page.evaluate(() => window.__geminiCalls), 2);
  assert.ok(stallLogs.length >= 1, "one agent_stream_stall diagnostic");
  assert.equal(stallLogs[0].transport, "google-vertex");
  assert.equal(stallLogs[0].phase, "stream");
  assert.equal(stallLogs[0].lastEventType, "text");
  assert.ok(stallLogs[0].lastEventAgeMs >= 600);

  console.log("Passed: Gemini stall showed the readable error and Retry recovered");
}, { openDocument: false, mcpLink: false, preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    import { streamGoogleVertexChatTurn } from "/src/canvas/agent/google_vertex_chat_stream.js";
    export const customModelGroups = () => [];
    export async function resolveAgentProvider() {
      return { streamStep: streamGoogleVertexChatTurn, config: { apiKey: "mock", baseUrl: "http://127.0.0.1:9/gemini", model: "gemini-4-neon" } };
    }` }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
