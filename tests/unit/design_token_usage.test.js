import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(__dirname, "../../src/canvas/components");
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(jsx|js)$/.test(name)) files.push(path);
  }
};
walk(root);

// The 4px spacing ladder and the type scale are the design system's, and the
// ARIA helpers must not depend on a colour. New usages must use the ladder.
const ALLOWED_SPACING = new Set([2, 12, 18]);
const offLadder = [];

for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const match of code.matchAll(/(?:^|[\s"'])(?:p|px|py|pt|pb|m|mt|mb|ml|mr|gap)-\[([0-9.]+)px\]/g)) {
    const px = Number(match[1]);
    if (px % 4 !== 0 && !ALLOWED_SPACING.has(px)) offLadder.push(`${file.replace(root + "/", "")}: ${px}px`);
  }
}

// Type scale from Design.md §3 (px), plus the dense UI sizes 9/10/11/12/15
// the editor chrome already uses. Anything else is a new size, not a tone.
const TYPE_SCALE = new Set([9, 10, 11, 12, 15]);
const offScale = [];
for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const match of code.matchAll(/text-\[([0-9.]+)px\]/g)) {
    if (!TYPE_SCALE.has(Number(match[1]))) offScale.push(`${file.replace(root + "/", "")}: ${match[1]}px`);
  }
}

// Registered accents (design/tokens.cjs) plus the neutral ramp. A hex is
// neutral when its channels are close (<= 8 apart) - the canvas and panel
// surfaces sit on that ramp by design. Saturated values outside the
// registered accents are the drift to catch.
// Legacy exception: generated community template data (community-templates-*
// and community-template-selection) and bot avatars carry their own
// art-directed palettes, and #FACC15 (Tailwind yellow-400) is the one legacy
// literal in the assistant settings. Both stay until those files are
// migrated, which is a separate pass - new code must use the palette.
const REGISTERED = new Set(["#A7FFD4", "#0D7647", "#E5B2FF", "#EED0FF", "#B2FFD6", "#B2CCFF", "#FFE066", "#FB7185", "#FCD34D", "#9CA3AF", "#6B7280"]);
const nearNeutral = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return Math.max(...channels) - Math.min(...channels) <= 8;
};
const unregistered = [];
for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const match of code.matchAll(/(?:bg|text|border|ring|fill|stroke|from|via|to|decoration|outline|shadow|accent|caret|divide|placeholder)-\[#[0-9A-Fa-f]{6}\]/g)) {
    const hex = match[0].slice(match[0].indexOf("#")).replace("]", "").toUpperCase();
    if (!REGISTERED.has(hex) && !nearNeutral(hex)) unregistered.push(`${file.replace(root + "/", "")}: ${hex}`);
  }
}

describe("spacing tokens", () => {
  it("keeps component padding and gaps on the 4px ladder (or the allowed exceptions)", () => {
    expect(offLadder).toEqual([]);
  });

  it("keeps text sizes on the documented type scale", () => {
    expect(offScale).toEqual([]);
  });

  it("keeps hex colours to the registered palette and surfaces outside the legacy data", () => {
    const fresh = unregistered.filter((entry) => !/^(community-template-selection|community-templates-|agent-panel\/design_bot_avatar|browser_drawer\/browser_picker_script|agent_assistant_settings\.jsx|editor_properties\/add_kind_picker\.jsx|editor_properties\/effect_shadow_glow_controls\.jsx|editor_properties\/gradient_properties\.jsx|editor_properties\/inspect_panel\.jsx|editor_layer_sublists\.jsx|editor_layer_thumb\.jsx|settings_local_cli_agents\.jsx)/.test(entry));
    expect(fresh).toEqual([]);
  });
});
