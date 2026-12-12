import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EditorLayerThumb, { renderImageThumb } from '../../src/canvas/components/editor_layer_thumb.jsx';
import EditorLayerThumbnail from '../../src/canvas/components/editor_layer_thumbnail.jsx';

vi.mock('../../src/canvas/editor/bitmap_cache.js', () => ({
  retryAssetLoad: vi.fn(() => Promise.resolve()),
  isAssetFailed: () => true,
}));
vi.mock('../../src/canvas/components/editor_tooltip.jsx', () => ({
  default: ({ children }) => children,
}));
vi.mock('../../src/canvas/use_i18n.js', () => ({
  useI18n: () => ({ t: (key) => key }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('image thumbnail fit-inside scaling', () => {
  it.each([
    [400, 100, 0, 13, 56, 14],
    [100, 400, 23, 0, 10, 40],
  ])('fits a %i × %i bitmap inside the 56 × 40 backing canvas',
    (width, height, x, y, drawWidth, drawHeight) => {
      const bitmap = { width, height };
      const drawImage = vi.fn();
      const canvas = {
        getContext: vi.fn(() => ({ drawImage })),
        toDataURL: vi.fn(() => 'data:image/png;base64,thumb'),
      };
      const createElement = vi.fn(() => canvas);
      vi.stubGlobal('document', { createElement });

      expect(renderImageThumb(bitmap, { kind: 'image' })).toBe('data:image/png;base64,thumb');
      expect(createElement).toHaveBeenCalledWith('canvas');
      expect([canvas.width, canvas.height]).toEqual([56, 40]);
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(drawImage).toHaveBeenCalledWith(
        bitmap, 0, 0, width, height, x, y, drawWidth, drawHeight,
      );
      // Math.max would instead draw 160 × 40 or 56 × 224, clipping edges.
      expect(x + drawWidth).toBeLessThanOrEqual(canvas.width);
      expect(y + drawHeight).toBeLessThanOrEqual(canvas.height);
    });
});

describe('layer thumbnail swatches', () => {
  it('lets a plain rectangle colour fill the whole tile', () => {
    const html = renderToStaticMarkup(
      <EditorLayerThumb object={{ kind: 'rect', fill: '#00ff00', opacity: 1 }} />,
    );
    expect(html).toContain('background:#00ff00');
    expect(html).not.toContain('h-3.5 w-5');
  });
});

describe('media layer thumbnail controls', () => {
  const renderMediaRow = (object) => renderToStaticMarkup(
    <EditorLayerThumbnail
      model={{
        maskEdit: null,
        objects: [],
        onToggle: vi.fn(),
        onRemove: vi.fn(),
        onEndMaskEdit: vi.fn(),
        pickRow: vi.fn(),
        labels: {},
        getBitmap: () => null,
        onSelect: vi.fn(),
        onBeginMaskEdit: vi.fn(),
        t: (key) => key,
        getNodeMask: () => null,
      }}
      row={{ node: object, index: 0, depth: 0, position: 0 }}
    />,
  );

  it('keeps the freshly created paint layer row free of a dead reload target', () => {
    const html = renderMediaRow({
      id: 'paint-layer', kind: 'image', imageId: 'paint-image', paint: true, name: 'Layer',
    });
    expect(html).not.toContain('editor.assets.reloadAsset');
    expect(html).not.toContain('>return </');
  });

  it('keeps retry available for an ordinary failed image asset without stray text', () => {
    const html = renderMediaRow({
      id: 'image-layer', kind: 'image', imageId: 'image-asset', name: 'Image',
    });
    expect(html).toContain('editor.assets.reloadAsset');
    expect(html).not.toContain('>return </');
  });
});
