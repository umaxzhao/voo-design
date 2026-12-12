/**
 * Bounded structured critique adapter (prototype).
 *
 * The model side is represented ONLY by an offline fixture: this module never
 * calls a model, a network or a tool. It turns a raw critique response into a
 * small, whitelisted object, and refuses anything the editor's permission and
 * revision boundaries would refuse: stale revisions, unknown node IDs,
 * protected brand layers, locked layers, declared-intentional overlaps and
 * every edit outside layout/style/text (including media generation).
 */

export const CRITIQUE_SCHEMA_VERSION = 1;

export const CRITIQUE_LIMITS = Object.freeze({
  maxIssues: 5,
  maxEdits: 1,
  maxSummary: 280,
  maxMessage: 240,
  maxReason: 200,
  maxText: 500,
  maxPatchKeys: 8,
});

export const ALLOWED_RULES = Object.freeze([
  "overflow",
  "overlap",
  "contrast",
  "alignment",
  "spacing",
  "type-scale",
  "readability",
  "empty-render",
  "other",
]);

export const ALLOWED_SEVERITIES = Object.freeze(["error", "warn", "info"]);

/** Tool -> patch keys the adapter may ever forward. Everything else is out of scope. */
export const ALLOWED_TOOLS = Object.freeze({
  mutate_layer_layout: Object.freeze(["x", "y", "width", "height", "rotation"]),
  mutate_layer_style: Object.freeze(["fill", "fontSize", "fontWeight", "opacity", "cornerRadius"]),
  mutate_layer_text: Object.freeze(["text"]),
});

export const MEDIA_TOOL_NAMES = Object.freeze([
  "generate_image",
  "generate_image_web",
  "place_image",
  "place_model3d",
  "edit_model3d",
  "generate_vector",
  "storyboard_edit",
  "clip_edit",
]);

const TOP_LEVEL_FIELDS = new Set(["schemaVersion", "revision", "summary", "issues", "edits"]);
const ISSUE_FIELDS = new Set(["id", "nodeId", "rule", "severity", "message"]);
const EDIT_FIELDS = new Set(["nodeId", "tool", "patch", "reason"]);
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const FONT_WEIGHTS = new Set(["100", "200", "300", "400", "normal", "500", "600", "700", "800", "900", "bold"]);
const NUMBER_RANGES = Object.freeze({
  x: [-20000, 20000],
  y: [-20000, 20000],
  width: [1, 20000],
  height: [1, 20000],
  rotation: [-360, 360],
  fontSize: [6, 200],
  opacity: [0, 1],
  cornerRadius: [0, 500],
});

const isPlainObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Recursively finds embedded image bytes. A critique carries text and IDs only. */
export function findImageDisclosure(value, path = "$") {
  const found = [];
  if (typeof value === "string") {
    if (/data:image\//i.test(value) || /^[A-Za-z0-9+/=]{400,}$/.test(value)) found.push(path);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...findImageDisclosure(item, `${path}[${index}]`)));
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) found.push(...findImageDisclosure(item, `${path}.${key}`));
  }
  return found;
}

/** The bounded request the prototype would hand to a model. It carries no image bytes. */
export function buildCritiqueRequest({
  revision,
  task = {},
  nodes = [],
  issues = [],
  overview = null,
  crops = [],
  brandNodeIds = [],
  intentionalOverlapPairs = [],
  nearby = [],
}) {
  const nodeSummary = nodes.map(node => ({
    id: node.id,
    name: node.name ?? null,
    kind: node.kind ?? node.type ?? null,
    parentId: node.parentId ?? null,
    bounds: [node.x, node.y, node.width, node.height].map(value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null),
    role: node.role ?? null,
  }));
  const request = {
    schemaVersion: CRITIQUE_SCHEMA_VERSION,
    revision,
    task: { id: task.id ?? null, locale: task.locale ?? null, frame: task.frame ?? null },
    mediaPolicy: "no-media-generation",
    images: [],
    context: {
      overview: overview ? { ...overview } : null,
      crops: crops.map(crop => ({ nodeId: crop.nodeId, width: crop.width, height: crop.height, bytes: crop.bytes, sha256: crop.sha256 })),
      nearbyNodeIds: nearby.map(entry => entry.id),
      priorRender: task.priorRender ?? null,
      userReferences: [],
      fonts: task.fonts ?? [],
      assets: task.assets ?? [],
    },
    nodes: nodeSummary,
    issues: issues.map(issue => ({
      rule: issue.rule,
      severity: issue.severity,
      nodeIds: issue.nodeIds ?? [],
      message: issue.message,
    })),
    constraints: {
      maxIssues: CRITIQUE_LIMITS.maxIssues,
      maxEdits: CRITIQUE_LIMITS.maxEdits,
      allowedTools: Object.keys(ALLOWED_TOOLS),
      protectedBrandNodeIds: [...brandNodeIds],
      intentionalOverlapPairs,
    },
  };
  const disclosures = findImageDisclosure(request);
  if (disclosures.length) throw new Error(`Critique request leaked image data at ${disclosures.join(", ")}`);
  return request;
}

export function resolveFixturePlaceholders(value, placeholders = {}) {
  if (typeof value === "string") {
    return value.replace(/\{\{([\w-]+)\}\}/g, (match, key) => (key in placeholders ? String(placeholders[key]) : match));
  }
  if (Array.isArray(value)) return value.map(item => resolveFixturePlaceholders(item, placeholders));
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveFixturePlaceholders(item, placeholders)]));
  }
  return value;
}

function nodeIndex(nodes = []) {
  if (nodes instanceof Map) return nodes;
  return new Map(nodes.map(node => [node.id, node]));
}

/**
 * Parses and bounds one critique response.
 * Returns { ok: true, critique } or { ok: false, errors: [{ code, path, message }] }.
 */
export function parseCritique(raw, options = {}) {
  const errors = [];
  const fail = (code, path, message) => { errors.push({ code, path, message }); };
  const nodes = nodeIndex(options.nodes);
  const brand = new Set(options.brandNodeIds ?? []);
  const locked = new Set(options.lockedNodeIds ?? []);
  const protectedOverlaps = new Set(options.protectedOverlapNodeIds ?? []);
  const limits = { ...CRITIQUE_LIMITS, ...(options.limits ?? {}) };

  if (typeof raw === "string") {
    const disclosures = findImageDisclosure(raw);
    if (disclosures.length) fail("image-disclosure", "$", "Critique contains embedded image data.");
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      return { ok: false, errors: [{ code: "malformed-json", path: "$", message: error.message }] };
    }
  }
  const disclosures = findImageDisclosure(raw);
  if (disclosures.length) fail("image-disclosure", "$", "Critique contains embedded image data.");
  if (!isPlainObject(raw)) return { ok: false, errors: [{ code: "malformed-shape", path: "$", message: "Critique must be a JSON object." }] };

  for (const key of Object.keys(raw)) if (!TOP_LEVEL_FIELDS.has(key)) fail("unbounded-field", `$.${key}`, `Field "${key}" is not part of the bounded critique schema.`);
  if (raw.schemaVersion !== CRITIQUE_SCHEMA_VERSION) fail("unsupported-schema", "$.schemaVersion", `Expected schemaVersion ${CRITIQUE_SCHEMA_VERSION}.`);
  if (typeof raw.revision !== "string" || raw.revision.trim() === "") fail("invalid-revision", "$.revision", "Revision must be a non-empty string.");
  else if (options.revision != null && raw.revision !== options.revision) fail("stale-revision", "$.revision", `Critique targets revision ${raw.revision}, current revision is ${options.revision}.`);
  if (typeof raw.summary !== "string") fail("invalid-summary", "$.summary", "Summary must be a string.");
  else if (raw.summary.length > limits.maxSummary) fail("field-too-long", "$.summary", `Summary exceeds ${limits.maxSummary} characters.`);

  const issues = raw.issues === undefined ? [] : raw.issues;
  if (!Array.isArray(issues)) fail("invalid-issues", "$.issues", "Issues must be an array.");
  else if (issues.length > limits.maxIssues) fail("too-many-issues", "$.issues", `At most ${limits.maxIssues} issues are allowed, got ${issues.length}.`);
  const normalizedIssues = [];
  if (Array.isArray(issues)) issues.forEach((issue, index) => {
    const path = `$.issues[${index}]`;
    if (!isPlainObject(issue)) { fail("invalid-issue", path, "Issue must be an object."); return; }
    for (const key of Object.keys(issue)) if (!ISSUE_FIELDS.has(key)) fail("unbounded-field", `${path}.${key}`, `Issue field "${key}" is not allowed.`);
    if (typeof issue.id !== "string" || !/^VF-\d{1,2}$/.test(issue.id)) fail("invalid-issue-id", `${path}.id`, "Issue id must look like VF-1.");
    if (typeof issue.nodeId !== "string" || !nodes.has(issue.nodeId)) fail("unknown-id", `${path}.nodeId`, `Unknown node id ${JSON.stringify(issue.nodeId)}.`);
    if (!ALLOWED_RULES.includes(issue.rule)) fail("invalid-rule", `${path}.rule`, `Rule must be one of ${ALLOWED_RULES.join(", ")}.`);
    if (!ALLOWED_SEVERITIES.includes(issue.severity)) fail("invalid-severity", `${path}.severity`, `Severity must be one of ${ALLOWED_SEVERITIES.join(", ")}.`);
    if (typeof issue.message !== "string" || issue.message.trim() === "") fail("invalid-message", `${path}.message`, "Message must be a non-empty string.");
    else if (issue.message.length > limits.maxMessage) fail("field-too-long", `${path}.message`, `Message exceeds ${limits.maxMessage} characters.`);
    normalizedIssues.push({ id: issue.id, nodeId: issue.nodeId, rule: issue.rule, severity: issue.severity, message: issue.message });
  });

  const edits = raw.edits === undefined ? [] : raw.edits;
  if (!Array.isArray(edits)) fail("invalid-edits", "$.edits", "Edits must be an array.");
  else if (edits.length > limits.maxEdits) fail("too-many-edits", "$.edits", `At most ${limits.maxEdits} edit is allowed, got ${edits.length}.`);
  const normalizedEdits = [];
  if (Array.isArray(edits)) edits.forEach((edit, index) => {
    const path = `$.edits[${index}]`;
    if (!isPlainObject(edit)) { fail("invalid-edit", path, "Edit must be an object."); return; }
    for (const key of Object.keys(edit)) if (!EDIT_FIELDS.has(key)) fail("unbounded-field", `${path}.${key}`, `Edit field "${key}" is not allowed.`);
    const node = typeof edit.nodeId === "string" ? nodes.get(edit.nodeId) : null;
    if (!node) fail("unknown-id", `${path}.nodeId`, `Unknown node id ${JSON.stringify(edit.nodeId)}.`);
    if (brand.has(edit.nodeId)) fail("protected-brand", `${path}.nodeId`, "Brand layers are not editable by a critique.");
    if (locked.has(edit.nodeId)) fail("locked-node", `${path}.nodeId`, "The layer is locked.");
    if (protectedOverlaps.has(edit.nodeId)) fail("protected-intentional-overlap", `${path}.nodeId`, "The layer participates in a declared intentional overlap.");
    if (MEDIA_TOOL_NAMES.includes(edit.tool)) fail("media-generation-not-allowed", `${path}.tool`, `Media tool "${edit.tool}" is never allowed here.`);
    else if (!Object.hasOwn(ALLOWED_TOOLS, edit.tool)) fail("out-of-scope-tool", `${path}.tool`, `Tool must be one of ${Object.keys(ALLOWED_TOOLS).join(", ")}.`);
    if (edit.tool === "mutate_layer_text" && node && !["text"].includes(node.kind ?? node.type)) fail("wrong-node-kind", `${path}.nodeId`, "mutate_layer_text only applies to text layers.");
    if (typeof edit.reason !== "string" || edit.reason.trim() === "") fail("invalid-reason", `${path}.reason`, "Reason must be a non-empty string.");
    else if (edit.reason.length > limits.maxReason) fail("field-too-long", `${path}.reason`, `Reason exceeds ${limits.maxReason} characters.`);
    if (!isPlainObject(edit.patch)) { fail("invalid-patch", `${path}.patch`, "Patch must be an object."); return; }
    const patchKeys = Object.keys(edit.patch);
    if (patchKeys.length === 0) fail("empty-patch", `${path}.patch`, "Patch must not be empty.");
    if (patchKeys.length > limits.maxPatchKeys) fail("unbounded-patch", `${path}.patch`, `Patch exceeds ${limits.maxPatchKeys} keys.`);
    const allowedKeys = ALLOWED_TOOLS[edit.tool] ?? [];
    for (const key of patchKeys) {
      if (!allowedKeys.includes(key)) { fail("unbounded-patch-key", `${path}.patch.${key}`, `"${key}" is not allowed for ${edit.tool}.`); continue; }
      const value = edit.patch[key];
      if (Object.hasOwn(NUMBER_RANGES, key)) {
        const [min, max] = NUMBER_RANGES[key];
        if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail("invalid-patch-value", `${path}.patch.${key}`, `Expected a finite number in [${min}, ${max}].`);
      } else if (key === "fill") {
        if (typeof value !== "string" || !HEX_COLOUR.test(value)) fail("invalid-patch-value", `${path}.patch.fill`, "Fill must be a #rrggbb colour.");
      } else if (key === "fontWeight") {
        if (!FONT_WEIGHTS.has(String(value))) fail("invalid-patch-value", `${path}.patch.fontWeight`, "Unsupported font weight.");
      } else if (key === "text") {
        if (typeof value !== "string" || value.length > limits.maxText) fail("invalid-patch-value", `${path}.patch.text`, `Text must be a string of at most ${limits.maxText} characters.`);
      }
    }
    normalizedEdits.push({ nodeId: edit.nodeId, tool: edit.tool, patch: { ...edit.patch }, reason: edit.reason });
  });

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    critique: {
      schemaVersion: CRITIQUE_SCHEMA_VERSION,
      revision: raw.revision,
      summary: raw.summary,
      issues: normalizedIssues,
      edits: normalizedEdits,
    },
  };
}
