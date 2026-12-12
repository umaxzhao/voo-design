#!/usr/bin/env node
/**
 * Fast, dependency-free checks for the unified skills list work.
 * Run: node scripts/check-skills-list.mjs
 *      node scripts/check-skills-list.mjs --context-size
 *      node scripts/check-skills-list.mjs --json
 *
 * Covers: skill list classification, context size and index consistency.
 * --context-size only reports the house skill size against the 9-10KB target.
 * --json prints a machine-readable report for CI.
 */
import fs from "node:fs";
import path from "node:path";
import {
  DESIGN_SKILL_PRESETS,
  EXTERNAL_SKILL_PACKAGES,
  classifyAgentSkills,
  filterSkillsList,
  formatEnabledSkillsPrompt,
  getDefaultInstalledAgentSkills,
  prepareSkillPreview,
  resolveAgentSkills,
  resolveExternalSkillPacks,
  setExternalSkillPackStatus,
} from "../src/shared/agent_skills.js";
import { VOO_DESIGN_SKILL_CONTENT } from "../src/shared/voo_design_skill.js";
import en from "../src/shared/i18n/en.js";
import zh from "../src/shared/i18n/zh.js";

const args = new Set(process.argv.slice(2));
const asJson = args.has("--json");
const asDiff = args.has("--diff");
const statePath = process.env.SKILLS_CHECK_STATE || "node_modules/.cache/skills-check-last.json";

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
};
const saveState = (state) => {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
};
const diffState = (prev, next, checks) => {
  if (!prev) return { baseline: true, changes: [] };
  const changes = [];
  for (const key of ["houseSkillBytes", "assembledChars"]) {
    const from = prev.context?.[key];
    const to = next.context?.[key];
    if (from !== undefined && to !== undefined && from !== to) changes.push({ name: key, from, to });
  }
  if (checks === undefined) return { baseline: false, changes };
  const before = new Map((prev.checks ?? []).map((entry) => [entry.name, entry.ok]));
  const after = new Map(checks.map((entry) => [entry.name, entry.ok]));
  for (const [name, ok] of after) {
    if (!before.has(name)) changes.push({ name, from: "absent", to: ok ? "pass" : "fail" });
    else if (before.get(name) !== ok) changes.push({ name, from: before.get(name) ? "pass" : "fail", to: ok ? "pass" : "fail" });
  }
  for (const [name, ok] of before) {
    if (!after.has(name)) changes.push({ name, from: ok ? "pass" : "fail", to: "removed" });
  }
  return { baseline: false, changes };
};
const reportDiff = (prev, next, checks) => {
  const diff = diffState(prev, next, checks);
  if (asJson) {
    console.log(JSON.stringify(diff, null, 2));
  } else if (diff.baseline) {
    console.log("diff: no previous run, baseline stored");
  } else if (!diff.changes.length) {
    console.log("diff: no changes");
  } else {
    for (const change of diff.changes) console.log(`~ ${change.name}: ${change.from} -> ${change.to}`);
  }
  saveState(next);
};

const contextReport = () => {
  // The 9-10 KiB target is in bytes; a JavaScript string length counts UTF-16
  // code units, which undercounts every non-ASCII character (the skill has CJK
  // punctuation, arrows and dashes).
  const bytes = new TextEncoder().encode(VOO_DESIGN_SKILL_CONTENT).length;
  const targetMin = 9 * 1024;
  const targetMax = 10 * 1024;
  const assembled = formatEnabledSkillsPrompt(resolveAgentSkills(undefined), {
    userText: "优化选中区域的排版层次、间距和对齐",
  });
  return {
    houseSkillBytes: bytes,
    houseSkillLines: VOO_DESIGN_SKILL_CONTENT.split("\n").length,
    targetMin,
    targetMax,
    deltaToTarget: bytes > targetMax ? bytes - targetMax : bytes < targetMin ? -(targetMin - bytes) : 0,
    assembledChars: assembled.length,
  };
};

if (args.has("--context-size")) {
  const report = contextReport();
  if (asDiff) {
    const prev = readState();
    reportDiff(prev?.context ? { context: prev.context } : null, { ...(prev ?? {}), context: report }, undefined);
    process.exit(0);
  }
  if (asJson) {
    console.log(JSON.stringify({ contextSize: report }, null, 2));
  } else {
    const gap =
      report.deltaToTarget > 0
        ? `+${report.deltaToTarget} over the upper bound`
        : report.deltaToTarget < 0
          ? `${-report.deltaToTarget} under the lower bound`
          : "0, inside the target";
    console.log("context-size");
    console.log(`  house skill: ${report.houseSkillBytes} bytes (${report.houseSkillLines} lines)`);
    console.log(`  target: ${report.targetMin}-${report.targetMax} bytes (9-10 KiB)`);
    console.log(`  gap to target: ${gap}`);
    console.log(`  assembled context (sample query): ${report.assembledChars} chars`);
    console.log("  note: content is kept as-is; see docs/voo-design-skill-reference.md");
  }
  process.exit(report.houseSkillBytes > 16000 ? 1 : 0);
}

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: detail ?? null });

// 1) Skill list
const presetIds = DESIGN_SKILL_PRESETS.map((preset) => preset.id);
check("preset ids are unique", new Set(presetIds).size === presetIds.length, `${presetIds.length} presets`);

const defaults = getDefaultInstalledAgentSkills();
check(
  "every default skill resolves to a preset",
  defaults.every((skill) => presetIds.includes(skill.id)) && defaults.length > 0,
  `${defaults.length} default skills`,
);
check("every default skill is enabled", defaults.every((skill) => skill.enabled === true));
check("resolveAgentSkills falls back to defaults on garbage", resolveAgentSkills("not-an-array").length === defaults.length);

const packs = EXTERNAL_SKILL_PACKAGES;
check("external packs have unique ids", new Set(packs.map((pack) => pack.id)).size === packs.length, `${packs.length} pack(s)`);
check("external pack descriptions are translated", packs.every((pack) => en[pack.descriptionKey] && zh[pack.descriptionKey]));
const packStates = resolveExternalSkillPacks(undefined);
check("external pack index covers every pack", packs.every((pack) => packStates[pack.id]?.status === "installable"));
const pending = setExternalSkillPackStatus(undefined, packs[0].id, "pending");
check("external pack status round-trips", resolveExternalSkillPacks(pending)[packs[0].id].status === "pending");
check("no orphan external pack state", Object.keys(pending).every((id) => packs.some((pack) => pack.id === id)));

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
const context = contextReport();
check(
  "house skill is within the 9-10 KiB target",
  context.deltaToTarget === 0,
  `${context.houseSkillBytes} bytes`,
);
check("context stays under 16 KB", context.assembledChars < 16000, `${context.assembledChars} chars`);
check(
  "universal skill is always in context",
  formatEnabledSkillsPrompt(resolveAgentSkills(undefined), { userText: "x" }).includes("### Skill: VOO Design"),
);
check(
  "at most 3 relevant skills are added",
  (
    formatEnabledSkillsPrompt(resolveAgentSkills(undefined), {
      userText: "优化选中区域的排版层次、间距和对齐",
    }).match(/### Skill:/g) || []
  ).length <= 4,
);

const filterResult = filterSkillsList({ query: "zzz-no-such-skill" });
check("filter module reports the empty state", filterResult.empty === true);
const previewResult = prepareSkillPreview({ title: "VOO", content: VOO_DESIGN_SKILL_CONTENT });
check(
  "preview module parses long content without truncation",
  previewResult.blocks.length > 0 && previewResult.truncated === false,
  `${previewResult.blocks.length} blocks`,
);

// 3) Index consistency
const docsIndex = fs.readFileSync("docs/README.md", "utf8");
check("docs index links the skill reference", docsIndex.includes("voo-design-skill-reference.md"));
check("docs index links the skills guide", docsIndex.includes("skills-guide.md"));
const usedKeys = [...fs.readFileSync("src/canvas/components/agent_skills_settings.jsx", "utf8").matchAll(/(?<![\w$])t\("([^"]+)"\)/g)].map(
  (match) => match[1],
);
const missing = [...new Set(usedKeys)].filter((key) => !en[key] || !zh[key]);
check(
  "skills settings i18n keys exist in en/zh",
  missing.length === 0,
  `${new Set(usedKeys).size} keys${missing.length ? `, missing: ${missing.join(", ")}` : ""}`,
);
const skillKeys = (dict) => Object.keys(dict).filter((key) => key.startsWith("agent.skills."));
const enSkillKeys = skillKeys(en);
const zhSkillKeys = skillKeys(zh);
const parityMissing = [
  ...enSkillKeys.filter((key) => !zhSkillKeys.includes(key)),
  ...zhSkillKeys.filter((key) => !enSkillKeys.includes(key)),
];
check(
  "agent.skills i18n keys exist in both languages",
  parityMissing.length === 0,
  `${enSkillKeys.length} keys${parityMissing.length ? `, missing: ${parityMissing.join(", ")}` : ""}`,
);
const emptyValues = enSkillKeys.filter((key) => !String(en[key] ?? "").trim() || !String(zh[key] ?? "").trim());
check(
  "agent.skills i18n values are non-empty in both languages",
  emptyValues.length === 0,
  emptyValues.length ? `empty: ${emptyValues.join(", ")}` : `${enSkillKeys.length} keys`,
);

const failures = checks.filter((entry) => !entry.ok);
if (asDiff) {
  reportDiff(readState(), { context, checks }, checks);
  process.exit(failures.length ? 1 : 0);
}
if (asJson) {
  console.log(
    JSON.stringify(
      { ok: failures.length === 0, context, checks, failures: failures.map((entry) => entry.name) },
      null,
      2,
    ),
  );
} else {
  for (const entry of checks) console.log(`${entry.ok ? "ok  " : "FAIL"}  ${entry.name}${entry.detail ? `: ${entry.detail}` : ""}`);
  console.log(
    `info  house skill: ${context.houseSkillBytes} bytes; assembled context: ${context.assembledChars} chars${
      context.deltaToTarget === 0 ? " (within the 9-10KB target)" : " (9-10KB target not met, see docs/voo-design-skill-reference.md)"
    }`,
  );
  console.log(`\n${failures.length ? `${failures.length} check(s) failed` : "all checks passed"}`);
}
process.exit(failures.length ? 1 : 0);
