import { describe, expect, it } from "vitest";
import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";
import { buildDesignQualityPrompt } from "../../src/canvas/agent/design_quality/prompt.js";
import { AI_GEN_TYPES } from "../../src/canvas/components/welcome_dashboard/welcome_constants.js";

// Design intent: a "3-page flow" is three screens, and screens are independent
// root frames side by side on the SAME canvas page. Editor pages belong to the
// user's workspace page list, not to the agent's toolset.
describe("multi-screen flows stay on one canvas page", () => {
  it("gives the agent no page-management tools", () => {
    const names = CANVAS_TOOL_SCHEMAS.map((tool) => tool.function.name);
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name) => /page/i.test(name))).toEqual([]);
  });

  it("instructs one independent root frame per screen, side by side", () => {
    const prompt = buildDesignQualityPrompt({
      userText: "创建一个 3 页的移动端登录流程，每页有标题和按钮",
    });
    expect(prompt).toContain("multi-screen flows");
    expect(prompt).toContain("independent top-level root Frame side by side");
    expect(prompt).toContain("Never wrap separate slides inside a giant parent frame");
  });

  it("sizes each screen from the mobile preset, not from a page count", () => {
    const mobile = AI_GEN_TYPES.find((preset) => preset.id === "mobile");
    expect(mobile).toMatchObject({ width: 393, height: 852, guidance: "welcome.guide.mobile" });
  });
});
