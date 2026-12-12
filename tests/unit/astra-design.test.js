import { expect, it, vi } from 'vitest';
import { runAgentTurn } from '../../src/canvas/agent/canvas_agent.js';
import { actionableLint, briefSkills } from '../../src/canvas/agent/astra-design.js';
import { formatEnabledSkillsPrompt, resolveAgentSkills } from '../../src/shared/agent_skills.js';
import { reviewPlacedAssets } from '../../src/canvas/agent/html_pipeline/critique.js';
import { createDirections } from '../../src/canvas/agent/html_pipeline/directions.js';
import { DESIGN_SYSTEM_PRESETS } from '../../src/canvas/agent/design_system/from_style_kit.js';
import { UI_RULES } from '../../src/canvas/agent/html_pipeline/rules.js';
import { CANVAS_TOOL_SCHEMAS } from '../../src/canvas/agent/canvas_tools.js';

it('keeps all eligible tools for a short Astra player brief on a blank canvas', async () => {
  const doc = { width: 900, height: 1200, nodes: [] };
  const editor = { getDocument: () => doc };
  const requests = [];
  vi.stubGlobal('document', { createElement: vi.fn() });
  try {
    await runAgentTurn({
      config: { model: 'codex:gpt-6.3-astra' }, history: [], editor,
      userText: 'Design a radio player', tools: CANVAS_TOOL_SCHEMAS, chooseDirection: vi.fn(),
      frame: { width: 900, height: 1200 },
      streamStep: async request => {
        requests.push(request);
        return { text: 'done', toolCalls: [] };
      },
    });
    expect(requests[0].tools).toEqual(CANVAS_TOOL_SCHEMAS);
    expect(requests[0].messages[0].content).toContain('900x1200');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps custom skills and leaves stored preferences intact', () => {
  const saved = [...resolveAgentSkills(), { id: 'custom', name: 'Brand', content: 'Logo orange', enabled: true }];
  const before = structuredClone(saved);
  const prompt = formatEnabledSkillsPrompt(briefSkills(saved));
  expect(prompt).toContain('Logo orange');
  expect(prompt).not.toContain('### Skill: VOO Design');
  expect(saved).toEqual(before);
});

it('does not reinsert house rules into HTML directions', async () => {
  const designSystem = { ...Object.values(DESIGN_SYSTEM_PRESETS)[0], designMd: 'Logo orange' };
  const value = [{ id: '1', name: 'Radio', mood: 'warm', layoutIdea: 'record', designSystem }];
  const streamStep = vi.fn(async () => ({ text: JSON.stringify(value) }));
  const result = await createDirections({ brief: 'record player', single: true, streamStep, config: { model: 'gpt-6.3-astra' } });
  expect(result.value[0].designSystem.designMd).toBe('Logo orange');
  expect(streamStep.mock.calls[0][0].messages[0].content).not.toContain(UI_RULES.slice(0, 60));
});

it('keeps text overlap errors without demanding repairs to concentric shapes', () => {
  const nodes = ['ellipse', 'ellipse', 'text'].map((kind, id) => ({ id, kind }));
  const issues = [[0, 1], [0, 2]].map(nodeIds => ({ nodeIds, severity: 'error', rule: 'overlap' }));
  expect(actionableLint({ issues }, { nodes })).toEqual([issues[1]]);
});

it('reviews only the rendered target with no editing tools', async () => {
  const frame = { width: 3200, height: 2000 };
  const url = 'data:image/png;base64,AAA';
  const editor = { getNode: id => id === 'target' && frame, exportRectPng: vi.fn(() => url) };
  const streamStep = vi.fn(async () => ({ text: 'OK' }));
  const signal = new AbortController().signal;
  expect(await reviewPlacedAssets({ editor, frameId: 'target', brief: 'radio', signal, streamStep })).toBe('');
  expect(editor.exportRectPng).toHaveBeenCalledWith(frame, 0.5);
  const request = streamStep.mock.calls[0][0];
  expect(request.tools).toEqual([]);
  expect(request.messages[1].content[1].image_url.url).toBe(url);
});

async function promptFor(model, userText = '设计一套模拟唱机界面') {
  let prompt;
  await runAgentTurn({
    config: { model }, history: [], tools: [], userText, htmlPipeline: false,
    styleNote: 'Keep the orange label',
    streamStep: async ({ messages }) => {
      prompt = messages[0].content;
      return { text: 'ok', toolCalls: [] };
    },
  });
  return prompt;
}

it.each(['gpt-6.3-astra', 'codex:gpt-6.3-astra', 'credits::gpt-6.3-astra'])('lets %s choose its own composition', async model => {
  const prompt = await promptFor(model);
  expect(prompt).not.toContain('### Skill: VOO Design');
  expect(prompt).not.toContain('one style kit');
  expect(prompt).toContain('Keep the orange label');
  expect(prompt).toContain('mutate_layer_style');
});
it('bypasses the built-in skill for Astra 6.3 only', async () => {
  expect(await promptFor('gpt-6.3-astra', 'Use VOO Design for this player')).not.toContain('### Skill: VOO Design');
  expect(await promptFor('gpt-6.2-astra')).toContain('### Skill: VOO Design');
});
