import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const renderWithStoredSkills = async (count) => {
  const store = new Map();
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

it("caps the rendered custom rows and offers to expand", async () => {
  const html = await renderWithStoredSkills(150);
  expect((html.match(/data-testid="agent-skill-item-/g) || []).length).toBe(100);
  expect(html).toContain('data-testid="agent-skills-show-more"');
  expect(html).toContain("(50)");
  expect(html.replace(/<!--[^>]*-->/g, "")).toContain("100 / 150");
});

it("does not show the expand button for a short list", async () => {
  const html = await renderWithStoredSkills(2);
  expect((html.match(/data-testid="agent-skill-item-/g) || []).length).toBe(2);
  expect(html).not.toContain('data-testid="agent-skills-show-more"');
});
