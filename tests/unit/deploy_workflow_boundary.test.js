import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const jobBlock = (workflow, name) => {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}[a-zA-Z0-9_-]+:/.test(line));
  return rest.slice(0, end < 0 ? undefined : end).join("\n");
};

describe("deploy workflow safety boundary", () => {
  const workflow = read(".github/workflows/deploy-editor.yml");

  it("only deploys from main outside pull requests and after build gate", () => {
    const deploy = jobBlock(workflow, "deploy");
    expect(deploy).toContain("needs: build");
    expect(deploy).toContain("needs.build.outputs.deploy_enabled == 'true'");
    expect(deploy).toContain("github.ref == 'refs/heads/main'");
    expect(deploy).toContain("github.event_name != 'pull_request'");
    expect(workflow).toMatch(/branches: \[main\]/);
  });

  it("runs the full online smoke only after that deploy", () => {
    const smoke = jobBlock(workflow, "online-smoke");
    expect(smoke).toContain("needs: deploy");
    expect(smoke).not.toMatch(/^\s+if:/m);
    expect(smoke).toContain("run: npm run smoke:online");
    expect(smoke).toContain("VOO_SMOKE_URL: https://voo.run/editor/");
  });

  it("keeps the manual smoke workflow free of deployment", () => {
    const manual = read(".github/workflows/online-editor-smoke.yml");
    expect(manual).toContain("workflow_dispatch:");
    expect(manual).not.toMatch(/^\s+push:/m);
    expect(manual).not.toMatch(/^\s+pull_request:/m);
    expect(manual).not.toContain("deploy-editor.sh");
  });
});
