// Long session: ten consecutive edit rounds on one document. Every round must
// land on the canvas (a real document change, not an empty write) and the
// final document must match all ten instructions.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Assertions read values and text content, never layer names: a real model is
// free to name the layers it creates differently from the brief.
const card = (doc) => doc.nodes.find((node) => !node.parentId && node.kind === "group"
  && doc.nodes.some((child) => child.parentId === node.id && child.kind === "text")
  && doc.nodes.some((child) => child.parentId === node.id && child.kind === "rect"));
const title = (doc) => doc.nodes.find((node) => node.kind === "text" && node.text === "Welcome")
  ?? doc.nodes.find((node) => node.kind === "text" && node.text === "Hello");
const chip = (doc) => doc.nodes.find((node) => node.kind === "rect");
const subtitle = (doc) => doc.nodes.find((node) => node.kind === "text" && node.text === "Sub");

const ROUNDS = [
  { instruction: "set the card fill to #101010", check: (doc) => card(doc).fill === "#101010" },
  { instruction: "move the card to x=120, y=80", check: (doc) => { const n = card(doc); return n.x === 120 && n.y === 80; } },
  { instruction: "resize the card to 420x320", check: (doc) => { const n = card(doc); return n.width === 420 && n.height === 320; } },
  { instruction: "change the title text to Welcome", check: (doc) => title(doc).text === "Welcome" },
  { instruction: "set the title font size to 32", check: (doc) => title(doc).fontSize === 32 },
  { instruction: "set the chip fill to #FF0000", check: (doc) => chip(doc).fill === "#FF0000" },
  { instruction: "set the chip corner radius to 8", check: (doc) => chip(doc).cornerRadius === 8 },
  { instruction: "set the card corner radius to 24", check: (doc) => card(doc).cornerRadius === 24 },
  { instruction: "set the title fill to #00AA00", check: (doc) => title(doc).fill === "#00AA00" },
  { instruction: "add a subtitle text Sub with fill #888888", check: (doc) => { const n = subtitle(doc); return n?.text === "Sub" && n?.fill === "#888888"; } },
];

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountCancelHarness } = await import("/tests/e2e/agent-cancel-harness.jsx");
    await mountCancelHarness();
  });
  const input = page.getByRole("textbox", { name: "Describe what to create on the canvas", exact: true });
  const send = async (text, round) => {
    await input.fill(`[round ${round}] ${text}`);
    await input.press("Enter");
    try {
      await page.getByText(`round ${round} done`, { exact: true }).last().waitFor({ timeout: 15000 });
    } catch (error) {
      console.log("DEBUG:", JSON.stringify(await page.evaluate(() => ({
        agentState: window.agentState?.(),
        nodes: window.__vooEditor.getDocument().nodes.length,
        names: window.__vooEditor.getDocument().nodes.map((n) => n.name).slice(0, 12),
        panel: document.querySelector('[data-testid="agent-panel"]')?.innerText?.slice(-1200),
      })), null, 1));
      throw error;
    }
  };
  const doc = () => page.evaluate(() => window.__vooEditor.getDocument());
  const fingerprint = () => page.evaluate(() => window.__vooEditor.serialise());

  await send("use build_layout to create a card with a title and a chip", 1);
  const table = [];
  for (const [index, round] of ROUNDS.entries()) {
    const number = index + 2;
    const before = await fingerprint();
    await send(round.instruction, number);
    const after = await fingerprint();
    const changed = before !== after;
    const document = await doc();
    const matches = round.check(document);
    table.push({ round: number, instruction: round.instruction, changed, matches });
    assert.ok(changed, `round ${number} changed the canvas: ${round.instruction}`);
    assert.ok(matches, `round ${number} landed: ${round.instruction}`);
  }

  const finalDoc = await doc();
  assert.equal(card(finalDoc).fill, "#101010");
  assert.equal(card(finalDoc).x, 120);
  assert.equal(card(finalDoc).y, 80);
  assert.equal(card(finalDoc).width, 420);
  assert.equal(card(finalDoc).height, 320);
  assert.equal(card(finalDoc).cornerRadius, 24);
  assert.equal(title(finalDoc).text, "Welcome");
  assert.equal(title(finalDoc).fontSize, 32);
  assert.equal(title(finalDoc).fill, "#00AA00");
  assert.equal(chip(finalDoc).fill, "#FF0000");
  assert.equal(chip(finalDoc).cornerRadius, 8);
  assert.equal(subtitle(finalDoc).text, "Sub");
  assert.equal(subtitle(finalDoc).fill, "#888888");

  console.log("Per-round table:");
  for (const row of table) console.log(`  ${row.round}\t${row.changed ? "changed" : "EMPTY"}\t${row.matches ? "matches" : "MISMATCH"}\t${row.instruction}`);
  console.log("Passed: 10/10 rounds landed and the final document matches every instruction");
}, { preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    export const customModelGroups = () => [];
    const nodes = () => window.__vooEditor.getDocument().nodes;
    const card = () => nodes().find((node) => !node.parentId && node.kind === 'group'
      && nodes().some((child) => child.parentId === node.id && child.kind === 'text')
      && nodes().some((child) => child.parentId === node.id && child.kind === 'rect'));
    const title = () => nodes().find((node) => node.kind === 'text' && node.text === 'Welcome') ?? nodes().find((node) => node.kind === 'text' && node.text === 'Hello');
    const chip = () => nodes().find((node) => node.kind === 'rect');
    const call = (round, name, args) => ({ id: 'call_' + round + '_' + name, name, arguments: JSON.stringify(args) });
    export async function resolveAgentProvider() {
      return { streamStep: async ({ messages }) => {
        const lastUser = [...messages].reverse().find((message) => message.role === 'user')?.content ?? '';
        const marker = String(lastUser).match(/\\[round (\\d+)\\]/);
        if (marker && Number(marker[1]) !== window.__round) { window.__round = Number(marker[1]); window.__turnCalls = 0; }
        window.__turnCalls = (window.__turnCalls ?? 0) + 1;
        const round = window.__round ?? 0;
        if (window.__turnCalls > 1) return { text: 'round ' + round + ' done', toolCalls: [] };
        switch (round) {
          case 1: return { text: '', toolCalls: [call(round, 'build_layout', { nodes: [{ type: 'frame', name: 'Card', x: 60, y: 60, width: 400, height: 300, fill: '#FFFFFF', cornerRadius: 12, children: [
            { type: 'text', name: 'Title', x: 80, y: 90, width: 200, height: 40, text: 'Hello', fontSize: 24, fill: '#111111' },
            { type: 'rect', name: 'Chip', x: 80, y: 150, width: 120, height: 32, fill: '#DDDDDD', cornerRadius: 4 },
          ] }] })] };
          case 2: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: card().id, patch: { fill: '#101010' } })] };
          case 3: return { text: '', toolCalls: [call(round, 'mutate_layer_layout', { layerId: card().id, patch: { x: 120, y: 80 } })] };
          case 4: return { text: '', toolCalls: [call(round, 'mutate_layer_layout', { layerId: card().id, patch: { width: 420, height: 320 } })] };
          case 5: return { text: '', toolCalls: [call(round, 'mutate_layer_text', { layerId: title().id, patch: { text: 'Welcome' } })] };
          case 6: return { text: '', toolCalls: [call(round, 'mutate_layer_text', { layerId: title().id, patch: { fontSize: 32 } })] };
          case 7: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: chip().id, patch: { fill: '#FF0000' } })] };
          case 8: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: chip().id, patch: { cornerRadius: 8 } })] };
          case 9: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: card().id, patch: { cornerRadius: 24 } })] };
          case 10: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: title().id, patch: { fill: '#00AA00' } })] };
          case 11: return { text: '', toolCalls: [call(round, 'build_layout', { nodes: [{ type: 'text', name: 'Subtitle', x: 80, y: 220, width: 200, height: 24, text: 'Sub', fontSize: 14, fill: '#888888' }] })] };
          default: return { text: 'round ' + round + ' done', toolCalls: [] };
        }
      } };
    }` }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
