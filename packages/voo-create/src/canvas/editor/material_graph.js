/**
 * A deliberately small material node graph. It compiles to a base-colour
 * GLSL expression; scalar nodes read the existing, Motion-animatable shader
 * uniforms so keyed colour/metalness/roughness/exposure still drive the graph.
 */
export const MATERIAL_NODE_TYPES = Object.freeze([
  "color", "texture", "metalness", "roughness", "exposure", "environment", "math",
]);
export const MATERIAL_MATH_OPS = Object.freeze(["add", "multiply", "mix", "clamp"]);

const isId = (value) => typeof value === "string" && value.trim();
const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_]/g, "_");

export function normalizeMaterialGraph(raw) {
  if (!raw || !Array.isArray(raw.nodes)) return null;
  const seen = new Set();
  const nodes = [];
  for (const node of raw.nodes.slice(0, 16)) {
    if (!node || !MATERIAL_NODE_TYPES.includes(node.type)) continue;
    const id = isId(node.id) ? String(node.id).slice(0, 40) : `node-${nodes.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    nodes.push({
      id,
      type: node.type,
      ...(node.type === "color"
        ? { value: /^#[\da-fA-F]{6}$/.test(node.value ?? "") ? node.value : "#ffffff" }
        : {}),
      ...(node.type === "math"
        ? {
            op: MATERIAL_MATH_OPS.includes(node.op) ? node.op : "multiply",
            inputs: (Array.isArray(node.inputs) ? node.inputs : []).slice(0, 3),
          }
        : {}),
    });
  }
  if (!nodes.length) return null;
  const ids = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    if (node.inputs) node.inputs = node.inputs.map((id) => (ids.has(id) ? id : null));
  }
  const output = ids.has(raw.output) ? raw.output : nodes.at(-1).id;
  return { nodes, output };
}

/** GLSL type produced by one node (null when the node cannot compile). */
function outputType(node, types) {
  switch (node?.type) {
    case "color":
    case "texture":
      return "vec4";
    case "metalness":
    case "roughness":
    case "exposure":
      return "float";
    case "environment":
      return "vec3";
    case "math": {
      const a = types.get(node.inputs?.[0]);
      if (!a) return null;
      if (node.op === "mix") return a;
      if (node.op === "clamp") return a;
      const b = types.get(node.inputs?.[1]);
      if (!b) return null;
      if (a === b) return a;
      if (a === "float") return b;
      if (b === "float") return a;
      return null;
    }
    default:
      return null;
  }
}

/**
 * @returns {{ expression: string|null, declarations: string[], colorUniforms: Array<{name:string, value:string}> }}
 */export function compileMaterialGraph(graph) {
  const normalized = normalizeMaterialGraph(graph);
  if (!normalized) return { expression: null, declarations: [], colorUniforms: [] };
  const byId = new Map(normalized.nodes.map((node) => [node.id, node]));
  const types = new Map();
  for (const node of normalized.nodes) types.set(node.id, outputType(node, types));
  const cache = new Map();
  const visiting = new Set();
  const colorUniforms = normalized.nodes
    .filter((node) => node.type === "color")
    .map((node) => ({ name: `uMatColor_${safeId(node.id)}`, value: node.value }));
  const declarations = colorUniforms.map((uniform) => `uniform vec4 ${uniform.name};`);

  function compile(id) {
    if (!id || !byId.has(id)) return null;
    if (cache.has(id)) return cache.get(id);
    if (visiting.has(id)) return null;
    visiting.add(id);
    const node = byId.get(id);
    let expression = null;
    switch (node.type) {
      case "color":
        expression = `uMatColor_${safeId(node.id)}`;
        break;
      case "texture":
        expression = "(uHasBaseColorMap > 0.5 ? texture(uBaseColorMap, vUV) : vec4(1.0))";
        break;
      case "metalness":
        expression = "uMetallicFactor";
        break;
      case "roughness":
        expression = "uRoughnessFactor";
        break;
      case "exposure":
        expression = "max(uExposure, 0.05)";
        break;
      case "environment":
        expression = "vec3(uEnvWarm)";
        break;
      case "math": {
        const a = compile(node.inputs?.[0]);
        const b = compile(node.inputs?.[1]);
        const c = compile(node.inputs?.[2]);
        if (a && b) {
          if (node.op === "add") expression = `(${a} + ${b})`;
          else if (node.op === "multiply") expression = `(${a} * ${b})`;
          else if (node.op === "mix" && c) expression = `mix(${a}, ${b}, ${c})`;
          else if (node.op === "clamp") expression = `clamp(${a}, 0.0, 1.0)`;
        }
        break;
      }
      default:
        break;
    }
    visiting.delete(id);
    cache.set(id, expression);
    return expression;
  }

  const expression = compile(normalized.output);
  return { expression, declarations, colorUniforms };
}

/** Human-readable problems, shared by the editor and the agent surface. */
export function validateMaterialGraph(graph) {
  const normalized = normalizeMaterialGraph(graph);
  if (!normalized) return { ok: false, errors: [{ code: "empty" }] };
  const byId = new Map(normalized.nodes.map((node) => [node.id, node]));
  const errors = [];
  if (!byId.has(normalized.output)) errors.push({ code: "noOutput" });
  for (const node of normalized.nodes) {
    if (node.type !== "math") continue;
    const needed = node.op === "mix" ? 3 : node.op === "clamp" ? 1 : 2;
    const inputs = node.inputs ?? [];
    for (let index = 0; index < needed; index += 1) {
      if (!inputs[index] || !byId.has(inputs[index])) {
        errors.push({ code: "missingInput", nodeId: node.id });
        break;
      }
    }
  }
  const visiting = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (!id || visited.has(id)) return;
    if (visiting.has(id)) {
      errors.push({ code: "cycle", nodeId: id });
      return;
    }
    visiting.add(id);
    for (const input of byId.get(id)?.inputs ?? []) visit(input);
    visiting.delete(id);
    visited.add(id);
  };
  for (const node of normalized.nodes) visit(node.id);
  if (!errors.length && compileMaterialGraph(normalized).expression === null) {
    errors.push({ code: "uncompilable" });
  }
  return { ok: errors.length === 0, errors };
}
