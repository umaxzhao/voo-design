import { expect, it, vi } from 'vitest';
import { generateHtml } from '../../../src/canvas/agent/html_pipeline/generate_html.js';
import { DESIGN_SYSTEM_PRESETS } from '../../../src/canvas/agent/design_system/from_style_kit.js';

const reference = { name: 'poster reference', dataUrl: 'data:image/png;base64,AAAA' };
const direction = { designSystem: Object.values(DESIGN_SYSTEM_PRESETS)[0] };

it('sends visual references to the editable HTML reconstruction model', async () => {
  const html = '<html><body><h1 data-voo-id="title">Concert</h1></body></html>';
  const streamStep = vi.fn().mockResolvedValue({ text: html });

  await generateHtml({
    brief: 'Create a concert poster',
    frame: { width: 600, height: 900 },
    direction,
    streamStep,
    config: {},
    visualReferences: [reference],
  });

  const userContent = streamStep.mock.calls[0][0].messages[1].content;
  expect(userContent[0]).toEqual({ type: 'text', text: 'Create a concert poster' });
  expect(userContent[1]).toEqual({ type: 'image_url', image_url: { url: reference.dataUrl } });
  expect(streamStep.mock.calls[0][0].messages[0].content).toContain('Keep typography, layout, shapes, and controls editable');
  expect(streamStep.mock.calls[0][0].messages[0].content).toContain('these are imported as native editable Auto Layout frames');
});

it('keeps text-only generation when no visual references are available', async () => {
  const html = '<html><body><h1 data-voo-id="title">Concert</h1></body></html>';
  const streamStep = vi.fn().mockResolvedValue({ text: html });

  await generateHtml({
    brief: 'Create a concert poster',
    frame: { width: 600, height: 900 },
    direction,
    streamStep,
    config: {},
  });

  expect(streamStep.mock.calls[0][0].messages[1].content).toBe('Create a concert poster');
  expect(streamStep.mock.calls[0][0].messages[0].content).toContain('Fixed print/frame viewport 600x900px');
});

it('uses flexible Auto Layout vertical flow (height:auto) for scrolling web pages instead of rigid fixed height', async () => {
  const html = '<html><body><section data-voo-id="hero"><h1>Hello</h1></section></body></html>';
  const streamStep = vi.fn().mockResolvedValue({ text: html });

  await generateHtml({
    brief: 'Design a studio landing page for a Kyoto vinyl bar',
    frame: { width: 1440, height: 2400 },
    direction,
    streamStep,
    config: {},
  });

  const system = streamStep.mock.calls[0][0].messages[0].content;
  expect(system).toContain('height:auto');
  expect(system).toContain('NEVER lock body, content sections, cards, footers, or buttons to rigid fixed pixel heights');
  expect(system).toContain('Awwwards Craft Signatures');
  expect(system).not.toContain('--ds-spacing-scale-12');
});
