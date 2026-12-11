import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "vite";
import { chromium } from "playwright";

let server;
let browser;
let baseUrl;

beforeAll(async () => {
  server = await createServer({
    configFile: false,
    root: process.cwd(),
    server: { host: "127.0.0.1", port: 0 },
    esbuild: { jsx: "automatic" },
    logLevel: "silent",
  });
  await server.listen();
  baseUrl = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true, args: ["--in-process-gpu"] });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
}, 120_000);

async function openHarness() {
  const page = await browser.newPage();
  await page.goto(baseUrl + "tests/fixtures/ime/inputs.html");
  await page.waitForSelector('[data-testid="rename"] button');
  return page;
}

describe("IME composition across other text inputs", () => {
  it("layer rename: Escape cancels the IME first, then the rename", async () => {
    const page = await openHarness();
    try {
      const result = await page.evaluate(async () => {
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        document.querySelector('[data-testid="rename"] button').dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        await tick();
        const el = document.querySelector('[data-testid="rename"] input');
        const setNative = (value) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
        const fire = (type, data) => el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
        const input = (data, isComposing = true) => el.dispatchEvent(new InputEvent("input", { data, inputType: "insertCompositionText", isComposing, bubbles: true }));
        const key = (name, keyCode = 0) => {
          const event = new KeyboardEvent("keydown", { key: name, keyCode, bubbles: true, cancelable: true });
          el.dispatchEvent(event);
          return event;
        };
        el.focus();
        el.select();
        fire("compositionstart", "");
        setNative("ni");
        fire("compositionupdate", "ni");
        input("ni");
        key("Escape", 229);
        await tick();
        const during = {
          value: el.value,
          focused: document.activeElement === el,
          commits: [...(window.__renameCommits ?? [])],
        };
        setNative("Layer");
        fire("compositionend", "");
        await tick();
        const afterComposition = {
          value: el.value,
          commits: [...(window.__renameCommits ?? [])],
        };
        key("Escape");
        await tick();
        return { during, afterComposition, commits: [...(window.__renameCommits ?? [])] };
      });
      expect(result.during).toMatchObject({ value: "ni", focused: true, commits: [] });
      expect(result.afterComposition).toMatchObject({ value: "Layer", commits: [] });
      expect(result.commits).toEqual([{ index: 0, name: "Layer", cancelled: true }]);
    } finally {
      await page.close();
    }
  }, 120_000);

  it("agent composer: pinyin stays local and Escape does not close during composition", async () => {
    const page = await openHarness();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    try {
      // Real typing exercises the normal commit path.
      await page.locator('[data-testid="composer"] input').fill("你");
      await page.keyboard.press("Enter");
      const realCommit = await page.evaluate(() => [...(window.__composerDispatches ?? [])]);
      expect(realCommit).toEqual(["你"]);

      const result = await page.evaluate(async () => {
        window.__composerDispatches = [];
        window.__composerClosed = 0;
        const el = document.querySelector('[data-testid="composer"] input');
        const setNative = (value) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
        const fire = (type, data) => el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
        const input = (data, isComposing = true) => el.dispatchEvent(new InputEvent("input", { data, inputType: "insertCompositionText", isComposing, bubbles: true }));
        const key = (name, keyCode = 0) => el.dispatchEvent(new KeyboardEvent("keydown", { key: name, keyCode, bubbles: true, cancelable: true }));
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        el.focus();
        fire("compositionstart", "");
        setNative("ni");
        fire("compositionupdate", "ni");
        input("ni");
        key("Enter", 229);
        await tick();
        const during = {
          value: el.value,
          dispatches: [...(window.__composerDispatches ?? [])],
          closed: window.__composerClosed ?? 0,
        };
        key("Escape", 229);
        await tick();
        const escapeDuring = window.__composerClosed ?? 0;
        fire("compositionend", "你");
        await tick();
        return { during, escapeDuring };
      });
      expect(result.during).toMatchObject({ value: "ni", dispatches: [], closed: 0 });
      expect(result.escapeDuring).toBe(0);
      // A missing isComposingEvent import surfaces only as a page error from the
      // React keydown handler, so assert the handler never threw.
      expect(pageErrors).toEqual([]);
    } finally {
      await page.close();
    }
  }, 120_000);

  it("search box: Escape during composition neither closes nor moves the selection", async () => {
    const page = await openHarness();
    try {
      const result = await page.evaluate(async () => {
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        document.querySelector('[data-testid="open-search"]').click();
        await tick();
        const bar = document.querySelector('[data-testid="find-replace-bar"]');
        const el = bar.querySelector('input[type="text"]');
        const setNative = (value) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
        const fire = (type, data) => el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
        const input = (data, isComposing = true) => el.dispatchEvent(new InputEvent("input", { data, inputType: "insertCompositionText", isComposing, bubbles: true }));
        const key = (name, keyCode = 0) => el.dispatchEvent(new KeyboardEvent("keydown", { key: name, keyCode, bubbles: true, cancelable: true }));
        el.focus();
        fire("compositionstart", "");
        setNative("he");
        fire("compositionupdate", "he");
        input("he");
        await tick();
        const during = {
          value: el.value,
          closed: window.__searchClosed ?? 0,
          focusedMatch: window.__searchFocus ?? 0,
        };
        key("Escape", 229);
        await tick();
        const escapeDuring = window.__searchClosed ?? 0;
        setNative("hello");
        fire("compositionend", "hello");
        input("hello", false);
        await tick();
        const afterComposition = {
          closed: window.__searchClosed ?? 0,
          focusedMatch: window.__searchFocus ?? 0,
        };
        key("Escape");
        await tick();
        return { during, escapeDuring, afterComposition, escapeAfter: window.__searchClosed ?? 0 };
      });
      expect(result.during).toMatchObject({ value: "he", closed: 0, focusedMatch: 0 });
      expect(result.escapeDuring).toBe(0);
      expect(result.afterComposition.closed).toBe(0);
      expect(result.afterComposition.focusedMatch).toBeGreaterThan(0);
      expect(result.escapeAfter).toBe(1);
    } finally {
      await page.close();
    }
  }, 120_000);

  it("property hex field: Enter commits only after composition and Escape reverts", async () => {
    const page = await openHarness();
    try {
      const result = await page.evaluate(async () => {
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        const el = document.querySelector('[data-testid="hex"] input');
        const setNative = (value) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
        const fire = (type, data) => el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
        const input = (data, isComposing = true) => el.dispatchEvent(new InputEvent("input", { data, inputType: "insertCompositionText", isComposing, bubbles: true }));
        const key = (name, keyCode = 0) => el.dispatchEvent(new KeyboardEvent("keydown", { key: name, keyCode, bubbles: true, cancelable: true }));
        el.focus();
        fire("compositionstart", "");
        setNative("abc");
        fire("compositionupdate", "abc");
        input("abc");
        key("Enter", 229);
        await tick();
        const during = {
          focused: document.activeElement === el,
          commits: [...(window.__hexCommits ?? [])],
        };
        fire("compositionend", "abc");
        input("abc", false);
        key("Enter");
        await tick();
        const afterCommit = {
          focused: document.activeElement === el,
          commits: [...(window.__hexCommits ?? [])],
        };
        el.focus();
        setNative("def");
        input("def", false);
        key("Escape");
        await tick();
        return {
          during,
          afterCommit,
          afterEscape: {
            value: el.value,
            focused: document.activeElement === el,
            commits: [...(window.__hexCommits ?? [])],
          },
        };
      });
      expect(result.during).toMatchObject({ focused: true, commits: [] });
      expect(result.afterCommit).toMatchObject({ focused: false, commits: ["#aabbcc"] });
      expect(result.afterEscape).toMatchObject({ value: "#112233", focused: false, commits: ["#aabbcc"] });
    } finally {
      await page.close();
    }
  }, 120_000);
});
