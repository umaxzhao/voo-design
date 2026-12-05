// Polyfill window for the node test environment.
if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Keeps the first useState of AgentSettings (the selected tab) across renders so a key press
// can be followed by a re-render without a DOM. Later useState calls are the real thing.
const harness = vi.hoisted(() => ({ tracking: false, calls: 0, tab: undefined, native: true }));
vi.mock("../../src/canvas/components/agent-panel/use_local_service.js", () => ({
  useLocalService: () => ({ native: harness.native, available: false }),
}));
vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      if (!harness.tracking) return actual.useState(initial);
      harness.calls += 1;
      if (harness.calls > 1) return actual.useState(initial);
      if (harness.tab === undefined) harness.tab = initial;
      return [harness.tab, (next) => { harness.tab = next; }];
    },
  };
});
// The real translate function, minus the hook, so components can be called directly.
vi.mock("../../src/canvas/use_i18n.js", async () => {
  const { t, getLocale } = await import("../../src/shared/i18n.js");
  return { useI18n: () => ({ t, locale: getLocale() }) };
});
vi.mock("react-dom", async (original) => ({ ...(await original()), createPortal: (node) => node }));

import AgentSettings from "../../src/canvas/components/agent_settings.jsx";
import SettingsMcpSkills from "../../src/canvas/components/settings_mcp_skills.jsx";
import SettingsDesignSystems from "../../src/canvas/components/settings_design_systems.jsx";
import { parseSkillMarkdown, formatEnabledSkillsPrompt } from "../../src/shared/agent_skills.js";
import SettingsTabStrip, { nextTabIndex } from "../../src/canvas/components/settings_tab_strip.jsx";
import { loadLocale } from "../../src/shared/i18n.js";
import en from "../../src/shared/i18n/en.js";
import zh from "../../src/shared/i18n/zh.js";

const TAB_KEYS = ["tabAssistant", "tabMcp", "tabCli"].map((key) => `settings.assistant.${key}`);
const count = (html, needle) => html.split(needle).length - 1;
const tabButtons = (html) => html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
const selectedTabs = (html) => tabButtons(html).filter((tab) => tab.includes('aria-selected="true"'));

function renderAgent() {
  harness.tracking = true;
  harness.calls = 0;
  try {
    return renderToStaticMarkup(<AgentSettings onOpenProviders={() => {}} onOpenWizard={() => {}} />);
  } finally {
    harness.tracking = false;
  }
}

/** Finds the first element of a given component type without rendering other components. */
function findByType(node, type) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) return node.map((child) => findByType(child, type)).find(Boolean) ?? null;
  if (node.type === type) return node;
  return findByType(node.props?.children, type);
}

function renderMcpSkills() {
  harness.tracking = true;
  harness.calls = 0;
  try {
    return renderToStaticMarkup(<SettingsMcpSkills />);
  } finally {
    harness.tracking = false;
  }
}

/** Presses a key on the MCP & Skills tablist and returns the markup rendered afterwards. */
function pressOnMcpSkillsTabs(key) {
  harness.tracking = true;
  harness.calls = 0;
  let list;
  try {
    const strip = findByType(SettingsMcpSkills({}), SettingsTabStrip);
    list = SettingsTabStrip(strip.props);
  } finally {
    harness.tracking = false;
  }
  const prevented = vi.fn();
  list.props.onKeyDown({ key, preventDefault: prevented, currentTarget: { querySelectorAll: () => [] } });
  expect(prevented).toHaveBeenCalled();
  return renderMcpSkills();
}

describe("settings tab layout", () => {
  beforeAll(() => loadLocale("en"));

  describe("Agent settings", () => {
    it("renders Bot & Assistant preferences directly without an embedded MCP tab", () => {
      harness.tab = undefined;
      const html = renderAgent();
      expect(html).toContain(en["settings.assistant.confirmBeforeImage"]);
      expect(html).toContain(en["settings.assistant.maxSteps"]);
      expect(html).not.toContain("agent-mcp-form-toggle");
      expect(html).not.toContain(en["agent.mcp.title"]);
      expect(html).not.toContain('data-testid="agent-settings-tab-mcp"');
    });

    it("renders standalone MCP & Skills tab with MCP selected by default and keyboard switching to Skills", () => {
      harness.tab = undefined;
      let html = renderMcpSkills();
      expect(count(html, 'role="tablist"')).toBe(1);
      const tabs = tabButtons(html);
      expect(tabs.map((tab) => tab.match(/data-testid="([^"]+)"/)[1])).toEqual([
        "mcp-skills-tab-mcp",
        "mcp-skills-tab-skills",
      ]);
      expect(selectedTabs(html)[0]).toContain("mcp-skills-tab-mcp");
      expect(html).toContain('data-testid="agent-mcp-form-toggle"');
      expect(html).not.toContain('data-testid="agent-skills-form-toggle"');

      html = pressOnMcpSkillsTabs("ArrowRight");
      expect(selectedTabs(html)[0]).toContain("mcp-skills-tab-skills");
      expect(html).toContain('data-testid="agent-skills-presets"');
      for (const presetId of [
        "preset-frontend-design",
        "preset-emil-design-eng",
        "preset-vercel-guidelines",
        "preset-shadcn",
        "preset-apple-design",
        "preset-improve-animations",
        "preset-anti-ui-slop",
        "preset-taste-skill",
        "preset-stageshow",
        "preset-better-ui",
        "preset-design-review",
        "preset-adapt",
        "preset-libraries-dev",
        "preset-beautiful-shadows",
      ]) {
        expect(html).toContain(`data-testid="agent-skill-preset-${presetId}"`);
        expect(html).toContain(`data-testid="agent-skill-preset-link-${presetId}"`);
      }
      expect(html).toContain('data-testid="agent-skills-form-toggle"');
      expect(html).toContain('data-testid="agent-skills-import-btn"');
      expect(html).not.toContain('data-testid="agent-mcp-form-toggle"');

      html = pressOnMcpSkillsTabs("ArrowLeft");
      expect(selectedTabs(html)[0]).toContain("mcp-skills-tab-mcp");
    });

    it("parses SKILL.md frontmatter and formats enabled skills for the agent prompt", () => {
      const parsed = parseSkillMarkdown("---\nname: Poster Grid\ndescription: Swiss grid rules\n---\nAlways use 12 columns.");
      expect(parsed).toEqual({
        name: "Poster Grid",
        description: "Swiss grid rules",
        content: "Always use 12 columns.",
      });
      const prompt = formatEnabledSkillsPrompt([
        { id: "s1", ...parsed, enabled: true },
        { id: "s2", name: "Disabled", description: "", content: "Skip me", enabled: false },
      ]);
      expect(prompt).toContain("Poster Grid");
      expect(prompt).toContain("Always use 12 columns.");
      expect(prompt).not.toContain("Skip me");
    });

    it("has non-empty en and zh labels for every new tab key", () => {
      for (const key of [...TAB_KEYS, "settings.assistant.cliHint"]) {
        expect(en[key]?.trim()).toBeTruthy();
        expect(zh[key]?.trim()).toBeTruthy();
      }
    });
  });

  describe("Design systems settings", () => {
    it("renders a tablist of systems with one selected tab and one panel", () => {
      const html = renderToStaticMarkup(<SettingsDesignSystems />);
      expect(count(html, 'role="tablist"')).toBe(1);
      const tabs = tabButtons(html);
      expect(tabs.length).toBeGreaterThanOrEqual(5);
      expect(html).toContain('data-testid="design-system-item-native"');
      expect(html).toContain('data-testid="design-system-search"');
      expect(html).toContain('data-testid="design-system-cat-minimal-modern"');
      expect(selectedTabs(html)).toHaveLength(1);
      expect(tabs.filter((tab) => tab.includes('tabindex="0"'))).toHaveLength(1);
      expect(count(html, 'role="tabpanel"')).toBe(1);
      // Only the selected system's editor renders.
      expect(count(html, 'data-testid="design-token-panel"')).toBe(1);
      expect(count(html, "Use for this document")).toBe(1);
      expect(html).toContain("Edit design system");
    });
  });

  describe("SettingsTabStrip keyboard", () => {
    const tabs = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }];

    it("maps arrow keys with wrap-around and ignores other keys", () => {
      expect(nextTabIndex("ArrowRight", 0, 3)).toBe(1);
      expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
      expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
      expect(nextTabIndex("Home", 2, 3)).toBe(0);
      expect(nextTabIndex("End", 0, 3)).toBe(2);
      expect(nextTabIndex("Enter", 0, 3)).toBeNull();
    });

    it("selects and focuses the neighbouring tab on ArrowRight", () => {
      const onSelect = vi.fn();
      const focus = vi.fn();
      const list = SettingsTabStrip({ tabs, selectedId: "a", onSelect, label: "x", idPrefix: "t" });
      list.props.onKeyDown({
        key: "ArrowRight",
        preventDefault() {},
        currentTarget: { querySelectorAll: () => [{ focus: vi.fn() }, { focus }, { focus: vi.fn() }] },
      });
      expect(onSelect).toHaveBeenCalledWith("b");
      expect(focus).toHaveBeenCalled();
    });
  });
});
