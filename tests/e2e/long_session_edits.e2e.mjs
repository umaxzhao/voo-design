// Long session: ten consecutive edit rounds on one document. Every round must
// land on the canvas (a real document change, not an empty write) and the
// final document must match all ten instructions.
// Run against a local Vite server under flock /tmp/voo-e2e.lock.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const ROUNDS = [
  { instruction: "set the card fill to #101010", check: (doc) => byName(doc, "Card").fill === "#101010" },
  { instruction: "move the card to x=120, y=80", check: (doc) => { const n = byName(doc, "Card"); return n.x === 120 && n.y === 80; } },
  { instruction: "resize the card to 420x320", check: (doc) => { const n = byName(doc, "Card"); return n.width === 420 && n.height === 320; } },
  { instruction: "change the title text to Welcome", check: (doc) => byName(doc, "Title").text === "Welcome" },
  { instruction: "set the title font size to 32", check: (doc) => byName(doc, "Title").fontSize === 32 },
  { instruction: "set the chip fill to #FF0000", check: (doc) => byName(doc, "Chip").fill === "#FF0000" },
  { instruction: "set the chip corner radius to 8", check: (doc) => byName(doc, "Chip").cornerRadius === 8 },
  { instruction: "set the card corner radius to 24", check: (doc) => byName(doc, "Card").cornerRadius === 24 },
  { instruction: "set the title fill to #00AA00", check: (doc) => byName(doc, "Title").fill === "#00AA00" },
  { instruction: "add a subtitle text Sub with fill #888888", check: (doc) => { const n = byName(doc, "Subtitle"); return n?.text === "Sub" && n?.fill === "#888888"; } },
];

function byName(doc, name) {
  const node = doc.nodes.find((item) => item.name === name);
  if (!node) throw new Error(`layer ${name} is missing`);
  return node;
}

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
  assert.equal(byName(finalDoc, "Card").fill, "#101010");
  assert.equal(byName(finalDoc, "Card").x, 120);
  assert.equal(byName(finalDoc, "Card").y, 80);
  assert.equal(byName(finalDoc, "Card").width, 420);
  assert.equal(byName(finalDoc, "Card").height, 320);
  assert.equal(byName(finalDoc, "Card").cornerRadius, 24);
  assert.equal(byName(finalDoc, "Title").text, "Welcome");
  assert.equal(byName(finalDoc, "Title").fontSize, 32);
  assert.equal(byName(finalDoc, "Title").fill, "#00AA00");
  assert.equal(byName(finalDoc, "Chip").fill, "#FF0000");
  assert.equal(byName(finalDoc, "Chip").cornerRadius, 8);
  assert.equal(byName(finalDoc, "Subtitle").text, "Sub");
  assert.equal(byName(finalDoc, "Subtitle").fill, "#888888");

  console.log("Per-round table:");
  for (const row of table) console.log(`  ${row.round}\t${row.changed ? "changed" : "EMPTY"}\t${row.matches ? "matches" : "MISMATCH"}\t${row.instruction}`);
  console.log("Passed: 10/10 rounds landed and the final document matches every instruction");
}, { preparePage: async (page) => {
  await page.route("**/src/canvas/agent/agent_provider.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    export const customModelGroups = () => [];
    const byName = (name) => window.__vooEditor.getDocument().nodes.find((node) => node.name === name);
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
          case 2: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: byName('Card').id, patch: { fill: '#101010' } })] };
          case 3: return { text: '', toolCalls: [call(round, 'mutate_layer_layout', { layerId: byName('Card').id, patch: { x: 120, y: 80 } })] };
          case 4: return { text: '', toolCalls: [call(round, 'mutate_layer_layout', { layerId: byName('Card').id, patch: { width: 420, height: 320 } })] };
          case 5: return { text: '', toolCalls: [call(round, 'mutate_layer_text', { layerId: byName('Title').id, patch: { text: 'Welcome' } })] };
          case 6: return { text: '', toolCalls: [call(round, 'mutate_layer_text', { layerId: byName('Title').id, patch: { fontSize: 32 } })] };
          case 7: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: byName('Chip').id, patch: { fill: '#FF0000' } })] };
          case 8: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: byName('Chip').id, patch: { cornerRadius: 8 } })] };
          case 9: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: byName('Card').id, patch: { cornerRadius: 24 } })] };
          case 10: return { text: '', toolCalls: [call(round, 'mutate_layer_style', { layerId: byName('Title').id, patch: { fill: '#00AA00' } })] };
          case 11: return { text: '', toolCalls: [call(round, 'build_layout', { nodes: [{ type: 'text', name: 'Subtitle', x: 80, y: 220, width: 200, height: 24, text: 'Sub', fontSize: 14, fill: '#888888' }] })] };
          default: return { text: 'round ' + round + ' done', toolCalls: [] };
        }
      } };
    }` }));
  await page.route("**/src/canvas/agent/external_mcp_tools.js", (route) => route.fulfill({ contentType: "application/javascript", body: "export async function externalMcpTools() { return { tools: [] }; }" }));
} });
