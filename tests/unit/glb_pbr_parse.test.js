import { describe, expect, it } from "vitest";
import { parseGlbMesh } from "../../src/canvas/editor/glb_preview.js";

function buildGlb() {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const imageBytes = new Uint8Array([137, 80, 78, 71]);
  const parts = [positions, normals, uvs, indices, imageBytes];
  const lengths = parts.map((part) => part.byteLength);
  const offsets = lengths.map((_, index) => lengths.slice(0, index).reduce((a, b) => a + b, 0));
  const bin = new Uint8Array(lengths.reduce((a, b) => a + b, 0));
  parts.forEach((part, index) =>
    bin.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offsets[index]),
  );
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
        indices: 3,
        material: 0,
      }],
    }],
    materials: [{
      pbrMetallicRoughness: {
        baseColorFactor: [0.5, 0.25, 0.75, 1],
        metallicFactor: 0.3,
        roughnessFactor: 0.7,
        baseColorTexture: { index: 0 },
      },
      normalTexture: { index: 0 },
      alphaMode: "MASK",
      alphaCutoff: 0.4,
      doubleSided: true,
    }],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ bufferView: 4, mimeType: "image/png" }],
    samplers: [{ wrapS: 33071, wrapT: 33071, magFilter: 9728, minFilter: 9728 }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: lengths[0] },
      { buffer: 0, byteOffset: offsets[1], byteLength: lengths[1] },
      { buffer: 0, byteOffset: offsets[2], byteLength: lengths[2] },
      { buffer: 0, byteOffset: offsets[3], byteLength: lengths[3] },
      { buffer: 0, byteOffset: offsets[4], byteLength: lengths[4] },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR" },
    ],
  };
  let jsonText = JSON.stringify(json);
  while (jsonText.length % 4) jsonText += " ";
  const total = 12 + 8 + jsonText.length + 8 + bin.length;
  const glb = new Uint8Array(total);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonText.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  for (let i = 0; i < jsonText.length; i += 1) glb[20 + i] = jsonText.charCodeAt(i);
  const binStart = 20 + jsonText.length;
  view.setUint32(binStart, bin.length, true);
  view.setUint32(binStart + 4, 0x004e4942, true);
  glb.set(bin, binStart + 8);
  return glb;
}

describe("GLB PBR parsing", () => {
  it("keeps source normals, UVs, materials, textures, alpha and double-sided flags", () => {
    const mesh = parseGlbMesh(buildGlb());
    expect(mesh.vertexCount).toBe(4);
    expect(mesh.normals.slice(0, 3)).toEqual(new Float32Array([0, 0, 1]));
    expect(mesh.uvs.slice(0, 4)).toEqual(new Float32Array([0, 1, 1, 1]));
    expect(mesh.groups).toEqual([{ materialIndex: 0, indexOffset: 0, indexCount: 6 }]);
    expect(mesh.materials[0]).toMatchObject({
      baseColorFactor: [0.5, 0.25, 0.75, 1],
      metallicFactor: 0.3,
      roughnessFactor: 0.7,
      baseColorTexture: 0,
      normalTexture: 0,
      alphaMode: "MASK",
      alphaCutoff: 0.4,
      doubleSided: true,
    });
    expect(mesh.textures[0]).toEqual({ image: 0, sampler: 0 });
    expect(mesh.images[0].mimeType).toBe("image/png");
    expect([...mesh.images[0].bytes]).toEqual([137, 80, 78, 71]);
  });
});
