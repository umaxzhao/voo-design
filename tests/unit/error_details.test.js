import { describe, expect, it } from "vitest";
import { formatBoundaryDetails } from "../../src/shared/error_details.js";

describe("formatBoundaryDetails", () => {
  it("keeps the message, JS stack and component stack", () => {
    const error = new Error("Cannot access 'ji' before initialization");
    error.stack = "Error: boom\n    at chunk.js:1:2";
    const details = formatBoundaryDetails(error, {
      componentStack: "\n    at Editor\n    at App",
    });
    expect(details).toContain("Cannot access 'ji' before initialization");
    expect(details).toContain("at chunk.js:1:2");
    expect(details).toContain("at Editor");
  });

  it("handles a missing error", () => {
    expect(formatBoundaryDetails(null, null)).toBe("");
  });
});
