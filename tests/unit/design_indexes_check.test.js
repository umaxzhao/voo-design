import { describe, expect, it } from "vitest";
import { checkDesignIndexes, checkGetdesign, checkStringers } from "../../scripts/check-design-indexes.mjs";

describe("design index check", () => {
  it("reports no duplicate or malformed entries", () => {
    const report = checkDesignIndexes();
    expect(report.problems).toEqual([]);
  });

  it("covers both indexes", () => {
    const stringers = checkStringers();
    const getdesign = checkGetdesign();
    expect(stringers.entries).toBeGreaterThan(0);
    expect(stringers.uniqueIds).toBe(stringers.entries);
    expect(getdesign.entries).toBeGreaterThan(0);
    expect(getdesign.uniqueIds).toBe(getdesign.entries);
  });
});
