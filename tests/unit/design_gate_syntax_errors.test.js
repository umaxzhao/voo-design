// The design gate is the only lint that guards this tree, so a file it cannot
// parse must be a finding, not a silent pass. A duplicated import binding (two
// commits adding the same import on different lines merge cleanly) makes the
// module uncompilable while ESLint reports it as `fatal`, not as one of the
// design rule's messages.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { createLinter, lintCode } = require("../../design/lint.cjs");

const DUPLICATE_IMPORT =
  'import { isComposingEvent } from "../../shared/ime.js";\n' +
  'import { useI18n } from "../use_i18n.js";\n' +
  'import { isComposingEvent } from "../../shared/ime.js";\n' +
  "export const handler = (event) => isComposingEvent(event);\n";

const roots = [];
afterAll(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("design gate syntax reporting", () => {
  it("reports a duplicated import binding when linting one path", async () => {
    const linter = createLinter(process.cwd());
    const findings = await lintCode(linter, DUPLICATE_IMPORT, "src/duplicate_import.js");

    expect(findings).toHaveLength(1);
    expect(findings[0].label).toBe("syntax");
    expect(findings[0].message).toContain("already been declared");
  });

  it("reports a duplicated import binding when linting the tree", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "voo-design-gate-"));
    roots.push(root);
    await writeFile(path.join(root, "duplicate_import.js"), DUPLICATE_IMPORT);

    const [result] = await createLinter(root).lintFiles(["."]);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].fatal).toBe(true);
    expect(result.messages[0].message).toContain("already been declared");
  });
});
