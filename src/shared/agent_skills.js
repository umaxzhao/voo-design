export const AGENT_SKILLS_KEY = "agent.skills";

export const DESIGN_SKILL_PRESETS = Object.freeze([
  Object.freeze({
    id: "preset-frontend-design",
    icon: "anthropic",
    accent: "coral",
    name: "Frontend Design",
    author: "Anthropic",
    sourceUrl: "https://ui-skills.com/skills/anthropics/frontend-design",
    descriptionKey: "agent.skills.preset.frontendDesign",
    description: "Distinctive editorial UI direction, expressive typography, and cohesive craft.",
    content: [
      "- Commit to a bold, intentional visual direction before placing elements; never default to generic SaaS card templates.",
      "- Pair expressive display typography with crisp body copy and clear optical hierarchy.",
      "- Use a cohesive 2-3 token palette (dominant surface, secondary ink, one sharp accent) with generous negative space.",
      "- Treat every frame as a crafted composition with deliberate rhythm and focal balance.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-emil-design-eng",
    icon: "emil",
    accent: "indigo",
    name: "Emil Design Engineering",
    author: "emilkowalski",
    sourceUrl: "https://ui-skills.com/skills/emilkowalski/emil-design-eng",
    descriptionKey: "agent.skills.preset.emilDesignEng",
    description: "Design engineering craft: optical alignment, micro-details, and tactile UI polish.",
    content: [
      "- Obsess over optical alignment, consistent inner/outer corner radii (outer = inner + padding), and crisp 1px hairline separation.",
      "- Make interactive states feel immediate and tactile: clear hover, active press, and focus feedback without layout shift.",
      "- Keep copy concise, labels scannable, and visual noise minimal so every pixel earns its place.",
      "- Prefer subtle tonal contrast and crisp spacing over heavy decorative chrome.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-vercel-guidelines",
    icon: "vercel",
    accent: "zinc",
    name: "Vercel Web Design Guidelines",
    author: "vercel-labs",
    sourceUrl: "https://github.com/vercel-labs",
    descriptionKey: "agent.skills.preset.vercelGuidelines",
    description: "High-precision web interface standards: typography, contrast, keyboard & motion hygiene.",
    content: [
      "- Use tabular numerals for metrics/tables, crisp typographic hierarchy, and clean hairline borders.",
      "- Ensure full keyboard accessibility, visible focus rings, and WCAG AA contrast on all text and interactive controls.",
      "- Avoid layout shift: reserve explicit dimensions for media, badges, and dynamic states.",
      "- Keep interfaces fast, restrained, and legible across desktop and mobile viewports.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-shadcn",
    icon: "shadcn",
    accent: "slate",
    name: "shadcn/ui",
    author: "shadcn-ui",
    sourceUrl: "https://ui-skills.com/skills/shadcn-ui/shadcn",
    descriptionKey: "agent.skills.preset.shadcn",
    description: "Composable neutral UI primitives, semantic tokens, and clean component anatomy.",
    content: [
      "- Structure components around clean semantic tokens (background, foreground, muted, border, ring, primary).",
      "- Keep controls compact and consistent (h-8 / h-9 inputs and buttons, uniform 6-8px radii, subtle 1px borders).",
      "- Compose complex surfaces from clean primitives: Card, Dialog, Popover, Tabs, Badge, and Command patterns.",
      "- Maintain restrained neutral surfaces with a single high-contrast primary action.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-apple-design",
    icon: "apple",
    accent: "sky",
    name: "Apple Design",
    author: "emilkowalski",
    sourceUrl: "https://ui-skills.com/skills/emilkowalski/apple-design",
    descriptionKey: "agent.skills.preset.appleDesign",
    description: "Apple HIG clarity, deference, 44pt targets, continuous corners, and SF hierarchy.",
    content: [
      "- Prioritize clarity, deference, and subtle depth so content leads while chrome stays quiet.",
      "- Use Apple-grade typographic hierarchy, generous breathing room, and continuous rounded corners.",
      "- Keep touch targets at least 44x44px with clear grouped surfaces and effortless scannability.",
      "- Rely on tonal separation and spacing rhythm instead of heavy borders or cluttered dividers.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-improve-animations",
    icon: "motion",
    accent: "amber",
    name: "Improve Animations",
    author: "emilkowalski",
    sourceUrl: "https://ui-skills.com/skills/emilkowalski/improve-animations",
    descriptionKey: "agent.skills.preset.improveAnimations",
    description: "Purposeful spring physics, fast easing curves, and zero-jank UI transitions.",
    content: [
      "- Keep UI transitions snappy (150-250ms) with strong ease-out or critically damped spring curves; never sluggish.",
      "- Animate only GPU-friendly properties (transform, opacity) and respect prefers-reduced-motion.",
      "- Ensure motion clarifies spatial continuity (where elements enter from and return to) rather than decorating.",
      "- Avoid bouncing or looping animations on static utility controls.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-anti-ui-slop",
    icon: "shield",
    accent: "rose",
    name: "Anti UI Slop",
    author: "uizze.com",
    sourceUrl: "https://uizze.com",
    descriptionKey: "agent.skills.preset.antiUiSlop",
    description: "Eliminate generic AI-generated clichés: purple gradients, bloated cards, and fake metrics.",
    content: [
      "- Ban generic AI UI clichés: random purple-blue gradients, redundant sparkle icons, oversized hero badges, and padded empty cards.",
      "- Replace filler copy and fake dashboards with real, domain-specific content and purposeful hierarchy.",
      "- Strip decorative borders, redundant wrappers, and unnecessary shadows until only essential structure remains.",
      "- Check every section: if removing a box or badge makes the layout cleaner, remove it.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-taste-skill",
    icon: "taste",
    accent: "emerald",
    name: "Taste Skill",
    author: "Leonxlnx",
    sourceUrl: "https://github.com/Leonxlnx/",
    descriptionKey: "agent.skills.preset.tasteSkill",
    description: "Elevated visual taste: proportion, restraint, editorial balance, and refined color.",
    content: [
      "- Prioritize proportion, negative space, and visual restraint over feature density.",
      "- Use tight, intentional type pairings and consistent vertical rhythm across every section.",
      "- Calibrate neutral tones carefully (avoid harsh pure white on pure black unless deliberate); keep accents sparse.",
      "- Audit every frame at 50% zoom to verify strong silhouette, grouping, and focal clarity.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-stageshow",
    icon: "stage",
    accent: "violet",
    name: "Stageshow",
    author: "benjitaylor",
    sourceUrl: "https://github.com/benjitaylor/skills/blob/main/stageshow",
    descriptionKey: "agent.skills.preset.stageshow",
    description: "Product showcase & presentation craft: dramatic framing, storytelling, and demo polish.",
    content: [
      "- Frame product showcases and slides with one clear hero message per frame and generous surrounding margin.",
      "- Use strong visual contrast between the showcased artifact and its backdrop stage.",
      "- Sequence narrative beats cleanly: problem, product moment, detail zoom, and clear callout.",
      "- Avoid cramped bullet walls; let large visuals and concise 1-line captions carry the story.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-better-ui",
    icon: "betterui",
    accent: "blue",
    name: "Better UI",
    author: "jakubkrehel",
    sourceUrl: "https://github.com/jakubkrehel/skills",
    descriptionKey: "agent.skills.preset.betterUi",
    description: "Practical UI craftsmanship: cleaner spacing, sharper hierarchy, and frictionless flows.",
    content: [
      "- Group related controls tightly (4-8px) and separate distinct sections generously (16-24px).",
      "- Establish a clear primary, secondary, and tertiary action hierarchy; never put two competing primary buttons side by side.",
      "- Align labels, inputs, and icons on a consistent baseline with predictable hit areas.",
      "- Design clear empty, loading, and error states alongside the happy path.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-design-review",
    icon: "review",
    accent: "cyan",
    name: "Design Review",
    author: "superfuture",
    sourceUrl: "https://ui-skills.com/skills/superfuture/design-review",
    descriptionKey: "agent.skills.preset.designReview",
    description: "Systematic visual & UX critique: alignment, contrast, hierarchy, and edge cases.",
    content: [
      "- Audit layouts systematically across 5 axes: visual hierarchy, spacing consistency, typography legibility, contrast/a11y, and interactive clarity.",
      "- Flag clipped text, misaligned baselines, inconsistent radii, orphan controls, and low-contrast labels.",
      "- Propose concrete, minimal fixes (exact spacing, type scale, or grouping adjustments) rather than vague feedback.",
      "- Verify both desktop and narrow mobile proportions.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-adapt",
    icon: "adapt",
    accent: "lime",
    name: "Adapt",
    author: "pbakaus",
    sourceUrl: "https://ui-skills.com/skills/pbakaus/adapt",
    descriptionKey: "agent.skills.preset.adapt",
    description: "Adaptive responsive design across desktop, tablet, and mobile viewports.",
    content: [
      "- Design fluidly across desktop, tablet, and mobile without simply shrinking desktop chrome onto small screens.",
      "- Respect safe areas, thumb reach zones, and 44px minimum touch targets on mobile layouts.",
      "- Reflow multi-column panels into purposeful single-column or split-sheet patterns on narrow viewports.",
      "- Preserve feature parity while hiding secondary complexity behind clean progressive disclosure.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-libraries-dev",
    icon: "library",
    accent: "teal",
    name: "libraries.dev",
    author: "libraries.dev",
    sourceUrl: "https://libraries.dev/skill",
    descriptionKey: "agent.skills.preset.librariesDev",
    description: "Modern component library & design-system token architecture best practices.",
    content: [
      "- Organize reusable UI elements with clear variant matrices (size, tone, state) and consistent token naming.",
      "- Keep component APIs and layer structures minimal, composable, and predictable for engineering handoff.",
      "- Prefer standard semantic tokens over one-off hardcoded hex values and ad-hoc spacing.",
      "- Document spacing, radius, and typography scales consistently across frames.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-beautiful-shadows",
    icon: "shadows",
    accent: "orange",
    name: "Beautiful Shadows",
    author: "Community",
    sourceUrl: "https://www.joshwcomeau.com/shadow-palette/",
    descriptionKey: "agent.skills.preset.beautifulShadows",
    description: "Realistic multi-layered elevation shadows with matched tint and crisp light direction.",
    content: [
      "- Build elevation with 2-3 layered shadows (tight contact shadow + soft ambient spread) instead of one muddy blurred box shadow.",
      "- Tint shadows subtly toward the surface hue rather than using harsh pure black at high opacity.",
      "- Keep one consistent overhead light source across the entire canvas so elevation hierarchy feels physically coherent.",
      "- On dark surfaces, pair subtle top hairline highlights with low-opacity ambient depth rather than heavy glow.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-impeccable",
    icon: "review",
    accent: "violet",
    name: "Impeccable",
    author: "pbakaus",
    sourceUrl: "https://impeccable.style/",
    descriptionKey: "agent.skills.preset.impeccable",
    description: "Impeccable visual craft: disciplined spacing, pixel-accurate alignment, and zero-clutter polish.",
    content: [
      "- Audit every pixel for precision: consistent 8px spacing scale, aligned baselines, and zero awkward gaps or cramped edges.",
      "- Eliminate visual clutter ruthlessly; every border, badge, and shadow must serve clear functional hierarchy.",
      "- Calibrate contrast, line-height, and letter-spacing so typography reads effortlessly at a glance.",
      "- Refine micro-details (border opacity, icon stroke weight, padding symmetry) until the frame feels handcrafted.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-ui-ux-pro-max",
    icon: "taste",
    accent: "cyan",
    name: "UI/UX Pro Max",
    author: "nextlevelbuilder",
    sourceUrl: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    descriptionKey: "agent.skills.preset.uiUxProMax",
    description: "End-to-end UX clarity, information architecture, scannable hierarchy, and responsive craft.",
    content: [
      "- Structure every screen around clear user goals, scannable information architecture, and effortless visual flow.",
      "- Pair strong focal entry points with progressive disclosure so dense data stays calm and legible.",
      "- Enforce accessible contrast (WCAG AA+), generous tap/click targets, and clear feedback states.",
      "- Use realistic domain data, authentic product copy, and cohesive color systems tailored to the industry.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-refero-design",
    icon: "library",
    accent: "indigo",
    name: "Refero Design",
    author: "Refero",
    sourceUrl: "https://refero.design/",
    descriptionKey: "agent.skills.preset.referoDesign",
    description: "Real-world flagship product UI patterns inspired by best-in-class web and iOS apps.",
    content: [
      "- Draw from proven real-world flagship product anatomy (Linear, Stripe, Apple, Raycast, Arc) rather than synthetic wireframes.",
      "- Use authentic navigation density, crisp toolbar proportions, and realistic content rhythm.",
      "- Balance visual polish with functional utility: clean sidebars, structured cards, tabular metrics, and restrained accent usage.",
      "- Ensure every screen looks like a real shipped product ready for production engineering.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-google-stitch",
    icon: "stage",
    accent: "emerald",
    name: "Google Stitch Skills",
    author: "google-labs-code",
    sourceUrl: "https://github.com/google-labs-code/stitch-skills",
    descriptionKey: "agent.skills.preset.googleStitch",
    description: "Google Labs Stitch workflow: prompt enhancement, DESIGN.md token contracts, and production-ready UI anatomy.",
    content: [
      "- Enhance brief intent before drafting: commit to a concrete atmosphere/vibe, explicit layout architecture, and complete component states.",
      "- Enforce DESIGN.md semantic token discipline: define background, elevated surface, primary ink, muted ink, hairline border, and single accent tokens upfront and reuse them consistently across every section.",
      "- Structure every screen from clean, composable flex/grid containers that map 1:1 to production React/HTML components with zero overlapping or clipped text.",
      "- Keep copy authentic, scannable, and domain-specific; pair crisp UI chrome with dedicated photographic/illustration slots rather than crude inline vectors.",
    ].join("\n"),
  }),
]);

export const DEFAULT_INSTALLED_SKILL_IDS = Object.freeze([
  "preset-frontend-design",
  "preset-impeccable",
  "preset-taste-skill",
  "preset-ui-ux-pro-max",
  "preset-emil-design-eng",
  "preset-vercel-guidelines",
  "preset-better-ui",
  "preset-refero-design",
  "preset-google-stitch",
]);

export function getDefaultInstalledAgentSkills() {
  return DEFAULT_INSTALLED_SKILL_IDS
    .map((id) => DESIGN_SKILL_PRESETS.find((preset) => preset.id === id))
    .filter(Boolean)
    .map((preset) => ({
      id: preset.id,
      name: preset.name,
      description: preset.description,
      content: preset.content,
      enabled: true,
    }));
}

export function resolveAgentSkills(stored) {
  if (stored === undefined || stored === null) {
    return getDefaultInstalledAgentSkills();
  }
  try {
    return Array.isArray(stored) ? validateAgentSkills(stored) : getDefaultInstalledAgentSkills();
  } catch {
    return getDefaultInstalledAgentSkills();
  }
}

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
