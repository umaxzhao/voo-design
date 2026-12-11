// Polyfill the browser globals this component's imports touch in Node.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}

import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeRecentsTab } from "../../src/canvas/components/welcome_dashboard/welcome_recents_tab.jsx";

const t = (key) => key;

function render(overrides = {}) {
  return renderToStaticMarkup(
    <WelcomeRecentsTab
      t={t}
      activePill="landing"
      handleSelectPill={() => {}}
      promptText=""
      setPromptText={() => {}}
      modelGroups={[]}
      modelId="credits::voo-trial"
      handleSelectModel={() => {}}
      styleId="auto"
      setStyleId={() => {}}
      designSystemId="auto"
      handleSelectDesignSystem={() => {}}
      size={{ width: 1440, height: 900 }}
      setSize={() => {}}
      candidates={1}
      setCandidates={() => {}}
      attachments={[]}
      attachmentError=""
      attachmentInputRef={{ current: null }}
      fileInputRef={{ current: null }}
      screenshotInputRef={{ current: null }}
      references={{ isReading: false }}
      submitting={false}
      configNotice={null}
      openAgentSettings={() => {}}
      handlePromptSubmit={() => {}}
      mobileSearchOpen={false}
      mobileSearchRef={{ current: null }}
      searchQuery=""
      setSearchQuery={() => {}}
      setMobileSearchOpen={() => {}}
      sharedCollectionProps={{
        t,
        items: [],
        mode: "grid",
        activeTab: "recents",
        activeFolder: "all",
        fileList: [],
        menuRef: { current: null },
        sortBy: "recent",
        setSortBy: () => {},
        sortMenuOpen: false,
        setSortMenuOpen: () => {},
        viewMode: "grid",
        setViewMode: () => {},
        searchQuery: "",
        activeMenuId: null,
        setActiveMenuId: () => {},
        folders: [],
        handleRestore: () => {},
        handleDeletePermanently: () => {},
        handleToggleStar: () => {},
        handleStartRename: () => {},
        handleDuplicate: () => {},
        handleMoveToFolder: () => {},
        handleMoveToTrash: () => {},
        handleEmptyTrash: () => {},
      }}
      {...overrides}
    />,
  );
}

describe("welcome config notice", () => {
  it("renders the notice text and its own action label", () => {
    const html = render({
      configNotice: {
        text: "agent.guestHint.signIn",
        labelKey: "user.signIn",
        onOpen: () => {},
      },
    });
    expect(html).toContain("agent.guestHint.signIn");
    expect(html).toContain("user.signIn");
    expect(html).not.toContain("[object Object]");
    expect(html).not.toContain("welcome.prompt.openSettings");
  });

  it("keeps the configure label for a setup failure", () => {
    const html = render({
      configNotice: {
        text: "welcome.prompt.configNeeded",
        labelKey: "welcome.prompt.openSettings",
        onOpen: () => {},
      },
    });
    expect(html).toContain("welcome.prompt.configNeeded");
    expect(html).toContain("welcome.prompt.openSettings");
    expect(html).not.toContain("user.signIn");
  });
});
