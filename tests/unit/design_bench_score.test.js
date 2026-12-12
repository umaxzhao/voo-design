import { describe, expect, it } from 'vitest';
import { benchmarkOutcome } from '../../scripts/design-bench/score.mjs';

const record = (extra = {}) => ({ lint: { score: 100, metrics: { nodeCount: 12 } }, ...extra });

describe('design bench reporting outcome', () => {
  it('marks a partial zero-node record as failed despite lint 100', () => {
    expect(benchmarkOutcome(record({
      partial: true,
      error: 'AbortError: Stopped',
      lint: { score: 100, metrics: { nodeCount: 0 } },
    }))).toBe('failed');
  });

  it('treats a zero-node record without an error as failed instead of a success', () => {
    expect(benchmarkOutcome(record({ lint: { score: 100, metrics: { nodeCount: 0 } } }))).toBe('failed');
  });

  it('keeps a partial record with salvaged nodes as partial, not a pass', () => {
    expect(benchmarkOutcome(record({ partial: true, error: 'Task timed out' }))).toBe('partial');
  });

  it('reports ok only for a complete record with editable nodes', () => {
    expect(benchmarkOutcome(record())).toBe('ok');
    expect(benchmarkOutcome(null)).toBe('missing');
    expect(benchmarkOutcome(record({ judgeError: 'judge failed' }))).toBe('failed');
    expect(benchmarkOutcome(record({ failed: true }))).toBe('failed');
  });
});
