import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(__dirname, "../../src/canvas/components/image_editor.jsx"), "utf8");

describe("workspace canvas", () => {
  it("has an accessible name while the chrome canvas stays hidden", () => {
    const workspace = source.slice(source.indexOf('data-testid="workspace-skia-canvas"'), source.indexOf('data-testid="workspace-skia-canvas"') + 220);
    expect(workspace).toContain("aria-label=");
    const chrome = source.slice(source.indexOf('data-testid="workspace-chrome-canvas"'), source.indexOf('data-testid="workspace-chrome-canvas"') + 220);
    expect(chrome).toContain('aria-hidden="true"');
  });
});
