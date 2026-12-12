import { isSafePreviewUrl, parseSkillPreview } from "./skill_preview.js";
import { VOO_DESIGN_SKILL_CONTENT } from "./voo_design_skill.js";

export const AGENT_SKILLS_KEY = "agent.skills";
/** Current SKILL.md file format written by formatSkillMarkdown. */
export const SKILL_FILE_VERSION = 2;
export const EXTERNAL_SKILL_PACKS_KEY = "agent.externalSkillPacks";

/** External skill packs shown as "installable" in the unified Skills list. */
export const EXTERNAL_SKILL_PACKAGES = Object.freeze([
  Object.freeze({
    id: "external-appllama-skills",
    name: "Appllama Skills",
    author: "Appllama",
    sourceUrl: "https://appllama.io/r/x9k7vb",
    version: "2.0.0",
    installCommand: "npx skills add appllama/appllama-skills",
    descriptionKey: "agent.skills.external.appllama",
  }),
  Object.freeze({
    id: "external-lottiefiles-motion-design",
    name: "Motion Design Skill",
    author: "LottieFiles",
    icon: "lottiefiles",
    sourceUrl: "https://github.com/LottieFiles/motion-design-skill",
    version: "1.0.0",
    installCommand: "npx skills add LottieFiles/motion-design-skill",
    descriptionKey: "agent.skills.external.lottieMotion",
  }),
]);

const EXTERNAL_PACK_STATUSES = Object.freeze(["installable", "pending"]);

/** Normalises the persisted external-pack state ({ [id]: { status } }). */
export function resolveExternalSkillPacks(stored) {
  const out = {};
  for (const pack of EXTERNAL_SKILL_PACKAGES) out[pack.id] = { status: "installable", requestedAt: null, version: null };
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return out;
  for (const pack of EXTERNAL_SKILL_PACKAGES) {
    const entry = stored[pack.id];
    const status = entry && EXTERNAL_PACK_STATUSES.includes(entry.status) ? entry.status : "installable";
    out[pack.id] = {
      status,
      requestedAt: status === "pending" ? Number(entry.requestedAt) || null : null,
      version: entry && typeof entry.version === "string" && entry.version.trim() ? entry.version.trim() : null,
    };
  }
  return out;
}

/** Returns a new pack-state object with one pack's status changed. */
export function setExternalSkillPackStatus(stored, id, status) {
  if (!EXTERNAL_PACK_STATUSES.includes(status)) throw new Error("agent.skills.invalid");
  const next = resolveExternalSkillPacks(stored);
  if (!next[id]) throw new Error("agent.skills.invalid");
  next[id] = { ...next[id], status, requestedAt: status === "pending" ? Date.now() : null };
  return next;
}

/** Records the pack version the user last confirmed as installed. */
export function setExternalSkillPackVersion(stored, id, version) {
  const next = resolveExternalSkillPacks(stored);
  if (!next[id]) throw new Error("agent.skills.invalid");
  next[id] = { ...next[id], version: version ? String(version) : null };
  return next;
}

/** Persists a pack version through the supplied writer and reports the outcome. */
export async function saveExternalSkillPackVersion(persistFn, stored, id, version) {
  try {
    const next = setExternalSkillPackVersion(stored, id, version);
    const ok = await persistFn(next);
    return { ok: Boolean(ok), state: next };
  } catch {
    return { ok: false, state: stored };
  }
}

/** One message for the result of a manual pack refresh. */
export function packRefreshNotice(info, ok) {
  if (!ok) return "agent.skills.packUpdateFailed";
  return info?.state === "outdated" ? "agent.skills.packUpdated" : "agent.skills.packCurrent";
}

/** Compares the installed pack version with the catalog version. */
export function packUpdateInfo(pack, stored) {
  const entry = resolveExternalSkillPacks(stored)[pack?.id];
  const latest = String(pack?.version ?? "").trim() || null;
  const installed = entry?.version ?? null;
  if (!latest || !installed) return { state: "unknown", installed, latest };
  return { state: installed === latest ? "current" : "outdated", installed, latest };
}

/**
 * Clears a pending install request once the pack's skill is actually present
 * (for example after a manual install or an app restart).
 */
export function reconcileExternalSkillPacks(skills, storedPacks) {
  const packs = resolveExternalSkillPacks(storedPacks);
  const list = (Array.isArray(skills) ? skills : []).filter((skill) => skill && typeof skill === "object");
  let changed = false;
  for (const pack of EXTERNAL_SKILL_PACKAGES) {
    const installed = list.some((skill) => matchExternalSkillPack(skill)?.id === pack.id);
    if (installed && packs[pack.id].status === "pending") {
      packs[pack.id] = { ...packs[pack.id], status: "installable", requestedAt: null };
      changed = true;
    }
  }
  return { packs, changed };
}

/** Clears a pack's pending request when its skill is removed or uninstalled. */
export function clearExternalPackForSkill(storedPacks, skill) {
  const pack = matchExternalSkillPack(skill);
  if (!pack) return resolveExternalSkillPacks(storedPacks);
  return setExternalSkillPackStatus(storedPacks, pack.id, "installable");
}

/**
 * Live-region state. Repeating the same message bumps the revision so the
 * rendered text changes (a zero-width space) and polite readers say it again.
 */
export function nextAnnouncement(previous, message) {
  const prev = previous ?? { message: "", revision: 0 };
  if (!message) return { message: "", revision: 0 };
  return { message, revision: prev.message === message ? prev.revision + 1 : 0 };
}

/** Rendered live-region text; the alternating zero-width space forces updates. */
export function announcementText(announcement, translate = (key) => key) {
  const { message = "", revision = 0 } = announcement ?? {};
  if (!message) return "";
  return `${translate(message)}${revision % 2 ? "\u200B" : ""}`;
}

/** Accessible name for a row action: the action plus the skill it affects. */
export function namedAction(label, name) {
  return `${String(label ?? "").trim()} ${String(name ?? "").trim()}`.trim();
}

/** One spoken line for how many entries the current filter shows. */
export function resultCountLabel(count, translate = (key) => key) {
  return `${Number(count) || 0} ${translate("agent.skills.resultCountUnit")}`;
}

export const MAX_SEARCH_HISTORY = 5;

/** One search in one canonical form: composed, trimmed, whitespace collapsed. */
function normalizeSearchHistoryEntry(value) {
  // NFKC like the search fold, so a fullwidth query is stored as the text it
  // matches with; the chip still runs the same search either way.
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
}

/**
 * The words of a search: folded, composed, each one once, in a stable order.
 * Matching ignores order and repeats, so ranking and history must too.
 */
function searchTokens(value) {
  return [...new Set(foldSearchText(value).trim().split(/\s+/).filter(Boolean))].sort();
}

/** The identity matching gives a search: every word counts once, in any order. */
function searchHistoryKey(value) {
  return searchTokens(value).join(" ");
}

/** Cleans a stored search history: strings only, trimmed, unique, capped. */
export function resolveSearchHistory(stored) {
  const list = Array.isArray(stored) ? stored : [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    if (typeof entry !== "string") continue;
    const value = normalizeSearchHistoryEntry(entry);
    // Key on the same word identity the filter matches with: order and repeats
    // do not change the results, and lowercasing alone keeps a final sigma
    // distinct, so one search would otherwise fill several chips.
    const key = searchHistoryKey(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= MAX_SEARCH_HISTORY) break;
  }
  return out;
}

/** Puts a query first, dropping a case-insensitive duplicate. */
export function pushSearchHistory(stored, query) {
  const value = normalizeSearchHistoryEntry(query);
  if (!value) return resolveSearchHistory(stored);
  return resolveSearchHistory([value, ...resolveSearchHistory(stored)]);
}

/** IME composition text must not filter the list; the committed value does. */
export function shouldApplySearchChange(composing) {
  return !composing;
}

/** Escape cancels the IME candidate list; it must not also wipe the query. */
export function shouldClearSearchOnEscape(composing) {
  return !composing;
}

/** Enter confirms an IME candidate; it must not submit the form mid-composition. */
export function shouldSubmitOnEnter(composing) {
  return !composing;
}

/** Announce an empty search once per transition, not on every keystroke. */
export function shouldAnnounceEmptySearch({ empty, query, previouslyEmpty = false } = {}) {
  return Boolean(empty && String(query ?? "").trim() && !previouslyEmpty);
}

/** Spoken label for a group header: its title and how many entries it holds. */
export function groupHeaderLabel(title, count) {
  return `${String(title ?? "").trim()} (${Number(count) || 0})`;
}

/** Spoken label for the inline remove confirmation. */
export function removeConfirmLabel(name, translate = (key) => key) {
  return `${translate("agent.mcp.remove")} ${String(name ?? "").trim()}`.trim();
}

/** One spoken label for a row: name, source and enabled state. */
export function skillRowLabel(entry, translate = (key) => key) {
  const source = entry?.source ?? "installed";
  const state = entry?.enabled ? "agent.skills.enabled" : "agent.skills.disabled";
  return `${String(entry?.name ?? "").trim()} · ${translate(`agent.skills.source.${source}`)} · ${translate(state)}`;
}

/** Keyboard actions for the paged skill list: Home/End and PageUp/PageDown. */
export function pagingKeyAction(key, { limit = 100, total = 0, pageSize = 100 } = {}) {
  if (key === "Home") return { type: "first", limit: Math.min(total, pageSize) || pageSize };
  if (key === "End") return { type: "last", limit: Math.max(pageSize, total) };
  if (key === "PageDown") return { type: "more", limit: Math.min(total, limit + pageSize) };
  if (key === "PageUp") return { type: "less", limit: Math.max(pageSize, limit - pageSize) };
  return null;
}

/** Grows the page enough to include a just-added entry at the end of the list. */
export function nextCustomLimit({ limit = 0, total = 0 } = {}) {
  return Math.max(Number(limit) || 0, Number(total) || 0);
}

/** First page of a long list; `hidden` drives the "show more" affordance. */
export function sliceSkillsForRender(skills, { limit = 100 } = {}) {
  const list = Array.isArray(skills) ? skills : [];
  const size = Number.isFinite(limit) ? Math.max(0, limit) : list.length;
  const rendered = list.slice(0, size);
  return { rendered, hidden: list.length - rendered.length };
}

/** Badge counts for the three groups; they follow the filtered list while searching. */
export function skillGroupCounts({ visiblePresets = [], visibleCustomSkills = [], visiblePacks = [] } = {}) {
  return { builtin: visiblePresets.length, installed: visibleCustomSkills.length, external: visiblePacks.length };
}

/** Text colour per source badge; the badge background is the same colour at 10%. */
export const SKILL_SOURCE_COLORS = Object.freeze({
  builtin: "#a7ffd4",
  installed: "#6ee7b7",
  installable: "#fcd34d",
  external: "#7dd3fc",
});

/** Keeps a stored group order, dropping unknown ids and appending missing ones. */
export function resolveGroupOrder(stored) {
  const known = Array.isArray(stored) ? stored.filter((id) => SKILL_GROUP_IDS.includes(id)) : [];
  return [...new Set([...known, ...SKILL_GROUP_IDS])];
}

/** True when the stored order is the catalog order. */
export function isDefaultGroupOrder(order) {
  const list = resolveGroupOrder(order);
  return list.every((id, index) => id === SKILL_GROUP_IDS[index]);
}

/** Moves one group up (-1) or down (1); edges keep the order unchanged. */
export function moveGroup(order, id, direction) {
  const list = resolveGroupOrder(order);
  const index = list.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export const SKILL_GROUP_IDS = Object.freeze(["builtin", "installed", "external"]);

/** Keeps only known group ids from a stored value. */
export function resolveCollapsedGroups(stored) {
  const list = Array.isArray(stored) ? stored : [];
  return SKILL_GROUP_IDS.filter((id) => list.includes(id));
}

/** Home/End move between group headers; other keys stay with the button. */
export function groupHeaderEdgeKey(key) {
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}

/** A search always reveals matching groups; otherwise the stored state decides. */
export function isSkillGroupExpanded(collapsedGroups, id, query = "") {
  if (String(query ?? "").trim()) return true;
  return !(Array.isArray(collapsedGroups) ? collapsedGroups : []).includes(id);
}

const SKILL_SOURCE_ORDER = Object.freeze(["builtin", "installed", "installable"]);

/** Groups classified skills by source, dropping empty groups. */
export function groupSkillsBySource(entries) {
  const list = Array.isArray(entries) ? entries : [];
  return SKILL_SOURCE_ORDER.map((source) => ({
    source,
    entries: list.filter((entry) => entry?.source === source),
  })).filter((group) => group.entries.length > 0);
}

/**
 * One search fold: composed, lowercase, one sigma. Lowercasing is
 * context-sensitive ("ΟΔΟΣ" ends in a final sigma), so collapse both sigmas
 * to one form before comparing.
 *
 * NFKC, not NFC: a CJK IME types fullwidth Latin and digits ("ｓｗｉｓｓ"), and a
 * compatibility fold turns them into the halfwidth text a skill is named with,
 * the same way it composes an accent. It also folds ideographic and fullwidth
 * spaces to one separator, so the token split sees the words an IME typed.
 */
function foldSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u03c2/g, "\u03c3");
}

/** Case-insensitive match of a search query against any display field. */
export function skillMatchesQuery(query, ...fields) {
  return matchesFolded(searchTokens(query), fields.map((field) => foldSearchText(field)));
}

/** The match itself, on the query's words and the row's folded fields. */
function matchesFolded(tokens, haystack) {
  // Every token must appear somewhere: "swiss grid" matches "Swiss International Grid".
  return !tokens.length || tokens.every((token) => haystack.some((field) => field.includes(token)));
}

const COMBINING_MARK_RE = /\p{M}/u;

/** Splits text into matched/unmatched segments for the search highlight. */
export function highlightMatches(text, query) {
  const source = String(text ?? "");
  const tokens = searchTokens(query);
  if (!source || !tokens.length) return [{ text: source, match: false }];
  // Lowercasing can change the length ("İ" -> "i" + combining dot), and so can
  // composing a base with its combining marks, so keep a map from every folded
  // unit back to the source range it came from.
  const foldedUnits = [];
  let lower = "";
  for (let index = 0; index < source.length; ) {
    const char = String.fromCodePoint(source.codePointAt(index));
    let end = index + char.length;
    // Keep combining marks with their base so NFC can compose them as one.
    while (end < source.length) {
      const next = String.fromCodePoint(source.codePointAt(end));
      if (!COMBINING_MARK_RE.test(next)) break;
      end += next.length;
    }
    const folded = foldSearchText(source.slice(index, end));
    for (let i = 0; i < folded.length; i += 1) foldedUnits.push({ start: index, end });
    lower += folded;
    index = end;
  }
  // A start boundary maps to the start of its character; an end boundary maps
  // to the end, so a one-unit query on "İ" highlights "İ" instead of nothing.
  // Lowercasing is also context-sensitive ("ΟΔΟΣ" ends in a final sigma), so
  // prefer the whole-string fold skillMatchesQuery uses when the unit counts
  // still line up; otherwise keep the per-segment fold that the map describes.
  const wholeLower = foldSearchText(source);
  if (wholeLower.length === foldedUnits.length) lower = wholeLower;
  const sourceStart = (boundary) => foldedUnits[boundary]?.start ?? source.length;
  const sourceEnd = (boundary) => (boundary > 0 ? foldedUnits[Math.min(boundary, foldedUnits.length) - 1].end : 0);
  const ranges = [];
  for (const token of tokens) {
    let from = 0;
    for (;;) {
      const index = lower.indexOf(token, from);
      if (index === -1) break;
      ranges.push([sourceStart(index), sourceEnd(index + token.length)]);
      from = index + token.length;
    }
  }
  if (!ranges.length) return [{ text: source, match: false }];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  const segments = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) segments.push({ text: source.slice(cursor, start), match: false });
    segments.push({ text: source.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor), match: false });
  return segments;
}

/** 3 exact name, 2 prefix / all tokens in the name, 1 name hit, 0 description-only. */
export function skillRelevance(skill, query) {
  return relevanceOfFolded(foldSearchText(skill?.name), searchTokens(query));
}

/** The score of an already folded name with the query's words already split. */
function relevanceOfFolded(name, tokens) {
  if (!tokens.length) return 0;
  const joined = tokens.join(" ");
  // Compare word identity, not order: "grid swiss" is the same search as
  // "swiss grid", so an exact name must not rank lower for it.
  if (searchTokens(name).join(" ") === joined) return 3;
  if (name.startsWith(joined) || (tokens.length > 1 && tokens.every((token) => name.includes(token)))) return 2;
  if (tokens.some((token) => name.includes(token))) return 1;
  return 0;
}

/** Filters the unified skills list and reports whether the empty state should show. */
export function filterSkillsList({
  query = "",
  presets = DESIGN_SKILL_PRESETS,
  customSkills = [],
  packs = EXTERNAL_SKILL_PACKAGES,
  translate = (key) => key,
} = {}) {
  // The query's words are the same for every row, so fold and split them once
  // per keystroke instead of once per skill. Each row's fields are then folded
  // once too, because matching and ranking both read them: folding per call
  // (and twice per comparison in the sort) was the dominant cost of a keystroke.
  const tokens = searchTokens(query);
  // No query words: every row matches and nothing is ranked, so there is no
  // reason to fold each row's fields. This is the panel's first render and the
  // state after clearing the search.
  if (!tokens.length) {
    return {
      visiblePresets: [...presets],
      visibleCustomSkills: [...customSkills],
      visiblePacks: [...packs],
      empty: presets.length + customSkills.length + packs.length === 0,
    };
  }
  const rows = (list, fieldsOf) =>
    list
      .map((item) => ({ item, folded: fieldsOf(item).map((field) => foldSearchText(field)) }))
      .filter((row) => matchesFolded(tokens, row.folded));
  // Score once per skill, not once per comparison; Array#sort is stable, so
  // equal scores still keep the input order.
  const rank = (entries) =>
    entries
      .map((entry) => ({ entry, score: relevanceOfFolded(entry.folded[0], tokens) }))
      .sort((a, b) => b.score - a.score)
      .map(({ entry }) => entry.item);
  const visiblePresets = rank(rows(presets, (preset) => [preset.name, translate(preset.descriptionKey)]));
  const visibleCustomSkills = rank(rows(customSkills, (skill) => [skill.name, skill.description]));
  const visiblePacks = rank(rows(packs, (pack) => [pack.name, translate(pack.descriptionKey)]));
  return {
    visiblePresets,
    visibleCustomSkills,
    visiblePacks,
    empty: visiblePresets.length + visibleCustomSkills.length + visiblePacks.length === 0,
  };
}

/**
 * Keyboard action for the two-step remove control. The first step is the
 * trigger button's native Enter/Space activation; only cancelling needs code.
 */
export function removeConfirmKeyAction(key) {
  return key === "Escape" ? "cancel" : null;
}

/** Writes one skill setting and reports success, so a failed write can be retried. */
export async function persistSkillSetting(setSetting, key, value) {
  try {
    await setSetting(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-key write tracking for the skills panel. The newest write for a key owns
 * its UI state, so an older slow result cannot roll back a newer one, while a
 * write on another key settles independently.
 */
export function createSkillWriteQueue() {
  const sequences = new Map();
  return {
    begin(key) {
      const sequence = (sequences.get(key) ?? 0) + 1;
      sequences.set(key, sequence);
      return sequence;
    },
    isLatest(key, sequence) {
      return sequences.get(key) === sequence;
    },
  };
}

/** Adds one failed write while keeping the failures already pending for other keys. */
export function recordFailedWrite(failed, key, entry) {
  return { ...failed, [key]: entry };
}

/** Drops a settled write on success; a failure stays so it can be retried. */
export function settleFailedWrite(failed, key, ok) {
  if (!failed[key]) return failed;
  const next = { ...failed };
  if (ok) delete next[key];
  return next;
}

/** Keeps a translated skill error key, otherwise falls back to the generic message. */
export function skillErrorMessage(error) {
  const message = String(error?.message ?? "");
  return message.startsWith("agent.skills.") ? message : "agent.skills.invalid";
}

/**
 * One identity for a skill name: the same fold the search matches with, with
 * one space per whitespace run. The search tokenises on whitespace and the
 * history collapses it, so a name pasted with a no-break space or a double
 * space is the same skill, not a second one.
 */
function skillNameKey(name) {
  return foldSearchText(String(name ?? "").trim()).replace(/\s+/g, " ");
}

/** Adds a skill once: by id it is a no-op, a same-name entry is updated in place. */
export function installSkill(skills, entry) {
  const list = Array.isArray(skills) ? skills : [];
  if (!entry || list.some((skill) => skill?.id === entry.id)) return list;
  const sameName = list.find((skill) => skillNameKey(skill?.name) === skillNameKey(entry.name));
  if (!sameName) return [...list, entry];
  return list.map((skill) =>
    skill.id === sameName.id
      ? { ...skill, name: entry.name, description: entry.description ?? skill.description, content: entry.content }
      : skill,
  );
}

/** Final file-name base for a skill name: composed, sanitised, Windows-safe and lowercased. */
function exportSkillBase(name) {
  // Fold first, like the identity does: a decomposed name has a combining mark
  // that the sanitizer would treat as a separator, turning "Cafe\u0301" into
  // "cafe-", and lowercasing turns a trailing "Σ" into a final sigma that
  // would otherwise split one skill into two file names. The skill identity and
  // the search fold already compose and collapse both sigmas, so the export
  // must too.
  const base =
    foldSearchText(name)
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "skill";
  // Windows reserves the device name whatever extension follows it ("CON.txt"
  // is still the console), so test the stem before the first dot, not the base.
  const stem = base.split(".")[0];
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem) ? `skill-${base}` : base;
}

function needsExportNumber(base, count, bases) {
  return count > 1 || bases.some((other) => other.startsWith(`${base}-`));
}

// Assign consecutive slots in list order, skipping other skills' own bases.
function numberedExportBases(base, count, reserved) {
  const names = [];
  for (let next = 1; names.length < count; next += 1) {
    const candidate = `${base}-${next}`;
    if (!reserved.has(candidate)) names.push(candidate);
  }
  return names;
}

/** File name for an exported skill: sanitised, Windows-safe and collision-free. */
export function exportSkillFileName(skill, skills = []) {
  // Group by the final base, not the raw name: "Poster" and "poster", or
  // "Swiss Grid!" and "swiss-grid", share one file on most file systems.
  const safe = exportSkillBase(skill?.name);
  const list = Array.isArray(skills) ? skills : [];
  const bases = list.map((item) => exportSkillBase(item?.name));
  const sameName = list.filter((_, index) => bases[index] === safe);
  // Skills without an id are only themselves: matching on undefined === undefined
  // would hand two id-less skills the same slot and one export would overwrite
  // the other.
  const isSameSkill = (item) => item === skill || (skill?.id != null && item?.id === skill.id);
  // Another skill's own base is reserved: "Same" next to a skill called
  // "same-1" must not export to same-1.md, even when it is the only "Same".
  const reserved = new Set(bases.filter((base) => base !== safe));
  // A skill outside the list also collides with a single matching row.
  const needsNumber =
    needsExportNumber(safe, sameName.length, bases) ||
    (sameName.length === 1 && !isSameSkill(sameName[0]));
  if (!needsNumber) {
    // An unlisted base like "same-3" may already be a numbered export of "same".
    const parent = sameName.length === 0 && safe.match(/^(.+)-[1-9]\d*$/)?.[1];
    if (!parent || !reserved.has(parent)) return `${safe}.md`;
    const count = bases.filter((base) => base === parent).length;
    if (!needsExportNumber(parent, count, bases) || !numberedExportBases(parent, count, reserved).includes(safe)) {
      return `${safe}.md`;
    }
  }
  // A skill missing from the list takes the next free slot.
  const index = sameName.findIndex(isSameSkill);
  const slot = index < 0 ? sameName.length : index;
  return `${numberedExportBases(safe, slot + 1, reserved)[slot]}.md`;
}

/**
 * Migrates a parsed SKILL.md to the current file format. v1 had no version
 * field; its name/description/body already read the same, so v1 → v2 only
 * stamps the version. Unknown newer versions are left for a future reader.
 */
export function migrateSkillFile(parsed) {
  if (!String(parsed?.content ?? "").trim()) throw new Error("agent.skills.migrateFailed");
  const version = Number(parsed?.version) || 1;
  if (version >= SKILL_FILE_VERSION) return { ...parsed, version };
  return { ...parsed, version: SKILL_FILE_VERSION };
}

/** A readable key for a file version the importer cannot fully vouch for. */
export function skillFileVersionNotice(version) {
  const value = Number(version);
  if (!Number.isFinite(value) || value < 1) return "agent.skills.versionUnknown";
  if (value > SKILL_FILE_VERSION) return "agent.skills.versionFuture";
  return null;
}

/**
 * Parses, migrates and classifies a SKILL.md without writing anything, so a
 * failed migration can never leave a partially imported skill behind.
 */
export function planSkillFileImport(skills, raw, fallbackName = "Untitled Skill", { migrate = migrateSkillFile } = {}) {
  try {
    const rawParsed = parseSkillMarkdown(raw, fallbackName);
    const parsed = migrate(rawParsed);
    return {
      ok: true,
      parsed,
      versionNotice: skillFileVersionNotice(rawParsed.version),
      plan: planSkillImport(skills, parsed),
    };
  } catch (error) {
    return {
      ok: false,
      errorKey: error?.message === "agent.skills.migrateFailed" ? error.message : "agent.skills.importInvalid",
    };
  }
}

/** Decides whether an imported skill is new or duplicates an existing name. */
export function planSkillImport(skills, parsed) {
  const list = Array.isArray(skills) ? skills : [];
  const name = skillNameKey(parsed?.name);
  // Never treat a built-in preset or an external pack as the duplicate target:
  // importing a same-named file must not overwrite their content.
  const presetIds = new Set(DESIGN_SKILL_PRESETS.map((preset) => preset.id));
  const editable = list.filter((skill) => !presetIds.has(skill?.id) && !matchExternalSkillPack(skill));
  const existing = name ? editable.find((skill) => skillNameKey(skill?.name) === name) : null;
  return existing
    ? { action: "duplicate", existingId: existing.id, skill: existing }
    : { action: "add", existingId: null, skill: null };
}

/** Serialises a skill as a SKILL.md that parseSkillMarkdown reads back. */
export function formatSkillMarkdown(skill) {
  const oneLine = (value) => String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  const name = oneLine(skill?.name) || "Untitled Skill";
  const description = oneLine(skill?.description);
  const content = String(skill?.content ?? "").trim();
  return [
    "---",
    `name: ${name}`,
    ...(description ? [`description: ${description}`] : []),
    `version: ${SKILL_FILE_VERSION}`,
    "---",
    "",
    content,
    "",
  ].join("\n");
}

/** Field-level validation shared by the add and edit forms. Returns an i18n key or null. */
export function validateSkillFields({ name = "", description = "", content = "" } = {}, { skills = [], editingId = null } = {}) {
  const trimmedName = String(name).trim();
  if (!trimmedName || !String(content).trim()) return "agent.skills.invalid";
  if (trimmedName.length > MAX_SKILL_NAME) return "agent.skills.nameTooLong";
  if (String(description).trim().length > MAX_SKILL_DESC) return "agent.skills.descriptionTooLong";
  if (
    editingId &&
    (Array.isArray(skills) ? skills : []).some(
      (skill) => skill.id !== editingId && skillNameKey(skill.name) === skillNameKey(trimmedName),
    )
  ) {
    return "agent.skills.duplicateName";
  }
  return null;
}

/** Applies a patch to one skill; the id stays and an unknown id is a no-op. */
export function updateSkill(skills, id, patch) {
  const list = Array.isArray(skills) ? skills : [];
  if (!list.some((skill) => skill?.id === id)) return list;
  return list.map((skill) => (skill.id === id ? { ...skill, ...patch, id } : skill));
}

/** Removes a skill by id; removing an absent id keeps the list as it was. */
export function uninstallSkill(skills, id) {
  const list = Array.isArray(skills) ? skills : [];
  return list.some((skill) => skill?.id === id) ? list.filter((skill) => skill?.id !== id) : list;
}

/** How long the panel offers to undo a removal. */
export const UNDO_REMOVE_MS = 6000;

/**
 * Removes one skill and returns everything an undo needs: the entry, its
 * index and the one external pack entry the removal clears. The pack state is
 * returned unchanged when the skill does not modify it, so a plain skill never
 * writes the pack setting. An unknown id is a no-op.
 */
export function beginSkillRemoval(skills, id, externalPacks) {
  const list = Array.isArray(skills) ? skills : [];
  const index = list.findIndex((skill) => skill?.id === id);
  if (index === -1) return { skills: list, externalPacks, undo: null };
  const skill = list[index];
  const before = resolveExternalSkillPacks(externalPacks);
  const cleared = clearExternalPackForSkill(externalPacks, skill);
  const pack = matchExternalSkillPack(skill);
  const changed = Boolean(pack) && JSON.stringify(before[pack.id]) !== JSON.stringify(cleared[pack.id]);
  return {
    skills: list.filter((item) => item?.id !== id),
    externalPacks: changed ? cleared : externalPacks,
    undo: {
      skill,
      index,
      pack: changed ? { id: pack.id, before: before[pack.id], after: cleared[pack.id] } : null,
    },
  };
}

/**
 * Puts the stashed skill back at its old index and restores only the pack
 * entry the removal cleared, and only while it is still exactly what the
 * removal wrote. A reinstall under the same id or any later pack update wins
 * over the undo, so it never duplicates the skill or overwrites a newer state.
 */
export function undoSkillRemoval(skills, undo, externalPacks) {
  const list = Array.isArray(skills) ? skills : [];
  if (!undo?.skill) return { skills: list, externalPacks: undefined };
  let next = list;
  const reinstalled = list.some((skill) => skill?.id === undo.skill.id);
  if (!reinstalled) {
    next = list.slice();
    next.splice(Math.min(Math.max(undo.index ?? next.length, 0), next.length), 0, undo.skill);
  }
  if (!undo.pack || reinstalled) return { skills: next, externalPacks: undefined };
  const packs = resolveExternalSkillPacks(externalPacks);
  if (JSON.stringify(packs[undo.pack.id]) !== JSON.stringify(undo.pack.after)) {
    return { skills: next, externalPacks: undefined };
  }
  packs[undo.pack.id] = undo.pack.before;
  return { skills: next, externalPacks: packs };
}

/**
 * Fetches an external pack manifest and classifies the failure, so a caller can
 * show a readable message for a bad URL, a timeout, a 404 or non-JSON content.
 */
export async function fetchSkillPackJson(url, { fetch: fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!isSafePreviewUrl(url)) return { ok: false, errorKey: "agent.skills.pack.invalidUrl" };
  if (typeof fetchImpl !== "function") return { ok: false, errorKey: "agent.skills.pack.unavailable" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (response.status === 404) return { ok: false, errorKey: "agent.skills.pack.notFound" };
    if (!response.ok) return { ok: false, errorKey: "agent.skills.pack.requestFailed" };
    const contentType = String(response.headers?.get?.("content-type") ?? "");
    if (!contentType.includes("json")) return { ok: false, errorKey: "agent.skills.pack.notJson" };
    try {
      return { ok: true, data: await response.json() };
    } catch {
      return { ok: false, errorKey: "agent.skills.pack.notJson" };
    }
  } catch (error) {
    return { ok: false, errorKey: error?.name === "AbortError" ? "agent.skills.pack.timeout" : "agent.skills.pack.requestFailed" };
  } finally {
    clearTimeout(timer);
  }
}

/** Resolves one optimistic skill write: keep it on success, roll back on failure. */
export function skillWriteResult(ok, { previous, next } = {}) {
  return ok ? { value: next, errorKey: null } : { value: previous, errorKey: "agent.skills.storageFailed" };
}

/** Facts the preview panel can show about one entry. */
export function skillPreviewMeta(entry) {
  const pack = matchExternalSkillPack(entry);
  const source = entry?.source ?? "installed";
  return {
    title: String(entry?.title ?? entry?.name ?? "").trim(),
    source,
    sources: [...new Set([source, ...(pack ? ["external"] : [])])],
    description: String(entry?.description ?? "").trim(),
    version: String(entry?.version ?? "").trim() || null,
    location: pack ? pack.installCommand : AGENT_SKILLS_KEY,
    packName: pack?.name ?? null,
    external: Boolean(pack),
  };
}

/** Same cap as an imported SKILL.md, so a stored preview cannot grow unbounded. */
export const MAX_SKILL_PREVIEW_CHARS = 12000;

/**
 * The first `maxChars` units of `content`, never splitting a surrogate pair.
 * A cut between an emoji's two units would leave a lone surrogate, which the
 * renderer shows as a replacement glyph, so the pair is dropped whole.
 */
function capPreviewContent(content, maxChars) {
  if (content.length <= maxChars) return content;
  const head = content.charCodeAt(maxChars - 1);
  const tail = content.charCodeAt(maxChars);
  const splitsPair = head >= 0xd800 && head <= 0xdbff && tail >= 0xdc00 && tail <= 0xdfff;
  return content.slice(0, splitsPair ? maxChars - 1 : maxChars);
}

/** Normalises a list entry into what the preview modal renders. */
export function prepareSkillPreview(entry, { maxChars = MAX_SKILL_PREVIEW_CHARS } = {}) {
  const content = String(entry?.content ?? "");
  const truncated = content.length > maxChars;
  return {
    title: entry?.title ?? entry?.name ?? "",
    source: entry?.source ?? null,
    description: entry?.description ?? "",
    blocks: parseSkillPreview(capPreviewContent(content, maxChars)),
    truncated,
  };
}

/** The external pack a stored skill belongs to, matched by id or name. */
export function matchExternalSkillPack(skill) {
  if (!skill || typeof skill !== "object") return null;
  return (
    EXTERNAL_SKILL_PACKAGES.find(
      (pack) => pack.id === skill.id || skillNameKey(pack.name) === skillNameKey(skill.name),
    ) || null
  );
}

/**
 * Unified Skills list model: built-in presets, installed skills and
 * installable external packs, each with a source label and enabled state.
 * External-pack skills are deduplicated into their pack entry.
 */
export function classifyAgentSkills(skills, externalPacks) {
  const list = (Array.isArray(skills) ? skills : []).filter((skill) => skill && typeof skill === "object");
  const packs = resolveExternalSkillPacks(externalPacks);
  const presetIds = new Set(DESIGN_SKILL_PRESETS.map((preset) => preset.id));
  const entries = [];
  for (const preset of DESIGN_SKILL_PRESETS) {
    const installed = list.find((skill) => skill.id === preset.id);
    entries.push({ id: preset.id, name: preset.name, source: "builtin", enabled: Boolean(installed && installed.enabled !== false) });
  }
  for (const skill of list) {
    if (presetIds.has(skill.id) || matchExternalSkillPack(skill)) continue;
    entries.push({ id: skill.id, name: skill.name, source: "installed", enabled: skill.enabled !== false });
  }
  for (const pack of EXTERNAL_SKILL_PACKAGES) {
    const installed = list.find((skill) => matchExternalSkillPack(skill)?.id === pack.id);
    entries.push({
      id: pack.id,
      name: pack.name,
      source: installed ? "installed" : "installable",
      enabled: installed ? installed.enabled !== false : false,
      status: packs[pack.id]?.status || "installable",
    });
  }
  return entries;
}

export const DESIGN_SKILL_PRESETS = Object.freeze([
  Object.freeze({
    id: "preset-frontend-design",
    icon: "anthropic",
    iconUrl: "https://github.com/anthropics.png?size=160",
    accent: "coral",
    name: "Frontend Design",
    author: "Anthropic",
    sourceUrl: "https://ui-skills.com/skills/anthropics/frontend-design",
    descriptionKey: "agent.skills.preset.frontendDesign",
    description: "Distinctive editorial UI direction, expressive typography, and cohesive craft.",
    content: [
      "- Commit to ONE radically distinct architectural archetype suited to the subject (50/50 split-screen atelier, type-first Swiss broadsheet, airy centered museum lookbook, modular studio bento stage, contact-sheet specimen grid, neo-brutalist poster web, or widescreen cinema chapters) — NEVER recycle the same dark-photo-hero -> numbered-list -> 2-col-split -> dark-footer skeleton.",
      "- Push display-to-body scale contrast hard (5:1 to 8:1 on heroes/posters, tight -0.035em tracking, 0.95-1.05 leading) paired with calm, concise body copy and crisp optical hierarchy.",
      "- Vary hero alignment, navigation form (centered masthead, corner minimal, split index, utility bar), polarity (light/warm/stone/bold/dark), and section cadence with generous 35-60% negative space.",
      "- Use a cohesive 2-3 token palette (dominant surface, secondary ink, one sharp signal accent <=10% area); zero middle-dot chains, short kicker dashes, or decorative eyebrow pills.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-emil-design-eng",
    icon: "emil",
    iconUrl: "https://github.com/emilkowalski.png?size=160",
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
    iconUrl: "https://github.com/vercel-labs.png?size=160",
    accent: "zinc",
    name: "Vercel Web Design Guidelines",
    author: "vercel-labs",
    sourceUrl: "https://ui-skills.com/skills/vercel-labs/web-design-guidelines",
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
    iconUrl: "https://github.com/shadcn-ui.png?size=160",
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
    iconUrl: "https://github.com/emilkowalski.png?size=160",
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
    iconUrl: "https://github.com/emilkowalski.png?size=160",
    accent: "amber",
    name: "Improve Animations",
    author: "emilkowalski",
    sourceUrl: "https://ui-skills.com/skills/emilkowalski/improve-animations",
    descriptionKey: "agent.skills.preset.improveAnimations",
    description: "Purposeful spring physics, fast easing curves, and zero-jank UI transitions.",
    content: [
      "- Use one weighted easing family instead of flat linear or generic CSS ease: expo-out cubic-bezier(0.16, 1, 0.3, 1) for entrances, sharp-in cubic-bezier(0.7, 0, 0.84, 0) for exits, weighted cubic-bezier(0.65, 0, 0.35, 1) for on-screen camera/layout transitions, and tactile cubic-bezier(0.22, 1.15, 0.36, 1) for small emblem pops.",
      "- Match duration to scale: micro feedback 140-220ms, panels/cards 320-480ms, hero editorial reveals 650-900ms, final lockup hold >=1.4s.",
      "- Prefer masked line-by-line reveals (overflow:hidden + translateY), clip-path photo curtains, and inner media scale-settle (1.08 -> 1.0) over repetitive opacity+translateY fades on every card.",
      "- Animate only GPU-friendly properties (transform, opacity, clip-path), respect prefers-reduced-motion, and never put idle bouncing or pulsing on static utility controls.",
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
      "- Ban generic AI UI clichés: random purple-blue gradients, redundant sparkle icons, decorative short horizontal dashes before eyebrows, unrequested pill tags above titles, middle-dot separator chains (A · B · C), and empty placeholder gray boxes.",
      "- Ban cliché placeholder names (Elara Voss, Alex Mercer, Elena Vance/Vasquez, Julian Sterling) and formulaic hype ('We did not just X, we Y', 'Next-Gen', 'Defy gravity', 'Everything you need'). Write grounded, specific, human copy.",
      "- Strip decorative borders, redundant wrappers, footnote disclaimers, and unnecessary shadows until only essential structure (1 title + 1 subtitle + real content) remains.",
      "- Check every section: if removing a box, line, pill, or dot makes the layout cleaner and more human, remove it.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-taste-skill",
    icon: "taste",
    iconUrl: "https://github.com/leonxlnx.png?size=160",
    accent: "emerald",
    name: "Taste Skill",
    author: "Leonxlnx",
    sourceUrl: "https://ui-skills.com/skills/leonxlnx/taste-skill",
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
    iconUrl: "https://github.com/benjitaylor.png?size=160",
    accent: "violet",
    name: "Stageshow",
    author: "benjitaylor",
    sourceUrl: "https://ui-skills.com/skills/benjitaylor/stageshow",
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
    iconUrl: "https://github.com/jakubkrehel.png?size=160",
    accent: "blue",
    name: "Better UI",
    author: "jakubkrehel",
    sourceUrl: "https://ui-skills.com/skills/jakubkrehel/better-ui",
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
    iconUrl: "https://github.com/superfuture.png?size=160",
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
    iconUrl: "https://github.com/pbakaus.png?size=160",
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
    iconUrl: "https://github.com/pbakaus.png?size=160",
    accent: "violet",
    name: "Impeccable",
    author: "pbakaus",
    sourceUrl: "https://ui-skills.com/skills/pbakaus/impeccable",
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
    iconUrl: "https://github.com/nextlevelbuilder.png?size=160",
    accent: "cyan",
    name: "UI/UX Pro Max",
    author: "nextlevelbuilder",
    sourceUrl: "https://ui-skills.com/skills/nextlevelbuilder/ui-ux-pro-max",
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
  Object.freeze({
    id: "preset-swiss-grid",
    icon: "grid",
    accent: "slate",
    name: "Swiss International Grid",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.swissGrid",
    description: "Strict mathematical grid, asymmetric tension, crisp grotesque type scale, and hairline rules.",
    content: [
      "- Anchor every element to an explicit 8px/12-column mathematical grid with decisive asymmetric balance.",
      "- Let dramatic typographic scale contrast (display vs micro metadata) carry hierarchy instead of decorative boxes.",
      "- Use crisp 1px hairlines and generous negative space; limit color to neutral monochrome plus at most one bold Swiss signal accent.",
      "- Eliminate shadows, gradients, and rounded-pill bloat; every pixel must justify its structural role.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-linear-dark",
    icon: "ui",
    accent: "indigo",
    name: "Linear Dark Precision",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.linearDark",
    description: "Monochrome obsidian dark surfaces, 1px hairline separation, tabular numbers, and calm focus.",
    content: [
      "- Layer dark UI strictly through luminance steps (#09090B canvas, #111114 surface, #18181C elevated) rather than heavy drop shadows.",
      "- Separate containers with ultra-subtle 1px translucent hairlines (rgba(255,255,255,0.08)) and crisp inner contrast.",
      "- Use tabular numerals for metrics/timecodes/counters and keep body/label copy restrained and scannable.",
      "- Restrict saturated accent color to the single primary action or active indicator so the interface feels calm and fast.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-editorial-type",
    icon: "type",
    accent: "amber",
    name: "Editorial Typography",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.editorialType",
    description: "Magazine-grade display/body scale contrast, optical leading, and balanced 45-65ch reading rhythm.",
    content: [
      "- Pair a monumental display headline (5:1+ ratio over body, tracking -0.035em to -0.05em, leading 0.94-1.08) with calm body copy (1.5-1.65 leading) and tightened monospace word-spacing when using mono display.",
      "- Keep paragraph measure within 42-64 characters; use deliberate line breaks so the headline reads as graphic form, never stretching body text across 1440px.",
      "- Separate content with quiet negative space, hairline index tables, or aligned columns—never middle-dot separator chains, short decorative dashes before kickers, or unrequested eyebrow pills.",
      "- Treat whitespace (35-55%) around headlines as active compositional tension rather than empty padding to fill.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-bento-layout",
    icon: "stage",
    accent: "cyan",
    name: "Bento Grid Composition",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.bentoLayout",
    description: "Modular multi-span Bento cards with one focal hero tile, unified radii, and tight visual rhythm.",
    content: [
      "- Organize feature showcases into an intentional Bento grid (e.g. 2x2 hero tile + 1x1 supporting tiles) instead of uniform 3-column lists.",
      "- Give every tile a single clear visual artifact (real metric, mini UI preview, or crisp diagram) and 1 short caption.",
      "- Maintain identical outer gap, unified corner radius, and consistent inner padding across all tiles.",
      "- Enable clipsContent on every tile so illustrations, charts, and media crop cleanly to the card radius.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-data-viz",
    icon: "review",
    accent: "emerald",
    name: "Data & Dashboard Clarity",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.dataViz",
    description: "High data-ink ratio, tabular KPI hierarchy, semantic status colors, and zero chart clutter.",
    content: [
      "- Maximize data-ink ratio: remove heavy chart borders, 3D effects, and redundant gridlines; let numbers and trend lines breathe.",
      "- Format every KPI with tabular numerals, explicit unit/delta badge, and a clear comparison timeframe.",
      "- Reserve green/amber/red strictly for semantic status (positive/warning/error) and keep neutral chrome quiet.",
      "- Group related metrics into scannable horizontal bands with consistent left alignment.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-brand-poster",
    icon: "palette",
    accent: "rose",
    name: "Key Visual & Poster Craft",
    author: "VOO Curated",
    sourceUrl: "https://voo.run/",
    descriptionKey: "agent.skills.preset.brandPoster",
    description: "3-second focal readability, bold figure-ground contrast, and decisive visual framing for posters & covers.",
    content: [
      "- Design for 3-second readability: establish one unmistakable hero subject, one bold headline, and minimal secondary metadata.",
      "- Separate foreground typography from artwork with clean negative space or intentional scrims so text contrast stays effortless.",
      "- Use clipsContent: true on cover and poster frames so cropped geometric or photographic artwork stays razor-clean at the edges.",
      "- Commit to a cohesive 2-3 color palette with intentional tension instead of scattering unrelated accent colors.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-canvas-design",
    icon: "palette",
    iconUrl: "https://github.com/anthropics.png?size=160",
    accent: "coral",
    name: "Canvas Design",
    author: "anthropics",
    sourceUrl: "https://ui-skills.com/skills/anthropics/canvas-design",
    descriptionKey: "agent.skills.preset.canvasDesign",
    description: "Original visual composition and art direction on digital canvases: form, space, and color balance.",
    content: [
      "- Treat the canvas as an intentional visual composition governed by form, negative space, figure-ground tension, and disciplined proportion.",
      "- Establish a clear visual philosophy before drawing: commit to geometric rhythm, material texture, and a restrained color palette.",
      "- Keep text minimal, razor-sharp, and integrated into the composition rather than pasted on top as generic UI boxes.",
      "- Balance focal weight and breathing room so every artboard reads like a gallery-grade visual piece.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-baseline-ui",
    icon: "wand",
    iconUrl: "https://github.com/ibelick.png?size=160",
    accent: "zinc",
    name: "Baseline UI",
    author: "ibelick",
    sourceUrl: "https://ui-skills.com/skills/ibelick/baseline-ui",
    descriptionKey: "agent.skills.preset.baselineUi",
    description: "Quickly deslop interfaces by fixing spacing, visual hierarchy, typography, and layout polish.",
    content: [
      "- Audit and normalize inconsistent spacing, padding, and border radii onto a disciplined 4px/8px baseline scale.",
      "- Sharpen visual hierarchy by reducing competing accents, clarifying primary vs secondary text opacity, and aligning baselines.",
      "- Strip redundant wrappers, double borders, and arbitrary shadows until the interface reads cleanly at a glance.",
      "- Verify crisp alignment across sibling cards, toolbars, and form controls with zero cramped or orphaned elements.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-extract-taste",
    icon: "taste",
    iconUrl: "https://github.com/ibelick.png?size=160",
    accent: "emerald",
    name: "Extract Taste",
    author: "ibelick",
    sourceUrl: "https://ui-skills.com/skills/ibelick/extract-taste",
    descriptionKey: "agent.skills.preset.extractTaste",
    description: "Distill a reference product or visual into palette, typography, scale, and signature craft details.",
    content: [
      "- Deconstruct reference visuals into concrete design decisions: surface hierarchy, ink contrast, accent restraint, type pairing, and corner geometry.",
      "- Capture the signature visual moment (hairline treatment, grid tension, density rhythm) instead of copying generic chrome.",
      "- Translate extracted taste into reusable tokens and consistent framing across every generated section.",
      "- Maintain cohesive tonal discipline so every new screen feels authored by the same design system.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-create-design-md",
    icon: "doc",
    iconUrl: "https://github.com/ibelick.png?size=160",
    accent: "slate",
    name: "Create DESIGN.md",
    author: "ibelick",
    sourceUrl: "https://ui-skills.com/skills/ibelick/create-design-md",
    descriptionKey: "agent.skills.preset.createDesignMd",
    description: "Evidence-based DESIGN.md token contracts covering surfaces, typography, spacing, and component rules.",
    content: [
      "- Define an explicit token contract upfront: background, elevated surface, hairline border, primary/secondary ink, and single accent.",
      "- Lock typographic roles (display, heading, body, caption, mono/tabular) with explicit sizes, weights, and line-heights.",
      "- Specify reusable layout primitives (spacing scale, corner radii, control heights) and enforce them uniformly across frames.",
      "- Eliminate ad-hoc one-off hex colors or arbitrary spacing values outside the documented system.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-fixing-accessibility",
    icon: "a11y",
    iconUrl: "https://github.com/ibelick.png?size=160",
    accent: "sky",
    name: "Fixing Accessibility",
    author: "ibelick",
    sourceUrl: "https://ui-skills.com/skills/ibelick/fixing-accessibility",
    descriptionKey: "agent.skills.preset.fixingAccessibility",
    description: "Audit and fix UI accessibility: WCAG contrast, focus rings, keyboard flow, and readable hit targets.",
    content: [
      "- Enforce WCAG AA contrast (4.5:1 for normal text, 3:1 for large text and UI controls) across dark and light surfaces.",
      "- Design visible, high-contrast focus states and logical keyboard tab order for every interactive control.",
      "- Keep touch and click targets comfortably sized (>= 36-44px) with clear labels rather than ambiguous icon-only actions.",
      "- Never rely on color alone to convey status; pair semantic hues with clear labels or iconography.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-choreograph",
    icon: "motion",
    iconUrl: "https://github.com/emilkowalski.png?size=160",
    accent: "amber",
    name: "Choreograph",
    author: "emilkowalski",
    sourceUrl: "https://ui-skills.com/skills/emilkowalski/choreograph",
    descriptionKey: "agent.skills.preset.choreograph",
    description: "Coordinate multi-element motion choreography: entrance order, stagger overlap, and spatial continuity.",
    content: [
      "- Establish ONE focal hero motion mechanic per sequence (masked line push, curtain wipe, opposing column parallax, cursor relay, or morphing headline slot); contrast fast transitional beats with calm reading holds.",
      "- Sequence related layers with deliberate cause-and-effect order (stage/frame first, primary typography next, supporting photography/metadata last) and tight overlapping stagger (40-100ms, total spread <450ms).",
      "- Anchor motion to spatial origin (elements emerge from masks or triggers along one committed axis) with subtle secondary follow-through (inner image settle 1.08->1.0, ambient parallax 0.15x-0.3x).",
      "- Restrain choreography on frequent utility interactions and verify distinct opening, mid-action, peak, and final hold poses.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-charts",
    icon: "charts",
    iconUrl: "https://github.com/flornkm.png?size=160",
    accent: "teal",
    name: "Charts",
    author: "flornkm",
    sourceUrl: "https://ui-skills.com/skills/flornkm/charts",
    descriptionKey: "agent.skills.preset.charts",
    description: "Custom legible SVG charts and responsive data visualizations with crisp axes and hierarchy.",
    content: [
      "- Design custom, clean SVG data visualizations (line, area, bar, sparkline, ring) tailored to the exact data story.",
      "- Use restrained gridlines, crisp axis ticks, tabular numerals, and direct series labeling so charts stay legible at every width.",
      "- Limit chart palettes to 1-3 harmonious series colors plus subtle muted baselines for instant comparison.",
      "- Pair every visualization with a clear title, unit, timeframe, and highlighted key takeaway.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-build-design",
    icon: "betterui",
    iconUrl: "https://github.com/jakubkrehel.png?size=160",
    accent: "blue",
    name: "Build Design",
    author: "jakubkrehel",
    sourceUrl: "https://ui-skills.com/skills/jakubkrehel/build-design",
    descriptionKey: "agent.skills.preset.buildDesign",
    description: "Translate visual references or specs faithfully into structured UI using consistent tokens and hierarchy.",
    content: [
      "- Reproduce reference proportions, alignment, typography scale, and spacing rhythm with high fidelity instead of approximating.",
      "- Map visual elements cleanly onto semantic tokens and reusable auto-layout containers for maintainable structure.",
      "- Preserve subtle craft details—hairline borders, optical icon alignment, badge padding, and typographic contrast.",
      "- Double-check every nested frame for clean clipping, zero overlapping text, and balanced padding.",
    ].join("\n"),
  }),
  Object.freeze({
    id: "preset-voo-design",
    icon: "taste",
    accent: "emerald",
    name: "VOO Design",
    author: "VOO",
    descriptionKey: "agent.skills.preset.vooDesign",
    description: "VOO Design v4.6: one art direction, layered collage, frame-safe auto layout, and a final self-audit.",
    alwaysOn: true,
    content: VOO_DESIGN_SKILL_CONTENT,
  }),
]);

export const UNIVERSAL_SKILL_IDS = Object.freeze(["preset-voo-design"]);

export const DEFAULT_INSTALLED_SKILL_IDS = Object.freeze([
  "preset-voo-design",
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

function presetAsInstalledSkill(id) {
  const preset = DESIGN_SKILL_PRESETS.find((item) => item.id === id);
  if (!preset) return null;
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    content: preset.content,
    enabled: true,
  };
}

/** House aesthetic stays installed. An explicit disable is kept. */
export function ensureUniversalSkills(skills) {
  const list = Array.isArray(skills) ? [...skills] : [];
  for (const id of UNIVERSAL_SKILL_IDS) {
    if (list.some((skill) => skill?.id === id)) continue;
    const installed = presetAsInstalledSkill(id);
    if (installed) list.unshift(installed);
  }
  return list;
}

/**
 * Repairs old-format stored skills instead of dropping the whole list:
 * missing ids/names get a fallback, duplicate ids are de-duplicated and entries
 * without content are dropped. `upgraded` tells the UI to show a hint.
 */
export function normalizeStoredSkills(stored) {
  if (!Array.isArray(stored)) return { skills: null, upgraded: false, dropped: 0 };
  const seen = new Set();
  const skills = [];
  let upgraded = false;
  let dropped = 0;
  stored.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || !String(entry.content ?? "").trim()) {
      upgraded = true;
      dropped += 1;
      return;
    }
    const id = String(entry.id ?? "").trim() || `legacy-${index}`;
    const name = String(entry.name ?? "").trim() || "Untitled Skill";
    if (id !== entry.id || name !== entry.name) upgraded = true;
    if (seen.has(id)) {
      upgraded = true;
      dropped += 1;
      return;
    }
    seen.add(id);
    skills.push({ ...entry, id, name });
  });
  return { skills, upgraded, dropped };
}

export function resolveAgentSkills(stored) {
  if (stored === undefined || stored === null) {
    return getDefaultInstalledAgentSkills();
  }
  const { skills } = normalizeStoredSkills(stored);
  try {
    return ensureUniversalSkills(Array.isArray(skills) ? validateAgentSkills(skills) : getDefaultInstalledAgentSkills());
  } catch {
    return getDefaultInstalledAgentSkills();
  }
}

const MAX_SKILL_NAME = 60;
const MAX_SKILL_DESC = 160;
const MAX_SKILL_CONTENT = 12000;

/** Parses optional YAML frontmatter (`name`, `description`) from a SKILL.md file. */
export function parseSkillMarkdown(raw, fallbackName = "Untitled Skill") {
  const text = String(raw ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("agent.skills.invalid");
  let name = String(fallbackName || "Untitled Skill").replace(/\.(md|markdown|skill)$/i, "").trim();
  let description = "";
  let content = text;

  let version = 1;
  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (fmMatch) {
    const [, frontmatter, body] = fmMatch;
    const nameMatch = frontmatter.match(/^\s*name\s*:\s*(.+?)\s*$/m);
    const descMatch = frontmatter.match(/^\s*description\s*:\s*(.+?)\s*$/m);
    const versionMatch = frontmatter.match(/^\s*version\s*:\s*(\d+)\s*$/m);
    if (nameMatch?.[1]) name = nameMatch[1].replace(/^["']|["']$/g, "").trim();
    if (descMatch?.[1]) description = descMatch[1].replace(/^["']|["']$/g, "").trim();
    if (versionMatch?.[1]) version = Number(versionMatch[1]);
    content = body.trim();
    if (!content) throw new Error("agent.skills.invalid");
  }

  // A skill name is display-only, but never let path separators or control
  // characters through: the name can come from an untrusted SKILL.md.
  const safeName = String(name || "Untitled Skill")
    .replace(/[\u0000-\u001f\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    name: (safeName || "Untitled Skill").slice(0, MAX_SKILL_NAME),
    description: description.slice(0, MAX_SKILL_DESC),
    content: (content || text).slice(0, MAX_SKILL_CONTENT),
    version,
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
    if (!id || !name || !content) throw new Error("agent.skills.invalid");
    if (ids.has(id)) throw new Error("agent.skills.duplicateId");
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

const SKILL_MATCH_RULES = Object.freeze({
  "preset-apple-design": /\b(?:apple|ios|macos|iphone|ipad|swiftui|hig)\b|(?:苹果|手机|移动端|小程序)/i,
  "preset-adapt": /\b(?:mobile|responsive|tablet|ios|android|adapt)\b|(?:手机|移动端|响应式|自适应|平板)/i,
  "preset-shadcn": /\b(?:shadcn|radix|saas|form|modal|dialog|table|card|admin)\b|(?:后台|表单|弹窗|组件|卡片|管理)/i,
  "preset-linear-dark": /\b(?:linear|dark|obsidian|midnight|player|music|developer|tool|card)\b|(?:深色|暗色|暗黑|播放器|卡片|开发者)/i,
  "preset-swiss-grid": /\b(?:swiss|grid|minimal|poster|typography|brutalist|bauhaus)\b|(?:瑞士|网格|极简|海报|排版)/i,
  "preset-editorial-type": /\b(?:editorial|magazine|article|blog|typography|landing|hero|book)\b|(?:杂志|编辑|排版|文章|官网|首页)/i,
  "preset-bento-layout": /\b(?:bento|feature|showcase|landing|homepage|overview)\b|(?:便当|网格|特性|展示|官网|首页)/i,
  "preset-data-viz": /\b(?:dashboard|analytics|kpi|chart|metric|data|finance|trading|report)\b|(?:看板|仪表盘|数据|图表|报表|统计|大屏)/i,
  "preset-brand-poster": /\b(?:poster|cover|flyer|banner|key visual|album|event|social)\b|(?:海报|封面|主视觉|配图|专辑|活动|小红书)/i,
  "preset-improve-animations": /\b(?:motion|animation|transition|spring|micro-interaction|hover)\b|(?:动效|动画|过渡|微交互)/i,
  "preset-design-review": /\b(?:review|audit|critique|fix|improve|polish|refactor)\b|(?:走查|评审|优化|改版|挑刺|修复)/i,
  "preset-stageshow": /\b(?:deck|slide|pitch|keynote|presentation|showcase|launch)\b|(?:幻灯片|演示|汇报|发布会|路演)/i,
  "preset-beautiful-shadows": /\b(?:shadow|depth|elevation|glass|card|floating)\b|(?:阴影|质感|层次|悬浮|卡片)/i,
  "preset-libraries-dev": /\b(?:design system|component library|token|variant|kit)\b|(?:设计系统|组件库|变体|规范)/i,
  "preset-vercel-guidelines": /\b(?:vercel|next|web|landing|docs|developer)\b|(?:官网|文档|开发者|网页)/i,
  "preset-frontend-design": /\b(?:page|website|landing|hero|poster|editorial)\b|(?:页面|官网|首页|落地页|海报)/i,
  "preset-emil-design-eng": /\b(?:ui|card|popover|menu|control|widget|player|app)\b|(?:界面|卡片|组件|播放器|菜单|交互)/i,
  "preset-better-ui": /\b(?:ui|button|form|card|modal|settings|list)\b|(?:界面|按钮|表单|卡片|设置|列表)/i,
  "preset-refero-design": /\b(?:app|saas|dashboard|product|workspace|web app)\b|(?:产品|应用|工作台|后台|界面)/i,
  "preset-google-stitch": /\b(?:page|screen|app|website|dashboard|card)\b|(?:页面|界面|应用|网站|看板|卡片)/i,
  "preset-ui-ux-pro-max": /\b(?:ux|flow|onboarding|checkout|pricing|page)\b|(?:体验|流程|引导|定价|页面)/i,
  "preset-canvas-design": /\b(?:canvas|poster|art|cover|visual|composition|illustration|graphic)\b|(?:画布|海报|视觉|构图|封面|艺术)/i,
  "preset-baseline-ui": /\b(?:clean|deslop|polish|spacing|hierarchy|ui|fix|refine)\b|(?:打磨|优化|排版|间距|层级|清理|界面)/i,
  "preset-extract-taste": /\b(?:reference|style|taste|brand|clone|mimic|inspired|extract)\b|(?:参考|风格|审美|提取|还原|复刻)/i,
  "preset-create-design-md": /\b(?:design\.md|token|system|guideline|spec|palette|theme)\b|(?:规范|设计系统|主题|色板|文档)/i,
  "preset-fixing-accessibility": /\b(?:a11y|accessibility|contrast|wcag|aria|focus|keyboard)\b|(?:无障碍|对比度|可读性|键盘|焦点)/i,
  "preset-choreograph": /\b(?:choreograph|stagger|sequence|transition|motion|animation)\b|(?:编排|动效|入场|过渡|连贯)/i,
  "preset-charts": /\b(?:chart|graph|plot|sparkline|analytics|dashboard|metric|kpi)\b|(?:图表|折线|柱状|仪表盘|数据|趋势)/i,
  "preset-build-design": /\b(?:figma|screenshot|mockup|recreate|rebuild|reference|build)\b|(?:还原|截图|参考图|复刻|设计稿)/i,
  "preset-taste-skill": /.*/,
  "preset-impeccable": /.*/,
  "preset-anti-ui-slop": /.*/,
});

const ARCHETYPE_BOOSTS = Object.freeze({
  card: ["preset-linear-dark", "preset-emil-design-eng", "preset-baseline-ui", "preset-shadcn", "preset-better-ui", "preset-taste-skill"],
  mobile: ["preset-apple-design", "preset-adapt", "preset-emil-design-eng", "preset-fixing-accessibility", "preset-taste-skill"],
  poster: ["preset-canvas-design", "preset-brand-poster", "preset-editorial-type", "preset-swiss-grid", "preset-taste-skill"],
  slide: ["preset-stageshow", "preset-editorial-type", "preset-swiss-grid", "preset-taste-skill"],
  page: ["preset-frontend-design", "preset-bento-layout", "preset-vercel-guidelines", "preset-refero-design", "preset-baseline-ui", "preset-taste-skill"],
});

const MOTION_INTENT_RE =
  /\b(?:motion|animat\w*|lottie|storyboard|keyframe|timeline|transition|choreograph\w*|parallax|promo\s*video|video|reel|film|kinetic|cubic-bezier|easing|fps|scroll[- ]?(?:trigger|driven))\b|(?:动效|动画|分镜|关键帧|时间线|转场|宣传片|宣传视频|视频|编排|缓动|视差|微交互)/i;

const MOTION_SKILL_META_RE =
  /\b(?:motion|lottie|storyboard|animat\w*|choreograph\w*|video\s+delivery|keyframe)\b|(?:动效|动画|分镜|关键帧|宣传视频)/i;

/**
 * Case fold for one mention check: composed, lowercase, one sigma, one space
 * per whitespace run. A name read from disk can be decomposed, lowercasing is
 * context-sensitive ("ΟΔΟΣ" ends in a final sigma), and a pasted brief can
 * carry a no-break space; the name identity already collapses that run, so a
 * mention has to as well or the same skill reads as two.
 */
function foldMention(value) {
  return foldSearchText(value).replace(/\s+/g, " ");
}

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const MARK_RE = /\p{M}/u;

/**
 * True when a character binds to its neighbour as part of one word. A combining
 * mark (a vowel sign, a nukta) belongs to the letter before it, so it binds too.
 * CJK runs have no spaces between words, so a CJK character never blocks one.
 */
function isWordChar(char) {
  if (!char || CJK_CHAR_RE.test(char)) return false;
  return WORD_CHAR_RE.test(char) || MARK_RE.test(char);
}

/** True when a skill name is mentioned in the brief as a word, not inside one. */
export function mentionsSkillName(text, name) {
  const haystack = foldMention(text);
  const needle = foldMention(name).trim();
  if (!needle) return false;
  // A word edge needs a boundary whatever the script: "Café" is not mentioned
  // by "Caféine", and "UI" is not mentioned by "quick". CJK names have no
  // spaces and are expected to match as substrings ("海报" in "设计一张海报价").
  // A mark at the edge belongs to the base letter inside it: "हिं" ends with
  // the letter ह, so it still needs a trailing boundary after its marks.
  const needleChars = [...needle];
  const needsLead = isWordChar(needleChars.find((char) => !MARK_RE.test(char)));
  const needsTrail = isWordChar(needleChars.findLast((char) => !MARK_RE.test(char)));
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) {
    const before = [...haystack.slice(0, index)].at(-1);
    const after = [...haystack.slice(index + needle.length)].at(0);
    if ((!needsLead || !isWordChar(before)) && (!needsTrail || !isWordChar(after))) return true;
  }
  return false;
}

/**
 * Selects only the most relevant enabled skills for the current user brief
 * (0 ms, 0 extra tokens) so installing many skills never bloats prompts or
 * causes conflicting style guidelines.
 */
export function selectRelevantSkills(
  skills = [],
  { userText = "", archetype = null, maxSkills = 3 } = {},
) {
  const universal = new Set(UNIVERSAL_SKILL_IDS);
  const active = (Array.isArray(skills) ? skills : []).filter(
    (skill) => skill && !universal.has(skill.id) && skill.enabled !== false && typeof skill.content === "string" && skill.content.trim(),
  );
  if (!active.length) return [];
  const text = String(userText ?? "").trim();
  if (!text || active.length <= maxSkills) return active;

  const wantsMotion = MOTION_INTENT_RE.test(text);
  const boosted = new Set(ARCHETYPE_BOOSTS[archetype] ?? []);

  const scored = active.map((skill, index) => {
    let score = 0;
    const isCustom = !String(skill.id || "").startsWith("preset-");
    const explicitMention = mentionsSkillName(text, skill.name);
    const isMotionCustom =
      isCustom &&
      MOTION_SKILL_META_RE.test(`${skill.name || ""} ${skill.description || ""}`);
    // User-imported / custom SKILL.md gets strong priority when relevant to the turn's domain.
    // Motion/video custom skills lead on motion prompts, but yield to design skills on static layouts.
    if (isCustom) {
      if (isMotionCustom) score += wantsMotion ? 65 : 0;
      else score += 60;
    }
    // Explicit mention of the skill name in the prompt guarantees selection
    if (explicitMention) score += 100;
    const rule = SKILL_MATCH_RULES[skill.id];
    if (rule) {
      if (rule.source === ".*") score += 10;
      else if (rule.test(text)) score += 35;
    }
    if (boosted.has(skill.id)) score += 20;
    return { skill, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, Math.max(1, maxSkills)).map((entry) => entry.skill);
}

/** Builds a concise system-prompt block for enabled custom skills. */
function universalSkillsForPrompt(skills) {
  const list = Array.isArray(skills) ? skills : [];
  return UNIVERSAL_SKILL_IDS.map((id) => {
    const stored = list.find((skill) => skill?.id === id);
    if (stored?.enabled === false) return null;
    if (stored && typeof stored.content === "string" && stored.content.trim()) return stored;
    return presetAsInstalledSkill(id);
  }).filter(Boolean);
}

export function formatEnabledSkillsPrompt(
  skills = [],
  { userText = "", archetype = null, maxSkills = 3 } = {},
) {
  const list = Array.isArray(skills) ? skills : [];
  const universalIds = new Set(UNIVERSAL_SKILL_IDS);
  const rest = list.filter((skill) => !universalIds.has(skill?.id));
  const chosen = userText
    ? selectRelevantSkills(rest, { userText, archetype, maxSkills })
    : rest.filter(
        (skill) => skill && skill.enabled !== false && typeof skill.content === "string" && skill.content.trim(),
      );
  const merged = [...universalSkillsForPrompt(list), ...chosen];
  if (!merged.length) return "";
  const lines = merged.map(
    (skill) =>
      `### Skill: ${skill.name}${skill.description ? ` — ${skill.description}` : ""}\n${skill.content.trim()}`,
  );
  return `\n\nActive design skills (auto-selected for this task):\n${lines.join("\n\n")}`;
}
