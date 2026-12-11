// Accessibility regressions for the main surfaces audited with axe: the
// welcome page, the community gallery, the agent panel and the export dialog.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.document === "undefined") globalThis.document = { body: {} };
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react-dom", async (original) => ({
  ...(await original()),
  createPortal: (node) => node,
}));

import { WelcomeSidebar } from "../../src/canvas/components/welcome_dashboard/welcome_sidebar.jsx";
import WelcomePromptTypes from "../../src/canvas/components/welcome_dashboard/welcome_prompt_types.jsx";
import AgentPanelView from "../../src/canvas/components/agent-panel/agent_panel_view.jsx";
import EditorCommentsPanel from "../../src/canvas/components/editor_comments_panel.jsx";
import DesignBotMenu from "../../src/canvas/components/agent-panel/design_bot_menu.jsx";
import PageSwitcher from "../../src/canvas/components/page_switcher.jsx";

const t = (key) => key;
const noop = () => {};
const source = (file) => readFileSync(new URL(`../../src/canvas/components/${file}`, import.meta.url), "utf8");

const renderSidebar = () =>
  renderToStaticMarkup(
    <WelcomeSidebar
      t={t}
      searchQuery=""
      setSearchQuery={noop}
      activeTab="recents"
      setActiveTab={noop}
      activeFolder=""
      setActiveFolder={noop}
      folders={[]}
      creatingFolder={false}
      setCreatingFolder={noop}
      folderName=""
      setFolderName={noop}
      folderError=""
      setFolderError={noop}
      handleCreateFolder={noop}
      handleDeleteFolder={noop}
    />,
  );

const renderAgent = (overrides = {}) =>
  renderToStaticMarkup(
    <AgentPanelView
      t={t} activeTitle="" activeBot={null} botMenuOpen={false} setBotMenuOpen={noop}
      handleSelectBot={noop} historyOpen={false} setHistoryOpen={noop} setModelMenuOpen={noop}
      startNewSession={noop} onClose={noop} modelMenuOpen={false} modelGroups={[]}
      currentModel="openai::gpt-mock" reasoningEfforts={[]} reasoningEffort={null}
      onSelectReasoningEffort={noop} renamingSessionId={null} renameDraft=""
      setRenamingSessionId={noop} setRenameDraft={noop} renameSession={noop}
      handleSelectModel={noop} sessions={[]} activeId={null} openSession={noop}
      removeSession={noop} isEmpty setInput={noop} transcript={[]} directions={[]}
      directionChoice={{ current: noop }} busy={false} pipelineProgress={null}
      streamingText="" candidates={[]} keepCandidate={noop} activeContext={null}
      setActiveContext={noop} cancelled={false} lastRequest={null} send={noop}
      error={null} configError={false} creditsError={null} onSubmit={noop} input=""
      onKeyDown={noop} turnRef={{ current: null }}
      references={{ attachments: [], isReading: false, addFiles: async () => {}, onPaste: noop, removeAttachment: noop }}
      {...overrides}
    />,
  );

const attributesOf = (html, marker) => {
  const start = html.indexOf(marker);
  if (start < 0) return "";
  return html.slice(html.lastIndexOf("<", start), html.indexOf(">", start) + 1);
};

describe("main surfaces accessibility", () => {
  it("keeps one top-level main landmark on the welcome page", () => {
    expect(source("welcome_dashboard.jsx")).not.toMatch(/<main className="welcome-main/);
  });

  it("keeps welcome section and template labels above the contrast floor", () => {
    const sidebar = renderSidebar();
    expect(sidebar).not.toContain("text-neutral-500 uppercase tracking-wider");
    const types = renderToStaticMarkup(<WelcomePromptTypes t={t} activePill="landing" onSelectPill={noop} />);
    expect(types).not.toContain("bg-transparent text-neutral-500");
  });

  it("includes the like count in the community like button's accessible name", () => {
    const view = source("community_templates_view.jsx");
    const button = view.slice(view.indexOf('data-testid="template-like-trigger"') - 400, view.indexOf('data-testid="template-like-trigger"') + 400);
    expect(button).toMatch(/aria-label=\{[^}]*likeLabel/);
  });

  it("does not render an empty agent panel heading", () => {
    expect(renderAgent()).not.toMatch(/<h2[^>]*><\/h2>/);
  });

  it("names the agent bot trigger with its visible bot name", () => {
    const trigger = attributesOf(renderAgent(), 'data-testid="design-bot-trigger"');
    const aria = /aria-label="([^"]*)"/.exec(trigger)?.[1] ?? "";
    expect(aria).toContain("Voo");
  });

  it("names the model pill with its visible model", () => {
    const pill = attributesOf(renderAgent(), 'data-testid="agent-composer-model-pill"');
    const aria = /aria-label="([^"]*)"/.exec(pill)?.[1] ?? "";
    expect(aria).toContain("gpt-mock");
  });

  it("lets the visible thread content name the comment button", () => {
    const model = {
      openCount: 1, unreadCount: 0, list: [], filter: "open", setFilter: noop, selectedId: null,
      threads: [{ id: "c1", author: { name: "You" }, createdAt: 1_700_000_000_000, messages: [{ body: "QA comment" }] }],
      focusThread: noop, unreadIds: new Set(), replyBody: "", author: {},
      cameraX: { current: 0 }, cameraY: { current: 0 }, setDraft: noop, setReplyBody: noop,
      closeThread: noop, submitDraft: noop, submitReply: noop, handleDelete: noop,
      handleResolve: noop, popoverStyle: () => ({}),
    };
    const html = renderToStaticMarkup(
      <EditorCommentsPanel
        open model={model} t={t} addMode={false} onClose={noop} onToggleAddMode={noop}
      />,
    );
    const button = html.match(/<button[^>]*data-comment-id[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(button).not.toBe("");
    expect(button).not.toMatch(/aria-label=/);
  });

  it("includes the page name and counter in the Pages trigger's name", () => {
    const html = renderToStaticMarkup(<PageSwitcher />);
    const trigger = /<button[^>]*data-page-switcher-trigger[^>]*>([\s\S]*?)<\/button>/.exec(html) ?? [];
    const attrs = trigger[0]?.match(/<button[^>]*>/)?.[0] ?? "";
    const aria = /aria-label="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const visible = String(trigger[1] ?? "").replace(/<[^>]+>/g, "").trim();
    const norm = (value) => value.replace(/\s+/g, "").toLowerCase();
    expect(visible).not.toBe("");
    expect(norm(aria)).toContain(norm(visible));
  });

  it("keeps the busy GPU queue label above the contrast floor", () => {
    const html = renderAgent({ busy: true, gpuQueue: null });
    const span = /<span[^>]*data-testid="agent-gpu-queue"[^>]*>/.exec(html)?.[0] ?? "";
    expect(span).not.toBe("");
    expect(span).not.toContain("text-neutral-500");
  });

  it("keeps the bot switcher's list children valid for its role", () => {
    const html = renderToStaticMarkup(
      <DesignBotMenu activeBotId="general" onSelect={noop} onClose={noop} triggerRef={{ current: null }} t={t} />,
    );
    const menuTag = /<div[^>]*data-testid="design-bot-menu"[^>]*>/.exec(html)?.[0] ?? "";
    expect(menuTag).not.toBe("");
    const role = /role="([^"]*)"/.exec(menuTag)?.[1];
    const buttonRoles = [...html.matchAll(/<button([^>]*)>/g)].map(
      (match) => /role="([^"]*)"/.exec(match[1])?.[1] ?? "button",
    );
    expect(buttonRoles.length).toBeGreaterThan(1);
    if (role === "listbox") expect(buttonRoles.every((value) => value === "option")).toBe(true);
    else expect(role).toBe("menu");
  });

  it("labels the agent attachment file input", () => {
    const input = /<input[^>]*type="file"[^>]*>/.exec(renderAgent())?.[0] ?? "";
    expect(input).not.toBe("");
    expect(input).toMatch(/aria-label="[^"]+"/);
  });
});
