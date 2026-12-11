import { describe, expect, it } from "vitest";
import {
  deleteBlockedReason,
  freedBytesForModel,
} from "../../src/canvas/components/local_model_management.js";

describe("freed space", () => {
  it("uses the real on-disk size when the engine reported one", () => {
    expect(freedBytesForModel({ sizeBytes: 12_345, expectedBytes: 99_999 })).toBe(12_345);
  });

  it("falls back to the catalog size", () => {
    expect(freedBytesForModel({ sizeBytes: 0, expectedBytes: 99_999 })).toBe(99_999);
    expect(freedBytesForModel({ expectedBytes: 42 })).toBe(42);
  });

  it("returns 0 when neither is known", () => {
    expect(freedBytesForModel({})).toBe(0);
    expect(freedBytesForModel(null)).toBe(0);
  });
});

describe("delete blocking", () => {
  it("blocks while the same model is downloading, before any other reason", () => {
    expect(
      deleteBlockedReason({
        downloading: true,
        busy: true,
        connected: false,
      }),
    ).toBe("downloading");
  });

  it("blocks while another operation is busy or the engine is disconnected", () => {
    expect(deleteBlockedReason({ busy: true, connected: true })).toBe("busy");
    expect(deleteBlockedReason({ connected: false, hasDesktopBridge: false })).toBe(
      "disconnected",
    );
  });

  it("allows deletion when idle and connected", () => {
    expect(deleteBlockedReason({ connected: true })).toBe("");
    expect(deleteBlockedReason({ hasDesktopBridge: true })).toBe("");
  });
});
