import { describe, expect, it } from "vitest";
import { clampExportProgress } from "../../src/canvas/components/editor_hooks/export_progress.js";

describe("export progress", () => {
  it("never rewinds on late or repeated events", () => {
    expect(clampExportProgress(undefined, 0.1)).toBe(0.1);
    expect(clampExportProgress(0.1, 0.3)).toBe(0.3);
    expect(clampExportProgress(0.3, 0.2)).toBe(0.3);
    expect(clampExportProgress(0.3, 0.3)).toBe(0.3);
  });

  it("clamps out-of-range and ignores non-numeric events", () => {
    expect(clampExportProgress(0.5, 2)).toBe(1);
    expect(clampExportProgress(0.5, -1)).toBe(0.5);
    expect(clampExportProgress(0.5, Number.NaN)).toBe(0.5);
  });
});
