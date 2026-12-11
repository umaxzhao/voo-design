/** Variant tools for component masters and instances. */
import { newComponentId, variantNameOf, variantGroupOf, createVariantDocument, createVariantMatrix, matchVariantProperties, parseVariantName, variantProperties } from "../editor/component_variants.js";
import { createComponentVariantBatch as buildComponentVariantBatch } from "../editor/component_variant_batch.js";
import { invalidArgs, mapEngineError, requireEditor, requireId, getDocument, commitDocument, componentEntries, requireComponent } from "./canvas_tools_component_shared.js";
import { normalizeInstanceResult, requireInstance, swapInstance } from "./canvas_tools_component_instances.js";

export function createComponentVariant(args = {}, context = {}) {
  const editor = requireEditor(context);
  const sourceComponentId = requireId(args.sourceComponentId, "sourceComponentId");
  const variantName = requireId(args.variantName, "variantName");
  if (args.name !== undefined && (typeof args.name !== "string" || args.name.trim() === "")) {
    invalidArgs(`Invalid argument "name": expected a non-empty string, got ${JSON.stringify(args.name)}`);
  }

  const source = requireComponent(editor, sourceComponentId);
  let variantGroupId = variantGroupOf(source) ?? `variant-group:${newComponentId()}`;
  const sourceVariantName = variantNameOf(source) ?? "Default";
  const entries = componentEntries(editor, {
    componentId: source.canvasId ?? sourceComponentId,
    document: { ...source, variantGroupId, variantName: sourceVariantName },
  });
  if (
    entries.some(
      (entry) =>
        variantGroupOf(entry.document) === variantGroupId &&
        variantNameOf(entry.document) === variantName,
    )
  ) {
    invalidArgs(`Invalid argument "variantName": ${JSON.stringify(variantName)} already exists in the group`);
  }

  const host = getDocument(editor);
  const componentId = newComponentId();
  const next = createVariantDocument(host, source, variantName, componentId);
  const variant = next.components[componentId];
  variantGroupId = variant.variantGroupId;
  if (args.name) variant.name = args.name;
  commitDocument(editor, next, "AI: Create component variant");
  return {
    ok: true,
    componentId: variant.canvasId,
    sourceComponentId,
    variantGroupId,
    variantName,
    name: variant.name ?? variantName,
  };
}

export function createComponentVariantMatrix(args = {}, context = {}) {
  const editor = requireEditor(context);
  const sourceComponentId = requireId(args.sourceComponentId, "sourceComponentId");
  const source = requireComponent(editor, sourceComponentId);
  let result;
  try {
    result = createVariantMatrix(getDocument(editor), source, args.axes);
  } catch (error) {
    invalidArgs(error.message);
  }
  commitDocument(editor, result.document, "AI: Create component variant matrix");
  return { ok: true, sourceComponentId, variantGroupId: result.groupId, variants: [
    { componentId: source.canvasId, variantName: result.variantNames[0] },
    ...result.created,
  ] };
}

export function createComponentVariantsBatch(args = {}, context = {}) {
  const editor = requireEditor(context);
  const sourceComponentId = requireId(args.sourceComponentId, "sourceComponentId");
  const source = requireComponent(editor, sourceComponentId);
  const host = getDocument(editor);
  let result;
  try {
    result = buildComponentVariantBatch(host, source, args.variants);
  } catch (error) {
    invalidArgs(error.message);
  }
  if (result.results.some(entry => entry.status === "created")) {
    commitDocument(editor, result.document, "AI: Create component variants batch");
  }
  return { ok: true, sourceComponentId, variantGroupId: result.groupId, results: result.results };
}

/**
 * Patches layers inside one main component's own document. Variant copies live in
 * `document.components`, so page-level mutate tools cannot reach them.
 * @param {{componentId: string, patches: Array<{layerId: string, patch: object}>}} args
 */
export function updateComponentLayers(args = {}) {
  const editor = requireEditor();
  const componentId = requireId(args.componentId, "componentId");
  const source = requireComponent(editor, componentId);
  const patches = Array.isArray(args.patches) ? args.patches : [];
  const definitions = args.componentPropertyDefinitions;
  if (patches.length === 0 && (definitions === undefined || typeof definitions !== "object" || Array.isArray(definitions))) {
    invalidArgs('Invalid argument "patches": expected a non-empty array');
  }
  const nodes = (source.nodes ?? []).map(node => ({ ...node }));
  const updated = [];
  for (const entry of args.patches) {
    const layerId = requireId(entry?.layerId, "layerId");
    if (!entry.patch || typeof entry.patch !== "object" || Array.isArray(entry.patch)) {
      invalidArgs(`Invalid argument "patch" for ${layerId}: expected an object`);
    }
    let index = nodes.findIndex(node => node.id === layerId);
    if (index < 0) index = nodes.findIndex(node => node.name === layerId);
    if (index < 0) {
      const names = nodes.map(node => `${node.name ?? ""}#${node.id}`).join(", ");
      invalidArgs(`Layer ${layerId} is not in component ${componentId} (${names})`);
    }
    nodes[index] = { ...nodes[index], ...entry.patch };
    updated.push(layerId);
  }
  const host = getDocument(editor);
  const nextComponent = {
    ...source,
    nodes,
    ...(definitions && typeof definitions === "object" && !Array.isArray(definitions)
      ? { componentPropertyDefinitions: definitions }
      : {}),
  };
  const components = { ...(host.components ?? {}), [componentId]: nextComponent };
  const next = host.canvasId === componentId
    ? { ...host, ...nextComponent, components }
    : { ...host, components };
  commitDocument(editor, next, "AI: Update component layers");
  return { ok: true, componentId, updated };
}

export function listInstanceVariantProperties(args = {}) {
  const editor = requireEditor();
export function listInstanceVariantProperties(args = {}, context = {}) {
  const editor = requireEditor(context);
  const instanceId = requireId(args.instanceId, "instanceId");
  const instance = requireInstance(editor, instanceId);
  const source = requireComponent(editor, instance.sourceCanvasId);
  const variants = componentEntries(editor, { componentId: source.canvasId, document: source })
    .filter(entry => variantGroupOf(entry.document) === variantGroupOf(source))
    .map(entry => entry.document);
  return {
    ok: true,
    instanceId,
    componentId: source.canvasId,
    properties: parseVariantName(source.variantName) ?? {},
    axes: variantProperties(variants) ?? [],
  };
}

export function listComponentVariants(args = {}, context = {}) {
  const editor = requireEditor(context);
  if (args.componentId === undefined && args.variantGroupId === undefined) {
    invalidArgs('Invalid arguments: "componentId" or "variantGroupId" is required');
  }
  const componentId = args.componentId === undefined
    ? null
    : requireId(args.componentId, "componentId");
  const requestedGroupId = args.variantGroupId === undefined
    ? null
    : requireId(args.variantGroupId, "variantGroupId");

  let source = null;
  if (componentId) source = requireComponent(editor, componentId);
  const variantGroupId = requestedGroupId ?? variantGroupOf(source);
  const entries = componentEntries(editor, source ? {
    componentId: source.canvasId ?? componentId,
    document: source,
  } : null);
  const variants = entries
    .filter((entry) =>
      variantGroupId
        ? variantGroupOf(entry.document) === variantGroupId
        : entry.componentId === componentId,
    )
    .map((entry) => ({
      componentId: entry.componentId,
      variantName: variantNameOf(entry.document),
      name: entry.name,
      variantGroupId: variantGroupOf(entry.document),
    }))
    .sort((a, b) => String(a.variantName ?? "").localeCompare(String(b.variantName ?? "")));

  return { ok: true, variantGroupId: variantGroupId ?? null, variants };
}

export function setInstanceVariant(args = {}, context = {}) {
  const editor = requireEditor(context);
  const instanceId = requireId(args.instanceId, "instanceId");
  const hasName = typeof args.variantName === "string" && args.variantName.trim() !== "";
  const hasProperties = args.properties && typeof args.properties === "object" && !Array.isArray(args.properties);
  if (hasName === Boolean(hasProperties)) invalidArgs('Invalid arguments: give exactly one of "variantName" or "properties"');
  const variantName = hasName ? args.variantName : null;
  const instance = requireInstance(editor, instanceId);
  const source = requireComponent(editor, instance.sourceCanvasId);
  const variantGroupId = variantGroupOf(source);
  if (!variantGroupId) {
    invalidArgs(`Invalid argument "instanceId": the instance's component has no variants`);
  }

  if (hasName && typeof editor.setInstanceVariant === "function") {
    try {
      const result = editor.setInstanceVariant({ instanceId, variantName });
      const normalized = normalizeInstanceResult(result, instanceId);
      if (normalized) return { ...normalized, variantName, variantGroupId };
    } catch (error) {
      mapEngineError(error, '"instanceId"/"variantName"');
    }
  }

  const entries = componentEntries(editor, {
    componentId: source.canvasId ?? instance.sourceCanvasId,
    document: source,
  });
  const groupVariants = entries.filter(entry => variantGroupOf(entry.document) === variantGroupId);
  const match = hasName ? groupVariants.find(
    (entry) =>
      variantGroupOf(entry.document) === variantGroupId &&
      variantNameOf(entry.document) === variantName,
  ) : groupVariants.find(entry => matchVariantProperties([entry.document], args.properties));
  if (!match) {
    invalidArgs(`Invalid variant selection in group ${JSON.stringify(variantGroupId)}`);
  }
  if (match.componentId === instance.sourceCanvasId) {
    return {
      ok: true,
      instanceId,
      layerId: instanceId,
      componentId: match.componentId,
      previousComponentId: match.componentId,
      variantName: variantNameOf(match.document),
      variantGroupId,
      unchanged: true,
    };
  }
  return {
    ...swapInstance({ instanceId, componentId: match.componentId }),
    variantName: variantNameOf(match.document),
    variantGroupId,
  };
}

