export const AGENT_SKILLS_KEY = "agent.skills";

export const DESIGN_SKILL_PRESETS = Object.freeze([
  Object.freeze({
    id: "preset-frontend-design",
    icon: "sparkles",
    name: "Frontend Design",
    descriptionKey: "agent.skills.preset.frontendDesign",
    description: "Editorial-grade UI direction, typography, spacing rhythm, and distinctive visual craft.",
    content: [
      "- Establish a clear aesthetic direction before placing elements; avoid generic cookie-cutter SaaS cards and rainbow gradients.",
      "- Use expressive, intentional typography hierarchy with strong contrast between display titles, labels, and body copy.",
      "- Commit to a restrained 2-3 token palette (dominant surface, secondary ink, single sharp accent) with generous negative space.",
      "- Ensure every frame has clear visual focal points, balanced proportions, and consistent corner radii.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-apple-hig",
    icon: "smartphone",
    name: "Apple HIG",
    descriptionKey: "agent.skills.preset.appleHig",
    description: "Apple Human Interface Guidelines: clarity, deference, 44pt targets, and SF hierarchy.",
    content: [
      "- Prioritize clarity, deference, and subtle depth: let user content lead while chrome stays quiet and uncluttered.",
      "- Follow Apple typography hierarchy (Large Title 34pt, Title 22-28pt, Headline 17pt semibold, Body 17pt, Footnote 13pt, Caption 11-12pt).",
      "- Keep interactive hit targets at least 44x44px with clear grouped surfaces, 12-16px continuous corners, and generous padding.",
      "- Use semantic system-style spacing (8/12/16/20px) and avoid heavy borders where subtle tonal separation suffices.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-material-3",
    icon: "layers",
    name: "Material Design 3",
    descriptionKey: "agent.skills.preset.material3",
    description: "Google Material You tonal color roles, 4/8dp grid, and elevation hierarchy.",
    content: [
      "- Use Material 3 tonal color roles (primary, onPrimary, surface, surfaceContainer, onSurfaceVariant, outlineVariant) instead of arbitrary colors.",
      "- Align all spacing and component dimensions to the 4dp / 8dp spatial grid with clear container hierarchy.",
      "- Use pill shapes for primary actions/chips, 12-16dp corners for cards, and tonal elevation rather than harsh drop shadows.",
      "- Maintain accessible text contrast on every tonal container surface.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-swiss-grid",
    icon: "grid",
    name: "Swiss Grid",
    descriptionKey: "agent.skills.preset.swissGrid",
    description: "International Typographic Style: mathematical grids, asymmetric balance, crisp sans-serif.",
    content: [
      "- Build layouts on a strict modular column grid with consistent gutters and sharp optical alignment.",
      "- Rely on typographic scale, weight contrast, and asymmetric negative space instead of decorative borders or ornaments.",
      "- Keep copy tight, scannable, and left-aligned; limit color to neutral monochrome plus one deliberate Swiss accent.",
      "- Use thin hairline rules (1px) sparingly to anchor structural rows or editorial metadata.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-wcag-a11y",
    icon: "eye",
    name: "WCAG 2.2 AA",
    descriptionKey: "agent.skills.preset.wcagA11y",
    description: "Accessible contrast ratios (4.5:1 / 3:1), readable type, and non-color state cues.",
    content: [
      "- Enforce at least 4.5:1 contrast for body text and 3:1 for large headings, icons, and interactive control boundaries.",
      "- Keep body copy at least 14px with 1.4-1.6 line-height and comfortable line length (45-75 characters).",
      "- Never rely on color alone to communicate status or errors; pair color with icons, labels, or structural contrast.",
      "- Ensure interactive targets are at least 44x44px on touch layouts and clearly distinguishable in focus/selected states.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-design-tokens",
    icon: "palette",
    name: "Design System Tokens",
    descriptionKey: "agent.skills.preset.designTokens",
    description: "Strict 4/8px spacing tokens, semantic palette, and Figma-grade Auto-Layout hygiene.",
    content: [
      "- Snap all padding, gaps, and margins to a strict 4px/8px token scale (4, 8, 12, 16, 24, 32, 48).",
      "- Structure every section with clean Auto-Layout frames (horizontal/vertical flex) and explicit fill/hug sizing rather than loose absolute coordinates.",
      "- Name layers semantically (Header, Hero, CardGrid, PrimaryButton) so designs stay clean and ready for handoff.",
      "- Reuse consistent surface, border, radius, and text-style tokens across all frames in a project.",
    ].join("\n"),
  }),
]);

const MAX_SKILL_NAME = 60;
const MAX_SKILL_DESC = 160;
const MAX_SKILL_CONTENT = 12000;

/** Parses optional YAML frontmatter (`name`, `description`) from a SKILL.md file. */
export function parseSkillMarkdown(raw, fallbackName = "Untitled Skill") {
  const text = String(raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("agent.skills.invalid");
  let name = String(fallbackName || "Untitled Skill").replace(/\.(md|markdown|skill)$/i, "").trim();
  let description = "";
  let content = text;

  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (fmMatch) {
    const [, frontmatter, body] = fmMatch;
    const nameMatch = frontmatter.match(/^\s*name\s*:\s*(.+?)\s*$/m);
    const descMatch = frontmatter.match(/^\s*description\s*:\s*(.+?)\s*$/m);
    if (nameMatch?.[1]) name = nameMatch[1].replace(/^["']|["']$/g, "").trim();
    if (descMatch?.[1]) description = descMatch[1].replace(/^["']|["']$/g, "").trim();
    content = body.trim();
  }

  return {
    name: (name || "Untitled Skill").slice(0, MAX_SKILL_NAME),
    description: description.slice(0, MAX_SKILL_DESC),
    content: (content || text).slice(0, MAX_SKILL_CONTENT),
  };
}

export function validateAgentSkills(skills) {
  if (!Array.isArray(skills)) throw new Error("agent.skills.invalid");
  const ids = new Set();
  return skills.map((skill) => {
    if (!skill || typeof skill !== "object") throw new Error("agent.skills.invalid");
    const id = String(skill.id ?? "").trim();
    const name = String(skill.name ?? "").trim();
    const content = String(skill.content ?? "").trim();
    if (!id || ids.has(id) || !name || !content) throw new Error("agent.skills.invalid");
    ids.add(id);
    return {
      id,
      name: name.slice(0, MAX_SKILL_NAME),
      description: String(skill.description ?? "").trim().slice(0, MAX_SKILL_DESC),
      content: content.slice(0, MAX_SKILL_CONTENT),
      enabled: skill.enabled !== false,
    };
  });
}

/** Builds a concise system-prompt block for enabled custom skills. */
export function formatEnabledSkillsPrompt(skills = []) {
  const active = (Array.isArray(skills) ? skills : []).filter(
    (skill) => skill && skill.enabled !== false && typeof skill.content === "string" && skill.content.trim(),
  );
  if (!active.length) return "";
  const lines = active.map(
    (skill) =>
      `### Skill: ${skill.name}${skill.description ? ` — ${skill.description}` : ""}\n${skill.content.trim()}`,
  );
  return `\n\nActive user skills (follow when relevant):\n${lines.join("\n\n")}`;
}
