import { getSetting } from '../../../shared/settings.js';
import { resolveLocalEngineImageConfig } from '../../../shared/voo_engine_client.js';
import { runImageJob } from '../image_generation.js';

function imageSizeForFrame(frame, isLocal = false) {
  const ratio = Number(frame?.width) / Math.max(1, Number(frame?.height));
  if (isLocal) {
    return ratio > 1.15 ? '1024x768' : ratio < 0.87 ? '768x1024' : '768x768';
  }
  return ratio > 1.15 ? '1536x1024' : ratio < 0.87 ? '1024x1536' : '1024x1024';
}

function referenceSizeForFrame(frame, isLocal = false) {
  if (!isLocal) return imageSizeForFrame(frame, false);
  const ratio = Number(frame?.width) / Math.max(1, Number(frame?.height));
  // Vision encoders downscale references anyway; 512x640 / 640x512 cuts local Qwen Image 2.1 wait ~3.5x.
  return ratio > 1.15 ? '640x512' : ratio < 0.87 ? '512x640' : '512x512';
}

async function resolveImageTarget() {
  const providerId = getSetting('agent.imageProviderId');
  const model = getSetting('agent.imageModelId');
  if (providerId && model) {
    if (providerId !== 'local' && getSetting('agent.confirmBeforeImage') !== false) return null;
    return { providerId, model, isLocal: providerId === 'local' };
  }
  const local = await resolveLocalEngineImageConfig().catch(() => null);
  if (local?.providerId && local?.modelId) {
    return { providerId: local.providerId, model: local.modelId, isLocal: true };
  }
  return null;
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Generated image could not be read'));
    reader.readAsDataURL(blob);
  });
}

async function fetchImageDataUrl(url, signal) {
  if (typeof url === 'string' && url.startsWith('data:image/')) return url;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Generated image download failed');
  return toDataUrl(await response.blob());
}

/** Creates the visual reference that the editable design is reconstructed from. */
export async function generateDesignReference({ brief, frame, signal }) {
  const target = await resolveImageTarget();
  if (!target) return null;
  signal?.throwIfAborted();
  const prompt = [
    'Create one polished visual reference image for a design editor to reconstruct as editable layers.',
    `Canvas ratio ${frame.width}:${frame.height}.`,
    'Show the finished composition only, with clear hierarchy, precise spacing, and intentional details.',
    'Keep text short and legible. Use image areas only for photographs or complex illustrations.',
    `Design brief: ${brief}`,
  ].join('\n');
  const { urls } = await runImageJob({
    providerId: target.providerId,
    request: { model: target.model, prompt, n: 1, size: referenceSizeForFrame(frame, target.isLocal) },
    maxPolls: target.isLocal ? 60 : 24,
    intervalMs: target.isLocal ? 1200 : 1500,
    signal,
  });
  const dataUrl = await fetchImageDataUrl(urls[0], signal);
  return { name: 'Generated visual reference', dataUrl };
}

/** Reuses the configured image provider (or local Qwen Image 2.1 / FLUX.2) for independent image layers. */
export async function resolveConfiguredImageGenerator() {
  const target = await resolveImageTarget();
  if (!target) return null;
  const gen = async ({ prompt, frame, signal }) => {
    signal.throwIfAborted();
    const { urls } = await runImageJob({
      providerId: target.providerId,
      request: { model: target.model, prompt, n: 1, size: imageSizeForFrame(frame, target.isLocal) },
      maxPolls: target.isLocal ? 60 : 12,
      intervalMs: target.isLocal ? 2000 : 1000,
      sleep: ms => new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      }),
    });
    signal.throwIfAborted();
    const src = await fetchImageDataUrl(urls[0], signal);
    signal.throwIfAborted();
    return { kind: 'image', src, imageId: null, fill: 'transparent', opacity: 1, fillOpacity: 1 };
  };
  gen.isLocal = target.isLocal;
  return gen;
}

/** Synchronous backwards-compatible helper for cloud-configured image providers. */
export function configuredImageGenerator() {
  const providerId = getSetting('agent.imageProviderId');
  const model = getSetting('agent.imageModelId');
  if (!providerId || !model || (providerId !== 'local' && getSetting('agent.confirmBeforeImage') !== false)) return null;
  const isLocal = providerId === 'local';
  const gen = async ({ prompt, frame, signal }) => {
    signal.throwIfAborted();
    const { urls } = await runImageJob({
      providerId,
      request: { model, prompt, n: 1, size: imageSizeForFrame(frame, isLocal) },
      maxPolls: isLocal ? 60 : 12,
      intervalMs: isLocal ? 2000 : 1000,
      sleep: ms => new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      }),
    });
    signal.throwIfAborted();
    const src = await fetchImageDataUrl(urls[0], signal);
    signal.throwIfAborted();
    return { kind: 'image', src, imageId: null, fill: 'transparent', opacity: 1, fillOpacity: 1 };
  };
  gen.isLocal = isLocal;
  return gen;
}
