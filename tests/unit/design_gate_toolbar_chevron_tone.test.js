import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The gate is CommonJS, so load the exact linter `npm run lint:design` uses
// instead of rebuilding its contrast configuration here.
const require = createRequire(import.meta.url);
const { createLinter } = require("../../design/lint.cjs");

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FILES = [
  "src/canvas/components/editor_family_menu.jsx",
  "src/canvas/components/editor_select_menu.jsx",
];

describe("toolbar menu chevron tone", () => {
  it("keeps the 24px chevron above the auxiliary-text contrast floor", async () => {
    // The chevron became a 24x24 hit target, but kept the 12px button's
    // text-white/30: 2.72:1 on the panel, under the 3:1 floor Design.md §11
    // sets for icons. Alpha text is still text, so the gate measures it.
    const eslint = createLinter(ROOT);
    const results = await eslint.lintFiles(FILES);
    const findings = results.flatMap((result) =>
      result.messages
        .filter((message) => message.messageId?.startsWith("contrast"))
        .map(
          (message) =>
            `${result.filePath.slice(ROOT.length)}:${message.line} ${message.message}`,
        ),
    );
    expect(findings).toEqual([]);
  });
});
