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

const renderAgent = () =>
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

  it("labels the agent attachment file input", () => {
    const input = /<input[^>]*type="file"[^>]*>/.exec(renderAgent())?.[0] ?? "";
    expect(input).not.toBe("");
    expect(input).toMatch(/aria-label="[^"]+"/);
  });
});
