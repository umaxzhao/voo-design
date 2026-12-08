import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  settings: new Map(),
  runImageJob: vi.fn(),
  resolveLocalEngineImageConfig: vi.fn(),
}));
vi.mock('../../../src/shared/settings.js', () => ({ getSetting: (key) => mocks.settings.get(key) }));
vi.mock('../../../src/canvas/agent/image_generation.js', () => ({ runImageJob: (...args) => mocks.runImageJob(...args) }));
vi.mock('../../../src/shared/voo_engine_client.js', () => ({ resolveLocalEngineImageConfig: (...args) => mocks.resolveLocalEngineImageConfig(...args) }));

import { computeCoverCrop, configuredImageGenerator, generateDesignReference, imageSizeForFrame, resolveConfiguredImageGenerator } from '../../../src/canvas/agent/html_pipeline/images.js';

beforeEach(() => {
  mocks.settings.clear();
  vi.clearAllMocks();
});

it('creates a frame-shaped reference image with the configured provider', async () => {
  mocks.settings.set('agent.imageProviderId', 'provider');
  mocks.settings.set('agent.imageModelId', 'image-model');
  mocks.settings.set('agent.confirmBeforeImage', false);
  const reference = 'data:image/png;base64,AAAA';
  mocks.runImageJob.mockResolvedValue({ urls: [reference] });

  const result = await generateDesignReference({
    brief: 'A Bauhaus music poster',
    frame: { width: 600, height: 900 },
    signal: new AbortController().signal,
  });

  expect(mocks.runImageJob).toHaveBeenCalledWith(expect.objectContaining({
    providerId: 'provider',
    request: expect.objectContaining({ model: 'image-model', size: '1024x1536' }),
  }));
  expect(result).toEqual({ name: 'Generated visual reference', dataUrl: reference });
});

it.each([undefined, true, null])('does not generate a paid reference when confirmation is %s', async confirmation => {
  mocks.settings.set('agent.imageProviderId', 'provider');
  mocks.settings.set('agent.imageModelId', 'image-model');
  if (confirmation !== undefined) mocks.settings.set('agent.confirmBeforeImage', confirmation);
  mocks.runImageJob.mockResolvedValue({ urls: ['data:image/png;base64,AAAA'] });

  const result = await generateDesignReference({
    brief: 'Create a page', frame: { width: 800, height: 600 }, signal: new AbortController().signal,
  });

  expect(result).toBeNull();
  expect(mocks.runImageJob).not.toHaveBeenCalled();
});

it('honors cancellation before an explicitly enabled automatic reference request', async () => {
  mocks.settings.set('agent.imageProviderId', 'provider');
  mocks.settings.set('agent.imageModelId', 'image-model');
  mocks.settings.set('agent.confirmBeforeImage', false);
  const controller = new AbortController();
  controller.abort(new Error('request-cancelled'));

  await expect(generateDesignReference({
    brief: 'Create a page', frame: { width: 800, height: 600 }, signal: controller.signal,
  })).rejects.toThrow('request-cancelled');
  expect(mocks.runImageJob).not.toHaveBeenCalled();
});

it('requires explicit automatic image-slot generation preference for PNG assets', () => {
  mocks.settings.set('agent.imageProviderId', 'provider');
  mocks.settings.set('agent.imageModelId', 'image-model');
  mocks.settings.set('agent.confirmBeforeImage', true);
  expect(configuredImageGenerator()).toBeNull();

  mocks.settings.set('agent.confirmBeforeImage', false);
  expect(configuredImageGenerator()).toEqual(expect.any(Function));
});

it('matches local image dimensions to slot aspect ratio and computes zero-stretch cover crop', () => {
  expect(imageSizeForFrame({ width: 1200, height: 600 }, true)).toBe('1024x640');
  expect(imageSizeForFrame({ width: 393, height: 520 }, true)).toBe('768x1024');
  expect(imageSizeForFrame({ width: 400, height: 400 }, true)).toBe('896x896');

  const wideCrop = computeCoverCrop(1024, 768, 600, 200);
  expect(wideCrop).toEqual({ x: 0, y: 214, width: 1024, height: 341 });
  expect(Math.abs((wideCrop.width / wideCrop.height) - (600 / 200))).toBeLessThan(0.02);

  const tallCrop = computeCoverCrop(1024, 768, 300, 600);
  expect(tallCrop).toEqual({ x: 320, y: 0, width: 384, height: 768 });
  expect(Math.abs((tallCrop.width / tallCrop.height) - (300 / 600))).toBeLessThan(0.01);

  expect(computeCoverCrop(768, 1024, 390, 520)).toBeNull();
});

it('prefers local GPU image models in Local Mode even when cloud default provider (e.g. 302ai) is configured', async () => {
  mocks.settings.set('agent.imageProviderId', '302ai');
  mocks.settings.set('agent.imageModelId', 'gpt-image-2.5-sunburst');
  mocks.settings.set('agent.confirmBeforeImage', false);
  mocks.resolveLocalEngineImageConfig.mockResolvedValue({ providerId: 'local', modelId: 'flux2-klein-4b-q4' });
  mocks.runImageJob.mockResolvedValue({ urls: ['data:image/png;base64,BBBB'] });

  const gen = await resolveConfiguredImageGenerator({ preferLocal: true });
  expect(gen).toEqual(expect.any(Function));
  expect(gen.isLocal).toBe(true);
  await gen({ prompt: 'Sunlit ceramic vase', frame: { width: 800, height: 800 }, signal: new AbortController().signal });
  expect(mocks.runImageJob).toHaveBeenCalledWith(expect.objectContaining({
    providerId: 'local',
    request: expect.objectContaining({ model: 'flux2-klein-4b-q4' }),
  }));
});
