/** Canonical JSON and deterministic hashing shared by every experiment file. */
import { createHash } from 'node:crypto';

export function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
}

export function shortHash(value, length = 12) {
  return sha256(value).slice(0, length);
}

/** Stable index in [0, size) derived only from the seed text. */
export function seededIndex(seed, size) {
  if (!Number.isInteger(size) || size <= 0) throw new Error(`Invalid seed size: ${size}`);
  return parseInt(sha256(seed).slice(0, 8), 16) % size;
}

/** Fisher-Yates with a hash-derived swap per position; no Math.random. */
export function seededPermutation(items, seed) {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index--) {
    const swap = seededIndex(`${seed}:${index}`, index + 1);
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

export function deepEqual(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}
