import { describe, expect, it } from 'vitest';
import { diffDocuments, documentSignature, nodeSignature, summarizeRevision } from '../../scripts/design-bench/revision.mjs';

const node = (id, extra = {}) => ({ id, kind: 'text', x: 10, y: 20, width: 100, height: 24, text: `label ${id}`, ...extra });
const doc = (...nodes) => ({ nodes });

describe('design bench revision comparison', () => {
  it('ignores node order in the document signature', () => {
    expect(documentSignature(doc(node('a'), node('b')))).toBe(documentSignature(doc(node('b'), node('a'))));
    expect(nodeSignature(node('a', { x: 11 }))).not.toBe(nodeSignature(node('a')));
  });

  it('classifies added, removed, changed and preserved nodes by id', () => {
    const before = doc(node('keep'), node('move'), node('drop'));
    const after = doc(node('keep'), node('move', { x: 99 }), node('new'));
    expect(diffDocuments(before, after)).toEqual({ added: ['new'], removed: ['drop'], changed: ['move'], preserved: ['keep'] });
  });

  it('accepts a targeted CTA edit that also resizes its button and row', () => {
    const before = doc(
      node('row', { kind: 'group', width: 300 }),
      node('cta', { parentId: 'row', text: 'Add to bag', width: 120 }),
      node('headline', { text: 'Aperture 35' }),
      node('unrelated', { text: 'Opening hours' }),
    );
    const after = doc(
      node('row', { kind: 'group', width: 330 }),
      node('cta', { parentId: 'row', text: 'Reserve a table', width: 150 }),
      node('headline', { text: 'Aperture 35' }),
      node('unrelated', { text: 'Opening hours' }),
    );
    const summary = summarizeRevision({ before, after, undone: before, expect: { addedText: 'Reserve a table' } });
    expect(summary.expectedChange).toEqual({ ok: true, detail: 'revision applied' });
    expect(summary.unrelatedChanges).toEqual([]);
    expect(summary.undoRestored).toBe(true);
    expect(summary.changed).toBe(2);
    expect(summary.preserved).toBe(2);
  });

  it('reports unrelated drift and a failed undo round-trip', () => {
    const before = doc(node('cta', { text: 'Add to bag' }), node('unrelated'));
    const after = doc(node('cta', { text: 'Reserve a table' }), node('unrelated', { x: 400 }), node('extra'));
    const summary = summarizeRevision({ before, after, undone: after, expect: { addedText: 'Reserve a table' }, undoSteps: 3 });
    expect(summary.expectedChange.ok).toBe(true);
    expect(summary.unrelatedChanges).toEqual(['extra', 'unrelated']);
    expect(summary.undoRestored).toBe(false);
    expect(summary.undoSteps).toBe(3);
  });

  it('reports a missing or stale expected string instead of claiming success', () => {
    const before = doc(node('cta', { text: 'Add to bag' }));
    const after = doc(node('cta', { text: 'Add to bag' }));
    expect(summarizeRevision({ before, after, undone: before, expect: { addedText: 'Reserve a table', removedText: 'Add to bag' } }).expectedChange)
      .toEqual({ ok: false, detail: 'missing "Reserve a table"; "Add to bag" still present' });
  });
});
