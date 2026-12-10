#!/usr/bin/env node
/**
 * Fast, dependency-free checks for the unified skills list work.
 * Run: node scripts/check-skills-list.mjs
 *      node scripts/check-skills-list.mjs --context-size
 *
 * Covers: skill list classification, context size and index consistency.
 * --context-size only reports the house skill size against the 9-10KB target.
 */
import fs from "node:fs";
import {
  DESIGN_SKILL_PRESETS,
  EXTERNAL_SKILL_PACKAGES,
  classifyAgentSkills,
  formatEnabledSkillsPrompt,
  getDefaultInstalledAgentSkills,
  resolveAgentSkills,
  resolveExternalSkillPacks,
  setExternalSkillPackStatus,
} from "../src/shared/agent_skills.js";
import { VOO_DESIGN_SKILL_CONTENT } from "../src/shared/voo_design_skill.js";
import en from "../src/shared/i18n/en.js";
import zh from "../src/shared/i18n/zh.js";

if (process.argv.includes("--context-size")) {
  const bytes = VOO_DESIGN_SKILL_CONTENT.length;
  const targetMin = 9 * 1024;
  const targetMax = 10 * 1024;
  const assembled = formatEnabledSkillsPrompt(resolveAgentSkills(undefined), {
    userText: "优化选中区域的排版层次、间距和对齐",
  });
  const delta = bytes > targetMax ? `+${bytes - targetMax} over` : bytes < targetMin ? `-${targetMin - bytes} under` : "0 in";
  console.log("context-size");
  console.log(`  house skill: ${bytes} bytes (${VOO_DESIGN_SKILL_CONTENT.split("\n").length} lines)`);
  console.log(`  target: ${targetMin}-${targetMax} bytes (9-10 KiB)`);
  console.log(`  gap to target: ${delta} the upper bound`);
  console.log(`  assembled context (sample query): ${assembled.length} chars`);
  console.log("  note: content is kept as-is; see docs/voo-design-skill-reference.md");
  process.exit(bytes > 16000 ? 1 : 0);
}

const failures = [];
const rows = [];
const check = (name, ok, detail) => {
  rows.push(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) failures.push(name);
};

// 1) Skill list
const presetIds = DESIGN_SKILL_PRESETS.map((preset) => preset.id);
check("preset ids are unique", new Set(presetIds).size === presetIds.length, `${presetIds.length} presets`);

const defaults = getDefaultInstalledAgentSkills();
check(
  "every default skill resolves to a preset",
  defaults.every((skill) => presetIds.includes(skill.id)) && defaults.length > 0,
  `${defaults.length} default skills`,
);
check(
  "every default skill is enabled",
  defaults.every((skill) => skill.enabled === true),
);
check(
  "resolveAgentSkills falls back to defaults on garbage",
  resolveAgentSkills("not-an-array").length === defaults.length,
);

const packs = EXTERNAL_SKILL_PACKAGES;
check("external packs have unique ids", new Set(packs.map((pack) => pack.id)).size === packs.length, `${packs.length} pack(s)`);
check(
  "external pack descriptions are translated",
  packs.every((pack) => en[pack.descriptionKey] && zh[pack.descriptionKey]),
);
const packStates = resolveExternalSkillPacks(undefined);
check(
  "external pack index covers every pack",
  packs.every((pack) => packStates[pack.id]?.status === "installable"),
);
const pending = setExternalSkillPackStatus(undefined, packs[0].id, "pending");
check("external pack status round-trips", resolveExternalSkillPacks(pending)[packs[0].id].status === "pending");
check(
  "no orphan external pack state",
  Object.keys(pending).every((id) => packs.some((pack) => pack.id === id)),
);

const classified = classifyAgentSkills(
  [...defaults, { id: packs[0].id, name: packs[0].name, content: "x", enabled: true }],
  pending,
);
const classifiedIds = classified.map((entry) => entry.id);
check("classified entries have unique ids", new Set(classifiedIds).size === classifiedIds.length, `${classifiedIds.length} entries`);
check("classified entries have a source", classified.every((entry) => Boolean(entry.source)));
check(
  "installed external pack is reported as installed",
  classified.find((entry) => entry.id === packs[0].id)?.source === "installed",
);

// 2) Context size
const prompt = formatEnabledSkillsPrompt(resolveAgentSkills(undefined), {
  userText: "优化选中区域的排版层次、间距和对齐",
});
check("context stays under 16 KB", prompt.length < 16000, `${prompt.length} chars`);
check("universal skill is always in context", prompt.includes("### Skill: VOO Design"));
check("at most 3 relevant skills are added", (prompt.match(/### Skill:/g) || []).length <= 4);
rows.push(`info  house skill: ${VOO_DESIGN_SKILL_CONTENT.length} bytes; assembled context: ${prompt.length} chars (9-10KB target not met, see docs/voo-design-skill-reference.md)`);

// 3) Index consistency
const docsIndex = fs.readFileSync("docs/README.md", "utf8");
check("docs index links the skill reference", docsIndex.includes("voo-design-skill-reference.md"));
const usedKeys = [...fs.readFileSync("src/canvas/components/agent_skills_settings.jsx", "utf8").matchAll(/t\("([^"]+)"\)/g)].map(
  (match) => match[1],
);
const missing = [...new Set(usedKeys)].filter((key) => !en[key] || !zh[key]);
check("skills settings i18n keys exist in en/zh", missing.length === 0, `${new Set(usedKeys).size} keys${missing.length ? `, missing: ${missing.join(", ")}` : ""}`);

console.log(rows.join("\n"));
console.log(`\n${failures.length ? `${failures.length} check(s) failed` : "all checks passed"}`);
process.exit(failures.length ? 1 : 0);
