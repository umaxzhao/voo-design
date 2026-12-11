import { describe, expect, it } from "vitest";
import {
  LOCAL_MODEL_DISK_MARGIN_BYTES,
  diskSpaceVerdict,
} from "../../src/shared/local_engine_contract.js";

const GB = 1e9;

describe("disk space verdict", () => {
  it("passes when the model plus margin fits", () => {
    const verdict = diskSpaceVerdict({ freeBytes: 10 * GB, requiredBytes: 2 * GB });
    expect(verdict).toMatchObject({ status: "enough", ok: true, freeBytes: 10 * GB });
    expect(verdict.neededBytes).toBe(2 * GB + LOCAL_MODEL_DISK_MARGIN_BYTES);
  });

  it("fails with a shortfall when the model does not fit", () => {
    const verdict = diskSpaceVerdict({ freeBytes: 1 * GB, requiredBytes: 2 * GB });
    expect(verdict.ok).toBe(false);
    expect(verdict.status).toBe("insufficient");
    expect(verdict.neededBytes).toBe(2 * GB + LOCAL_MODEL_DISK_MARGIN_BYTES);
    expect(verdict.shortfallBytes).toBe(
      verdict.neededBytes - 1 * GB,
    );
  });

  it("counts the margin at the boundary", () => {
    const requiredBytes = 2 * GB;
    const needed = requiredBytes + LOCAL_MODEL_DISK_MARGIN_BYTES;
    expect(diskSpaceVerdict({ freeBytes: needed, requiredBytes }).status).toBe("enough");
    expect(diskSpaceVerdict({ freeBytes: needed - 1, requiredBytes }).status).toBe(
      "insufficient",
    );
  });

  it("reports unknown space without blocking", () => {
    for (const freeBytes of [undefined, null, 0, -1, Number.NaN, "nope"]) {
      expect(diskSpaceVerdict({ freeBytes, requiredBytes: 2 * GB })).toMatchObject({
        status: "unknown",
        ok: true,
        freeBytes: null,
      });
    }
  });

  it("reports unknown when the required size is unknown", () => {
    expect(diskSpaceVerdict({ freeBytes: 10 * GB, requiredBytes: 0 })).toMatchObject({
      status: "unknown",
      ok: true,
      neededBytes: 0,
    });
  });
});
