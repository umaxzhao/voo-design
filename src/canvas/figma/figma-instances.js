import { resolvedLayoutOverrides, scaledInstanceFields } from "./figma-instance-scale.js";
/**
 * Expands component instances into their own layers.
 *
 * A Figma instance stores no children. Its content is the master component's
 * layer tree, with the instance's overrides applied (text, fills, size,
 * visibility, opacity, font) and the geometry Figma recalculated for it in
 * `derivedSymbolData`. This pass copies that tree under each instance as plain
 * change records, so the mapper treats an instance like any other container.
 *
 * Instances stay as containers, so their origin matches Figma's coordinate rules.
 * Overrides and derived geometry are keyed by the master's layer ids; nested
 * instances expand the same way until no instance is left.
 */

/** Session id for expanded copies, so their ids never collide with the file's own. */
const EXPANDED_SESSION_ID = 0x7fffffff;
/** Nesting guard: a component that instantiates itself stops here instead of looping. */
const MAX_INSTANCE_DEPTH = 16;
/** Override fields that describe the file, not the layer, so they are not applied. */
const NON_VISUAL_FIELDS = new Set(["guid", "parentIndex", "phase", "guidPath", "exportSettings", "pluginData", "pluginRelaunchData"]);
const TEXT_LAYOUT_FIELDS = new Set(["fontName", "fontSize", "textData", "lineHeight", "letterSpacing",
  "textAutoResize", "textAlignHorizontal", "textAlignVertical", "textCase", "fontVariations"]);

const keyOf = (guid) => (guid ? `${guid.sessionID}:${guid.localID}` : null);

function indexBy(entries, keyFor) {
  const map = new Map();
  for (const entry of entries) {
    const key = keyFor(entry);
    if (!key) continue;
    const entriesForKey = map.get(key);
    if (entriesForKey) entriesForKey.push(entry);
    else map.set(key, [entry]);
  }
  return map;
}

// A native GUID path has one segment per nested instance boundary, then the
// target master node. Identical leaves in sibling occurrences are distinct.
function occurrenceScope(instance, ownerScale, contentScale, variableOf) {
  const root = { children: new Map(), overrides: [], derived: [] };
  const append = (entry, field, value) => {
    const guids = entry.guidPath?.guids;
    if (!guids?.length) return;
    let cursor = root;
    for (const guid of guids) {
      const key = keyOf(guid);
      if (!cursor.children.has(key)) cursor.children.set(key, { children: new Map(), overrides: [], derived: [] });
      cursor = cursor.children.get(key);
    }
    cursor[field].push(value);
  };
  for (const entry of instance.symbolData.symbolOverrides ?? []) {
    append(entry, "overrides", resolvedLayoutOverrides(entry, contentScale, variableOf));
  }
  for (const entry of instance.derivedSymbolData ?? []) {
    append(entry, "derived", scaledInstanceFields(entry, ownerScale));
  }
  return root;
}

function applyOverride(copy, override) {
  let textChanged = false;
  for (const [field, value] of Object.entries(override)) {
    if (NON_VISUAL_FIELDS.has(field)) continue;
    if (TEXT_LAYOUT_FIELDS.has(field) && JSON.stringify(copy[field]) !== JSON.stringify(value)) textChanged = true;
    if (field === "textData" && copy.textData) {
      copy.textData = { ...copy.textData, ...value };
    } else {
      copy[field] = value;
    }
  }
  // Master glyphs describe the master's text. Never display them for an
  // instance's changed content/style without replacement native glyph data.
  if (textChanged && !override.derivedTextData) delete copy.derivedTextData;
}

/** Returns a new change list with every instance's content copied under it. */
export function expandInstances(changes) {
  // No instance to expand: skip building the lookup indexes entirely.
  if (!changes.some((change) => change.type === "INSTANCE")) return changes;
  const byKey = new Map(changes.map((change) => [keyOf(change.guid), change]));
  const childrenOf = indexBy(changes, (change) => (change.parentIndex ? keyOf(change.parentIndex.guid) : null));
  const out = [...changes];
  const variableOf = guid => byKey.get(keyOf(guid));
  const queue = [];
  let nextLocalId = 1;
  function enqueue(instance, index, ownerScale, inherited, depth) {
    if (instance.type === "INSTANCE" && instance.symbolData?.symbolID && depth < MAX_INSTANCE_DEPTH) {
      queue.push({ instance, index, ownerScale, inherited, depth });
    }
  }
  changes.forEach((change, index) => enqueue(change, index, 1, [], 0));
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { instance, index, ownerScale, inherited, depth } = queue[cursor];
    const masterKey = keyOf(instance.symbolData.symbolID);
    if (!byKey.has(masterKey)) continue;
    const scale = instance.symbolData.uniformScaleFactor;
    const contentScale = ownerScale * (Number.isFinite(scale) && scale > 0 ? scale : 1);
    const local = occurrenceScope(instance, ownerScale, contentScale, variableOf);
    const scopes = [local, ...inherited];
    const rootFields = local.children.get(masterKey);
    if (rootFields) {
      const host = { ...instance };
      // A placed host has already resolved its own size and position. Root
      // declarations fill absent fields, never replace the placed dimensions.
      for (const override of rootFields.overrides) applyOverride(host, override);
      for (const entry of rootFields.derived) applyOverride(host, entry);
      for (const scope of inherited) {
        for (const override of scope.overrides) applyOverride(host, override);
        for (const entry of scope.derived) applyOverride(host, entry);
      }
      for (const field of ["size", "transform"]) if (instance[field]) host[field] = instance[field];
      out[index] = host;
    }
    const copyTree = (source, parentGuid) => {
      const sourceKey = keyOf(source.guid);
      const copy = { ...scaledInstanceFields(source, contentScale),
        guid: { sessionID: EXPANDED_SESSION_ID, localID: nextLocalId++ },
        parentIndex: { guid: parentGuid, position: source.parentIndex?.position ?? "" } };
      const owned = scopes.map(scope => scope.children.get(sourceKey)).filter(Boolean);
      // Nearer declarations win over the nested master's own declarations.
      // Per-owner geometry is already resolved and therefore applied last.
      for (const scope of owned) {
        for (const override of scope.overrides) applyOverride(copy, override);
        for (const entry of scope.derived) applyOverride(copy, entry);
      }
      const copyIndex = out.push(copy) - 1;
      enqueue(copy, copyIndex, contentScale, owned, depth + 1);
      for (const child of childrenOf.get(sourceKey) ?? []) copyTree(child, copy.guid);
    };
    for (const child of childrenOf.get(masterKey) ?? []) copyTree(child, instance.guid);
  }
  return out;
}
