import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(__dirname, "../../src/canvas/components/welcome_dashboard.jsx"), "utf8");

describe("welcome tabs", () => {
  it("only switches to tabs the workspace renders", () => {
    const rendered = new Set([...source.matchAll(/activeTab === "([\w-]+)"/g)].map((match) => match[1]));
    const requested = [...source.matchAll(/setActiveTab\("([\w-]+)"\)/g)].map((match) => match[1]);
    expect(requested.length).toBeGreaterThan(0);
    for (const tab of requested) expect(rendered, tab).toContain(tab);
  });
});
