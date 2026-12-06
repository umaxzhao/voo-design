import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  resolveTheSvgUrl,
  THESVG_BASE_URL,
  TheSvgIcon,
} from "../../src/canvas/components/thesvg_icon.jsx";
import {
  hasProviderLogo,
  ProviderLogo,
} from "../../src/canvas/components/provider_icons.jsx";
import AgentMcpSettings from "../../src/canvas/components/agent_mcp_settings.jsx";
import AgentSkillsSettings from "../../src/canvas/components/agent_skills_settings.jsx";
import SettingsLocalCliAgents from "../../src/canvas/components/settings_local_cli_agents.jsx";

describe("thesvg.org brand icon integration", () => {
  it("resolves verified colored default and dark-UI brand URLs", () => {
    expect(resolveTheSvgUrl("figma")).toBe(`${THESVG_BASE_URL}/figma/default.svg`);
    expect(resolveTheSvgUrl("blender")).toBe(`${THESVG_BASE_URL}/blender/default.svg`);
    expect(resolveTheSvgUrl("playwright")).toBe(`${THESVG_BASE_URL}/playwright/default.svg`);
    expect(resolveTheSvgUrl("claude-code")).toBe(`${THESVG_BASE_URL}/claude/default.svg`);
    expect(resolveTheSvgUrl("gemini")).toMatch(/brand-icons\/gemini\.svg$/);
    expect(resolveTheSvgUrl("opencode")).toMatch(/brand-icons\/opencode\.svg$/);
    expect(resolveTheSvgUrl("opencode-cli")).toMatch(/brand-icons\/opencode\.svg$/);
    expect(resolveTheSvgUrl("ollama")).toBe(`${THESVG_BASE_URL}/ollama/dark.svg`);
    expect(resolveTheSvgUrl("antigravity")).toBe(`${THESVG_BASE_URL}/google-antigravity/default.svg`);
    expect(resolveTheSvgUrl("antigravity-cli")).toBe(`${THESVG_BASE_URL}/google-antigravity/default.svg`);
    expect(resolveTheSvgUrl("deepseek")).toBe(`${THESVG_BASE_URL}/deepseek/default.svg`);
    expect(resolveTheSvgUrl("openai")).toBe(`${THESVG_BASE_URL}/openai/dark.svg`);
    expect(resolveTheSvgUrl("anthropic")).toBe(`${THESVG_BASE_URL}/anthropic/dark.svg`);
    expect(resolveTheSvgUrl("vercel")).toBe(`${THESVG_BASE_URL}/vercel/dark.svg`);
    expect(resolveTheSvgUrl("shadcn")).toBe(`${THESVG_BASE_URL}/shadcn-ui/dark.svg`);
    expect(resolveTheSvgUrl("apple")).toBe(`${THESVG_BASE_URL}/apple/dark.svg`);
    expect(resolveTheSvgUrl("motion")).toBe(`${THESVG_BASE_URL}/framer/dark.svg`);
  });

  it("matches longer brand tokens first for custom MCP and skill names", () => {
    expect(resolveTheSvgUrl("figma-dev-mcp")).toBe(`${THESVG_BASE_URL}/figma/default.svg`);
    expect(resolveTheSvgUrl("google-cloud-mcp")).toBe(`${THESVG_BASE_URL}/google-cloud/default.svg`);
    expect(resolveTheSvgUrl("Google Stitch Skills")).toBe(`${THESVG_BASE_URL}/google/default.svg`);
    expect(resolveTheSvgUrl("Tailwind Design Tokens")).toBe(`${THESVG_BASE_URL}/tailwindcss/default.svg`);
    expect(resolveTheSvgUrl("unknown-custom-tool")).toBeNull();
  });

  it("renders TheSvgIcon img for known brands and fallback for unknown ones", () => {
    const knownHtml = renderToStaticMarkup(
      <TheSvgIcon brand="figma" size={18} fallback={<span>fallback</span>} />,
    );
    expect(knownHtml).toContain(`${THESVG_BASE_URL}/figma/default.svg`);
    expect(knownHtml).not.toContain("fallback");

    const unknownHtml = renderToStaticMarkup(
      <TheSvgIcon brand="nonexistent-brand" size={18} fallback={<span>fallback</span>} />,
    );
    expect(unknownHtml).toContain("fallback");
    expect(unknownHtml).not.toContain(THESVG_BASE_URL);
  });

  it("renders colored thesvg.org icons in ProviderLogo while preserving local fallbacks", () => {
    expect(hasProviderLogo("deepseek")).toBe(true);
    expect(hasProviderLogo("figma")).toBe(true);

    const deepseekHtml = renderToStaticMarkup(<ProviderLogo providerId="deepseek" size={16} />);
    expect(deepseekHtml).toContain(`${THESVG_BASE_URL}/deepseek/default.svg`);
    expect(deepseekHtml).not.toContain("brightness-0 invert");

    const creditsHtml = renderToStaticMarkup(<ProviderLogo providerId="credits" size={16} />);
    expect(creditsHtml).toContain("voo-mark.svg");

    const localOnlyHtml = renderToStaticMarkup(<ProviderLogo providerId="volcengine" size={16} />);
    expect(localOnlyHtml).toContain("brand-icons/volcengine.svg");
  });

  it("renders thesvg.org icons on MCP preset cards and skill preset cards", () => {
    const mcpHtml = renderToStaticMarkup(<AgentMcpSettings />);
    expect(mcpHtml).toContain(`${THESVG_BASE_URL}/figma/default.svg`);
    expect(mcpHtml).toContain(`${THESVG_BASE_URL}/blender/default.svg`);
    expect(mcpHtml).toContain(`${THESVG_BASE_URL}/playwright/default.svg`);
    expect(mcpHtml).toContain(`${THESVG_BASE_URL}/claude/default.svg`);

    const skillsHtml = renderToStaticMarkup(<AgentSkillsSettings />);
    expect(skillsHtml).toContain("https://github.com/anthropics.png?size=160");
    expect(skillsHtml).toContain("https://github.com/emilkowalski.png?size=160");
    expect(skillsHtml).toContain("https://github.com/vercel-labs.png?size=160");
    expect(skillsHtml).toContain("https://github.com/shadcn-ui.png?size=160");
    expect(skillsHtml).toContain("https://github.com/ibelick.png?size=160");
    expect(skillsHtml).toContain("https://github.com/flornkm.png?size=160");
    expect(skillsHtml).toContain("https://github.com/jakubkrehel.png?size=160");
    expect(skillsHtml).toContain(`${THESVG_BASE_URL}/google/default.svg`);
    expect(skillsHtml).toContain("rounded-xl bg-black text-white");
    expect(skillsHtml).not.toContain("bg-indigo-500/15");
    expect(skillsHtml).not.toContain("bg-[#D97757]/18");

    const cliHtml = renderToStaticMarkup(<SettingsLocalCliAgents />);
    expect(cliHtml).toContain(`${THESVG_BASE_URL}/google-antigravity/default.svg`);
    expect(cliHtml).toContain(`${THESVG_BASE_URL}/claude/default.svg`);
    expect(cliHtml).toContain(`${THESVG_BASE_URL}/openai/dark.svg`);
  });
});
