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

const HARNESS_SCRIPT = `
window.__ime = {
  setNative(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  },
  fire(el, type, data) { el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true })); },
  input(el, data, isComposing = true) {
    el.dispatchEvent(new InputEvent("input", { data, inputType: "insertCompositionText", isComposing, bubbles: true }));
  },
  key(el, name, keyCode = 0) {
    const event = new KeyboardEvent("keydown", { key: name, keyCode, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
  },
  tick() { return new Promise((resolve) => setTimeout(resolve, 0)); },
};`;

async function openHarness(pagePath, selector) {
  const page = await browser.newPage();
  await page.goto(baseUrl + pagePath);
  await page.waitForSelector(selector);
  await page.addScriptTag({ content: HARNESS_SCRIPT });
  return page;
}

/** Every case must report: no uncommitted side effect, one final effect, Escape did not act. */
function expectCompositionSafety({ during, final, escapeApplied }) {
  expect(during).toEqual([]);
  expect(final).toHaveLength(1);
  expect(escapeApplied).toBe(false);
}

const CASES = [
  ["canvas overlay", async () => {
    const page = await openHarness("tests/fixtures/ime/index.html", "textarea");
    try {
      return await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        const el = document.querySelector("textarea");
        el.focus();
        el.select();
        fire(el, "compositionstart", "");
        setNative(el, "ni");
        fire(el, "compositionupdate", "ni");
        input(el, "ni");
        await tick();
        const during = [...(window.__imeUpdates ?? [])];
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = (window.__imeUpdates ?? []).length > 0 || (window.__imeCommits ?? []).length > 0;
        setNative(el, "占位");
        fire(el, "compositionend", "");
        await tick();
        fire(el, "compositionstart", "");
        setNative(el, "你");
        fire(el, "compositionupdate", "你");
        input(el, "你");
        fire(el, "compositionend", "你");
        await tick();
        return { during, escapeApplied, final: [...(window.__imeUpdates ?? [])] };
      });
    } finally {
      await page.close();
    }
  }],
  ["layer rename", async () => {
    const page = await openHarness("tests/fixtures/ime/inputs.html", '[data-testid="rename"] button');
    try {
      return await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        document.querySelector('[data-testid="rename"] button').dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        await tick();
        const el = document.querySelector('[data-testid="rename"] input');
        el.focus();
        el.select();
        fire(el, "compositionstart", "");
        setNative(el, "ni");
        input(el, "ni");
        await tick();
        const during = [...(window.__renameCommits ?? [])];
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = document.activeElement !== el || (window.__renameCommits ?? []).length > 0;
        setNative(el, "Layer");
        fire(el, "compositionend", "");
        await tick();
        key(el, "Escape");
        await tick();
        return { during, escapeApplied, final: [...(window.__renameCommits ?? [])] };
      });
    } finally {
      await page.close();
    }
  }],
  ["agent composer", async () => {
    const page = await openHarness("tests/fixtures/ime/inputs.html", '[data-testid="composer"] input');
    try {
      const result = await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        window.__composerDispatches = [];
        window.__composerClosed = 0;
        const el = document.querySelector('[data-testid="composer"] input');
        el.focus();
        fire(el, "compositionstart", "");
        setNative(el, "ni");
        input(el, "ni");
        await tick();
        const during = [...(window.__composerDispatches ?? [])];
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = (window.__composerClosed ?? 0) > 0 || (window.__composerDispatches ?? []).length > 0;
        fire(el, "compositionend", "你");
        await tick();
        return { during, escapeApplied };
      });
      const input = page.locator('[data-testid="composer"] input');
      await input.fill("");
      await input.fill("你");
      await page.keyboard.press("Enter");
      const final = await page.evaluate(() => [...(window.__composerDispatches ?? [])]);
      return { ...result, final };
    } finally {
      await page.close();
    }
  }],
  ["find / replace search", async () => {
    const page = await openHarness("tests/fixtures/ime/inputs.html", '[data-testid="open-search"]');
    try {
      return await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        document.querySelector('[data-testid="open-search"]').click();
        await tick();
        const el = document.querySelector('[data-testid="find-replace-bar"] input[type="text"]');
        el.focus();
        fire(el, "compositionstart", "");
        setNative(el, "he");
        input(el, "he");
        await tick();
        const during = window.__searchFocus ? ["match"] : [];
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = (window.__searchClosed ?? 0) > 0;
        setNative(el, "hello");
        fire(el, "compositionend", "hello");
        await tick();
        return { during, escapeApplied, final: window.__searchFocus ? ["match"] : [] };
      });
    } finally {
      await page.close();
    }
  }],
  ["property hex field", async () => {
    const page = await openHarness("tests/fixtures/ime/inputs.html", '[data-testid="hex"] input');
    try {
      return await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        const el = document.querySelector('[data-testid="hex"] input');
        el.focus();
        fire(el, "compositionstart", "");
        setNative(el, "abc");
        input(el, "abc");
        await tick();
        const during = [...(window.__hexCommits ?? [])];
        key(el, "Enter", 229);
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = document.activeElement !== el || (window.__hexCommits ?? []).length > 0;
        fire(el, "compositionend", "abc");
        await tick();
        key(el, "Enter");
        await tick();
        return { during, escapeApplied, final: [...(window.__hexCommits ?? [])] };
      });
    } finally {
      await page.close();
    }
  }],
  ["frame size field", async () => {
    const page = await openHarness("tests/fixtures/ime/inputs.html", '[data-testid="frame-size"] input');
    try {
      return await page.evaluate(async () => {
        const { setNative, fire, input, key, tick } = window.__ime;
        const el = document.querySelector('[data-testid="frame-size"] input[aria-label$="W"]');
        el.focus();
        fire(el, "compositionstart", "");
        setNative(el, "120");
        input(el, "120");
        await tick();
        const during = [...(window.__frameSizes ?? [])];
        key(el, "Enter", 229);
        key(el, "Escape", 229);
        await tick();
        const escapeApplied = document.activeElement !== el || (window.__frameSizes ?? []).length > 0;
        fire(el, "compositionend", "120");
        await tick();
        key(el, "Enter");
        await tick();
        return { during, escapeApplied, final: [...(window.__frameSizes ?? [])] };
      });
    } finally {
      await page.close();
    }
  }],
];

describe("parameterised IME regression e2e", () => {
  // Each case boots a page against the shared Vite server; under the full
  // suite's parallel load a cold page load can exceed the 5 s default and
  // time out even though the composition assertions are sound.
  it.each(CASES)("%s: composition is safe", { timeout: 30_000 }, async (_name, run) => {
    expectCompositionSafety(await run());
  });
});
