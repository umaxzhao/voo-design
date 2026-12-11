import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MessageBotBadge, { messageBotId } from "../../src/canvas/components/agent-panel/message_bot_badge.jsx";
import ComposerBotIdentity from "../../src/canvas/components/agent-panel/composer_bot_identity.jsx";
import { getDesignBotById } from "../../src/shared/agent_persona.js";
import zhExtended from "../../src/shared/i18n/extended-zh.js";

const t = (key, vars) =>
  (zhExtended[key] ?? key).replace(/\{(\w+)\}/g, (match, name) => vars?.[name] ?? match);

describe("bot attribution in the shared conversation", () => {
  it("labels a message with its own bot name, avatar and aria-label", () => {
    const markup = renderToStaticMarkup(
      <MessageBotBadge item={{ botId: "designer" }} t={t} />,
    );
    expect(markup).toContain('data-testid="message-bot-badge"');
    expect(markup).toContain('data-bot-id="designer"');
    expect(markup).toContain("Hex");
    expect(markup).toContain("由 Hex 生成");
    expect(markup).toContain("<svg");
  });

  it("keeps legacy messages on the default bot instead of following the active one", () => {
    expect(messageBotId({})).toBe("general");
    expect(messageBotId({ botId: "designer" })).toBe("designer");
    const markup = renderToStaticMarkup(<MessageBotBadge item={{}} t={t} />);
    expect(markup).toContain('data-bot-id="general"');
    expect(markup).toContain("Voo");
  });

  it("shows which bot will answer in the composer", () => {
    const markup = renderToStaticMarkup(
      <ComposerBotIdentity bot={getDesignBotById("designer")} t={t} />,
    );
    expect(markup).toContain('data-testid="agent-composer-bot-identity"');
    expect(markup).toContain('data-bot-id="designer"');
    expect(markup).toContain("Hex");
    expect(markup).toContain("Hex 将回答");
  });
});
