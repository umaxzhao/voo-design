import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { VOO_DESIGN_SKILL_CONTENT } from "../../src/shared/voo_design_skill.js";

it("--diff exits 1 and reports a check that started failing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-check-"));
  try {
    fs.mkdirSync(path.join(dir, "docs"));
    // No reference link, so "docs index links the skill reference" fails.
    fs.writeFileSync(path.join(dir, "docs/README.md"), "# docs\n");
    fs.symlinkSync(path.resolve("src"), path.join(dir, "src"));
    fs.writeFileSync(
      path.join(dir, "state.json"),
      JSON.stringify({
        context: {},
        checks: [{ name: "docs index links the skill reference", ok: true }],
      }),
    );

    let status = 0;
    let output = "";
    try {
      output = execFileSync(process.execPath, [path.resolve("scripts/check-skills-list.mjs"), "--diff"], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, SKILLS_CHECK_STATE: path.join(dir, "state.json") },
      });
    } catch (error) {
      status = error.status;
      output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    }

    expect(status).toBe(1);
    expect(output).toContain("~ docs index links the skill reference: pass -> fail");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("--context-size reports UTF-8 bytes, not UTF-16 code units", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-size-"));
  try {
    const output = execFileSync(
      process.execPath,
      [path.resolve("scripts/check-skills-list.mjs"), "--context-size", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    const { contextSize } = JSON.parse(output);
    const bytes = Buffer.byteLength(VOO_DESIGN_SKILL_CONTENT, "utf8");

    // The skill contains non-ASCII text, so its UTF-8 byte size is larger than
    // its JavaScript string length; the 9-10 KiB target is defined in bytes.
    expect(bytes).toBeGreaterThan(VOO_DESIGN_SKILL_CONTENT.length);
    expect(contextSize.houseSkillBytes).toBe(bytes);
    // Positive over the upper bound, negative under the lower bound, 0 inside.
    const expectedDelta =
      bytes > contextSize.targetMax
        ? bytes - contextSize.targetMax
        : bytes < contextSize.targetMin
          ? -(contextSize.targetMin - bytes)
          : 0;
    expect(contextSize.deltaToTarget).toBe(expectedDelta);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps the house skill inside the 9-10 KiB context budget", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-budget-"));
  try {
    const output = execFileSync(
      process.execPath,
      [path.resolve("scripts/check-skills-list.mjs"), "--context-size", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    const { contextSize } = JSON.parse(output);
    // The target is a budget, not a note: the local-context retry now shrinks
    // any prompt, so a smaller house skill no longer breaks compaction.
    expect(contextSize.deltaToTarget).toBe(0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("the skills guide quotes the house skill size in UTF-8 bytes", () => {
  const guide = fs.readFileSync(path.resolve("docs/skills-guide.md"), "utf8");
  const quoted = guide.match(/house skill context is ([\d,]+) B/);

  // The guide is prose, so the number can drift; it must match the real size.
  expect(quoted).not.toBeNull();
  const bytes = Buffer.byteLength(VOO_DESIGN_SKILL_CONTENT, "utf8");
  expect(Number(quoted[1].replaceAll(",", ""))).toBe(bytes);
});
