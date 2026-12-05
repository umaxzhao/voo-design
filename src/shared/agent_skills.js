export const AGENT_SKILLS_KEY = "agent.skills";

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
