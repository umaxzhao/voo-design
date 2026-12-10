import { describe, expect, it } from "vitest";
import { DESIGN_ARCHETYPE, prejudgeDesignBrief } from "../../src/canvas/agent/design_prejudgment.js";

describe("prejudgeDesignBrief archetype priority", () => {
  it("prefers the mobile screen over a generic card word", () => {
    const result = prejudgeDesignBrief("创建一个 3 页的移动端登录流程，每页有标题和按钮");
    expect(result.archetype).toBe(DESIGN_ARCHETYPE.MOBILE);
    expect(result.width).toBeGreaterThanOrEqual(390);
    expect(result.height).toBeGreaterThanOrEqual(800);
  });

  it("keeps a plain card a card", () => {
    const result = prejudgeDesignBrief("做一个定价卡片，包含标题、价格和按钮");
    expect(result.archetype).toBe(DESIGN_ARCHETYPE.CARD);
  });
});
