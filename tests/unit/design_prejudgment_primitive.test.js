import { describe, expect, it } from "vitest";
import {
  classifyPrimitiveRequest,
  formatPrimitiveRoutingPrompt,
} from "../../src/canvas/agent/design_prejudgment.js";

describe("primitive shape request routing", () => {
  it("classifies an exact-parameter rectangle brief as a primitive", () => {
    const result = classifyPrimitiveRequest(
      "画一个 200×120 的红色圆角矩形，圆角 16px，放在画布左上角 x=40、y=60。然后把它的填充色改成蓝色 #2F6FED，并向右移动 100px（最终 x=140）。",
    );
    expect(result.primitive).toBe(true);
    expect(result.shape).toBe("rectangle");
    expect(result.width).toBe(200);
    expect(result.height).toBe(120);
    expect(result.radius).toBe(16);
    expect(result.x).toBe(40);
    expect(result.y).toBe(60);
  });

  it("classifies a plain colored shape brief as a primitive", () => {
    const result = classifyPrimitiveRequest("画一个红色圆角矩形");
    expect(result.primitive).toBe(true);
    expect(result.shape).toBe("rectangle");
  });

  it("classifies an explicit circle diameter as a primitive", () => {
    const result = classifyPrimitiveRequest("draw a green circle, diameter 160px, centered");
    expect(result.primitive).toBe(true);
    expect(result.shape).toBe("ellipse");
    expect(result.width).toBe(160);
    expect(result.height).toBe(160);
  });

  it("does not treat multi-page or multi-element briefs as primitives", () => {
    for (const text of [
      "创建一个 3 页的移动端登录流程，每页有标题和按钮",
      "做一个银行 App 的登录页",
      "design a landing page with a hero and three feature cards",
      "画一个矩形，再加 3 个按钮和一段说明文字",
    ]) {
      expect(classifyPrimitiveRequest(text).primitive).toBe(false);
    }
  });

  it("formats a routing instruction that pins create_shape over a page build", () => {
    const prompt = formatPrimitiveRoutingPrompt(classifyPrimitiveRequest("画一个 200×120 的红色圆角矩形"));
    expect(prompt).toContain("create_shape");
    expect(prompt).toContain("200×120");
    expect(prompt).toContain("Do not build a page");
    expect(prompt).not.toContain("build_layout with a full page");
    expect(formatPrimitiveRoutingPrompt(classifyPrimitiveRequest("做一个落地页"))).toBe("");
  });
});
