/** Export progress is a one-way ratchet: late or repeated events never rewind. */
export function clampExportProgress(previous, next) {
  const value = Number(next);
  const before = Number.isFinite(Number(previous)) ? Number(previous) : 0;
  if (!Number.isFinite(value)) return Math.min(1, Math.max(0, before));
  return Math.min(1, Math.max(before, Math.max(0, value)));
}
