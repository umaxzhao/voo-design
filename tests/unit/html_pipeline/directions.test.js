import { expect, it, vi } from 'vitest';
import { createDirections, validateDirections, pickDirection } from '../../../src/canvas/agent/html_pipeline/directions.js';
import { DESIGN_SYSTEM_PRESETS } from '../../../src/canvas/agent/design_system/from_style_kit.js';
const directions = () => Object.values(DESIGN_SYSTEM_PRESETS).slice(0, 2).map((designSystem, i) => ({ id: String(i), name: designSystem.name, mood: 'calm', layoutIdea: 'editorial', designSystem }));
it('validates complete preset contracts and picks explicit or auto direction', () => {
  const result = validateDirections(directions()); expect(result.ok).toBe(true);
  expect(pickDirection(result.value).id).toBe('0'); expect(pickDirection(result.value, '1').id).toBe('1');
  expect(() => pickDirection(result.value, 'missing')).toThrow();
});
it('rejects missing tokens, duplicate IDs and invalid counts', () => {
  const values = directions(); values[0].designSystem = {}; expect(validateDirections(values).ok).toBe(false);
  const duplicates = directions(); duplicates[1].id = duplicates[0].id; expect(validateDirections(duplicates).ok).toBe(false);
  expect(validateDirections([]).ok).toBe(false); expect(validateDirections([null, null]).ok).toBe(false);
});
it('provides diverse non-serif-biased preset samples and typography diversity instructions', async () => {
  const validSingle = [directions()[0]];
  const streamStep = vi.fn().mockResolvedValue({ text: JSON.stringify(validSingle) });
  await createDirections({ brief: '做一个复古汽水品牌的官网', streamStep, config: {}, single: true });
  const sysPrompt = streamStep.mock.calls[0][0].messages[0].content;
  expect(sysPrompt).toContain('swiss-grid');
  expect(sysPrompt).toContain('bento-showcase');
  expect(sysPrompt).toContain('playful-color');
  expect(sysPrompt).toContain('warm-artisan');
  expect(sysPrompt).toContain('Typography Voice Variety');
  // Must strip 4x duplicated 4,000-char UI_RULES from preset samples so local 32K models succeed on JSON parsing.
  expect(sysPrompt.length).toBeLessThan(12000);
});
it('tailors direction planning to non-website formats (slide, poster, mobile, dashboard, brandBoard) without forcing 6-band websites', async () => {
  const validSingle = [directions()[0]];
  const streamStep = vi.fn().mockResolvedValue({ text: JSON.stringify(validSingle) });
  await createDirections({ brief: '做一个 16:9 极简便携式音频硬件发布会的 Keynote 演示文稿主页面', frame: { width: 1440, height: 810 }, streamStep, config: {}, single: true });
  const slidePrompt = streamStep.mock.calls[0][0].messages[0].content;
  expect(slidePrompt).toContain('1440x810');
  expect(slidePrompt).toContain('Keynote');
  expect(slidePrompt).toContain('ZERO website navbar');
  expect(slidePrompt).not.toContain('giant footer wordmark');

  streamStep.mockClear();
  await createDirections({ brief: '设计一张东京涩谷独立爵士音乐节的瑞士网格风格竖版艺术海报', frame: { width: 900, height: 1200 }, streamStep, config: {}, single: true });
  const posterPrompt = streamStep.mock.calls[0][0].messages[0].content;
  expect(posterPrompt).toContain('900x1200');
  expect(posterPrompt).toContain('poster');
  expect(posterPrompt).not.toContain('giant footer wordmark');
});
