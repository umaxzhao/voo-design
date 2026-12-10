import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const renderWithStoredSkills = async (count, extra = {}) => {
  const store = new Map();
  for (const [key, value] of Object.entries(extra)) store.set(key, JSON.stringify(value));
  store.set(
    "agent.skills",
    JSON.stringify(
      Array.from({ length: count }, (_, i) => ({
        id: `c-${i}`,
        name: `Skill ${i}`,
        description: "",
        content: "x",
        enabled: true,
      })),
    ),
  );
  vi.stubGlobal("localStorage", {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  });
  try {
    vi.resetModules();
    const { default: AgentSkillsSettings } = await import("../../src/canvas/components/agent_skills_settings.jsx");
    return renderToStaticMarkup(React.createElement(AgentSkillsSettings));
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
};

it("renders the whole default catalog on first open", async () => {
  const html = await renderWithStoredSkills(0);
  expect((html.match(/data-testid="agent-skill-preset-preset-/g) || []).length).toBe(33);
  expect(html).toContain('data-testid="agent-skill-external-external-appllama-skills"');
  expect(html).toContain('data-testid="agent-skills-group-builtin"');
});

it("caps the rendered custom rows and offers to expand", async () => {
  const html = await renderWithStoredSkills(150);
  expect((html.match(/data-testid="agent-skill-item-/g) || []).length).toBe(100);
  expect(html).toContain('data-testid="agent-skills-group-installed"');
  expect(html).toContain('data-testid="agent-skills-show-more"');
  expect(html).toContain("(50)");
  expect(html.replace(/<!--[^>]*-->/g, "")).toContain("100 / 150");
});

it("shows the version comparison and refresh for an outdated pack", async () => {
  const store = new Map();
  const pack = (await import("../../src/shared/agent_skills.js")).EXTERNAL_SKILL_PACKAGES[0];
  store.set("agent.skills", JSON.stringify([{ id: pack.id, name: pack.name, content: "x", enabled: true }]));
  store.set("agent.externalSkillPacks", JSON.stringify({ [pack.id]: { status: "installable", requestedAt: null, version: "1.0.0" } }));
  vi.stubGlobal("localStorage", {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  });
  try {
    vi.resetModules();
    const { default: AgentSkillsSettings } = await import("../../src/canvas/components/agent_skills_settings.jsx");
    const html = renderToStaticMarkup(React.createElement(AgentSkillsSettings));
    expect(html).toContain(`agent-skill-external-refresh-${pack.id}`);
    expect(html).toContain(`v1.0.0 → v${pack.version}`);
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

it("renders only collapsed headers when every group is collapsed", async () => {
  const html = await renderWithStoredSkills(0, {
    "agent.skillGroupCollapsed": ["builtin", "installed", "external"],
  });
  expect(html).not.toContain('data-testid="agent-skills-presets"');
  expect(html).not.toContain('data-testid="agent-skills-empty"');
  expect(html).toContain('data-testid="agent-skills-group-builtin"');
  expect(html).toContain('data-testid="agent-skills-group-external"');
  expect((html.match(/aria-expanded="false"/g) || []).length).toBeGreaterThanOrEqual(2);
  // No big blank area: the collapsed panel is a fraction of the expanded one.
  expect(html.length).toBeLessThan(60_000);
});

it("does not show the expand button for a short list", async () => {
  const html = await renderWithStoredSkills(2);
  expect((html.match(/data-testid="agent-skill-item-/g) || []).length).toBe(2);
  expect(html).not.toContain('data-testid="agent-skills-show-more"');
});
