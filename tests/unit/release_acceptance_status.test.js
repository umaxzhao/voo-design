import { describe, expect, it } from "vitest";
import { classifyReport, summarise } from "../../scripts/release-acceptance-status.mjs";

const verified = (revision = "abc") => ({ revision, complete: true, results: [{ step: 1, command: ["npm", "test"], exitCode: 0 }] });

describe("release acceptance status", () => {
  it("passes only when every required platform is verified", () => {
    const summary = summarise({ reports: { linux: verified(), mac: verified(), win: verified() }, required: ["linux", "mac", "win"] });
    expect(summary.code).toBe(0);
    expect(summary.verdict).toBe("VERIFIED");
  });

  it("keeps a missing platform incomplete instead of passing", () => {
    const summary = summarise({ reports: { linux: verified() }, required: ["linux", "mac"] });
    expect(summary.code).toBe(2);
    expect(summary.verdict).toBe("INCOMPLETE");
    expect(summary.rows.find((row) => row.platform === "mac").status).toBe("MISSING");
  });

  it("treats a non-complete report as incomplete", () => {
    const summary = summarise({ reports: { linux: { ...verified(), complete: false } }, required: ["linux"] });
    expect(summary.code).toBe(2);
    expect(summary.verdict).toBe("INCOMPLETE");
  });

  it("fails on any non-zero step", () => {
    const summary = summarise({ reports: { linux: { complete: true, results: [{ step: 1, command: ["npm", "test"], exitCode: 1 }] } }, required: ["linux"] });
    expect(summary.code).toBe(1);
    expect(summary.verdict).toBe("FAILED");
  });

  it("never allows deploy off main, even with complete evidence", () => {
    const summary = summarise({ reports: { linux: verified() }, required: ["linux"], ref: "refs/heads/integration/editor-ui-fixes", deployCheck: true });
    expect(summary.code).toBe(3);
    expect(summary.verdict).toBe("VERIFIED_BUT_NOT_DEPLOYABLE");
    expect(summary.deployBlocked).toBe(true);
  });

  it("classifies malformed evidence as invalid", () => {
    expect(classifyReport(null).status).toBe("INVALID");
    expect(classifyReport({}).status).toBe("INVALID");
    expect(classifyReport({ complete: true, results: [] })).toMatchObject({ status: "VERIFIED", reason: "0 steps passed" });
  });
});
