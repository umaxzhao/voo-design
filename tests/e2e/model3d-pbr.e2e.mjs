/**
 * Real GLB PBR + HDRI + GPU cache regression. Runs the actual WebGL preview
 * path in Chromium; skips texture-pixel assertions only if WebGL2 is absent.
 */
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const {
      parseGlbMesh,
      decodeGlbTextures,
      renderGlbMeshToCanvas,
      releaseGlbMeshBuffers,
      glbBufferCacheSize,
    } = await import("/src/canvas/editor/glb_preview.js");
    const makePng = async (width, height, paint) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      paint(canvas.getContext("2d"), width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      return new Uint8Array(await blob.arrayBuffer());
    };
    const basePng = await makePng(2, 1, (ctx) => {
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 1, 1);
      ctx.clearRect(1, 0, 1, 1);
    });
    const flatNormal = await makePng(1, 1, (ctx) => { ctx.fillStyle = "#8080ff"; ctx.fillRect(0, 0, 1, 1); });
    const strongNormal = await makePng(1, 1, (ctx) => { ctx.fillStyle = "#ff8080"; ctx.fillRect(0, 0, 1, 1); });
    const mrDark = await makePng(1, 1, (ctx) => { ctx.fillStyle = "#00ff00"; ctx.fillRect(0, 0, 1, 1); });
    const mrBright = await makePng(1, 1, (ctx) => { ctx.fillStyle = "#ffff00"; ctx.fillRect(0, 0, 1, 1); });

    const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    const images = [basePng, flatNormal, mrDark, strongNormal, mrBright];
    const parts = [positions, normals, uvs, indices, ...images];
    const lengths = parts.map((part) => part.byteLength);
    const offsets = lengths.map((_, index) => lengths.slice(0, index).reduce((a, b) => a + b, 0));
    const bin = new Uint8Array(lengths.reduce((a, b) => a + b, 0));
    parts.forEach((part, index) => bin.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offsets[index]));
    const json = {
      asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
      materials: [{
        pbrMetallicRoughness: {
          baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 },
          metallicFactor: 1, roughnessFactor: 1, metallicRoughnessTexture: { index: 2 },
        },
        normalTexture: { index: 1 }, alphaMode: "BLEND", doubleSided: true,
      }],
      textures: images.map((_, index) => ({ source: index, sampler: 0 })),
      images: images.map((_, index) => ({ bufferView: 4 + index, mimeType: "image/png" })),
      samplers: [{ wrapS: 33071, wrapT: 33071, magFilter: 9728, minFilter: 9728 }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: parts.map((_, index) => ({ buffer: 0, byteOffset: offsets[index], byteLength: lengths[index] })),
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
    view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
    view.setUint32(12, jsonText.length, true); view.setUint32(16, 0x4e4f534a, true);
    for (let i = 0; i < jsonText.length; i += 1) glb[20 + i] = jsonText.charCodeAt(i);
    const binStart = 20 + jsonText.length;
    view.setUint32(binStart, bin.length, true); view.setUint32(binStart + 4, 0x004e4942, true);
    glb.set(bin, binStart + 8);

    const mesh = parseGlbMesh(glb);
    await decodeGlbTextures(mesh);
    const target = document.createElement("canvas");
    target.width = 200; target.height = 200;
    const render = (options = {}) => {
      renderGlbMeshToCanvas(mesh, target, {
        camera: { azimuth: 0, elevation: 0, distance: 3.3, fov: 40 },
        rotation: { x: 0, y: 0, z: 0 }, environment: "neutral", ...options,
      });
      const data = target.getContext("2d").getImageData(0, 0, 200, 200).data;
      let hash = 2166136261, lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = Math.imul(hash ^ data[i] ^ data[i + 1] ^ data[i + 2] ^ data[i + 3], 16777619) >>> 0;
        if (data[i] + data[i + 1] + data[i + 2] > 20) lit += 1;
      }
      const pixel = (x, y) => [...target.getContext("2d").getImageData(x, y, 1, 1).data];
      return { hash, lit, left: pixel(60, 100), right: pixel(140, 100) };
    };

    const base = render();
    const cacheAfterRender = glbBufferCacheSize();
    render();
    const cacheAfterSecond = glbBufferCacheSize();
    releaseGlbMeshBuffers(mesh);
    const cacheAfterRelease = glbBufferCacheSize();
    render();
    const cacheAfterRecreate = glbBufferCacheSize();

    mesh.materials[0].normalTexture = 3;
    const normal = render();
    mesh.materials[0].normalTexture = 1;
    mesh.materials[0].metallicRoughnessTexture = 4;
    const mr = render();
    mesh.materials[0].metallicRoughnessTexture = 2;
    mesh.materials[0].doubleSided = false;
    const singleBack = render({ rotation: { x: 0, y: 180, z: 0 } });
    mesh.materials[0].doubleSided = true;
    const doubleBack = render({ rotation: { x: 0, y: 180, z: 0 } });
    const hdrSource = { hdr: true, width: 2, height: 1, data: new Uint8Array([255, 40, 20, 132, 20, 40, 255, 130]) };
    const envA = render({ environmentSource: hdrSource });
    const envB = render({ environmentSource: hdrSource, camera: { azimuth: 180, elevation: 0, distance: 3.3, fov: 40 } });
    const dim = render({ environmentSource: hdrSource, exposure: 0.4 });
    const bright = render({ environmentSource: hdrSource, exposure: 2.2 });
    return {
      cache: [cacheAfterRender, cacheAfterSecond, cacheAfterRelease, cacheAfterRecreate],
      base, normal, mr, singleBack, doubleBack, envA, envB, dim, bright,
    };
  });

  assert.equal(result.base.left[0] > result.base.left[1], true, `base colour map: ${result.base.left}`);
  assert.equal(result.base.right[3], 0, `alpha blend keeps transparent texels clear: ${result.base.right}`);
  assert.notEqual(result.base.hash, result.normal.hash, "normal map changes shading");
  assert.notEqual(result.normal.hash, result.mr.hash, "metallic-roughness map changes shading");
  assert.equal(result.singleBack.lit, 0, "single-sided backface is culled");
  assert.ok(result.doubleBack.lit > 0, "double-sided backface renders");
  assert.notEqual(result.envA.hash, result.envB.hash, "environment direction changes shading");
  assert.ok(result.bright.left[0] > result.dim.left[0], "exposure raises the rendered energy");
  assert.deepEqual(result.cache, [1, 1, 0, 1], "GPU buffers are reused until released");
  console.log("PASS GLB PBR maps, alpha, double-sided, HDR environment direction/exposure and GPU cache reuse/release");
});
