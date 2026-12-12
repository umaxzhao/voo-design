import { describe, expect, it } from "vitest";
import { compileMaterialGraph, normalizeMaterialGraph, validateMaterialGraph } from "../../src/canvas/editor/material_graph.js";
import { createModel3dNode } from "../../src/canvas/editor/scene_model3d.js";
import { createDocument, deserialiseDocument, serialiseDocument } from "../../src/canvas/editor/scene_model.js";

describe("material node graph", () => {
  it("normalizes nodes, drops unknown types and repairs dangling inputs", () => {
    const graph = normalizeMaterialGraph({
      nodes: [
        { id: "tex", type: "texture" },
        { id: "bad", type: "script" },
        { id: "mix", type: "math", op: "mix", inputs: ["tex", "missing", "tex"] },
        { id: "tex", type: "color", value: "#ff0000" },
      ],
      output: "missing",
    });
    expect(graph.nodes.map((node) => node.id)).toEqual(["tex", "mix"]);
    expect(graph.nodes[1].inputs).toEqual(["tex", null, "tex"]);
    expect(graph.output).toBe("mix");
    expect(normalizeMaterialGraph({ nodes: [] })).toBeNull();
  });

  it("compiles the default graph into a shader expression", () => {
    const graph = normalizeMaterialGraph({
      nodes: [
        { id: "surface", type: "texture" },
        { id: "tint", type: "color", value: "#ff0000" },
        { id: "blend", type: "math", op: "multiply", inputs: ["surface", "tint"] },
      ],
      output: "blend",
    });
    const compiled = compileMaterialGraph(graph);
    expect(compiled.expression).toContain("texture(uBaseColorMap, vUV)");
    expect(compiled.expression).toContain("uMatColor_tint");
    expect(compiled.declarations).toContain("uniform vec4 uMatColor_tint;");
    expect(compiled.colorUniforms).toEqual([{ name: "uMatColor_tint", value: "#ff0000" }]);
  });

  it("composes scalar motion uniforms through math nodes", () => {
    const graph = normalizeMaterialGraph({
      nodes: [
        { id: "metal", type: "metalness" },
        { id: "rough", type: "roughness" },
        { id: "expo", type: "exposure" },
        { id: "tone", type: "math", op: "multiply", inputs: ["metal", "rough"] },
        { id: "out", type: "math", op: "mix", inputs: ["tone", "expo", "rough"] },
      ],
      output: "out",
    });
    const compiled = compileMaterialGraph(graph);
    expect(compiled.expression).toContain("uMetallicFactor");
    expect(compiled.expression).toContain("uRoughnessFactor");
    expect(compiled.expression).toContain("max(uExposure, 0.05)");
    expect(compiled.expression).toContain("mix(");
  });

  it("reports cycles, missing inputs and an uncompilable output", () => {
    const cycle = normalizeMaterialGraph({
      nodes: [
        { id: "a", type: "math", op: "multiply", inputs: ["b"] },
        { id: "b", type: "math", op: "multiply", inputs: ["a"] },
      ],
      output: "a",
    });
    expect(validateMaterialGraph(cycle).errors.some((error) => error.code === "cycle")).toBe(true);
    expect(validateMaterialGraph({ nodes: [{ id: "m", type: "math", op: "multiply", inputs: [null, null] }], output: "m" }).errors.some((error) => error.code === "missingInput")).toBe(true);
    expect(validateMaterialGraph(null)).toEqual({ ok: false, errors: [{ code: "empty" }] });
  });

  it("survives document serialisation", () => {
    const graph = { nodes: [{ id: "tint", type: "color", value: "#ff8000" }], output: "tint" };
    const node = createModel3dNode({ box: { x: 0, y: 0, width: 200, height: 200 }, model: { materialGraph: graph } });
    const doc = { ...createDocument(600, 400), nodes: [node] };
    const round = deserialiseDocument(serialiseDocument(doc));
    expect(round.nodes[0].model.materialGraph).toEqual(normalizeMaterialGraph(graph));
  });

  it("returns no expression for a cycle or empty graph", () => {
    const cycle = normalizeMaterialGraph({
      nodes: [
        { id: "a", type: "math", op: "multiply", inputs: ["b"] },
        { id: "b", type: "math", op: "multiply", inputs: ["a"] },
      ],
      output: "a",
    });
    expect(compileMaterialGraph(cycle).expression).toBeNull();
    expect(compileMaterialGraph(null).expression).toBeNull();
  });
});
