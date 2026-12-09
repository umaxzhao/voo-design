import { describe, expect, it } from "vitest";
import { CATEGORIES, COMMENT, patchDesktopEntry } from "../../scripts/patch-appimage-desktop.mjs";

const entry = [
  "[Desktop Entry]",
  "Categories=",
  "Comment=VOO Create (Tauri 2 shell)",
  "Exec=voo-design-tauri %F",
  "Icon=voo-design-tauri",
  "MimeType=application/x-voo",
  "Name=VOO Create",
  "Type=Application",
  "",
].join("\n");

describe("patchDesktopEntry", () => {
  it("fills Categories and Comment while preserving every other line", () => {
    const { text, changed } = patchDesktopEntry(entry);
    expect(changed).toBe(true);
    const lines = text.split("\n");
    expect(lines).toContain(`Categories=${CATEGORIES}`);
    expect(lines).toContain(`Comment=${COMMENT}`);
    for (const kept of ["Exec=voo-design-tauri %F", "Icon=voo-design-tauri", "MimeType=application/x-voo"]) {
      expect(lines).toContain(kept);
    }
  });

  it("is idempotent", () => {
    const once = patchDesktopEntry(entry);
    const twice = patchDesktopEntry(once.text);
    expect(twice.changed).toBe(false);
    expect(twice.text).toBe(once.text);
  });

  it("keeps CRLF line endings and appends missing keys", () => {
    const crlf = "[Desktop Entry]\r\nName=VOO Create\r\nType=Application\r\n";
    const { text, changed } = patchDesktopEntry(crlf);
    expect(changed).toBe(true);
    expect(text).toContain(`Categories=${CATEGORIES}\r\n`);
    expect(text).toContain(`Comment=${COMMENT}\r\n`);
    expect(text).not.toMatch(/[^\r]\n/);
  });
});
