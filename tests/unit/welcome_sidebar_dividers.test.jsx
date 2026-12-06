import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeSidebar } from "../../src/canvas/components/welcome_dashboard/welcome_sidebar.jsx";

describe("welcome sidebar section dividers", () => {
  it("renders subtle visible horizontal dividers between sidebar sections", () => {
    const html = renderToStaticMarkup(
      <WelcomeSidebar
        t={(key) => key}
        searchQuery=""
        setSearchQuery={() => {}}
        activeTab="recents"
        setActiveTab={() => {}}
        activeFolder={null}
        setActiveFolder={() => {}}
        folders={[]}
        creatingFolder={false}
        setCreatingFolder={() => {}}
        folderName=""
        setFolderName={() => {}}
        folderError=""
        setFolderError={() => {}}
        handleCreateFolder={() => {}}
        handleDeleteFolder={() => {}}
      />,
    );

    expect(html.match(/role="separator"/g)).toHaveLength(2);
    expect(html.match(/h-px bg-white\/\[0\.08\]/g)).toHaveLength(2);
  });
});
