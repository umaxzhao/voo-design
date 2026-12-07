import { describe, expect, it } from "vitest";
import { needsDesktopBrowser } from "../../src/shared/online_editor_access.js";

const pointer = (matches) => (query) => ({
  matches: query === "(pointer: coarse) and (hover: none)" && matches,
});
const editor = (navigator, overrides = {}) => ({
  location: { protocol: "https:", pathname: "/editor/" },
  navigator,
  matchMedia: pointer(false),
  ...overrides,
});

describe("hosted editor desktop-only entry", () => {
  it.each([
    { userAgent: "iPhone Mobile Safari" },
    { userAgent: "Android 15; Pixel Tablet", userAgentData: { mobile: false } },
    { platform: "MacIntel", maxTouchPoints: 5, userAgent: "Macintosh Safari" },
    { userAgentData: { formFactors: ["Tablet"] } },
    { userAgentData: { mobile: true } },
  ])("requires a desktop browser for %j", navigator => {
    expect(needsDesktopBrowser(editor(navigator))).toBe(true);
  });

  it("covers touch-only tablet sessions while allowing a touch laptop with a fine pointer", () => {
    const windows = { userAgent: "Windows NT 10.0", maxTouchPoints: 5 };
    expect(needsDesktopBrowser(editor(windows, { matchMedia: pointer(true) }))).toBe(true);
    expect(needsDesktopBrowser(editor(windows, { innerWidth: 390 }))).toBe(false);
  });

  it("allows desktop browsers and ignores non-editor pages and native apps", () => {
    expect(needsDesktopBrowser(editor({ platform: "MacIntel", maxTouchPoints: 0 }))).toBe(false);
    const mobile = { userAgent: "iPhone" };
    expect(needsDesktopBrowser(editor(mobile, { location: { protocol: "https:", pathname: "/" } }))).toBe(false);
    expect(needsDesktopBrowser(editor(mobile, { location: { protocol: "chrome-extension:", pathname: "/editor/" } }))).toBe(false);
    expect(needsDesktopBrowser(editor(mobile, { electronAPI: { isElectron: true } }))).toBe(false);
    expect(needsDesktopBrowser(editor(mobile, { __TAURI_INTERNALS__: {} }))).toBe(false);
  });
});
