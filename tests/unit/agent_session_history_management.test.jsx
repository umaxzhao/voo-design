import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AgentSessionHistory, { filterSessions } from "../../src/canvas/components/agent-panel/agent_session_history.jsx";
import zh from "../../src/shared/i18n/zh.js";
import zhExtended from "../../src/shared/i18n/extended-zh.js";

const t = (key, vars) => {
  const template = zhExtended[key] ?? zh[key] ?? key;
  return String(template).replace(/\{(\w+)\}/g, (match, name) => vars?.[name] ?? match);
};

const sessions = [
  { id: "s1", title: "Alpha design" },
  { id: "s2", title: "Beta poster" },
];
const noop = () => {};

describe("conversation management", () => {
  it("filters conversations by title, case-insensitively", () => {
    expect(filterSessions(sessions, "")).toHaveLength(2);
    expect(filterSessions(sessions, "  beta ").map((s) => s.id)).toEqual(["s2"]);
    expect(filterSessions(sessions, "DESIGN").map((s) => s.id)).toEqual(["s1"]);
    expect(filterSessions(sessions, "missing")).toEqual([]);
  });

  it("renders search, rename and delete controls without a pending confirmation", () => {
    const markup = renderToStaticMarkup(
      <AgentSessionHistory
        t={t}
        sessions={sessions}
        activeId="s1"
        openSession={noop}
        removeSession={noop}
        onClose={noop}
        renamingSessionId={null}
        renameDraft=""
        setRenameDraft={noop}
        setRenamingSessionId={noop}
        renameSession={noop}
      />,
    );
    expect(markup).toContain('data-testid="agent-session-history"');
    expect(markup).toContain('aria-label="搜索对话"');
    expect(markup.match(/data-testid="agent-session-open"/g)).toHaveLength(2);
    expect(markup.match(/data-testid="agent-session-rename"/g)).toHaveLength(2);
    expect(markup.match(/data-testid="agent-session-delete"/g)).toHaveLength(2);
    expect(markup).toContain('aria-current="true"');
    expect(markup).not.toContain('data-testid="agent-session-delete-confirm"');
  });
});
