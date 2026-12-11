import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const html = readFileSync(resolve(__dirname, "../../index.html"), "utf8");

describe("boot fallback", () => {
  it("shows a splash with a status role before the app mounts", () => {
    expect(html).toMatch(/class="boot-splash" role="status" aria-busy="true"/);
  });

  it("explains the splash when JavaScript is disabled", () => {
    expect(html).toContain("<noscript>");
    expect(html).toContain("boot-noscript");
  });
});
