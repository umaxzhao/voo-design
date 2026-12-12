import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import en from "../../src/shared/i18n/en.js";
import zh from "../../src/shared/i18n/zh.js";
import {
  DESIGN_SKILL_PRESETS,
  EXTERNAL_SKILL_PACKAGES,
  announcementText,
  beginSkillRemoval,
  classifyAgentSkills,
  clearExternalPackForSkill,
  createSkillWriteQueue,
  exportSkillFileName,
  fetchSkillPackJson,
  filterSkillsList,
  formatSkillMarkdown,
  groupHeaderEdgeKey,
  groupHeaderLabel,
  groupSkillsBySource,
  highlightMatches,
  installSkill,
  isDefaultGroupOrder,
  isSkillGroupExpanded,
  mentionsSkillName,
  migrateSkillFile,
  namedAction,
  moveGroup,
  nextAnnouncement,
  nextCustomLimit,
  normalizeStoredSkills,
  pagingKeyAction,
  packRefreshNotice,
  packUpdateInfo,
  parseSkillMarkdown,
  planSkillFileImport,
  planSkillImport,
  persistSkillSetting,
  prepareSkillPreview,
  reconcileExternalSkillPacks,
  recordFailedWrite,
  removeConfirmKeyAction,
  removeConfirmLabel,
  pushSearchHistory,
  resultCountLabel,
  resolveCollapsedGroups,
  skillPreviewMeta,
  skillWriteResult,
  shouldAnnounceEmptySearch,
  shouldApplySearchChange,
  shouldClearSearchOnEscape,
  shouldSubmitOnEnter,
  SKILL_SOURCE_COLORS,
  sliceSkillsForRender,
  undoSkillRemoval,
  uninstallSkill,
  updateSkill,
  validateSkillFields,
  skillFileVersionNotice,
  skillGroupCounts,
  resolveAgentSkills,
  resolveExternalSkillPacks,
  resolveGroupOrder,
  resolveSearchHistory,
  saveExternalSkillPackVersion,
  setExternalSkillPackStatus,
  setExternalSkillPackVersion,
  settleFailedWrite,
  SKILL_FILE_VERSION,
  skillErrorMessage,
  skillMatchesQuery,
  skillRelevance,
  skillRowLabel,
  validateAgentSkills,
} from "../../src/shared/agent_skills.js";
import * as agentSkills from "../../src/shared/agent_skills.js";
import en from "../../src/shared/i18n/design-systems-en.js";
import zh from "../../src/shared/i18n/design-systems-zh.js";

const appllama = EXTERNAL_SKILL_PACKAGES[0];
const motionDesign = EXTERNAL_SKILL_PACKAGES.find((pack) => pack.id === "external-lottiefiles-motion-design");

describe("external skill packs", () => {
  it("lists LottieFiles Motion Design with its own motion icon and install command", () => {
    expect(motionDesign).toMatchObject({
      name: "Motion Design Skill",
      icon: "lottiefiles",
      sourceUrl: "https://github.com/LottieFiles/motion-design-skill",
      installCommand: "npx skills add LottieFiles/motion-design-skill",
      version: "1.0.0",
    });
    const entry = classifyAgentSkills([], undefined).find((skill) => skill.id === motionDesign.id);
    expect(entry).toMatchObject({ source: "installable", enabled: false });
  });

  it("defaults every external pack to installable", () => {
    const packs = resolveExternalSkillPacks(undefined);
    expect(packs[appllama.id].status).toBe("installable");
    expect(packs[appllama.id].requestedAt).toBeNull();
  });

  it("records an install request without running anything", () => {
    const next = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    expect(next[appllama.id].status).toBe("pending");
    expect(typeof next[appllama.id].requestedAt).toBe("number");
    expect(resolveExternalSkillPacks(next)[appllama.id].status).toBe("pending");
  });

  it("can cancel an install request", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const cancelled = setExternalSkillPackStatus(pending, appllama.id, "installable");
    expect(cancelled[appllama.id].status).toBe("installable");
    expect(cancelled[appllama.id].requestedAt).toBeNull();
  });

  it("rejects unknown packs and statuses", () => {
    expect(() => setExternalSkillPackStatus(undefined, "nope", "pending")).toThrow();
    expect(() => setExternalSkillPackStatus(undefined, appllama.id, "installed")).toThrow();
  });
});

describe("classifyAgentSkills", () => {
  it("labels presets built-in, customs installed and packs installable", () => {
    const entries = classifyAgentSkills([
      { id: DESIGN_SKILL_PRESETS[0].id, name: DESIGN_SKILL_PRESETS[0].name, content: "x", enabled: true },
      { id: "custom-1", name: "My Skill", content: "x", enabled: false },
    ]);
    const preset = entries.find((entry) => entry.id === DESIGN_SKILL_PRESETS[0].id);
    const custom = entries.find((entry) => entry.id === "custom-1");
    const pack = entries.find((entry) => entry.id === appllama.id);
    expect(preset).toMatchObject({ source: "builtin", enabled: true });
    expect(custom).toMatchObject({ source: "installed", enabled: false });
    expect(pack).toMatchObject({ source: "installable", enabled: false });
  });

  it("shows an installed external pack as installed and enabled", () => {
    const entries = classifyAgentSkills([
      { id: appllama.id, name: appllama.name, content: "x", enabled: true },
    ]);
    const pack = entries.find((entry) => entry.id === appllama.id);
    expect(pack).toMatchObject({ source: "installed", enabled: true });
    expect(entries.filter((entry) => entry.name === appllama.name)).toHaveLength(1);
  });

  it("deduplicates pack skills by name, case-insensitively, into one pack entry", () => {
    const entries = classifyAgentSkills([
      { id: "custom-a", name: "appllama skills", content: "x", enabled: true },
      { id: "custom-b", name: "Appllama Skills", content: "y", enabled: false },
    ]);
    const packEntries = entries.filter((entry) => entry.name === appllama.name);
    expect(packEntries).toHaveLength(1);
    expect(packEntries[0]).toMatchObject({ id: appllama.id, source: "installed", enabled: true });
    expect(entries.some((entry) => entry.id === "custom-a" || entry.id === "custom-b")).toBe(false);
  });

  it("deduplicates a pack skill whose stored name is padded", () => {
    const entries = classifyAgentSkills([
      { id: "custom-a", name: `  ${appllama.name} `, content: "x", enabled: true },
    ]);
    expect(entries.filter((entry) => entry.name === appllama.name)).toHaveLength(1);
    expect(entries.some((entry) => entry.id === "custom-a")).toBe(false);
  });

  it("keeps a disabled pack skill disabled", () => {
    const entries = classifyAgentSkills([
      { id: appllama.id, name: appllama.name, content: "x", enabled: false },
    ]);
    expect(entries.find((entry) => entry.id === appllama.id)).toMatchObject({ source: "installed", enabled: false });
  });

  it("surfaces a pending install status on the pack entry", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const entries = classifyAgentSkills([], pending);
    expect(entries.find((entry) => entry.id === appllama.id)).toMatchObject({ source: "installable", status: "pending" });
  });

  it("marks presets disabled when absent or disabled and enabled when installed", () => {
    const preset = DESIGN_SKILL_PRESETS[0];
    const empty = classifyAgentSkills([]);
    expect(empty.find((entry) => entry.id === preset.id)).toMatchObject({ source: "builtin", enabled: false });
    const off = classifyAgentSkills([{ id: preset.id, name: preset.name, content: "x", enabled: false }]);
    expect(off.find((entry) => entry.id === preset.id)).toMatchObject({ source: "builtin", enabled: false });
    const on = classifyAgentSkills([{ id: preset.id, name: preset.name, content: "x", enabled: true }]);
    expect(on.find((entry) => entry.id === preset.id)).toMatchObject({ source: "builtin", enabled: true });
  });

  it("ignores malformed entries instead of throwing", () => {
    const entries = classifyAgentSkills([null, "nope", 42, { id: "ok", name: "Ok", content: "x" }]);
    expect(entries.find((entry) => entry.id === "ok")).toMatchObject({ source: "installed", enabled: true });
  });

  it("defaults malformed persisted pack state", () => {
    expect(resolveExternalSkillPacks(["x"]).appllama).toBeUndefined();
    expect(resolveExternalSkillPacks(["x"])[appllama.id].status).toBe("installable");
    expect(resolveExternalSkillPacks({ [appllama.id]: { status: "bogus" } })[appllama.id].status).toBe("installable");
    expect(resolveExternalSkillPacks({ [appllama.id]: { status: "pending", requestedAt: "12" } })[appllama.id].requestedAt).toBe(12);
  });

  it("treats non-array skill input as an empty list", () => {
    for (const value of [undefined, null, "x", 42, {}]) {
      const entries = classifyAgentSkills(value);
      expect(entries).toHaveLength(DESIGN_SKILL_PRESETS.length + EXTERNAL_SKILL_PACKAGES.length);
      expect(entries.find((entry) => entry.id === appllama.id)).toMatchObject({ source: "installable" });
    }
  });

  it("keeps duplicate presets and duplicate custom names as single/separate entries", () => {
    const preset = DESIGN_SKILL_PRESETS[0];
    const entries = classifyAgentSkills([
      { id: preset.id, name: preset.name, content: "a", enabled: true },
      { id: preset.id, name: preset.name, content: "b", enabled: false },
      { id: "custom-1", name: "Same Name", content: "a" },
      { id: "custom-2", name: "Same Name", content: "b" },
    ]);
    expect(entries.filter((entry) => entry.id === preset.id)).toHaveLength(1);
    expect(entries.find((entry) => entry.id === preset.id).enabled).toBe(true);
    expect(entries.filter((entry) => entry.name === "Same Name")).toHaveLength(2);
  });

  it("matches a pack by id even when the name differs", () => {
    const entries = classifyAgentSkills([
      { id: appllama.id, name: "Customised pack name", content: "x", enabled: true },
    ]);
    expect(entries.find((entry) => entry.id === appllama.id)).toMatchObject({ source: "installed", enabled: true });
    expect(entries.some((entry) => entry.name === "Customised pack name")).toBe(false);
  });
});

describe("skillMatchesQuery", () => {
  it("matches everything for an empty or whitespace query", () => {
    expect(skillMatchesQuery("", "Anything")).toBe(true);
    expect(skillMatchesQuery(undefined, "Anything")).toBe(true);
    expect(skillMatchesQuery("   ", undefined)).toBe(true);
  });

  it("matches names and descriptions case-insensitively", () => {
    expect(skillMatchesQuery("appl", "Appllama Skills", "pack")).toBe(true);
    expect(skillMatchesQuery("PACK", "Appllama Skills", "Official Pack")).toBe(true);
    expect(skillMatchesQuery("199", "票价 ¥199 起")).toBe(true);
  });

  it("returns false when nothing matches and tolerates non-strings", () => {
    expect(skillMatchesQuery("zzz", "Appllama", undefined)).toBe(false);
    expect(skillMatchesQuery("1", 123, null, {})).toBe(true);
  });

  it("requires every token of a multi-word query", () => {
    expect(skillMatchesQuery("swiss grid", "Swiss International Grid")).toBe(true);
    expect(skillMatchesQuery("swiss poster", "Swiss International Grid", "Poster")).toBe(true);
    expect(skillMatchesQuery("swiss missing", "Swiss International Grid")).toBe(false);
  });

  it("matches canonically equivalent text", () => {
    // macOS file names come back decomposed (NFD) while a typed query is NFC.
    expect(skillMatchesQuery("Café", "Cafe\u0301 Poster")).toBe(true);
    expect(skillMatchesQuery("Cafe\u0301", "Café Poster")).toBe(true);
  });

  it("folds a final sigma typed either way", () => {
    // Lowercasing is context-sensitive: "ΟΔΟΣ" ends in a final sigma while the
    // same letters mid-word are a normal sigma. A search must match both.
    expect(skillMatchesQuery("οδοσ", "ΟΔΟΣ")).toBe(true);
    expect(skillMatchesQuery("ΟΔΟΣ", "οδοσ")).toBe(true);
  });

  it("matches a fullwidth query against the halfwidth field, and the reverse", () => {
    // A CJK IME types fullwidth Latin and digits, so "ｓｗｉｓｓ" and "swiss" are
    // the same search; the fold must treat them as one, like case or accents.
    expect(skillMatchesQuery("ｓｗｉｓｓ", "Swiss International Grid")).toBe(true);
    expect(skillMatchesQuery("swiss", "Ｓｗｉｓｓ International Grid")).toBe(true);
    expect(skillMatchesQuery("ｐｏｓｔｅｒ　１", "Poster 1")).toBe(true);
  });

  it("matches Chinese substrings but does not transliterate pinyin or fuzzy-match", () => {
    expect(skillMatchesQuery("海报", "品牌海报构图")).toBe(true);
    // Pinned gaps: no pinyin and no fuzzy/subsequence matching yet.
    expect(skillMatchesQuery("haibao", "品牌海报构图")).toBe(false);
    expect(skillMatchesQuery("fntdes", "Frontend Design")).toBe(false);
  });
});

describe("skills search ordering", () => {
  it("ranks exact names before prefixes, name hits and description hits", () => {
    const customSkills = [
      { id: "desc", name: "Unrelated", description: "design notes", content: "x", enabled: true },
      { id: "contains", name: "Frontend Design", description: "", content: "x", enabled: true },
      { id: "prefix", name: "Design Systems", description: "", content: "x", enabled: true },
      { id: "exact", name: "Design", description: "", content: "x", enabled: true },
    ];
    expect(filterSkillsList({ query: "design", customSkills }).visibleCustomSkills.map((skill) => skill.id)).toEqual([
      "exact",
      "prefix",
      "contains",
      "desc",
    ]);
  });

  it("puts every name hit before every description hit", () => {
    const customSkills = [
      { id: "d1", name: "Unrelated", description: "alpha", content: "x", enabled: true },
      { id: "n1", name: "Alpha Tool", description: "", content: "x", enabled: true },
      { id: "d2", name: "Other", description: "alpha too", content: "x", enabled: true },
      { id: "n2", name: "My Alpha", description: "", content: "x", enabled: true },
    ];
    const ids = filterSkillsList({ query: "alpha", customSkills }).visibleCustomSkills.map((skill) => skill.id);
    expect(ids.slice(0, 2)).toEqual(["n1", "n2"]);
    expect(ids.slice(2)).toEqual(["d1", "d2"]);
  });

  it("keeps the input order for three equal prefix matches", () => {
    const customSkills = ["Alpha Red", "Alpha Green", "Alpha Blue"].map((name, index) => ({
      id: `id-${index}`,
      name,
      description: "",
      content: "x",
      enabled: true,
    }));
    expect(filterSkillsList({ query: "alpha", customSkills }).visibleCustomSkills.map((skill) => skill.name)).toEqual([
      "Alpha Red",
      "Alpha Green",
      "Alpha Blue",
    ]);
  });

  it("keeps the input order for equal relevance", () => {
    const customSkills = [
      { id: "z", name: "Alpha One", description: "", content: "x", enabled: true },
      { id: "a", name: "Alpha Two", description: "", content: "x", enabled: true },
    ];
    expect(filterSkillsList({ query: "alpha", customSkills }).visibleCustomSkills.map((skill) => skill.id)).toEqual([
      "z",
      "a",
    ]);
  });
});

describe("skillRelevance", () => {
  it("scores exact, prefix, name and description matches", () => {
    expect(skillRelevance({ name: "Design" }, "design")).toBe(3);
    expect(skillRelevance({ name: "Design Systems" }, "design")).toBe(2);
    expect(skillRelevance({ name: "Frontend Design" }, "design")).toBe(1);
    expect(skillRelevance({ name: "Swiss International Grid" }, "swiss grid")).toBe(2);
    expect(skillRelevance({ name: "Other" }, "design")).toBe(0);
    expect(skillRelevance({ name: "Design" }, "")).toBe(0);
  });

  it("ranks with the same fold the filter matches with", () => {
    // The filter folds to NFC and one sigma, so a match found there must not
    // rank 0: a decomposed query and a final sigma in the name both match.
    expect(skillRelevance({ name: "Café" }, "Cafe\u0301")).toBe(3);
    expect(skillRelevance({ name: "ΟΔΟΣ" }, "οδος")).toBe(3);
  });

  it("scores one search with the same words in another order the same", () => {
    // Matching and history already treat word order and a repeated word as no
    // change, so the ranking must not demote the same search either.
    expect(skillRelevance({ name: "Swiss Grid" }, "grid swiss")).toBe(skillRelevance({ name: "Swiss Grid" }, "swiss grid"));
    expect(skillRelevance({ name: "Design" }, "design design")).toBe(skillRelevance({ name: "Design" }, "design"));
    expect(skillRelevance({ name: "Design Systems" }, " systems  design ")).toBe(skillRelevance({ name: "Design Systems" }, "design systems"));
  });
});

describe("unified list edge states", () => {
  it("shows only the external pack when there are no skills", () => {
    const entries = classifyAgentSkills([]);
    expect(entries).toHaveLength(DESIGN_SKILL_PRESETS.length + EXTERNAL_SKILL_PACKAGES.length);
    expect(entries.filter((entry) => entry.source !== "builtin" && entry.source !== "installable")).toHaveLength(0);
    expect(entries.find((entry) => entry.id === appllama.id)).toMatchObject({ source: "installable", enabled: false });
  });

  it("marks every entry disabled when every skill is disabled", () => {
    const list = DESIGN_SKILL_PRESETS.map((preset) => ({ id: preset.id, name: preset.name, content: "x", enabled: false })).concat([
      { id: appllama.id, name: appllama.name, content: "x", enabled: false },
      { id: "custom-off", name: "Custom Off", content: "x", enabled: false },
    ]);
    const entries = classifyAgentSkills(list);
    expect(entries.every((entry) => entry.enabled === false)).toBe(true);
  });

  it("orders built-in, then installed, then external entries", () => {
    const entries = classifyAgentSkills([{ id: "custom-1", name: "Custom", content: "x" }]);
    const lastBuiltin = entries.map((entry) => entry.source).lastIndexOf("builtin");
    const customIndex = entries.findIndex((entry) => entry.id === "custom-1");
    const packIndex = entries.findIndex((entry) => entry.id === appllama.id);
    expect(customIndex).toBeGreaterThan(lastBuiltin);
    expect(packIndex).toBeGreaterThan(customIndex);
  });

  it("filters pack and custom entries consistently by name", () => {
    const entries = classifyAgentSkills([{ id: "custom-1", name: "Other Skill", content: "x" }]);
    const pack = entries.find((entry) => entry.id === appllama.id);
    const custom = entries.find((entry) => entry.id === "custom-1");
    expect(skillMatchesQuery("appllama", pack.name)).toBe(true);
    expect(skillMatchesQuery("appllama", custom.name)).toBe(false);
    expect(skillMatchesQuery("other", custom.name)).toBe(true);
    expect(skillMatchesQuery("other", pack.name)).toBe(false);
  });

  it("keeps a pending pack matched by search", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const pack = classifyAgentSkills([], pending).find((entry) => entry.id === appllama.id);
    expect(pack.status).toBe("pending");
    expect(skillMatchesQuery("appllama", pack.name, "Appllama official pack")).toBe(true);
  });

  it("keeps very long names and descriptions intact and searchable", () => {
    const longName = "超长 Skill 名称 " + "A".repeat(300);
    const longDesc = "描述 " + "很长的说明".repeat(200);
    const entries = classifyAgentSkills([{ id: "long-1", name: longName, description: longDesc, content: "x" }]);
    const entry = entries.find((item) => item.id === "long-1");
    expect(entry.name).toBe(longName);
    expect(skillMatchesQuery("AAAA", longName, longDesc)).toBe(true);
    expect(skillMatchesQuery("很长的说明", longName, longDesc)).toBe(true);
  });
});

describe("SKILL.md parsing", () => {
  it("parses frontmatter and body", () => {
    const parsed = parseSkillMarkdown("---\nname: My Skill\ndescription: Desc\n---\nBody text", "file.md");
    expect(parsed).toMatchObject({ name: "My Skill", description: "Desc", content: "Body text" });
  });

  it("rejects a SKILL.md with frontmatter but no body", () => {
    expect(() => parseSkillMarkdown("---\nname: Empty\n---\n", "empty.md")).toThrow();
  });

  it("rejects empty input", () => {
    expect(() => parseSkillMarkdown("", "empty.md")).toThrow();
  });

  it("strips a UTF-8 BOM before parsing frontmatter", () => {
    const parsed = parseSkillMarkdown("\uFEFF---\nname: Bom Skill\n---\nBody", "bom.md");
    expect(parsed.name).toBe("Bom Skill");
    expect(parsed.content).toBe("Body");
  });

  it("handles CRLF line endings", () => {
    const parsed = parseSkillMarkdown("---\r\nname: Crlf Skill\r\n---\r\nBody", "crlf.md");
    expect(parsed.name).toBe("Crlf Skill");
    expect(parsed.content).toBe("Body");
  });

  it("caps an overly long name", () => {
    const parsed = parseSkillMarkdown(`---\nname: ${"N".repeat(120)}\n---\nBody`, "long.md");
    expect(parsed.name.length).toBe(60);
  });

  it("removes path separators and control characters from the name", () => {
    const parsed = parseSkillMarkdown("---\nname: ../a\\\\b\u0000c\n---\nBody", "path.md");
    expect(parsed.name).not.toMatch(/[\\\\/\u0000]/);
  });

  it("does not crash on malformed frontmatter", () => {
    const parsed = parseSkillMarkdown("---\n: not yaml\nname [broken\n---\nBody", "broken.md");
    expect(parsed.name).toBe("broken");
    expect(parsed.content).toBe("Body");
  });

  it("does not crash on an unterminated frontmatter block", () => {
    const parsed = parseSkillMarkdown("---\nname: Broken\nBody without closing fence", "broken.md");
    expect(parsed.name).toBe("broken");
    expect(parsed.content).toContain("Body without closing fence");
  });

  it("rejects duplicate skill ids", () => {
    expect(() =>
      validateAgentSkills([
        { id: "dup", name: "A", content: "x" },
        { id: "dup", name: "B", content: "y" },
      ]),
    ).toThrow("agent.skills.duplicateId");
  });

  it("caps oversized skill content", () => {
    const parsed = parseSkillMarkdown(`---\nname: Big\n---\n${"x".repeat(20000)}`, "big.md");
    expect(parsed.content.length).toBe(12000);
  });
});

describe("external pack reconciliation", () => {
  it("clears pending when the pack skill is already installed", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const { packs, changed } = reconcileExternalSkillPacks([{ id: appllama.id, name: appllama.name, content: "x" }], pending);
    expect(changed).toBe(true);
    expect(packs[appllama.id]).toEqual({ status: "installable", requestedAt: null, version: null });
  });

  it("keeps pending when the pack is not installed", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const { packs, changed } = reconcileExternalSkillPacks([], pending);
    expect(changed).toBe(false);
    expect(packs[appllama.id].status).toBe("pending");
  });

  it("clears the pack request when the matching skill is removed", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    const next = clearExternalPackForSkill(pending, { id: "custom", name: "Appllama Skills", content: "x" });
    expect(next[appllama.id]).toEqual({ status: "installable", requestedAt: null, version: null });
  });

  it("leaves unrelated skills alone", () => {
    const pending = setExternalSkillPackStatus(undefined, appllama.id, "pending");
    expect(clearExternalPackForSkill(pending, { id: "custom", name: "Other", content: "x" })[appllama.id].status).toBe("pending");
  });
});

describe("unified list i18n coverage", () => {
  it("has en and zh copy for every unified-list string", () => {
    const keys = [
      "agent.skills.source.builtin",
      "agent.skills.source.installed",
      "agent.skills.source.installable",
      "agent.skills.install",
      "agent.skills.installPending",
      "agent.skills.installCommand",
      "agent.skills.copyCommand",
      "agent.skills.copied",
      "agent.skills.cancelInstall",
      "agent.skills.externalNoAuto",
      "agent.skills.external.appllama",
      "agent.skills.searchPlaceholder",
      "agent.skills.searchEmpty",
      "agent.skills.copying",
      "agent.skills.copyFailed",
      "agent.skills.clearSearch",
      "agent.skills.confirmRemove",
      "agent.skills.cancelRemove",
      "agent.skills.storageFailed",
      "agent.skills.updatedExisting",
      "agent.skills.details",
      "agent.skills.previewClose",
    ];
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
    }
  });
});

describe("filterSkillsList", () => {
  it("reports the empty state when no skill matches the query", () => {
    const result = filterSkillsList({ query: "zzz-no-such-skill" });
    expect(result.empty).toBe(true);
    expect(result.visiblePresets).toHaveLength(0);
    expect(result.visibleCustomSkills).toHaveLength(0);
    expect(result.visiblePacks).toHaveLength(0);
  });

  it("keeps the list visible for an empty or matching query", () => {
    expect(filterSkillsList({ query: "" }).empty).toBe(false);
    const matched = filterSkillsList({ query: "appllama" });
    expect(matched.empty).toBe(false);
    expect(matched.visiblePacks.map((pack) => pack.id)).toEqual([EXTERNAL_SKILL_PACKAGES[0].id]);
  });

  it("filters custom skills by name and description", () => {
    const customSkills = [{ id: "c1", name: "Mine", description: "hand drawn", enabled: true }];
    expect(filterSkillsList({ query: "hand", customSkills }).visibleCustomSkills).toHaveLength(1);
    expect(filterSkillsList({ query: "zzz", customSkills }).empty).toBe(true);
  });

  it("keeps the empty query on the fast path without folding any row", () => {
    // A field with a counting toString observes every fold: matching and
    // ranking stringify the fields they read. The empty query matches every
    // row and keeps the input order, so it must read none of them.
    let reads = 0;
    const field = (text) => ({ toString() { reads += 1; return text; } });
    const presets = [{ id: "p1", name: field("Preset"), descriptionKey: "preset" }];
    const customSkills = [{ id: "c1", name: field("Mine"), description: field("hand drawn") }];
    const packs = [{ id: "k1", name: field("Pack"), descriptionKey: "pack" }];
    const result = filterSkillsList({ query: "  ", presets, customSkills, packs, translate: (key) => field(key) });
    expect(reads).toBe(0);
    expect(result.visiblePresets).toEqual(presets);
    expect(result.visibleCustomSkills).toEqual(customSkills);
    expect(result.visiblePacks).toEqual(packs);
    expect(result.empty).toBe(false);
  });
});

describe("skill removal undo", () => {
  const skills = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];
  const pack = EXTERNAL_SKILL_PACKAGES[0];

  it("stashes only the pack entry the removal actually clears", () => {
    const packs = { [pack.id]: { status: "pending", requestedAt: 7, version: "1.0.0" } };
    const plain = beginSkillRemoval(skills, "b", packs);
    expect(plain.externalPacks).toBe(packs);
    expect(plain.undo).toMatchObject({ index: 1, skill: { id: "b" }, pack: null });

    const removal = beginSkillRemoval([{ id: pack.id, name: pack.name }], pack.id, packs);
    expect(removal.externalPacks[pack.id]).toMatchObject({ status: "installable", version: "1.0.0" });
    expect(removal.undo.pack).toEqual({ id: pack.id, before: packs[pack.id], after: removal.externalPacks[pack.id] });
  });

  it("restores the skill at its old position and the cleared pack entry", () => {
    const packs = { [pack.id]: { status: "pending", requestedAt: 7, version: "1.0.0" } };
    const removal = beginSkillRemoval([{ id: pack.id, name: pack.name }], pack.id, packs);
    const restored = undoSkillRemoval(removal.skills, removal.undo, removal.externalPacks);

    expect(restored.skills.map((skill) => skill.id)).toEqual([pack.id]);
    expect(restored.externalPacks[pack.id]).toMatchObject({ status: "pending", requestedAt: 7, version: "1.0.0" });
  });

  it("keeps a pack update made after the removal", () => {
    const packs = { [pack.id]: { status: "pending", requestedAt: 7, version: "1.0.0" } };
    const removal = beginSkillRemoval([{ id: pack.id, name: pack.name }], pack.id, packs);
    const updated = setExternalSkillPackVersion(removal.externalPacks, pack.id, "2.0.0");
    const restored = undoSkillRemoval(removal.skills, removal.undo, updated);

    expect(restored.externalPacks).toBeUndefined();
    expect(restored.skills.map((skill) => skill.id)).toEqual([pack.id]);
  });

  it("does not duplicate or overwrite a skill reinstalled under the same id", () => {
    const { skills: remaining, undo } = beginSkillRemoval(skills, "b", {});
    const reinstalled = [
      { id: "a", name: "A" },
      { id: "b", name: "B v2", content: "new" },
      { id: "c", name: "C" },
    ];
    const restored = undoSkillRemoval(reinstalled, undo, {});

    expect(restored.skills).toBe(reinstalled);
  });

  it("is a no-op for an unknown id or a spent undo", () => {
    expect(beginSkillRemoval(skills, "missing", {}).undo).toBeNull();
    expect(undoSkillRemoval(skills, null).skills).toBe(skills);
  });
});

describe("skill write queue", () => {
  const pack = EXTERNAL_SKILL_PACKAGES[0];

  it("keeps the newest write per key and lets keys settle independently", () => {
    const queue = createSkillWriteQueue();
    const firstSkills = queue.begin("agent.skills");
    const firstPacks = queue.begin("agent.externalSkillPacks");
    const secondSkills = queue.begin("agent.skills");

    expect(queue.isLatest("agent.skills", firstSkills)).toBe(false);
    expect(queue.isLatest("agent.skills", secondSkills)).toBe(true);
    expect(queue.isLatest("agent.externalSkillPacks", firstPacks)).toBe(true);
    expect(queue.isLatest("agent.externalSkillPacks", secondSkills)).toBe(false);
  });

  it("keeps one key's failure when another key succeeds", () => {
    let failed = recordFailedWrite({}, "agent.skills", [{ id: "a" }]);
    failed = recordFailedWrite(failed, "agent.externalSkillPacks", { [pack.id]: { status: "pending" } });
    expect(Object.keys(failed)).toEqual(["agent.skills", "agent.externalSkillPacks"]);

    failed = settleFailedWrite(failed, "agent.skills", true);
    expect(Object.keys(failed)).toEqual(["agent.externalSkillPacks"]);

    failed = settleFailedWrite(failed, "agent.externalSkillPacks", false);
    expect(Object.keys(failed)).toEqual(["agent.externalSkillPacks"]);
  });
});

describe("removeConfirmKeyAction", () => {
  it("cancels on Escape and leaves Enter/Space to the native button", () => {
    expect(removeConfirmKeyAction("Escape")).toBe("cancel");
    expect(removeConfirmKeyAction("Enter")).toBeNull();
    expect(removeConfirmKeyAction(" ")).toBeNull();
  });
});

describe("skills flow: search → select → preview → remove → cancel", () => {
  it("keeps one entry through the whole flow", () => {
    const filtered = filterSkillsList({ query: "appllama" });
    expect(filtered.empty).toBe(false);
    const pack = filtered.visiblePacks[0];
    expect(pack.id).toBe(EXTERNAL_SKILL_PACKAGES[0].id);

    const preview = prepareSkillPreview({
      title: pack.name,
      source: "installable",
      content: "# Appllama\n```sh\nnpx skills add appllama/appllama-skills\n```",
    });
    expect(preview.title).toBe(pack.name);
    expect(preview.blocks.map((block) => block.type)).toEqual(["text", "code"]);
    expect(preview.truncated).toBe(false);

    expect(removeConfirmKeyAction("Escape")).toBe("cancel");
  });

  it("caps very long preview content", () => {
    const preview = prepareSkillPreview({ title: "Big", content: "x".repeat(500) }, { maxChars: 100 });
    expect(preview.truncated).toBe(true);
    expect(preview.blocks.reduce((sum, block) => sum + block.text.length, 0)).toBe(100);
  });

  it("does not split a surrogate pair when the cap falls inside one", () => {
    // 99 units then an emoji (two units): the cap at 100 lands between them.
    const preview = prepareSkillPreview({ title: "Emoji", content: `${"a".repeat(99)}\u{1F600} tail` }, { maxChars: 100 });
    expect(preview.truncated).toBe(true);
    const text = preview.blocks.map((block) => block.text).join("");
    expect(text).toBe("a".repeat(99));
    expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|[^\uD800-\uDBFF][\uDC00-\uDFFF]/);
  });
});

describe("persistSkillSetting", () => {
  it("reports a failed write and succeeds when retried after storage recovers", async () => {
    let attempts = 0;
    const flaky = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("QuotaExceededError");
    };
    await expect(persistSkillSetting(flaky, "agent.skills", [])).resolves.toBe(false);
    await expect(persistSkillSetting(flaky, "agent.skills", [])).resolves.toBe(true);
    expect(attempts).toBe(2);
  });
});

describe("skillErrorMessage", () => {
  it("keeps translated skill keys and falls back otherwise", () => {
    expect(skillErrorMessage(new Error("agent.skills.duplicateId"))).toBe("agent.skills.duplicateId");
    expect(skillErrorMessage(new Error("agent.skills.storageFailed"))).toBe("agent.skills.storageFailed");
    expect(skillErrorMessage(new Error("boom"))).toBe("agent.skills.invalid");
    expect(skillErrorMessage(undefined)).toBe("agent.skills.invalid");
  });
});

describe("skills i18n", () => {
  it("has every agent.skills key in en and zh", () => {
    const keys = (dict) => Object.keys(dict).filter((key) => key.startsWith("agent.skills."));
    const enKeys = keys(en);
    const zhKeys = keys(zh);
    expect(enKeys.filter((key) => !zhKeys.includes(key))).toEqual([]);
    expect(zhKeys.filter((key) => !enKeys.includes(key))).toEqual([]);
    expect(enKeys.every((key) => String(en[key] ?? "").trim() && String(zh[key] ?? "").trim())).toBe(true);
    expect(en["agent.skills.duplicateId"]).toBeTruthy();
    expect(zh["agent.skills.duplicateId"]).toBeTruthy();
    for (const key of [
      "agent.skills.searchEmpty",
      "agent.skills.copying",
      "agent.skills.installPending",
      "agent.skills.retry",
      "agent.skills.storageFailed",
      "agent.skills.export",
      "agent.skills.exported",
      "agent.skills.importInvalid",
      "agent.skills.importDuplicate",
      "agent.skills.overwrite",
      "agent.skills.skip",
    ]) {
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
    }
  });
});

describe("external pack pending state machine", () => {
  const id = EXTERNAL_SKILL_PACKAGES[0].id;

  it("recovers to installable after cancel, install or removal", () => {
    let state = resolveExternalSkillPacks(undefined);
    expect(state[id]).toEqual({ status: "installable", requestedAt: null, version: null });

    state = setExternalSkillPackStatus(state, id, "pending");
    expect(state[id].status).toBe("pending");
    expect(state[id].requestedAt).toBeTypeOf("number");

    expect(setExternalSkillPackStatus(state, id, "installable")[id]).toEqual({ status: "installable", requestedAt: null, version: null });

    const installed = [{ id, name: EXTERNAL_SKILL_PACKAGES[0].name, content: "x", enabled: true }];
    expect(reconcileExternalSkillPacks(installed, state).packs[id].status).toBe("installable");

    const other = [{ id: "other", name: "Other", content: "x", enabled: true }];
    expect(reconcileExternalSkillPacks(other, state).packs[id].status).toBe("pending");

    expect(clearExternalPackForSkill(state, installed[0])[id].status).toBe("installable");
  });

  it("cancel leaves no half-finished state and a re-install starts fresh", () => {
    const pending = setExternalSkillPackStatus(undefined, id, "pending");
    const cancelled = setExternalSkillPackStatus(pending, id, "installable");
    expect(cancelled[id]).toEqual({ status: "installable", requestedAt: null, version: null });
    expect(cancelled).toEqual(resolveExternalSkillPacks(undefined));
    expect(Object.keys(cancelled)).toEqual(EXTERNAL_SKILL_PACKAGES.map((pack) => pack.id));
    expect(resolveExternalSkillPacks(cancelled)).toEqual(cancelled);

    const again = setExternalSkillPackStatus(cancelled, id, "pending");
    expect(again[id].status).toBe("pending");
    expect(again[id].requestedAt).toBeGreaterThanOrEqual(pending[id].requestedAt);
  });

  it("rejects unknown statuses and packs", () => {
    expect(() => setExternalSkillPackStatus(undefined, id, "installed")).toThrow("agent.skills.invalid");
    expect(() => setExternalSkillPackStatus(undefined, "no-such-pack", "pending")).toThrow("agent.skills.invalid");
  });

  it("normalises malformed stored state back to installable", () => {
    expect(resolveExternalSkillPacks({ [id]: { status: "weird" } })[id].status).toBe("installable");
    expect(resolveExternalSkillPacks({ [id]: { status: "pending", requestedAt: "nope" } })[id]).toEqual({
      status: "pending",
      requestedAt: null,
      version: null,
    });
  });
});

describe("external pack display and cleanup", () => {
  const pack = EXTERNAL_SKILL_PACKAGES[0];
  const installed = { id: pack.id, name: pack.name, content: "x", enabled: false };

  it("shows the pack once with its source and enabled state", () => {
    const entries = classifyAgentSkills([installed], setExternalSkillPackStatus(undefined, pack.id, "pending"));
    const packEntries = entries.filter((entry) => entry.id === pack.id);
    expect(packEntries).toHaveLength(1);
    expect(packEntries[0]).toMatchObject({ source: "installed", enabled: false });
  });

  it("clears the pack state when its skill is removed", () => {
    const pending = setExternalSkillPackStatus(undefined, pack.id, "pending");
    const cleared = clearExternalPackForSkill(pending, installed);
    expect(cleared[pack.id]).toEqual({ status: "installable", requestedAt: null, version: null });
    expect(classifyAgentSkills([], cleared).find((entry) => entry.id === pack.id)?.source).toBe("installable");
  });

  it("keeps a pending pack when a non-pack skill is removed", () => {
    const pending = setExternalSkillPackStatus(undefined, pack.id, "pending");
    const other = { id: "other", name: "Other", content: "x", enabled: true };
    expect(clearExternalPackForSkill(pending, other)[pack.id].status).toBe("pending");
  });

  it("ignores stored state for packs that no longer exist", () => {
    const state = {
      ...setExternalSkillPackStatus(undefined, pack.id, "pending"),
      "gone-pack": { status: "pending", requestedAt: 1 },
    };
    expect(Object.keys(resolveExternalSkillPacks(state))).toEqual(EXTERNAL_SKILL_PACKAGES.map((entry) => entry.id));
  });
});

describe("external pack update status", () => {
  // Gap: there is no remote version check, no "update available" state and no
  // manual update action yet. This test pins the current shape so adding one is
  // a deliberate change.
  it("compares the installed version with the catalog", () => {
    const pack = EXTERNAL_SKILL_PACKAGES[0];
    expect(pack.version).toBeTruthy();
    expect(packUpdateInfo(pack, undefined)).toEqual({ state: "unknown", installed: null, latest: pack.version });
    expect(packUpdateInfo(pack, setExternalSkillPackVersion(undefined, pack.id, "1.0.0"))).toEqual({
      state: "outdated",
      installed: "1.0.0",
      latest: pack.version,
    });
    expect(packUpdateInfo(pack, setExternalSkillPackVersion(undefined, pack.id, pack.version)).state).toBe("current");
    expect(resolveExternalSkillPacks({ [pack.id]: { status: "pending", requestedAt: 1, version: " 2.0.0 " } })[pack.id]).toEqual({
      status: "pending",
      requestedAt: 1,
      version: "2.0.0",
    });
  });
});

describe("search: case and Chinese matching", () => {
  const zhTranslate = (key) => zh[key];

  it("is case-insensitive for Latin queries", () => {
    const lower = filterSkillsList({ query: "frontend" }).visiblePresets.map((preset) => preset.id);
    const upper = filterSkillsList({ query: "FRONTEND" }).visiblePresets.map((preset) => preset.id);
    expect(lower.length).toBeGreaterThan(0);
    expect(upper).toEqual(lower);
  });

  it("finds presets by their Chinese description", () => {
    const result = filterSkillsList({ query: "海报", translate: zhTranslate });
    expect(result.empty).toBe(false);
    expect(result.visiblePresets.length).toBeGreaterThan(0);
    expect(result.visiblePresets.every((preset) => zh[preset.descriptionKey].includes("海报"))).toBe(true);
  });

  it("does not match pinyin (pinned gap)", () => {
    expect(filterSkillsList({ query: "haibao", translate: zhTranslate }).visiblePresets).toHaveLength(0);
  });
});

// Wall-clock budgets flake when the suite runs in parallel. Contention only
// ever adds time, so the fastest of several rounds is the closest estimate of
// the code's real cost while a genuine regression still slows every round.
function bestMs(run, rounds = 7) {
  let best = Infinity;
  for (let i = 0; i < rounds; i += 1) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

describe("skills list performance", () => {
  it("filters 300 custom skills within budget", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      id: `perf-${i}`,
      name: `Skill ${i} design`,
      description: `hand crafted layout ${i}`,
      content: "x",
      enabled: true,
    }));
    let result = null;
    const perOp = bestMs(() => {
      for (let i = 0; i < 100; i += 1) result = filterSkillsList({ query: "design", customSkills: many });
    }) / 100;
    console.log(`filterSkillsList: ${perOp.toFixed(3)} ms/op for 300 skills`);
    expect(result.visibleCustomSkills).toHaveLength(300);
    // The list maps every visible row on each keystroke; with 300 custom skills
    // and no query that is one row per preset/custom skill/external pack.
    const all = filterSkillsList({ query: "", customSkills: many });
    expect(all.visiblePresets.length + all.visibleCustomSkills.length + all.visiblePacks.length).toBe(
      DESIGN_SKILL_PRESETS.length + 300 + EXTERNAL_SKILL_PACKAGES.length,
    );
    expect(perOp).toBeLessThan(5);
  });

  it("filters 1000 skills within budget", () => {
    const huge = Array.from({ length: 1000 }, (_, i) => ({
      id: `huge-${i}`,
      name: `Skill ${i} design`,
      description: `hand crafted layout ${i}`,
      content: "x",
      enabled: true,
    }));
    let result = null;
    const perOp = bestMs(() => {
      for (let i = 0; i < 50; i += 1) result = filterSkillsList({ query: "hand layout", customSkills: huge });
    }) / 50;
    console.log(`filterSkillsList: ${perOp.toFixed(3)} ms/op for 1000 skills`);
    expect(result.visibleCustomSkills).toHaveLength(1000);
    expect(perOp).toBeLessThan(10);

    // Each row's fields are folded once per keystroke and the query's words
    // once per keystroke, so a keystroke reads a name once. Folding per
    // comparison in the sort (and the name again for the score) made this 2998
    // reads before the fix. This is checked before the wall-clock budget: it is
    // load-independent.
    let nameReads = 0;
    const counted = huge.map((skill) => ({
      ...skill,
      get name() {
        nameReads += 1;
        return skill.name;
      },
    }));
    filterSkillsList({ query: "hand layout", customSkills: counted });
    console.log(`name reads per keystroke: ${nameReads}`);
    expect(nameReads).toBeLessThanOrEqual(1500);

    // Rapid typing: a 10-keystroke burst is one filter per prefix, far below a
    // debounce threshold, so no debounce is warranted.
    const burstMs = bestMs(() => {
      for (let i = 1; i <= 10; i += 1) filterSkillsList({ query: "hand layout".slice(0, i), customSkills: huge });
    });
    console.log(`10-keystroke burst over 1000 skills: ${burstMs.toFixed(2)} ms`);
    expect(burstMs).toBeLessThan(50);

    // The repeated work per keystroke is the row mapping, not the filter.
    const all = filterSkillsList({ query: "", customSkills: huge });
    const rows = all.visiblePresets.length + all.visibleCustomSkills.length + all.visiblePacks.length;
    console.log(`rows mapped per keystroke: ${rows}`);
    expect(rows).toBe(DESIGN_SKILL_PRESETS.length + 1000 + EXTERNAL_SKILL_PACKAGES.length);
  });
});

describe("groupSkillsBySource", () => {
  it("groups by source and drops empty groups", () => {
    const entries = [
      { id: "p1", source: "builtin" },
      { id: "i1", source: "installed" },
      { id: "p2", source: "builtin" },
    ];
    expect(groupSkillsBySource(entries)).toEqual([
      { source: "builtin", entries: [entries[0], entries[2]] },
      { source: "installed", entries: [entries[1]] },
    ]);
    expect(groupSkillsBySource([])).toEqual([]);
    expect(groupSkillsBySource(undefined)).toEqual([]);
  });

  it("orders groups by source, not alphabetically", () => {
    const groups = groupSkillsBySource([
      { id: "e", source: "installable" },
      { id: "i", source: "installed" },
      { id: "b", source: "builtin" },
    ]);
    expect(groups.map((group) => group.source)).toEqual(["builtin", "installed", "installable"]);
    expect(groups.map((group) => group.source)).not.toEqual(["builtin", "installed", "installable"].sort());
  });
});

describe("group expansion state", () => {
  it("keeps known collapsed groups and ignores junk", () => {
    expect(resolveCollapsedGroups(["external", "nope", "builtin", "external"])).toEqual(["builtin", "external"]);
    expect(resolveCollapsedGroups("nope")).toEqual([]);
    expect(resolveCollapsedGroups(undefined)).toEqual([]);
  });

  it("auto-expands while searching", () => {
    expect(isSkillGroupExpanded(["builtin"], "builtin", "")).toBe(false);
    expect(isSkillGroupExpanded(["builtin"], "builtin", "   ")).toBe(false);
    expect(isSkillGroupExpanded(["builtin"], "builtin", "poster")).toBe(true);
    expect(isSkillGroupExpanded([], "builtin", "")).toBe(true);
  });
});

describe("skillGroupCounts", () => {
  it("reports match counts and zero for empty groups", () => {
    const filtered = filterSkillsList({ query: "frontend" });
    const counts = skillGroupCounts(filtered);
    expect(counts.builtin).toBe(filtered.visiblePresets.length);
    expect(counts.builtin).toBeGreaterThan(0);
    expect(counts.installed).toBe(0);
    expect(skillGroupCounts(filterSkillsList({ query: "zzz-no-such-skill" }))).toEqual({
      builtin: 0,
      installed: 0,
      external: 0,
    });
    expect(skillGroupCounts({})).toEqual({ builtin: 0, installed: 0, external: 0 });
  });
});

describe("groupHeaderEdgeKey", () => {
  it("maps Home/End and leaves other keys alone", () => {
    expect(groupHeaderEdgeKey("Home")).toBe("first");
    expect(groupHeaderEdgeKey("End")).toBe("last");
    expect(groupHeaderEdgeKey("Enter")).toBeNull();
    expect(groupHeaderEdgeKey(" ")).toBeNull();
    expect(groupHeaderEdgeKey("ArrowDown")).toBeNull();
  });
});

describe("skillPreviewMeta", () => {
  it("reports source, location and version", () => {
    const plain = skillPreviewMeta({ id: "c1", name: "Mine", description: " hand drawn ", content: "x" });
    expect(plain).toMatchObject({
      source: "installed",
      description: "hand drawn",
      version: null,
      location: "agent.skills",
      external: false,
    });
    const pack = EXTERNAL_SKILL_PACKAGES[0];
    const external = skillPreviewMeta({ id: pack.id, name: pack.name, content: "x", version: "1.2" });
    expect(external).toMatchObject({
      location: pack.installCommand,
      external: true,
      version: "1.2",
      packName: pack.name,
    });
  });

  it("normalises long and empty fields without truncating", () => {
    const longDescription = "很长的描述 ".repeat(60);
    const meta = skillPreviewMeta({ id: "c2", name: "  Named  ", description: `  ${longDescription}  `, content: "x" });
    expect(meta.title).toBe("Named");
    expect(meta.description).toBe(longDescription.trim());
    expect(meta.description.length).toBeGreaterThan(200);
    const empty = skillPreviewMeta({ id: "c3", content: "x" });
    expect(empty).toMatchObject({ title: "", description: "", version: null, location: "agent.skills", packName: null });
  });

  it("lists every applicable source once", () => {
    const pack = EXTERNAL_SKILL_PACKAGES[0];
    expect(skillPreviewMeta({ id: "c1", name: "Mine" }).sources).toEqual(["installed"]);
    expect(skillPreviewMeta({ id: "c1", name: "Mine", source: "builtin" }).sources).toEqual(["builtin"]);
    expect(skillPreviewMeta({ id: pack.id, name: pack.name, source: "installed" }).sources).toEqual([
      "installed",
      "external",
    ]);
    expect(skillPreviewMeta({ id: pack.id, name: pack.name, source: "installable" }).sources).toEqual([
      "installable",
      "external",
    ]);
  });
});

describe("skillWriteResult", () => {
  it("keeps the new value on success and rolls back on failure", () => {
    expect(skillWriteResult(true, { previous: ["old"], next: ["new"] })).toEqual({ value: ["new"], errorKey: null });
    expect(skillWriteResult(false, { previous: ["old"], next: ["new"] })).toEqual({
      value: ["old"],
      errorKey: "agent.skills.storageFailed",
    });
  });
});

describe("settings restoration after restart", () => {
  it("restores the skill switches and the collapsed groups", async () => {
    const store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    });
    try {
      vi.resetModules();
      const settings = await import("../../src/shared/settings.js");
      await settings.setSetting("agent.skills", [{ id: "kept", name: "Kept", content: "x", enabled: false }]);
      await settings.setSetting("agent.skillGroupCollapsed", ["builtin", "external"]);
      await settings.setSetting("agent.skillGroupOrder", ["external", "builtin"]);

      // Restart: a fresh settings module seeds its cache from the stored mirror.
      vi.resetModules();
      const restarted = await import("../../src/shared/settings.js");
      const { resolveAgentSkills, resolveCollapsedGroups } = await import("../../src/shared/agent_skills.js");
      const skills = resolveAgentSkills(restarted.getSetting("agent.skills"));
      expect(skills.find((skill) => skill.id === "kept")?.enabled).toBe(false);
      expect(resolveCollapsedGroups(restarted.getSetting("agent.skillGroupCollapsed"))).toEqual(["builtin", "external"]);
      expect(resolveGroupOrder(restarted.getSetting("agent.skillGroupOrder"))).toEqual(["external", "builtin", "installed"]);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe("installSkill / uninstallSkill", () => {
  const preset = { id: "p1", name: "Frontend Design", description: "d", content: "new", enabled: true };

  it("installs once and updates a same-name entry in place", () => {
    const once = installSkill([], preset);
    expect(once).toEqual([preset]);
    expect(installSkill(once, preset)).toBe(once);

    const custom = [{ id: "c1", name: "frontend design", description: "old", content: "old", enabled: false }];
    expect(installSkill(custom, preset)).toEqual([
      { id: "c1", name: "Frontend Design", description: "d", content: "new", enabled: false },
    ]);
  });

  it("updates a same-name entry written in another normalisation", () => {
    const stored = [{ id: "c1", name: "Cafe\u0301 Poster", description: "old", content: "old", enabled: false }];
    expect(installSkill(stored, { id: "c2", name: "Caf\u00e9 Poster", description: "d", content: "new" })).toEqual([
      { id: "c1", name: "Caf\u00e9 Poster", description: "d", content: "new", enabled: false },
    ]);
  });

  it("updates a same-name entry written with another whitespace run", () => {
    // A name pasted from a page can carry a no-break space; it reads as the
    // space it looks like, so it must not become a second skill.
    const stored = [{ id: "c1", name: "Poster\u00a0Dark", description: "old", content: "old", enabled: false }];
    expect(installSkill(stored, { id: "c2", name: "Poster Dark", description: "d", content: "new" })).toEqual([
      { id: "c1", name: "Poster Dark", description: "d", content: "new", enabled: false },
    ]);
  });

  it("uninstalls once and is idempotent", () => {
    const skills = [{ id: "a" }, { id: "b" }];
    expect(uninstallSkill(skills, "a")).toEqual([{ id: "b" }]);
    const remaining = [{ id: "b" }];
    expect(uninstallSkill(remaining, "a")).toBe(remaining);
  });

  it("round-trips an install and uninstall", () => {
    const installed = installSkill([], preset);
    expect(uninstallSkill(installed, preset.id)).toEqual([]);
  });
});

describe("fetchSkillPackJson", () => {
  const response = (body, type = "application/json", status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === "content-type" ? type : null) },
    json: async () => body,
  });

  it("rejects a bad url without calling fetch", async () => {
    let calls = 0;
    const result = await fetchSkillPackJson("javascript:alert(1)", {
      fetch: async () => {
        calls += 1;
      },
    });
    expect(result).toEqual({ ok: false, errorKey: "agent.skills.pack.invalidUrl" });
    expect(calls).toBe(0);
  });

  it("classifies a timeout", async () => {
    const hanging = (url, { signal }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    await expect(fetchSkillPackJson("https://example.com/pack.json", { fetch: hanging, timeoutMs: 5 })).resolves.toEqual({
      ok: false,
      errorKey: "agent.skills.pack.timeout",
    });
  });

  it("classifies 404, non-JSON and network failures", async () => {
    expect(await fetchSkillPackJson("https://example.com/x", { fetch: async () => response({}, "application/json", 404) })).toEqual({
      ok: false,
      errorKey: "agent.skills.pack.notFound",
    });
    expect(await fetchSkillPackJson("https://example.com/x", { fetch: async () => response({}, "text/html") })).toEqual({
      ok: false,
      errorKey: "agent.skills.pack.notJson",
    });
    expect(
      await fetchSkillPackJson("https://example.com/x", {
        fetch: async () => {
          throw new Error("offline");
        },
      }),
    ).toEqual({ ok: false, errorKey: "agent.skills.pack.requestFailed" });
  });

  it("returns the parsed manifest", async () => {
    const data = { id: "pack", skills: [] };
    await expect(fetchSkillPackJson("https://example.com/x", { fetch: async () => response(data) })).resolves.toEqual({
      ok: true,
      data,
    });
  });
});

describe("highlightMatches", () => {
  it("splits matched fragments case-insensitively", () => {
    expect(highlightMatches("Frontend Design", "front")).toEqual([
      { text: "Front", match: true },
      { text: "end Design", match: false },
    ]);
    expect(highlightMatches("海报构图", "海报")).toEqual([
      { text: "海报", match: true },
      { text: "构图", match: false },
    ]);
  });

  it("merges multiple tokens and overlapping ranges", () => {
    expect(highlightMatches("swiss grid poster", "grid swiss")).toEqual([
      { text: "swiss", match: true },
      { text: " ", match: false },
      { text: "grid", match: true },
      { text: " poster", match: false },
    ]);
    expect(highlightMatches("aaaa", "aa aaa").filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["aaaa"]);
  });

  it("keeps ranges aligned when lowercasing changes the text length", () => {
    // "İ".toLowerCase() is two code units ("i" + combining dot), so an index
    // taken from the lowercased copy no longer points into the original text.
    const segments = highlightMatches("İstanbul Design", "design");
    expect(segments.map((segment) => segment.text).join("")).toBe("İstanbul Design");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["Design"]);
  });

  it("never returns an empty match when the match ends inside an expanding character", () => {
    // "İ" folds to two code units, so a one-unit query ends inside it. The end
    // index must map past the source character, not back to its start.
    const segments = highlightMatches("İstanbul", "i");
    expect(segments.map((segment) => segment.text).join("")).toBe("İstanbul");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["İ"]);
    expect(segments.every((segment) => segment.text.length > 0)).toBe(true);
  });

  it("folds context-sensitive lowercase the same way as the list filter", () => {
    // "ΟΔΟΣ".toLowerCase() ends in a final sigma ("οδος"), while folding each
    // character gives "οδοσ". skillMatchesQuery matches the whole-string fold,
    // so a listed skill must not lose its highlight.
    expect(skillMatchesQuery("οδος", "ΟΔΟΣ")).toBe(true);
    const segments = highlightMatches("ΟΔΟΣ", "οδος");
    expect(segments.map((segment) => segment.text).join("")).toBe("ΟΔΟΣ");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["ΟΔΟΣ"]);
  });

  it("highlights a final sigma typed either way", () => {
    const segments = highlightMatches("ΟΔΟΣ", "οδοσ");
    expect(segments.map((segment) => segment.text).join("")).toBe("ΟΔΟΣ");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["ΟΔΟΣ"]);
  });

  it("highlights canonically equivalent text", () => {
    const segments = highlightMatches("Cafe\u0301 Poster", "Café");
    expect(segments.map((segment) => segment.text).join("")).toBe("Cafe\u0301 Poster");
    expect(segments.filter((segment) => segment.match).map((segment) => segment.text)).toEqual(["Cafe\u0301"]);
  });

  it("returns one plain segment without a query or match", () => {
    expect(highlightMatches("Anything", "")).toEqual([{ text: "Anything", match: false }]);
    expect(highlightMatches("Anything", "zzz")).toEqual([{ text: "Anything", match: false }]);
    expect(highlightMatches("", "x")).toEqual([{ text: "", match: false }]);
  });
});

describe("updateSkill", () => {
  it("updates only the target and keeps its id", () => {
    const list = [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ];
    const next = updateSkill(list, "b", { name: "B2", id: "hacked" });
    expect(next).toEqual([
      { id: "a", name: "A" },
      { id: "b", name: "B2" },
    ]);
    expect(updateSkill(list, "zzz", { name: "X" })).toBe(list);
    expect(list[1].name).toBe("B");
  });
});

describe("validateSkillFields", () => {
  const skills = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
  ];

  it("rejects empty fields", () => {
    expect(validateSkillFields({ name: "", content: "x" })).toBe("agent.skills.invalid");
    expect(validateSkillFields({ name: "A", content: "  " })).toBe("agent.skills.invalid");
  });

  it("rejects an over-long name or description", () => {
    expect(validateSkillFields({ name: "n".repeat(61), content: "x" })).toBe("agent.skills.nameTooLong");
    expect(validateSkillFields({ name: "ok", description: "d".repeat(161), content: "x" })).toBe(
      "agent.skills.descriptionTooLong",
    );
    expect(validateSkillFields({ name: "n".repeat(60), description: "d".repeat(160), content: "x" })).toBeNull();
  });

  it("rejects a duplicate name that differs only in normalisation", () => {
    const list = [{ id: "a", name: "Cafe\u0301" }];
    expect(validateSkillFields({ name: "Caf\u00e9", content: "x" }, { skills: list, editingId: "b" })).toBe(
      "agent.skills.duplicateName",
    );
  });

  it("rejects a duplicate name that differs only in its whitespace run", () => {
    const list = [{ id: "a", name: "Poster  Dark" }];
    expect(validateSkillFields({ name: "Poster Dark", content: "x" }, { skills: list, editingId: "b" })).toBe(
      "agent.skills.duplicateName",
    );
  });

  it("rejects a duplicate name only while editing another skill", () => {
    expect(validateSkillFields({ name: "Alpha", content: "x" }, { skills, editingId: "b" })).toBe(
      "agent.skills.duplicateName",
    );
    expect(validateSkillFields({ name: "alpha", content: "x" }, { skills, editingId: "b" })).toBe(
      "agent.skills.duplicateName",
    );
    expect(validateSkillFields({ name: "Alpha", content: "x" }, { skills, editingId: "a" })).toBeNull();
    expect(validateSkillFields({ name: "Alpha", content: "x" }, { skills })).toBeNull();
  });
});

describe("formatSkillMarkdown", () => {
  it("rejects a frontmatter-only file on import", () => {
    expect(() => parseSkillMarkdown("---\nname: Broken\n---")).toThrow("agent.skills.invalid");
  });

  it("round-trips through parseSkillMarkdown", () => {
    const skill = { name: "My Skill", description: "Short desc", content: "# Body\nline" };
    expect(parseSkillMarkdown(formatSkillMarkdown(skill))).toEqual({ ...skill, version: SKILL_FILE_VERSION });
  });

  it("omits an empty description and flattens newlines", () => {
    const markdown = formatSkillMarkdown({ name: "A\nB", description: "  ", content: "body" });
    expect(markdown).toContain("name: A B");
    expect(markdown).not.toContain("description:");
    expect(parseSkillMarkdown(markdown)).toMatchObject({ name: "A B", description: "", content: "body" });
  });
});

describe("planSkillImport", () => {
  it("detects duplicates by name, case-insensitively", () => {
    const skills = [{ id: "a", name: "Alpha" }];
    expect(planSkillImport(skills, { name: "alpha" })).toEqual({ action: "duplicate", existingId: "a", skill: skills[0] });
    expect(planSkillImport(skills, { name: "Beta" })).toEqual({ action: "add", existingId: null, skill: null });
    expect(planSkillImport([], { name: "Alpha" })).toMatchObject({ action: "add" });
  });

  it("detects a duplicate across normalisation and sigma forms", () => {
    expect(planSkillImport([{ id: "a", name: "Cafe\u0301" }], { name: "Caf\u00e9" })).toMatchObject({
      action: "duplicate",
      existingId: "a",
    });
    expect(planSkillImport([{ id: "g", name: "\u039f\u0394\u039f\u03a3" }], { name: "\u03bf\u03b4\u03bf\u03c3" })).toMatchObject({
      action: "duplicate",
      existingId: "g",
    });
  });

  it("never targets a built-in preset or external pack", () => {
    const preset = DESIGN_SKILL_PRESETS[0];
    const pack = EXTERNAL_SKILL_PACKAGES[0];
    const skills = [
      { id: preset.id, name: preset.name, content: "built in", enabled: true },
      { id: pack.id, name: pack.name, content: "pack", enabled: true },
      { id: "custom", name: "Custom", content: "mine", enabled: true },
    ];
    expect(planSkillImport(skills, { name: preset.name })).toMatchObject({ action: "add", existingId: null });
    expect(planSkillImport(skills, { name: pack.name })).toMatchObject({ action: "add", existingId: null });
    expect(planSkillImport(skills, { name: "custom" })).toMatchObject({ action: "duplicate", existingId: "custom" });
  });
});

describe("exportSkillFileName", () => {
  it("sanitises names and keeps unicode letters", () => {
    expect(exportSkillFileName({ name: "My Skill!" })).toBe("my-skill.md");
    expect(exportSkillFileName({ name: "海报 构图" })).toBe("海报-构图.md");
    expect(exportSkillFileName({ name: "   " })).toBe("skill.md");
  });

  it("avoids Windows device names", () => {
    expect(exportSkillFileName({ name: "CON" })).toBe("skill-con.md");
    expect(exportSkillFileName({ name: "com1" })).toBe("skill-com1.md");
    // Windows reserves the device name whatever extension follows it, so
    // "CON.txt" would still export to a file Windows refuses to create.
    expect(exportSkillFileName({ name: "CON.txt" })).toBe("skill-con.txt.md");
    expect(exportSkillFileName({ name: "nul.tar.gz" })).toBe("skill-nul.tar.gz.md");
  });

  it("disambiguates a name collision", () => {
    const skills = [
      { id: "a", name: "Same" },
      { id: "b", name: "Same" },
    ];
    expect(exportSkillFileName(skills[0], skills)).toBe("same-1.md");
    expect(exportSkillFileName(skills[1], skills)).toBe("same-2.md");
    expect(exportSkillFileName({ id: "c", name: "Solo" }, [{ id: "c", name: "Solo" }])).toBe("solo.md");
  });

  it("exports canonically equivalent names to the same file", () => {
    // The skill identity composes to NFC before comparing, so a name written
    // decomposed must export under the same correct file name — not with its
    // accent stripped into a dash by the sanitizer.
    expect(exportSkillFileName({ name: "Cafe\u0301 Poster" })).toBe("café-poster.md");
    expect(exportSkillFileName({ name: "Café Poster" })).toBe("café-poster.md");
  });

  it("groups canonically equivalent names in one collision set", () => {
    // Two names the app treats as one skill must still never overwrite each
    // other when both are present in the export list.
    const equivalent = [
      { id: "a", name: "Café Poster" },
      { id: "b", name: "Cafe\u0301 Poster" },
    ];
    expect(exportSkillFileName(equivalent[0], equivalent)).toBe("café-poster-1.md");
    expect(exportSkillFileName(equivalent[1], equivalent)).toBe("café-poster-2.md");
  });

  it("folds a final sigma like the skill identity", () => {
    // The identity collapses both sigmas, so a name ending in a final sigma
    // after lowercasing and one ending in a non-final sigma are one skill.
    expect(exportSkillFileName({ name: "ΟΔΟΣ" })).toBe(exportSkillFileName({ name: "οδοσ" }));
    const sigma = [
      { id: "a", name: "ΟΔΟΣ" },
      { id: "b", name: "οδοσ" },
    ];
    expect(exportSkillFileName(sigma[0], sigma)).toBe("οδοσ-1.md");
    expect(exportSkillFileName(sigma[1], sigma)).toBe("οδοσ-2.md");
  });

  it("disambiguates names that sanitise to the same file name", () => {
    // Distinct names can sanitise to one base, so an export would overwrite.
    const punctuation = [
      { id: "a", name: "Swiss Grid!" },
      { id: "b", name: "swiss-grid" },
    ];
    expect(exportSkillFileName(punctuation[0], punctuation)).toBe("swiss-grid-1.md");
    expect(exportSkillFileName(punctuation[1], punctuation)).toBe("swiss-grid-2.md");
    // Case-only differences collide on case-insensitive file systems.
    const cased = [
      { id: "p", name: "Poster" },
      { id: "q", name: "poster" },
    ];
    expect(exportSkillFileName(cased[0], cased)).toBe("poster-1.md");
    expect(exportSkillFileName(cased[1], cased)).toBe("poster-2.md");
    // The Windows device-name prefix is part of the final name.
    const devices = [
      { id: "c", name: "CON" },
      { id: "d", name: "skill con" },
    ];
    expect(exportSkillFileName(devices[0], devices)).toBe("skill-con-1.md");
    expect(exportSkillFileName(devices[1], devices)).toBe("skill-con-2.md");
    // A skill missing from the list takes the next free slot, never "-0".
    const list = [
      { id: "a", name: "Same" },
      { id: "b", name: "Same" },
    ];
    expect(exportSkillFileName({ id: "x", name: "Same" }, list)).toBe("same-3.md");
  });

  it("distinguishes skills without IDs by reference when their export names collide", () => {
    const list = [{ name: "Swiss Grid" }, { name: "swiss-grid!" }];
    expect(exportSkillFileName(list[0], list)).toBe("swiss-grid-1.md");
    expect(exportSkillFileName(list[1], list)).toBe("swiss-grid-2.md");
    expect(exportSkillFileName({ name: "Swiss Grid" }, list)).toBe("swiss-grid-3.md");
    expect(exportSkillFileName(list[1], [list[0]])).toBe("swiss-grid-2.md");
  });

  it("reserves the only matching row's file when exporting a skill outside the list", () => {
    const list = [{ id: "a", name: "Swiss Grid" }];
    expect(exportSkillFileName(list[0], list)).toBe("swiss-grid.md");
    expect(exportSkillFileName({ id: "b", name: "swiss-grid!" }, list)).toBe("swiss-grid-2.md");
  });

  it("keeps an unlisted skill from reusing a numbered export already assigned to the list", () => {
    const list = [
      { id: "a", name: "Same" },
      { id: "b", name: "Same" },
      { id: "c", name: "same-1" },
    ];
    expect(exportSkillFileName(list[1], list)).toBe("same-3.md");
    expect(exportSkillFileName({ id: "x", name: "Same 3" }, list)).toBe("same-3-1.md");
    expect(exportSkillFileName({ id: "y", name: "Same 4" }, list)).toBe("same-4.md");
  });

  it("never hands out a name another skill already exports to", () => {
    // "Same" twice disambiguates to same-1 / same-2, but a third skill whose
    // own name sanitises to "same-1" would overwrite the first export. The
    // synthetic numbered names yield to a real base name.
    const skills = [
      { id: "a", name: "Same" },
      { id: "b", name: "Same" },
      { id: "c", name: "same-1" },
    ];
    const files = skills.map((skill) => exportSkillFileName(skill, skills));
    expect(files).toEqual(["same-2.md", "same-3.md", "same-1.md"]);
    expect(new Set(files).size).toBe(files.length);
    // Two collision families still never cross: each numbers past the other.
    const mixed = [
      { id: "d", name: "Swiss Grid" },
      { id: "e", name: "swiss-grid" },
      { id: "f", name: "swiss grid 1" },
      { id: "g", name: "swiss grid 2" },
    ];
    const mixedFiles = mixed.map((skill) => exportSkillFileName(skill, mixed));
    expect(new Set(mixedFiles).size).toBe(mixedFiles.length);
  });
});

describe("normalizeStoredSkills", () => {
  it("repairs old entries instead of dropping the list", () => {
    const stored = [
      { content: "body" },
      { id: "dup", name: "A", content: "x" },
      { id: "dup", name: "B", content: "y" },
      { id: "noid", name: "No content" },
      "junk",
    ];
    const result = normalizeStoredSkills(stored);
    expect(result.upgraded).toBe(true);
    expect(result.dropped).toBe(3);
    expect(result.skills.map((skill) => skill.id)).toEqual(["legacy-0", "dup"]);
    expect(result.skills[0].name).toBe("Untitled Skill");
  });

  it("leaves a valid list unchanged", () => {
    const valid = [{ id: "a", name: "A", content: "x", description: "d", enabled: true }];
    expect(normalizeStoredSkills(valid)).toEqual({ skills: valid, upgraded: false, dropped: 0 });
    expect(normalizeStoredSkills(undefined)).toEqual({ skills: null, upgraded: false, dropped: 0 });
  });

  it("keeps repairable entries when loading", () => {
    const loaded = resolveAgentSkills([{ content: "legacy body" }]);
    const legacy = loaded.find((skill) => skill.content === "legacy body");
    expect(legacy?.name).toBe("Untitled Skill");
    expect(loaded.some((skill) => skill.id === "preset-voo-design")).toBe(true);
  });
});

describe("SKILL.md file version", () => {
  it("exports the current version", () => {
    expect(formatSkillMarkdown({ name: "A", content: "b" })).toContain(`version: ${SKILL_FILE_VERSION}`);
  });

  it("migrates a file written before versions existed", () => {
    const parsed = parseSkillMarkdown("---\nname: Old\ndescription: Legacy\n---\nBody");
    expect(parsed.version).toBe(1);
    expect(migrateSkillFile(parsed)).toEqual({
      name: "Old",
      description: "Legacy",
      content: "Body",
      version: SKILL_FILE_VERSION,
    });
  });

  it("round-trips a current file", () => {
    const migrated = migrateSkillFile(parseSkillMarkdown(formatSkillMarkdown({ name: "New", content: "Body" })));
    expect(migrated).toMatchObject({ name: "New", content: "Body", version: SKILL_FILE_VERSION });
  });
});

describe("SKILL.md version boundaries", () => {
  it("treats a missing version as v1 without a warning", () => {
    const parsed = parseSkillMarkdown("---\nname: Old\n---\nBody");
    expect(parsed.version).toBe(1);
    expect(skillFileVersionNotice(parsed.version)).toBeNull();
  });

  it("warns about unknown and future versions", () => {
    expect(skillFileVersionNotice(0)).toBe("agent.skills.versionUnknown");
    expect(skillFileVersionNotice("abc")).toBe("agent.skills.versionUnknown");
    expect(skillFileVersionNotice(SKILL_FILE_VERSION + 10)).toBe("agent.skills.versionFuture");
    expect(skillFileVersionNotice(SKILL_FILE_VERSION)).toBeNull();
  });

  it("keeps a future version instead of downgrading it", () => {
    const parsed = { name: "Future", description: "", content: "Body", version: 99 };
    expect(migrateSkillFile(parsed)).toEqual(parsed);
  });

  it("reports a migration failure", () => {
    expect(() => migrateSkillFile({ name: "Empty", content: "  ", version: 1 })).toThrow("agent.skills.migrateFailed");
  });
});

describe("planSkillFileImport", () => {
  const skills = [{ id: "a", name: "Alpha", content: "x", enabled: true }];
  const snapshot = () => JSON.parse(JSON.stringify(skills));

  it("plans a new import without touching the list", () => {
    const before = snapshot();
    const result = planSkillFileImport(skills, "---\nname: Beta\n---\nBody");
    expect(result).toMatchObject({ ok: true, versionNotice: null, plan: { action: "add" } });
    expect(skills).toEqual(before);
  });

  it("detects a duplicate", () => {
    expect(planSkillFileImport(skills, "---\nname: alpha\n---\nBody").plan).toMatchObject({
      action: "duplicate",
      existingId: "a",
    });
  });

  it("writes nothing when the file cannot be parsed", () => {
    const before = snapshot();
    expect(planSkillFileImport(skills, "---\nname: Broken\n---")).toEqual({
      ok: false,
      errorKey: "agent.skills.importInvalid",
    });
    expect(skills).toEqual(before);
  });

  it("rolls back when a migration step fails half-way", () => {
    const before = snapshot();
    const halfMigrated = (parsed) => {
      parsed.name = "Overwritten"; // partial write, then failure
      throw new Error("agent.skills.migrateFailed");
    };
    expect(planSkillFileImport(skills, "---\nname: Beta\n---\nBody", "beta.md", { migrate: halfMigrated })).toEqual({
      ok: false,
      errorKey: "agent.skills.migrateFailed",
    });
    expect(skills).toEqual(before);
  });
});

describe("list ordering stability", () => {
  it("keeps the input order for equal names and sources", () => {
    const same = [
      { id: "z-first", name: "Same", content: "1", enabled: true },
      { id: "a-second", name: "Same", content: "2", enabled: true },
    ];
    const run = () => filterSkillsList({ query: "same", customSkills: same }).visibleCustomSkills.map((skill) => skill.id);
    expect(run()).toEqual(["z-first", "a-second"]);
    expect(run()).toEqual(run());
    const classified = classifyAgentSkills(same, undefined)
      .filter((entry) => same.some((skill) => skill.id === entry.id))
      .map((entry) => entry.id);
    expect(classified).toEqual(["z-first", "a-second"]);
  });
});

describe("skills list state text", () => {
  it("has en/zh text for every empty, error and hint state", () => {
    const keys = [
      "agent.skills.searchEmpty",
      "agent.skills.clearFilters",
      "agent.skills.showAllSources",
      "agent.skills.storageFailed",
      "agent.skills.importInvalid",
      "agent.skills.migrateFailed",
      "agent.skills.versionUnknown",
      "agent.skills.versionFuture",
      "agent.skills.upgraded",
      "agent.skills.importDuplicate",
      "agent.skills.overwrite",
      "agent.skills.skip",
      "agent.skills.exported",
      "agent.skills.retry",
    ];
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
      expect(en[key], key).not.toBe(key);
      expect(zh[key], key).not.toBe(key);
    }
  });

  it("only surfaces translated error keys from the settings component", () => {
    const source = fs.readFileSync(new URL("../../src/canvas/components/agent_skills_settings.jsx", import.meta.url), "utf8");
    const literals = [...source.matchAll(/setError\("([^"]+)"\)/g)].map((match) => match[1]);
    for (const key of literals) {
      expect(key.startsWith("agent.skills."), key).toBe(true);
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
    }
    expect(source).toContain("{t(error)}");
  });
});

describe("sliceSkillsForRender", () => {
  const many = Array.from({ length: 150 }, (_, i) => ({ id: `c-${i}` }));

  it("renders a first page and reports what is hidden", () => {
    expect(sliceSkillsForRender(many)).toEqual({ rendered: many.slice(0, 100), hidden: 50 });
    expect(sliceSkillsForRender(many, { limit: 200 })).toEqual({ rendered: many, hidden: 0 });
    expect(sliceSkillsForRender(many, { limit: 150 })).toEqual({ rendered: many, hidden: 0 });
    expect(sliceSkillsForRender(many, { limit: Infinity })).toEqual({ rendered: many, hidden: 0 });
  });

  it("handles short and empty lists at the boundary", () => {
    expect(sliceSkillsForRender(many.slice(0, 100))).toEqual({ rendered: many.slice(0, 100), hidden: 0 });
    expect(sliceSkillsForRender(many.slice(0, 101)).hidden).toBe(1);
    expect(sliceSkillsForRender([])).toEqual({ rendered: [], hidden: 0 });
    expect(sliceSkillsForRender(undefined)).toEqual({ rendered: [], hidden: 0 });
    expect(sliceSkillsForRender(many, { limit: 0 })).toEqual({ rendered: [], hidden: 150 });
    expect(sliceSkillsForRender(many.slice(0, 3), { limit: 1000 })).toEqual({ rendered: many.slice(0, 3), hidden: 0 });
  });
});

describe("nextCustomLimit", () => {
  it("grows to include a new entry at the end", () => {
    expect(nextCustomLimit({ limit: 100, total: 150 })).toBe(150);
    expect(nextCustomLimit({ limit: 200, total: 150 })).toBe(200);
    expect(nextCustomLimit({ limit: 100, total: 50 })).toBe(100);
    expect(nextCustomLimit({})).toBe(0);
  });
});

describe("pagingKeyAction", () => {
  it("maps Home/End and PageUp/PageDown to list actions", () => {
    expect(pagingKeyAction("Home", { total: 150 })).toEqual({ type: "first", limit: 100 });
    expect(pagingKeyAction("End", { total: 150 })).toEqual({ type: "last", limit: 150 });
    expect(pagingKeyAction("End", { total: 40 })).toEqual({ type: "last", limit: 100 });
    expect(pagingKeyAction("PageDown", { limit: 100, total: 150 })).toEqual({ type: "more", limit: 150 });
    expect(pagingKeyAction("PageDown", { limit: 150, total: 150 })).toEqual({ type: "more", limit: 150 });
    expect(pagingKeyAction("PageUp", { limit: 200, total: 150 })).toEqual({ type: "less", limit: 100 });
    expect(pagingKeyAction("PageUp", { limit: 100, total: 150 })).toEqual({ type: "less", limit: 100 });
    expect(pagingKeyAction("ArrowDown")).toBeNull();
  });
});

describe("skillRowLabel", () => {
  const t = (key) => ({ "agent.skills.source.builtin": "Built-in", "agent.skills.source.installed": "Installed", "agent.skills.source.installable": "Installable", "agent.skills.enabled": "Enabled", "agent.skills.disabled": "Disabled" })[key] ?? key;

  it("reads the name, source and enabled state once", () => {
    expect(skillRowLabel({ name: "Poster", source: "builtin", enabled: true }, t)).toBe("Poster · Built-in · Enabled");
    expect(skillRowLabel({ name: "Mine", source: "installed", enabled: false }, t)).toBe("Mine · Installed · Disabled");
    expect(skillRowLabel({ name: "Pack", source: "installable", enabled: false }, t)).toBe("Pack · Installable · Disabled");
    expect(skillRowLabel({ name: "No source" }, t)).toBe("No source · Installed · Disabled");
  });

  it("is complete and non-repeating in every state", () => {
    const label = (source) => en[`agent.skills.source.${source}`];
    const states = [
      { name: "Poster", source: "builtin", enabled: true },
      { name: "Poster", source: "builtin", enabled: false },
      { name: "Mine", source: "installed", enabled: true },
      { name: "Mine", source: "installed", enabled: false },
      { name: "Pack", source: "installable", enabled: false },
      { name: "Pack", source: "external", enabled: true },
    ];
    for (const state of states) {
      const text = skillRowLabel(state, (key) => en[key]);
      expect(text, `${state.source}/${state.enabled}`).toBe(
        `${state.name} · ${label(state.source)} · ${state.enabled ? en["agent.skills.enabled"] : en["agent.skills.disabled"]}`,
      );
      expect(text.split(state.name)).toHaveLength(2);
      expect(text.match(/Enabled|Disabled/g)).toHaveLength(1);
    }
  });
});

describe("groupHeaderLabel / removeConfirmLabel", () => {
  it("reads the group title with its count", () => {
    expect(groupHeaderLabel("Built-in", 33)).toBe("Built-in (33)");
    expect(groupHeaderLabel(" 外部包 ", 1)).toBe("外部包 (1)");
    expect(groupHeaderLabel("Installed", 0)).toBe("Installed (0)");
    expect(groupHeaderLabel(undefined, undefined)).toBe(" (0)");
  });

  it("names the entry in the remove confirmation", () => {
    const t = (key) => ({ "agent.mcp.remove": "Remove" })[key] ?? key;
    expect(removeConfirmLabel("Poster", t)).toBe("Remove Poster");
    expect(removeConfirmLabel("  ", t)).toBe("Remove");
  });
});

describe("nextAnnouncement / announcementText", () => {
  it("bumps the revision only when the same message repeats", () => {
    const first = nextAnnouncement(undefined, "agent.skills.removed");
    expect(first).toEqual({ message: "agent.skills.removed", revision: 0 });
    expect(nextAnnouncement(first, "agent.skills.removed")).toEqual({ message: "agent.skills.removed", revision: 1 });
    expect(nextAnnouncement(first, "agent.skills.removeCancelled")).toEqual({
      message: "agent.skills.removeCancelled",
      revision: 0,
    });
    expect(nextAnnouncement(first, "")).toEqual({ message: "", revision: 0 });
  });

  it("renders translated text and forces an update on repeats", () => {
    const t = (key) => ({ "agent.skills.removed": "Skill removed" })[key] ?? key;
    expect(announcementText({ message: "", revision: 0 }, t)).toBe("");
    expect(announcementText({ message: "agent.skills.removed", revision: 0 }, t)).toBe("Skill removed");
    expect(announcementText({ message: "agent.skills.removed", revision: 1 }, t)).toBe("Skill removed\u200B");
  });
});

describe("skill error code documentation", () => {
  const errorKeys = [
    "agent.skills.storageFailed",
    "agent.skills.duplicateId",
    "agent.skills.duplicateName",
    "agent.skills.invalid",
    "agent.skills.importInvalid",
    "agent.skills.migrateFailed",
    "agent.skills.versionUnknown",
    "agent.skills.versionFuture",
    "agent.skills.nameTooLong",
    "agent.skills.descriptionTooLong",
    "agent.skills.pack.invalidUrl",
    "agent.skills.pack.unavailable",
    "agent.skills.pack.timeout",
    "agent.skills.pack.notFound",
    "agent.skills.pack.notJson",
    "agent.skills.pack.requestFailed",
  ];

  it("documents every error key and every documented key exists in en/zh", () => {
    const doc = fs.readFileSync(new URL("../../docs/voo-design-skill-reference.md", import.meta.url), "utf8");
    const documented = new Set([...doc.matchAll(/`(agent\.skills\.[A-Za-z.]+)`/g)].map((match) => match[1]));
    for (const key of errorKeys) {
      expect(documented.has(key), key).toBe(true);
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
    }
    for (const key of documented) {
      expect(en[key], `stale doc key ${key}`).toBeTruthy();
      expect(zh[key], `stale doc key ${key}`).toBeTruthy();
    }
  });
});

describe("saveExternalSkillPackVersion", () => {
  const pack = EXTERNAL_SKILL_PACKAGES[0];

  it("passes the next pack state to the writer and reports success", async () => {
    const writes = [];
    const result = await saveExternalSkillPackVersion(
      async (next) => {
        writes.push(next);
        return true;
      },
      undefined,
      pack.id,
      pack.version,
    );
    expect(result.ok).toBe(true);
    expect(result.state[pack.id].version).toBe(pack.version);
    expect(writes).toEqual([result.state]);
  });

  it("reports a rejected write without throwing", async () => {
    const stored = setExternalSkillPackVersion(undefined, pack.id, "1.0.0");
    const result = await saveExternalSkillPackVersion(async () => false, stored, pack.id, pack.version);
    expect(result.ok).toBe(false);
    expect(result.state[pack.id].version).toBe(pack.version);
  });

  it("keeps the stored state when the writer throws", async () => {
    const stored = setExternalSkillPackVersion(undefined, pack.id, "1.0.0");
    const result = await saveExternalSkillPackVersion(
      async () => {
        throw new Error("storage unavailable");
      },
      stored,
      pack.id,
      pack.version,
    );
    expect(result).toEqual({ ok: false, state: stored });
  });
});

describe("packRefreshNotice", () => {
  it("maps the refresh result to one message", () => {
    expect(packRefreshNotice({ state: "outdated" }, true)).toBe("agent.skills.packUpdated");
    expect(packRefreshNotice({ state: "outdated" }, false)).toBe("agent.skills.packUpdateFailed");
    expect(packRefreshNotice({ state: "current" }, true)).toBe("agent.skills.packCurrent");
    expect(packRefreshNotice({ state: "unknown" }, false)).toBe("agent.skills.packUpdateFailed");
  });
});

describe("skills documentation", () => {
  it("is indexed and only mentions real i18n keys", () => {
    const index = fs.readFileSync(new URL("../../docs/README.md", import.meta.url), "utf8");
    expect(index).toContain("skills-guide.md");
    expect(index).toContain("voo-design-skill-reference.md");

    const guide = fs.readFileSync(new URL("../../docs/skills-guide.md", import.meta.url), "utf8");
    const keys = [...new Set([...guide.matchAll(/`(agent\.skills\.[A-Za-z.]+)`/g)].map((match) => match[1]))];
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
    }
  });

  it("lists an open requirement as missing only when the module does not ship it", () => {
    const doc = fs.readFileSync(new URL("../../docs/voo-design-skill-reference.md", import.meta.url), "utf8");
    // Each open requirement pairs its title in the reference with the exports
    // that implement it. A "(not implemented)" claim must agree with the code,
    // so the doc cannot keep calling a shipped feature missing.
    const requirements = [
      ["Search history / recent searches", ["resolveSearchHistory", "pushSearchHistory", "MAX_SEARCH_HISTORY"]],
      ["External pack update", ["setExternalSkillPackVersion", "packUpdateInfo", "packRefreshNotice"]],
      ["Undo after removal", ["beginSkillRemoval", "undoSkillRemoval", "UNDO_REMOVE_MS"]],
    ];
    for (const [title, symbols] of requirements) {
      const line = doc.split("\n").find((entry) => entry.includes(`**${title}**`));
      expect(line, title).toBeTruthy();
      if (!line.includes("(not implemented)")) continue;
      expect(symbols.filter((symbol) => agentSkills[symbol] !== undefined), title).toEqual([]);
    }
  });

  it("marks the search shortcut missing only when the panel does not bind it", () => {
    const doc = fs.readFileSync(new URL("../../docs/voo-design-skill-reference.md", import.meta.url), "utf8");
    const panel = fs.readFileSync(new URL("../../src/canvas/components/agent_skills_settings.jsx", import.meta.url), "utf8");
    // The shortcut lives in the component, not in an exported helper, so the
    // export-based check above cannot see it. Look for the binding itself: a
    // Cmd/Ctrl+F keydown handler that focuses the search field.
    const bound = /event\.key\.toLowerCase\(\)\s*!==\s*"f"/.test(panel) &&
      /searchRef\.current/.test(panel) &&
      /input\.focus\(\)/.test(panel);
    const line = doc.split("\n").find((entry) => entry.includes("**Search shortcut**"));
    expect(line).toBeTruthy();
    // The claim and the code must agree in both directions.
    expect(line.includes("(not implemented)"), line).toBe(!bound);
    // The user guide documents the same shortcut the panel binds.
    const guide = fs.readFileSync(new URL("../../docs/skills-guide.md", import.meta.url), "utf8");
    expect(/Cmd\/Ctrl\+F/.test(guide), "guide").toBe(bound);
  });

  it("describes the recent-search list instead of listing it as missing", () => {
    const guide = fs.readFileSync(new URL("../../docs/skills-guide.md", import.meta.url), "utf8");
    // The panel remembers settled searches and offers Recent searches / Clear
    // history, so the guide must document it and must not call it a limit.
    expect(guide).toContain("agent.skills.recentSearches");
    expect(guide).toContain("agent.skills.clearHistory");
    expect(guide).not.toMatch(/no search history/i);
  });
});

describe("source badges", () => {
  it("has a translated, distinct text label for every source", () => {
    const sources = ["builtin", "installed", "installable", "external"];
    for (const source of sources) {
      const key = `agent.skills.source.${source}`;
      expect(en[key], key).toBeTruthy();
      expect(zh[key], key).toBeTruthy();
      expect(en[key], key).not.toBe(key);
      expect(zh[key], key).not.toBe(key);
    }
    // The text alone must distinguish the sources, not just the colour.
    expect(new Set(sources.map((source) => en[`agent.skills.source.${source}`])).size).toBe(sources.length);
    expect(new Set(sources.map((source) => zh[`agent.skills.source.${source}`])).size).toBe(sources.length);
  });
});

describe("source badge contrast", () => {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const blend = (fg, alpha, bg) => fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));
  const ratio = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it("keeps every source badge readable on every dark surface", () => {
    // Settings drawer panel and the preview modal.
    for (const surface of ["#161616", "#171717"]) {
      const panel = rgb(surface);
      for (const [source, hex] of Object.entries(SKILL_SOURCE_COLORS)) {
        const text = rgb(hex);
        const background = blend(text, 0.1, panel);
        const value = ratio(text, background);
        console.log(`${source} on ${surface}: ${value.toFixed(2)}:1`);
        expect(value, `${source} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("shouldAnnounceEmptySearch", () => {
  it("announces once per transition into an empty search", () => {
    expect(shouldAnnounceEmptySearch({ empty: true, query: "zzz", previouslyEmpty: false })).toBe(true);
    expect(shouldAnnounceEmptySearch({ empty: true, query: "zzzz", previouslyEmpty: true })).toBe(false);
    expect(shouldAnnounceEmptySearch({ empty: false, query: "zzz", previouslyEmpty: false })).toBe(false);
    expect(shouldAnnounceEmptySearch({ empty: true, query: "   ", previouslyEmpty: false })).toBe(false);
    expect(shouldAnnounceEmptySearch()).toBe(false);
  });
});

describe("shouldSubmitOnEnter", () => {
  it("does not submit while an IME composition is in progress", () => {
    expect(shouldSubmitOnEnter(true)).toBe(false);
    expect(shouldSubmitOnEnter(false)).toBe(true);
    expect(shouldSubmitOnEnter(undefined)).toBe(true);
  });
});

describe("shouldApplySearchChange", () => {
  it("ignores text while composing", () => {
    expect(shouldApplySearchChange(true)).toBe(false);
    expect(shouldApplySearchChange(false)).toBe(true);
  });
});

describe("shouldClearSearchOnEscape", () => {
  it("leaves the query alone while an IME composition is active", () => {
    // Escape first cancels the IME candidate window; wiping the search box at
    // the same time loses the text the user already committed.
    expect(shouldClearSearchOnEscape(true)).toBe(false);
    expect(shouldClearSearchOnEscape(false)).toBe(true);
    expect(shouldClearSearchOnEscape(undefined)).toBe(true);
  });
});

describe("search history", () => {
  it("prepends a query and de-duplicates case-insensitively", () => {
    expect(pushSearchHistory([], "poster")).toEqual(["poster"]);
    expect(pushSearchHistory(["Poster", "grid"], "poster")).toEqual(["poster", "grid"]);
    expect(pushSearchHistory(["a"], "  b  ")).toEqual(["b", "a"]);
  });

  it("ignores empty queries and caps the list", () => {
    expect(pushSearchHistory(["a"], "   ")).toEqual(["a"]);
    expect(pushSearchHistory(["a"], "")).toEqual(["a"]);
    expect(pushSearchHistory(["1", "2", "3", "4", "5"], "6")).toEqual(["6", "1", "2", "3", "4"]);
  });

  it("collapses whitespace so one search is not remembered twice", () => {
    // Matching treats runs of whitespace as one separator, so "swiss   grid"
    // and "swiss grid" are the same search and must not fill two chips.
    expect(pushSearchHistory(["swiss grid"], "swiss   grid")).toEqual(["swiss grid"]);
    expect(resolveSearchHistory([" swiss  grid ", "swiss grid"])).toEqual(["swiss grid"]);
  });

  it("treats canonically equivalent searches as one", () => {
    // The same search can arrive composed or decomposed; keep one chip.
    expect(pushSearchHistory(["Cafe\u0301"], "Café")).toEqual(["Café"]);
    expect(resolveSearchHistory(["Cafe\u0301", "Café"])).toEqual(["Café"]);
  });

  it("treats a final sigma as one search, like the filter", () => {
    // The filter, the highlight and ranking share one fold (one sigma), so a
    // search typed with a final sigma finds the same skills. History must not
    // remember that same search twice.
    expect(pushSearchHistory(["\u03bf\u03b4\u03bf\u03c2"], "\u03bf\u03b4\u03bf\u03c3")).toEqual(["\u03bf\u03b4\u03bf\u03c3"]);
    expect(resolveSearchHistory(["\u039f\u0394\u039f\u03a3", "\u03bf\u03b4\u03bf\u03c2"])).toEqual(["\u039f\u0394\u039f\u03a3"]);
  });

  it("treats a fullwidth search as the same search as its halfwidth form", () => {
    // A CJK IME types fullwidth Latin; the filter folds it to the same words,
    // so history must not remember the same search twice. Like a decomposed
    // accent, the chip keeps the canonical (halfwidth) form it matches with.
    expect(pushSearchHistory(["swiss"], "ｓｗｉｓｓ")).toEqual(["swiss"]);
    expect(resolveSearchHistory(["swiss grid", "ｓｗｉｓｓ　ｇｒｉｄ"])).toEqual(["swiss grid"]);
  });

  it("treats one search with the same words in another order as one", () => {
    // Matching needs every word to appear somewhere, so word order and a
    // repeated word do not change the results: one chip, not two.
    expect(pushSearchHistory(["swiss grid"], "grid  Swiss")).toEqual(["grid Swiss"]);
    expect(pushSearchHistory(["a b"], "b a a")).toEqual(["b a a"]);
    expect(resolveSearchHistory(["Grid Swiss", "swiss grid"])).toEqual(["Grid Swiss"]);
  });

  it("sanitises stored history", () => {
    expect(resolveSearchHistory(undefined)).toEqual([]);
    expect(resolveSearchHistory("poster")).toEqual([]);
    expect(resolveSearchHistory([" Poster ", "poster", "", 42, "grid"])).toEqual(["Poster", "grid"]);
    expect(resolveSearchHistory(["1", "2", "3", "4", "5", "6"])).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("mentionsSkillName", () => {
  it("requires a word boundary around an ASCII name", () => {
    expect(mentionsSkillName("build a quick landing page", "UI")).toBe(false);
    expect(mentionsSkillName("a UI kit", "UI")).toBe(true);
    expect(mentionsSkillName("UI/UX review", "UI")).toBe(true);
    expect(mentionsSkillName("Poster grid", "Poster")).toBe(true);
    expect(mentionsSkillName("C++ notes", "C++")).toBe(true);
  });

  it("still matches CJK names as substrings", () => {
    expect(mentionsSkillName("设计一张海报价", "海报")).toBe(true);
    expect(mentionsSkillName("A海报", "海报")).toBe(true);
    expect(mentionsSkillName("设计一张封面", "海报")).toBe(false);
  });

  it("treats an empty name as no mention", () => {
    expect(mentionsSkillName("anything", "")).toBe(false);
    expect(mentionsSkillName("anything", "   ")).toBe(false);
  });

  it("matches canonically equivalent names and briefs", () => {
    // A name from disk can be decomposed while the typed brief is composed.
    expect(mentionsSkillName("make a Café poster", "Cafe\u0301 Poster")).toBe(true);
    expect(mentionsSkillName("make a Cafe\u0301 poster", "Café Poster")).toBe(true);
  });

  it("folds a final sigma like the search filter does", () => {
    expect(mentionsSkillName("use ΟΔΟΣ layout", "ΟΔΟΣ")).toBe(true);
    expect(mentionsSkillName("use οδοσ layout", "ΟΔΟΣ")).toBe(true);
    expect(mentionsSkillName("use οδος layout", "ΟΔΟΣ")).toBe(true);
  });

  it("needs a word boundary around a non-ASCII word too", () => {
    // A Latin or Cyrillic name is one word like an ASCII one: "Café" is not
    // mentioned by "Caféine" and "Дизайн" is not mentioned by "Дизайнер".
    expect(mentionsSkillName("order a Caféine latte", "Café")).toBe(false);
    expect(mentionsSkillName("make it Дизайнер style", "Дизайн")).toBe(false);
    expect(mentionsSkillName("make a Café poster", "Café")).toBe(true);
    expect(mentionsSkillName("сделай Дизайн постер", "Дизайн")).toBe(true);
    // CJK runs have no spaces between words, so they still match as substrings.
    expect(mentionsSkillName("设计一张海报价", "海报")).toBe(true);
    // A Latin name next to CJK is still a whole word.
    expect(mentionsSkillName("做一个Poster海报", "Poster")).toBe(true);
  });

  it("keeps a combining mark inside the word it belongs to", () => {
    // A vowel sign is part of the syllable, so "मा" does not end a word of
    // "माता" and "हिं" is not a word of "हिंदी". The mark also binds to the
    // word before it, so "लम" is not a word of "क़लम".
    expect(mentionsSkillName("माता पोस्टर बनाओ", "मा")).toBe(false);
    expect(mentionsSkillName("हिंदी पोस्टर", "हिं")).toBe(false);
    expect(mentionsSkillName("क़लम से डिज़ाइन", "लम")).toBe(false);
    // The whole word, or the syllable on its own, still counts.
    expect(mentionsSkillName("मा पोस्टर बनाओ", "मा")).toBe(true);
    expect(mentionsSkillName("हिंदी पोस्टर", "हिंदी")).toBe(true);
  });

  it("matches a name across a whitespace run, like the skill identity", () => {
    // The brief can be pasted with a no-break space or typed with a double
    // space; it names the same skill, so the explicit mention must count.
    expect(mentionsSkillName("use Poster  Dark layout", "Poster Dark")).toBe(true);
    expect(mentionsSkillName("use Poster\u00a0Dark layout", "Poster Dark")).toBe(true);
    expect(mentionsSkillName("use Poster Dark layout", "Poster  Dark")).toBe(true);
  });
});

describe("resultCountLabel", () => {
  it("reads the visible count with a translated unit", () => {
    const t = (key) => ({ "agent.skills.resultCountUnit": "Skills" })[key] ?? key;
    expect(resultCountLabel(3, t)).toBe("3 Skills");
    expect(resultCountLabel(0, t)).toBe("0 Skills");
    expect(resultCountLabel(undefined, t)).toBe("0 Skills");
  });
});

describe("namedAction", () => {
  it("puts the skill name in the accessible action name", () => {
    expect(namedAction("Edit", "Poster")).toBe("Edit Poster");
    expect(namedAction(" 移除 ", " 海报 ")).toBe("移除 海报");
    expect(namedAction("Edit", "")).toBe("Edit");
  });
});

describe("group order", () => {
  it("resolves a stored order", () => {
    expect(resolveGroupOrder(undefined)).toEqual(["builtin", "installed", "external"]);
    expect(resolveGroupOrder(["external", "builtin"])).toEqual(["external", "builtin", "installed"]);
    expect(resolveGroupOrder(["nope", "external"])).toEqual(["external", "builtin", "installed"]);
  });

  it("moves a group and stops at the edges", () => {
    const order = ["builtin", "installed", "external"];
    expect(moveGroup(order, "external", -1)).toEqual(["builtin", "external", "installed"]);
    expect(moveGroup(order, "builtin", -1)).toEqual(order);
    expect(moveGroup(order, "external", 1)).toEqual(order);
    expect(moveGroup(order, "nope", -1)).toEqual(order);
  });
});

describe("isDefaultGroupOrder", () => {
  it("is true only for the catalog order", () => {
    expect(isDefaultGroupOrder(undefined)).toBe(true);
    expect(isDefaultGroupOrder(["builtin", "installed", "external"])).toBe(true);
    expect(isDefaultGroupOrder(["external", "builtin", "installed"])).toBe(false);
    expect(isDefaultGroupOrder(["nope"])).toBe(true);
  });
});
