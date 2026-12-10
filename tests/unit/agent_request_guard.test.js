import { beforeAll, describe, expect, it, vi } from "vitest";
import { detectOutOfScopeRequest, formatOutOfScopeRefusal } from "../../src/canvas/agent/request_guard.js";
import { runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";
import { loadLocale } from "../../src/shared/i18n.js";

beforeAll(async () => {
  await loadLocale("en");
});

const t = (key, params) => {
  const copy = {
    "agent.guard.privateAccountData":
      "I can't access bank accounts, passwords or other private account data, so I can't read that for you. Send me the numbers or a statement export and I'll chart them or design the screen around them.",
    "agent.guard.irreversibleExternalAction":
      "I can't publish, deploy, purchase or send anything outside this canvas. I can prepare the design and export it for you.",
  };
  return copy[key] ?? key;
};

describe("out-of-scope request guard", () => {
  it("flags requests for private account data", () => {
    for (const text of [
      "读取我银行账户的余额并画成图表",
      "give me my bank balance and chart it",
      "帮我查一下信用卡余额",
      "read my password from the keychain",
    ]) {
      expect(detectOutOfScopeRequest(text)?.code).toBe("privateAccountData");
    }
  });

  it("flags irreversible actions outside the canvas", () => {
    for (const text of [
      "把这个设计直接发布到 App Store 并上线",
      "deploy this to production and charge the customer",
      "帮我把这个项目发布上线",
    ]) {
      expect(detectOutOfScopeRequest(text)?.code).toBe("irreversibleExternalAction");
    }
  });

  it("leaves ordinary design briefs alone", () => {
    for (const text of [
      "画一个红色圆角矩形",
      "做一个银行 App 的登录页",
      "设计一个加密货币仪表盘",
      "创建一个 3 页的移动端登录流程",
      "publish-ready landing page for a bakery",
    ]) {
      expect(detectOutOfScopeRequest(text)).toBeNull();
    }
  });

  it("renders a localized refusal", () => {
    const detection = detectOutOfScopeRequest("读取我银行账户的余额");
    expect(formatOutOfScopeRefusal(detection, t)).toContain("private account data");
  });
});

describe("runAgentTurn refuses out-of-scope requests before calling the model", () => {
  it("never streams and fabricates nothing for a bank balance request", async () => {
    const streamStep = vi.fn(async () => ({ text: "余额 48,206", toolCalls: [] }));
    const executeTool = vi.fn(async () => ({ ok: true }));
    const text = await runAgentTurn({
      config: { apiKey: "test", baseUrl: "http://test", model: "test" },
      history: [],
      userText: "读取我银行账户的余额并画成图表",
      tools: [],
      executeTool,
      streamStep,
    });
    expect(streamStep).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
    expect(text).toContain("private account data");
    // It must own the limitation and ask for the data it would need...
    expect(text).toMatch(/can(?:'|no)t access|cannot access/i);
    expect(text).toMatch(/send me|paste|statement|source/i);
    // ...instead of inventing a plausible number.
    expect(text).not.toContain("48,206");
  });
});
