// Mobile login flow generation: the agent loop turns one prompt into three
// editable 393x852 screens side by side, each with a title and a button.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const SCREENS = [
  { name: "01 Sign in", title: "Sign in", button: "Continue" },
  { name: "02 Verify code", title: "Verify code", button: "Verify" },
  { name: "03 Welcome", title: "Welcome", button: "Enter" },
];
const GAP = 40;
const W = 393;
const H = 852;
const layout = {
  nodes: SCREENS.map((screen, index) => {
    const x = index * (W + GAP);
    return {
      type: "frame",
      name: screen.name,
      x,
      y: 0,
      width: W,
      height: H,
      fill: "#0B0B0F",
      children: [
        { type: "text", name: `${screen.name} title`, x: x + 24, y: 80, width: 300, height: 40, text: screen.title, fontSize: 28, fill: "#F2F3F5" },
        {
          type: "frame",
          name: `${screen.name} primary button`,
          x: x + 24,
          y: 760,
          width: 345,
          height: 48,
          fill: "#5E6AD2",
          cornerRadius: 12,
          children: [
            { type: "text", name: `${screen.name} button label`, x: x + 140, y: 776, width: 120, height: 20, text: screen.button, fontSize: 16, fill: "#FFFFFF" },
          ],
        },
      ],
    };
  }),
};

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  await input.fill("3-page mobile login flow with a title and button on each page");
  await input.press("Enter");
  await page.getByText("Three mobile screens are ready.").waitFor({ timeout: 60000 });

  const result = await page.evaluate(() => {
    const nodes = window.__vooEditor.getDocument().nodes;
    const childrenOf = (id) => nodes.filter((node) => node.parentId === id);
    const top = nodes.filter((node) => !node.parentId);
    return {
      top: top.map((frame) => ({
        name: frame.name, kind: frame.kind, x: frame.x, y: frame.y,
        width: frame.width, height: frame.height,
        children: childrenOf(frame.id).map((child) => ({ name: child.name, kind: child.kind, text: child.text, width: child.width, height: child.height,
          grandchildren: childrenOf(child.id).map((grandchild) => ({ name: grandchild.name, kind: grandchild.kind, text: grandchild.text })),
        })),
      })),
      kinds: [...new Set(nodes.map((node) => node.kind))],
    };
  });

  assert.equal(result.top.length, 3, "three top-level screens");
  for (const [index, screen] of SCREENS.entries()) {
    const frame = result.top[index];
    assert.equal(frame.name, screen.name);
    assert.equal(frame.width, W, `${screen.name} width`);
    assert.equal(frame.height, H, `${screen.name} height`);
    assert.equal(frame.y, 0);
    if (index > 0) assert.ok(frame.x >= result.top[index - 1].x + W + GAP - 1, `${screen.name} sits to the right of the previous screen`);
    const title = frame.children.find((child) => child.kind === "text" && child.text === screen.title);
    assert.ok(title, `${screen.name} has an editable title text layer`);
    const button = frame.children.find((child) => child.kind !== "text" && child.grandchildren.some((g) => g.text === screen.button));
    assert.ok(button, `${screen.name} has a button containing its label`);
    assert.ok(button.grandchildren.every((g) => g.kind === "text"), `${screen.name} button label is editable text`);
  }
  assert.ok(!result.kinds.includes("image"), "no screen is a flattened image");
  assert.ok(result.kinds.includes("text") && result.kinds.some((kind) => ["group", "rect", "frame"].includes(kind)), "editable text and shapes");

  console.log("Passed: 3 mobile screens of 393x852 side by side, each with an editable title and button");
}, { preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    export const customModelGroups = () => [];
    export async function resolveAgentProvider() {
      return { streamStep: async ({ messages }) => {
        window.testPrompts ??= [];
        window.testPrompts.push(messages.at(-1).content);
        const toolRounds = messages.filter((message) => message.role === 'tool').length;
        if (toolRounds === 0) {
          return { text: '', toolCalls: [{ id: 'call_build_screens', name: 'build_layout', arguments: ${JSON.stringify(JSON.stringify(layout))} }] };
        }
        return { text: 'Three mobile screens are ready.', toolCalls: [] };
      } };
    }` }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));

} });
