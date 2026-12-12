import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "vite";
import { chromium } from "playwright";

let server;
let browser;
let baseUrl;

beforeAll(async () => {
  server = await createServer({
    configFile: false,
    // Serve only the IME harness. Rooting the dev server at the repository
    // makes Vite scan every HTML entry in it (extension, website, ...) and
    // optimize their dependencies before this page can load, which pushed
    // page.goto past its 30s timeout under full-suite load.
    root: "tests/fixtures/ime",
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

describe("IME composition in the text overlay", () => {
  it("shows pinyin while composing, commits once, cancels on Escape and keeps undo", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl + "index.html");
      await page.waitForSelector("textarea");
      const snapshots = await page.evaluate(async () => {
        const ta = document.querySelector("textarea");
        ta.focus();
        ta.setSelectionRange(0, ta.value.length);
        const setNative = (value) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
          setter.call(ta, value);
        };
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        const snap = (label) => {
          const rect = ta.getBoundingClientRect();
          const style = getComputedStyle(ta);
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d");
          context.font = style.font;
          const caretX = rect.left + (Number.parseFloat(style.paddingLeft) || 0) +
            context.measureText(ta.value.slice(0, ta.selectionStart)).width;
          return {
            label,
            value: ta.value,
            selectionStart: ta.selectionStart,
            selectionEnd: ta.selectionEnd,
            caretX,
            rectLeft: rect.left,
            rectRight: rect.right,
            updates: [...(window.__imeUpdates ?? [])],
            commits: [...(window.__imeCommits ?? [])],
          };
        };
        const out = [snap("mounted")];

        ta.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true }));
        setNative("ni");
        ta.dispatchEvent(new CompositionEvent("compositionupdate", { data: "ni", bubbles: true }));
        ta.dispatchEvent(new InputEvent("input", { data: "ni", inputType: "insertCompositionText", isComposing: true, bubbles: true }));
        await tick();
        out.push(snap("composing-ni"));

        setNative("你");
        ta.dispatchEvent(new CompositionEvent("compositionupdate", { data: "你", bubbles: true }));
        ta.dispatchEvent(new InputEvent("input", { data: "你", inputType: "insertCompositionText", isComposing: true, bubbles: true }));
        await tick();
        out.push(snap("composing-final"));

        ta.dispatchEvent(new CompositionEvent("compositionend", { data: "你", bubbles: true }));
        ta.dispatchEvent(new InputEvent("input", { data: "你", inputType: "insertCompositionText", bubbles: true }));
        await tick();
        out.push(snap("committed"));

        const insertResult = document.execCommand("insertText", false, "X");
        await tick();
        out.push({ ...snap("native-insert"), insertResult });
        const undoResult = document.execCommand("undo");
        await tick();
        out.push({ ...snap("undo"), undoResult });

        ta.focus();
        ta.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true }));
        setNative("ma");
        ta.dispatchEvent(new CompositionEvent("compositionupdate", { data: "ma", bubbles: true }));
        ta.dispatchEvent(new InputEvent("input", { data: "ma", inputType: "insertCompositionText", isComposing: true, bubbles: true }));
        await tick();
        const escape = new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true, cancelable: true });
        ta.dispatchEvent(escape);
        setNative("你");
        ta.dispatchEvent(new CompositionEvent("compositionend", { data: "", bubbles: true }));
        await tick();
        out.push({ ...snap("escape-cancelled"), escapeDefaultPrevented: escape.defaultPrevented });

        ta.blur();
        await tick();
        out.push(snap("blurred"));
        return out;
      });

      const byLabel = Object.fromEntries(snapshots.map((snapshot) => [snapshot.label, snapshot]));
      expect(byLabel.mounted).toMatchObject({ value: "占位", selectionStart: 0, selectionEnd: 2, updates: [], commits: [] });
      // The composed pinyin is visible but not pushed into the canvas node.
      expect(byLabel["composing-ni"]).toMatchObject({ value: "ni", updates: [] });
      expect(byLabel["composing-final"]).toMatchObject({ value: "你", updates: [] });
      // One commit of the final text, replacing the selected placeholder.
      expect(byLabel.committed).toMatchObject({ value: "你", updates: ["你"], commits: [] });
      expect(byLabel.committed.value).not.toContain("占位");
      // A native edit after the commit is undoable and reflects back into React.
      expect(byLabel["native-insert"]).toMatchObject({ value: "你X", insertResult: true });
      expect(byLabel.undo).toMatchObject({ value: "你", undoResult: true, updates: ["你", "你X", "你"] });
      // Escape cancels: no update for "ma", the pre-composition value returns.
      expect(byLabel["escape-cancelled"]).toMatchObject({
        value: "你",
        updates: ["你", "你X", "你"],
        escapeDefaultPrevented: false,
      });
      expect(byLabel.blurred.commits).toEqual(["你"]);
      // The caret sits inside the textarea at the composition end, where the
      // browser anchors the IME candidate window.
      for (const label of ["composing-ni", "composing-final"]) {
        expect(byLabel[label].selectionStart).toBe(byLabel[label].value.length);
        expect(byLabel[label].caretX).toBeGreaterThanOrEqual(byLabel[label].rectLeft);
        expect(byLabel[label].caretX).toBeLessThanOrEqual(byLabel[label].rectRight);
      }
    } finally {
      await page.close();
    }
  }, 120_000);
});
