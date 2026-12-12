import { describe, expect, it } from "vitest";
import { buildInvocation } from "../../scripts/ensure-dist.mjs";

describe("ensure-dist build launch", () => {
  it("runs npm through the command shell on Windows", () => {
    expect(buildInvocation("win32")).toEqual({ command: "npm", options: { shell: true } });
  });

  it("runs npm directly on POSIX", () => {
    expect(buildInvocation("linux")).toEqual({ command: "npm", options: {} });
  });
});
