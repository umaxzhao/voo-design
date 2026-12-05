import { describe, expect, it } from "vitest";
import {
  isEmbedPage,
  isEmbedQuery,
  isHarnessPage,
  isHarnessQuery,
  isMcpCompanionPage,
  isMcpCompanionQuery,
  shouldHideInAppAiPage,
  shouldHideInAppAiQuery,
} from "../../src/shared/embed_mode.js";

describe("embed mode query", () => {
  it.each([
    ["?embed", true],
    ["?embed=1", true],
    ["?embed=true", true],
    ["?minimal", true],
    ["?minimal=1&foo=bar", true],
    ["?em=1", false],
    ["", false],
    ["?foo=embed", false],
    ["?embedding=1", false],
  ])("%s -> %s", (search, expected) => {
    expect(isEmbedQuery(search)).toBe(expected);
  });

  it("treats a missing value and a false-looking value as embedded", () => {
    // Presence-based: the panel sends `?embed`, and a bare flag must count.
    expect(isEmbedQuery("?embed=")).toBe(true);
    expect(isEmbedQuery("?embed=false")).toBe(true);
  });

  it("is safe outside a browser", () => {
    expect(isEmbedPage()).toBe(false);
  });
});

describe("harness panel query", () => {
  it.each([
    ["?harness", true],
    ["?harness=1", true],
    ["?panel=1", true],
    ["?embed=1", false],
    ["?minimal", false],
    ["", false],
  ])("%s -> %s", (search, expected) => {
    expect(isHarnessQuery(search)).toBe(expected);
  });

  it("is safe outside a browser", () => {
    expect(isHarnessPage()).toBe(false);
  });
});

describe("mcp companion & hide-in-app-ai query", () => {
  it.each([
    ["?mcp=1", true],
    ["?mcp", true],
    ["?companion=1", true],
    ["?no-ai=1", true],
    ["?embed=1", false],
    ["", false],
  ])("isMcpCompanionQuery(%s) -> %s", (search, expected) => {
    expect(isMcpCompanionQuery(search)).toBe(expected);
  });

  it.each([
    ["?mcp=1", true],
    ["?companion=1", true],
    ["?no-ai=1", true],
    ["?embed=1", true],
    ["?harness=1", true],
    ["?mcp=1&ai=1", false],
    ["?embed=1&ai=true", false],
    ["", false],
  ])("shouldHideInAppAiQuery(%s) -> %s", (search, expected) => {
    expect(shouldHideInAppAiQuery(search)).toBe(expected);
  });

  it("is safe outside a browser", () => {
    expect(isMcpCompanionPage()).toBe(false);
    expect(shouldHideInAppAiPage()).toBe(false);
  });
});
