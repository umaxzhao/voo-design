// Polyfills for Node.js test environment
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}
if (typeof globalThis.CustomEvent === "undefined") {
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, params = {}) {
      super(type, params);
      this.detail = params.detail || null;
    }
  };
}

const mockStorage = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, val) => {
      store[key] = String(val);
    },
    removeItem: (key) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

globalThis.window.localStorage = mockStorage;
globalThis.localStorage = mockStorage;

import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import WelcomeDashboard, {
  AI_GEN_TYPES,
} from "../../src/canvas/components/welcome_dashboard.jsx";
import CommunityTemplatesView from "../../src/canvas/components/community_templates_view.jsx";
import {
  addTemplateComment,
  deleteTemplateComment,
  getTemplateComments,
} from "../../src/canvas/components/community_template_comments.js";
import {
  COMMUNITY_TEMPLATES,
  COMMUNITY_CATEGORIES,
} from "../../src/canvas/components/community_templates_data.js";
import {
  workspaceStorage,
  resetWorkspaceStorage,
} from "../../src/services/workspace_storage.js";
import { useDesignStore } from "../../src/store/design_store.js";
import { encodeVooBinary } from "../../src/canvas/store/voo_binary.js";
import { addRecentFile, getRecentFiles } from "../../src/canvas/store/recent_files.js";
import { loadLocale, t } from "../../src/shared/i18n.js";
import WelcomePromptSettings from "../../src/canvas/components/welcome_dashboard/welcome_prompt_settings.jsx";

import { COMMUNITY_POSTS_STORAGE_KEY } from "../../src/canvas/components/community_posts.js";

function seedIllustratedPosts() {
  mockStorage.setItem(COMMUNITY_POSTS_STORAGE_KEY, JSON.stringify(COMMUNITY_TEMPLATES.map(template => ({
    ...template, kind: "design", preview: "/preview.webp",
  }))));
}

describe("Community Templates and New Project Workbench Experience", () => {
  beforeEach(async () => {
    mockStorage.clear();
    resetWorkspaceStorage();
    workspaceStorage.switchDriver("web-idb");
    await loadLocale("zh");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("COMMUNITY_TEMPLATES data contains authentic multi-node documents", () => {
    expect(COMMUNITY_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    expect(COMMUNITY_CATEGORIES.length).toBeGreaterThanOrEqual(6);

    for (const tmpl of COMMUNITY_TEMPLATES) {
      expect(tmpl.id).toBeDefined();
      expect(tmpl.title).toBeDefined();
      expect(tmpl.category).toBeDefined();
      expect(typeof tmpl.createDoc).toBe("function");

      const doc = tmpl.createDoc();
      expect(doc).toBeDefined();
      expect(doc.width).toBeGreaterThan(0);
      expect(doc.height).toBeGreaterThan(0);
      expect(Array.isArray(doc.nodes)).toBe(true);
      expect(doc.nodes.length).toBeGreaterThan(10); // Rich scene graph with real nodes
    }
  });

  it("renders compact templates with localized titles, no dimensions, and persistent actions", () => {
    seedIllustratedPosts();
    const html = renderToStaticMarkup(<CommunityTemplatesView onUseTemplate={() => {}} />);
    expect(html).toContain('data-testid="community-templates"');
    const ids = [...html.matchAll(/data-template-id="([^"]+)"/g)].map(match => match[1]);
    expect(ids.slice(0, 4)).toEqual([expect.not.stringMatching(/^ui:/), "ui:native", expect.not.stringMatching(/^ui:/), "ui:onyx-chapters"]);
    expect(html).toContain("数据看板");
    expect(html).toContain("移动钱包");
    expect(html).not.toMatch(/\d+ × \d+ px/);
    expect(html.match(/data-testid="use-template"/g)).toHaveLength(COMMUNITY_TEMPLATES.length);
    expect(html).toContain("预览: 数据看板");
    expect(html).toContain('data-testid="template-like-trigger"');
    expect(html).toContain('data-testid="template-save-trigger"');
    expect(html).toContain('data-testid="community-new-post"');
    expect(html).not.toContain("<select");
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("renders English template controls and titles", async () => {
    seedIllustratedPosts();
    await loadLocale("en");
    const html = renderToStaticMarkup(<CommunityTemplatesView />);
    expect(html).toContain("Search templates");
    expect(html).toContain("Analytics dashboard");
    expect(html).toContain("Preview: Mobile wallet");
    expect(html).not.toContain("使用");
    expect(html).not.toContain("社区");
  });

  it("stores a bilingual description for every community template", () => {
    for (const template of COMMUNITY_TEMPLATES) {
      expect(template.description, template.id).toBeTypeOf("object");
      expect(typeof template.description.en, template.id).toBe("string");
      expect(typeof template.description.zh, template.id).toBe("string");
      expect(template.description.en.trim().length, template.id).toBeGreaterThan(20);
      expect(template.description.zh.trim().length, template.id).toBeGreaterThan(10);
      expect(template.description.en, template.id).toMatch(/[A-Za-z]/);
      expect(template.description.zh, template.id).toMatch(/[\u4e00-\u9fff]/);
      // A new template without a dictionary title would silently ship its raw
      // English data title in Chinese; require a real translated key.
      const titleKey = `welcome.community.template.${template.id}`;
      expect(t(titleKey), template.id).not.toBe(titleKey);
    }
  });

  it("renders English template cards without Chinese copy", async () => {
    seedIllustratedPosts();
    await loadLocale("en");
    const html = renderToStaticMarkup(<CommunityTemplatesView />);
    // No Chinese copy may leak into the English community templates view.
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
    // Image previews have no text overlays.
    for (const template of COMMUNITY_TEMPLATES) {
      expect(html, template.id).not.toContain(template.description.en);
    }
    // The three newer templates resolve through their English dictionary titles.
    for (const id of ["axiom-product-landing", "void-os-observability", "bloom-mobile-launch"]) {
      expect(html, id).toContain(t(`welcome.community.template.${id}`));
    }
    expect(html).not.toContain("AXIOM — Avant-garde Product Landing");
  });

  it("renders Chinese template cards with localized titles and image previews", async () => {
    seedIllustratedPosts();
    await loadLocale("zh");
    const html = renderToStaticMarkup(<CommunityTemplatesView />);
    for (const template of COMMUNITY_TEMPLATES) {
      expect(html, template.id).not.toContain(template.description.zh);
      expect(html, template.id).toContain(t(`welcome.community.template.${template.id}`));
    }
    // No untranslated English data titles may leak when a Chinese title exists.
    expect(html).not.toContain("AXIOM — Avant-garde Product Landing");
    expect(html).not.toContain("VOID OS — Observability Console");
    expect(html).not.toContain("BLOOM — Soft-pop Mobile Launch");
  });

  it("instantiating a community template produces a valid .voo file and registers in workspace", async () => {
    const template = COMMUNITY_TEMPLATES[0]; // SaaS Analytics
    const doc = template.createDoc();
    const pageId = `page-${Date.now().toString(36)}`;
    doc.id = pageId;

    const vooFile = {
      format: "voo",
      version: 2,
      kind: "design",
      document: doc,
      assets: {},
    };

    const bytes = encodeVooBinary(vooFile);
    expect(bytes.length).toBeGreaterThan(100);

    const saved = await workspaceStorage.writeFileBytes(
      `${template.title}.voo`,
      bytes,
      { category: template.category }
    );
    expect(saved.ok).toBe(true);
    expect(saved.name).toContain("SaaS Analytics");

    addRecentFile({
      name: saved.name,
      path: saved.path,
      category: template.category,
      isDraft: false,
    });

    // Verify it is discovered in workspaceStorage scan
    const files = await workspaceStorage.scanFiles();
    expect(files.some((f) => f.name.includes("SaaS Analytics"))).toBe(true);

    // Verify it is discovered in recent files
    const recents = getRecentFiles();
    expect(recents.some((r) => r.name.includes("SaaS Analytics"))).toBe(true);

    // Load into design store
    useDesignStore.getState().loadVooProject({
      vooData: vooFile,
      filePath: saved.path,
      fileName: saved.name,
    });

    const activeState = useDesignStore.getState();
    expect(activeState.welcomeOpen).toBe(false);
    expect(activeState.fileName).toContain("SaaS Analytics");
    const migrated = activeState.nodes[0].data.editorDoc;
    expect(migrated.nodes).toHaveLength(vooFile.document.nodes.length + 1);
    expect(migrated.nodes[0]).toMatchObject({ isFrame: true });
    expect(migrated.nodes.slice(1)).toEqual(vooFile.document.nodes.map(node =>
      node.parentId ? node : { ...node, parentId: migrated.nodes[0].id }));
  });

  it("newVooProject in designStore registers in recent drafts automatically", () => {
    useDesignStore.getState().newVooProject({ label: "My New Web App" });

    const recents = getRecentFiles({ draftsOnly: true });
    expect(recents.some((r) => r.name === "My New Web App.voo")).toBe(true);

    const activeState = useDesignStore.getState();
    expect(activeState.fileName).toBe("My New Web App.voo");
    expect(activeState.welcomeOpen).toBe(false);
  });

  it("welcome dashboard renders the community nav button", () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeDashboard));
    expect(html).toContain(">社区<");
    expect(html).not.toContain("社区模板");
  });

  it("orders community tabs with Design Styles second (without count) and includes BBS Discussions", () => {
    const html = renderToStaticMarkup(
      React.createElement(CommunityTemplatesView, { onUseTemplate: () => {} }),
    );
    const iTemplates = html.indexOf('data-testid="community-tab-templates"');
    const iStyles = html.indexOf('data-testid="community-tab-styles"');
    const iSkills = html.indexOf('data-testid="community-tab-skills"');
    const iPrompts = html.indexOf('data-testid="community-tab-prompts"');
    const iDiscussions = html.indexOf('data-testid="community-tab-discussions"');
    expect(iTemplates).toBeGreaterThan(-1);
    expect(iStyles).toBeGreaterThan(iTemplates);
    expect(iSkills).toBeGreaterThan(iStyles);
    expect(iPrompts).toBe(-1);
    expect(iDiscussions).toBeGreaterThan(iSkills);
    expect(html).toContain('data-testid="community-ui-inspiration"');
    expect(html).not.toContain('data-testid="community-styles-gallery"');
    expect(html).not.toContain('data-testid="community-style-cat-all"');
    expect(html.match(/data-testid="template-card"/g)).toHaveLength(24);
    expect(html).toContain('data-testid="community-templates-masonry"');
    expect(html).not.toContain("SaaS看板");
    expect(html).toContain("community-style-card-native");

    expect(html).not.toContain("1440 × 900 px");
    expect(html).not.toContain('data-testid="community-style-card-brand-');
    expect(html).toContain(">设计风格<");
    expect(html).not.toMatch(/设计风格\s*\(\d+\)/);
    expect(html).toContain(">讨论<");
  });

  it("keeps welcome dashboard content usable on phones while preserving desktop breakpoints", () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeDashboard));
    expect(html).toContain("w-full shrink-0 flex-col");
    expect(html).toMatch(/(?:sm|md|lg):w-(?:56|60)/);
    expect(html).toContain("p-4 lg:p-8");
    expect(html).toContain("grid grid-cols-1 sm:grid-cols-3");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("prompt-composer relative");
    expect(html).toContain("min-w-0");
  });

  it("stacks welcome dashboard sidebar above main on phones and restores row layout on lg", () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeDashboard));

    // Root: column on phones so the main column keeps height; row from lg up (desktop unchanged).
    const root = /<div\b[^>]*\bclass="[^"]*\bwelcome-dashboard\b[^"]*"/.exec(html);
    if (!root) throw new Error("welcome dashboard root is missing");
    expect(root[0]).toContain("flex-col sm:flex-row");

    // Sidebar: capped height on phones so main content stays visible; uncapped on larger screens.
    const aside = /<aside\b[^>]*>/.exec(html);
    if (!aside) throw new Error("welcome sidebar is missing");
    expect(aside[0]).toContain("max-h-[34dvh]");
    expect(aside[0]).toMatch(/(?:sm|lg):max-h-none/);

    // Workspace: may shrink in the column layout so its own overflow-y-auto
    // scrolls. It is a section because the app root owns the main landmark.
    const main = /<section\b[^>]*welcome-main[^>]*>/.exec(html);
    if (!main) throw new Error("welcome main column is missing");
    expect(main[0]).toContain("min-h-0");
    expect(main[0]).toContain("overflow-y-auto");
  });

  it("offers the file picker that replaces drag and drop for keyboard users", () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeDashboard));
    expect(html).toContain('type="file"');
    expect(html).toMatch(/accept="[^"]*\.voo/);
  });

  it("keeps generation settings behind one advanced entry", () => {
    const html = renderToStaticMarkup(React.createElement(WelcomeDashboard));
    expect(html).toContain('aria-label="生成设置"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('data-advanced-open="false"');
    expect(html).not.toContain('role="dialog"');
    for (const label of ["风格", "设计系统", "候选数量", "画布尺寸"]) {
      expect(html).not.toContain(`aria-label="${label}"`);
    }
    expect(html).toMatch(/role="radiogroup"[^>]*aria-label="生成类型"/);
    expect(html.match(/role="radio"/g)).toHaveLength(8);
    const advancedHtml = renderToStaticMarkup(React.createElement(WelcomePromptSettings, {
      t, panelRef: { current: null }, activePill: "mobile", onSelectPill: () => {}, designSystemId: "auto",
      styleOptions: [], designSystemOptions: [], candidates: 1,
      currentSize: { width: 393, height: 852 }, sizeOptions: [],
    }));
    expect(advancedHtml).toContain('role="dialog"');
  });

  it("AI_GEN_TYPES defines tailored dimensions, categories, and placeholders for AI generation", () => {
    expect(AI_GEN_TYPES.length).toBe(8);
    expect(AI_GEN_TYPES.some((t) => t.id === "all")).toBe(false);

    const ids = AI_GEN_TYPES.map((t) => t.id);
    expect(ids).toEqual(["landing", "mobile", "web", "poster", "slides", "storyboard", "dashboard", "other"]);

    const poster = AI_GEN_TYPES.find((t) => t.id === "poster");
    expect(poster.width).toBe(1080);
    expect(poster.height).toBe(1350);
    expect(poster.placeholder).toBe("welcome.prompt.posterPlaceholder");

    const storyboard = AI_GEN_TYPES.find((t) => t.id === "storyboard");
    expect(storyboard.width).toBe(1920);
    expect(storyboard.height).toBe(1080);
    expect(storyboard.placeholder).toBe("welcome.prompt.storyboardPlaceholder");

    expect(AI_GEN_TYPES.find(type => type.id === "poster")).toMatchObject({ width: 1080, height: 1350, category: "poster", placeholder: "welcome.prompt.posterPlaceholder" });
    expect(AI_GEN_TYPES.find(type => type.id === "storyboard")).toMatchObject({ width: 1920, height: 1080, category: "storyboard", placeholder: "welcome.prompt.storyboardPlaceholder" });
    const mobile = AI_GEN_TYPES.find((t) => t.id === "mobile");
    expect(mobile.width).toBe(393);
    expect(mobile.height).toBe(852);
    expect(mobile.placeholder).toBe("welcome.prompt.mobilePlaceholder");

    const slides = AI_GEN_TYPES.find((t) => t.id === "slides");
    expect(slides.width).toBe(1920);
    expect(slides.height).toBe(1080);
    expect(slides.placeholder).toBe("welcome.prompt.slidesPlaceholder");

    const dashboard = AI_GEN_TYPES.find((t) => t.id === "dashboard");
    expect(dashboard.width).toBe(1440);
    expect(dashboard.height).toBe(960);
    expect(dashboard.placeholder).toBe("welcome.prompt.dashboardPlaceholder");
  });

  it("keeps image previews free of description overlays and supports template comments", () => {
    seedIllustratedPosts();
    const html = renderToStaticMarkup(<CommunityTemplatesView onUseTemplate={() => {}} />);
    expect(html).toContain('src="/preview.webp"');
    expect(html).not.toContain("企业级暗黑风格数据看板");
    expect(html).not.toContain("专为iPhone 16 Pro打造");
    // Comment trigger button is rendered on every template card.
    expect(html.match(/data-testid="template-comment-trigger"/g)).toHaveLength(
      COMMUNITY_TEMPLATES.length + 24,
    );

    const added = addTemplateComment("saas-analytics-dashboard", {
      author: "Alice",
      text: "Great layout rhythm!",
    });
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ author: "Alice", text: "Great layout rhythm!" });
    expect(getTemplateComments("saas-analytics-dashboard")).toHaveLength(1);

    // Comment count shows up on the card trigger after persisting.
    const updatedHtml = renderToStaticMarkup(<CommunityTemplatesView onUseTemplate={() => {}} />);
    expect(updatedHtml).toContain(">1<");

    const remaining = deleteTemplateComment("saas-analytics-dashboard", added[0].id);
    expect(remaining).toHaveLength(0);
    expect(getTemplateComments("saas-analytics-dashboard")).toHaveLength(0);
  });
});
