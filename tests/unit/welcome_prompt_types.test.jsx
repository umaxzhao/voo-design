import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import WelcomePromptTypes from "../../src/canvas/components/welcome_dashboard/welcome_prompt_types.jsx";

describe("welcome prompt design types", () => {
  it("renders exactly 8 distinct svgs, each with welcome-type-icon and welcome-type-accent", () => {
    const html = renderToStaticMarkup(
      <WelcomePromptTypes
        t={(key) => key}
        activePill="poster"
        onSelectPill={() => {}}
      />,
    );

    expect(html.match(/role="radio"/g)).toHaveLength(8);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(7);
    expect(html).toContain("welcome.pills.poster");
    expect(html).toContain("welcome.pills.storyboard");

    // All 8 SVGs must carry welcome-type-icon class and 56x40 viewBox
    const svgs = html.match(/<svg[^>]*welcome-type-icon[^>]*>[\s\S]*?<\/svg>/g) ?? [];
    expect(svgs).toHaveLength(8);

    // Each of the 8 SVGs must have an accent highlight
    for (const svg of svgs) {
      expect(svg).toContain('viewBox="0 0 56 40"');
      expect(svg).toMatch(/welcome-type-accent(-line)?/);
    }
  });

  it("keeps the type options on one nowrap row that scrolls instead of wrapping", () => {
    const html = renderToStaticMarkup(
      <WelcomePromptTypes t={(key) => key} activePill="landing" onSelectPill={() => {}} />,
    );

    const containerClasses = html
      .match(/<div class="([^"]*welcome-prompt-type-options[^"]*)"/)[1]
      .split(/\s+/);
    expect(containerClasses).toEqual(
      expect.arrayContaining([
        "flex",
        "flex-nowrap",
        "overflow-x-auto",
        "overflow-y-hidden",
        "no-scrollbar",
        "w-fit",
        "max-w-full",
        "mx-auto",
        "justify-start",
      ]),
    );
    // Wrapping is the reported regression; centring an overflowing scroll row
    // also makes the leading options unreachable on narrow screens.
    expect(containerClasses).not.toContain("flex-wrap");
    expect(containerClasses).not.toContain("justify-center");
    expect(html).toContain('aria-orientation="horizontal"');

    // Every option is a non-shrinking direct child, so there is exactly one
    // flex line and its minimum width stays 8 * 4.75rem + 7 * 0.25rem.
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      expect(button).toContain("shrink-0");
      expect(button).toContain("min-w-[4.75rem]");
    }
    const minRowWidth = 8 * 76 + 7 * 4;
    expect(minRowWidth).toBeGreaterThan(390);
  });

  it("draws a distinct line icon with one brand accent for every type", () => {
    const icons = ["landing", "mobile", "web", "poster", "slides", "storyboard", "dashboard", "other"].map((id) => {
      const html = renderToStaticMarkup(
        <WelcomePromptTypes t={(key) => key} activePill={id} onSelectPill={() => {}} />,
      );
      // The checked button's icon is the one whose accent is at full strength.
      const checked = html.split('aria-checked="true"')[1].split("</button>")[0];
      expect(checked).toContain("welcome-type-accent");
      expect(checked).toContain("welcome-type-icon");
      return checked.match(/<svg[\s\S]*<\/svg>/)[0];
    });
    expect(new Set(icons).size).toBe(8);
  });
});
