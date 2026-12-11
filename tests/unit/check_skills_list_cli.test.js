import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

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
