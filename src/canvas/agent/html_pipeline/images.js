import { getSetting } from '../../../shared/settings.js';
import { resolveLocalEngineImageConfig } from '../../../shared/voo_engine_client.js';
import { runImageJob } from '../image_generation.js';

function round64(n) {
  return Math.max(512, Math.min(1024, Math.round(n / 64) * 64));
}

export function imageSizeForFrame(frame, isLocal = false) {
  const w = Math.max(1, Number(frame?.width) || 1);
  const h = Math.max(1, Number(frame?.height) || 1);
  const ratio = w / h;
  if (isLocal) {
    // Match the slot's true aspect ratio with 64px-aligned local diffusion dimensions (~786K px budget).
    const clampedRatio = Math.max(0.5, Math.min(2.0, ratio));
    const targetArea = 768 * 1024;
    const rawW = Math.sqrt(targetArea * clampedRatio);
    const rawH = rawW / clampedRatio;
    return `${round64(rawW)}x${round64(rawH)}`;
  }
  return ratio > 1.15 ? '1536x1024' : ratio < 0.87 ? '1024x1536' : '1024x1024';
}

/** Computes a non-destructive center-cover source crop so images never stretch inside their slot. */
export function computeCoverCrop(srcWidth, srcHeight, boxWidth, boxHeight) {
  const sw = Number(srcWidth);
  const sh = Number(srcHeight);
  const bw = Number(boxWidth);
  const bh = Number(boxHeight);
  if (![sw, sh, bw, bh].every((v) => Number.isFinite(v) && v > 0)) return null;
  const srcRatio = sw / sh;
  const boxRatio = bw / bh;
  if (Math.abs(srcRatio - boxRatio) / Math.max(srcRatio, boxRatio) < 0.015) return null;
  if (srcRatio > boxRatio) {
    // Source is wider than slot: crop left & right evenly.
    const cropW = Math.max(1, Math.round(sh * boxRatio));
    return { x: Math.round((sw - cropW) / 2), y: 0, width: cropW, height: sh };
  }
  // Source is taller than slot: crop top & bottom evenly.
  const cropH = Math.max(1, Math.round(sw / boxRatio));
  return { x: 0, y: Math.round((sh - cropH) / 2), width: sw, height: cropH };
}

function measureImageDataUrl(src) {
  if (typeof src !== 'string' || typeof globalThis.Image !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new globalThis.Image();
    img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function referenceSizeForFrame(frame, isLocal = false) {
  if (!isLocal) return imageSizeForFrame(frame, false);
  const ratio = Number(frame?.width) / Math.max(1, Number(frame?.height));
  // Vision encoders downscale references anyway; 512x640 / 640x512 cuts local Qwen Image 2.1 wait ~3.5x.
  return ratio > 1.15 ? '640x512' : ratio < 0.87 ? '512x640' : '512x512';
}

async function resolveImageTarget({ preferLocal = false } = {}) {
  if (preferLocal) {
    const local = await resolveLocalEngineImageConfig().catch(() => null);
    if (local?.providerId && local?.modelId) {
      return { providerId: local.providerId, model: local.modelId, isLocal: true };
    }
  }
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

function compactReferenceBrief(brief) {
  const raw = String(brief ?? '');
  const cut = raw.search(/\n\s*(?:Active design skills\b|###\s*Skill:|Style notes:)/i);
  const head = (cut >= 0 ? raw.slice(0, cut) : raw).replace(/\s+/g, ' ').trim();
  return head.slice(0, 360);
}

/** Creates the visual reference that the editable design is reconstructed from. */
export async function generateDesignReference({ brief, frame, signal }) {
  const target = await resolveImageTarget();
  if (!target) return null;
  signal?.throwIfAborted();
  const cleanBrief = compactReferenceBrief(brief);
  const prompt = [
    'Create one polished visual reference image for a design editor to reconstruct as editable layers.',
    `Canvas ratio ${frame.width}:${frame.height}.`,
    'Show the finished composition only, with clear hierarchy, precise spacing, and intentional details.',
    'Keep text short and legible. Use image areas only for photographs or complex illustrations.',
    `Design brief: ${cleanBrief}`,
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
export async function resolveConfiguredImageGenerator(options = {}) {
  const target = await resolveImageTarget(options);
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
    const dims = await measureImageDataUrl(src);
    const crop = dims ? computeCoverCrop(dims.width, dims.height, frame?.width, frame?.height) : null;
    return { kind: 'image', src, imageId: null, fill: 'transparent', opacity: 1, fillOpacity: 1, ...(crop ? { crop } : {}) };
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
    const dims = await measureImageDataUrl(src);
    const crop = dims ? computeCoverCrop(dims.width, dims.height, frame?.width, frame?.height) : null;
    return { kind: 'image', src, imageId: null, fill: 'transparent', opacity: 1, fillOpacity: 1, ...(crop ? { crop } : {}) };
  };
  gen.isLocal = isLocal;
  return gen;
}
