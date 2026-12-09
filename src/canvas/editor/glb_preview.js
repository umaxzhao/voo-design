/**
 * Zero-dependency binary glTF 2.0 (.glb) mesh parser and real-time 3D preview
 * renderer (WebGL2 primary with shaded Canvas2D fallback).
 *
 * Keeps full GLB fidelity in IndexedDB while rendering crisp shaded 3D views
 * directly onto editor canvas layers and interactive orbit previews.
 */

const COMPONENT_SIZE = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

const TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
};

function readAccessor(json, binBytes, accessorIndex) {
  const accessor = json.accessors?.[accessorIndex];
  if (!accessor) return null;
  const view = json.bufferViews?.[accessor.bufferView];
  if (!view) return null;
  const numComp = TYPE_COMPONENTS[accessor.type] ?? 1;
  const compSize = COMPONENT_SIZE[accessor.componentType];
  if (!compSize) return null;

  const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride && view.byteStride > 0 ? view.byteStride : numComp * compSize;
  const count = accessor.count ?? 0;
  const dataView = new DataView(binBytes.buffer, binBytes.byteOffset, binBytes.byteLength);

  if (accessor.componentType === 5126) {
    const out = new Float32Array(count * numComp);
    for (let i = 0; i < count; i += 1) {
      const row = baseOffset + i * stride;
      for (let c = 0; c < numComp; c += 1) {
        out[i * numComp + c] = dataView.getFloat32(row + c * 4, true);
      }
    }
    return out;
  }

  const out = new Uint32Array(count * numComp);
  for (let i = 0; i < count; i += 1) {
    const row = baseOffset + i * stride;
    for (let c = 0; c < numComp; c += 1) {
      const off = row + c * compSize;
      if (accessor.componentType === 5121) out[i * numComp + c] = dataView.getUint8(off);
      else if (accessor.componentType === 5123) out[i * numComp + c] = dataView.getUint16(off, true);
      else if (accessor.componentType === 5125) out[i * numComp + c] = dataView.getUint32(off, true);
      else if (accessor.componentType === 5122) out[i * numComp + c] = dataView.getInt16(off, true);
      else out[i * numComp + c] = dataView.getInt8(off);
    }
  }
  return out;
}

/**
 * Parses a binary `.glb` buffer into normalized triangle positions + normals.
 */
export function parseGlbMesh(buffer) {
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : new Uint8Array(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
  if (bytes.byteLength < 20) throw new Error("Invalid GLB: too short");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error("Invalid GLB header");
  }

  let offset = 12;
  let json = null;
  let binBytes = null;
  while (offset + 8 <= bytes.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    const chunkEnd = Math.min(bytes.byteLength, chunkStart + chunkLen);
    if (chunkType === 0x4e4f534a && !json) {
      const text = new TextDecoder("utf-8").decode(bytes.subarray(chunkStart, chunkEnd));
      json = JSON.parse(text);
    } else if (chunkType === 0x004e4942 && !binBytes) {
      binBytes = bytes.subarray(chunkStart, chunkEnd);
    }
    offset = chunkStart + chunkLen;
  }

  if (!json || !binBytes) throw new Error("GLB missing JSON or BIN chunk");

  const rawPositions = [];
  const rawIndices = [];
  let vertexOffset = 0;

  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const posIdx = prim.attributes?.POSITION;
      if (posIdx === undefined) continue;
      const pos = readAccessor(json, binBytes, posIdx);
      if (!pos || pos.length < 9) continue;
      const vertCount = Math.floor(pos.length / 3);
      rawPositions.push(pos);

      if (prim.indices !== undefined) {
        const idx = readAccessor(json, binBytes, prim.indices);
        if (idx && idx.length >= 3) {
          const shifted = new Uint32Array(idx.length);
          for (let i = 0; i < idx.length; i += 1) shifted[i] = idx[i] + vertexOffset;
          rawIndices.push(shifted);
        }
      } else {
        const seq = new Uint32Array(vertCount);
        for (let i = 0; i < vertCount; i += 1) seq[i] = vertexOffset + i;
        rawIndices.push(seq);
      }
      vertexOffset += vertCount;
    }
  }

  if (vertexOffset === 0) throw new Error("GLB contains no geometry");

  const positions = new Float32Array(vertexOffset * 3);
  let posCursor = 0;
  for (const part of rawPositions) {
    positions.set(part, posCursor);
    posCursor += part.length;
  }

  let totalIndices = 0;
  for (const part of rawIndices) totalIndices += part.length;
  const indices = new Uint32Array(totalIndices);
  let idxCursor = 0;
  for (const part of rawIndices) {
    indices.set(part, idxCursor);
    idxCursor += part.length;
  }

  // Normalize mesh to centered unit bounding sphere.
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-5);
  const invScale = 1.65 / extent;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] - cx) * invScale;
    positions[i + 1] = (positions[i + 1] - cy) * invScale;
    positions[i + 2] = (positions[i + 2] - cz) * invScale;
  }

  // Compute smooth vertex normals for crisp clay/studio shading.
  const normals = new Float32Array(positions.length);
  const triCount = Math.floor(indices.length / 3);
  for (let t = 0; t < triCount; t += 1) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    if (i0 + 2 >= positions.length || i1 + 2 >= positions.length || i2 + 2 >= positions.length) {
      continue;
    }
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }

  return {
    positions,
    normals,
    indices,
    vertexCount: vertexOffset,
    faceCount: triCount,
  };
}

function hexToRgb(hex) {
  const clean = /^#([\da-fA-F]{6})$/.exec(hex || "")?.[1] ?? "d4d4d8";
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4EulerXYZ(rx, ry, rz, scale = 1) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  const mX = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const mY = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  const mZ = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const mS = new Float32Array([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1]);
  return mat4Multiply(mat4Multiply(mY, mX), mat4Multiply(mZ, mS));
}

const VERT_SRC = `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aNorm;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vNormal;
out vec3 vWorldPos;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  gl_Position = uViewProj * world;
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
uniform vec3 uColor;
uniform vec3 uCameraPos;
uniform float uExposure;
uniform float uRoughness;
uniform float uMetalness;
uniform float uEnvWarm;
out vec4 fragColor;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  if (!gl_FrontFacing) N = -N;

  vec3 keyDir = normalize(vec3(0.65, 0.85, 0.6));
  vec3 fillDir = normalize(vec3(-0.75, 0.25, 0.45));
  vec3 rimDir = normalize(vec3(0.0, 0.4, -0.9));

  float keyDiff = max(dot(N, keyDir), 0.0);
  float fillDiff = max(dot(N, fillDir), 0.0) * 0.42;
  float hemi = 0.5 + 0.5 * N.y;
  vec3 skyCol = mix(vec3(0.24, 0.26, 0.30), vec3(0.95, 0.94, 0.92), uEnvWarm);
  vec3 groundCol = vec3(0.14, 0.14, 0.16);
  vec3 ambient = mix(groundCol, skyCol, hemi) * 0.45;

  vec3 H = normalize(keyDir + V);
  float shininess = mix(96.0, 8.0, clamp(uRoughness, 0.05, 1.0));
  float spec = pow(max(dot(N, H), 0.0), shininess) * mix(0.22, 0.85, uMetalness);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * max(dot(N, rimDir) * 0.5 + 0.5, 0.0) * 0.35;

  vec3 lit = uColor * (ambient + keyDiff * 0.88 + fillDiff) + vec3(spec + rim);
  lit *= max(uExposure, 0.05);
  lit = lit / (lit + vec3(1.0));
  lit = pow(lit, vec3(1.0 / 2.2));
  fragColor = vec4(lit, 1.0);
}`;

let sharedGl = null;
let sharedProgram = null;
let sharedCanvas = null;
const meshBuffers = new WeakMap();

function buffersFor(gl, mesh) {
  const cached = meshBuffers.get(mesh);
  if (cached && cached.gl === gl) return cached;
  if (cached) {
    cached.gl.deleteBuffer(cached.posBuf);
    cached.gl.deleteBuffer(cached.normBuf);
    cached.gl.deleteBuffer(cached.idxBuf);
  }
  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
  const normBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  const next = { gl, posBuf, normBuf, idxBuf };
  meshBuffers.set(mesh, next);
  return next;
}

/** Delete the cached GPU buffers when a model layer is pruned. */
export function releaseGlbMeshBuffers(mesh) {
  const cached = mesh ? meshBuffers.get(mesh) : null;
  if (!cached) return;
  cached.gl.deleteBuffer(cached.posBuf);
  cached.gl.deleteBuffer(cached.normBuf);
  cached.gl.deleteBuffer(cached.idxBuf);
  meshBuffers.delete(mesh);
}

function ensureSharedWebGL() {
  if (typeof document === "undefined") return null;
  if (sharedGl && !sharedGl.isContextLost()) {
    return { gl: sharedGl, program: sharedProgram, canvas: sharedCanvas };
  }
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return null;

  const compile = (type, src) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  sharedGl = gl;
  sharedProgram = program;
  sharedCanvas = canvas;
  return { gl, program, canvas };
}

function renderCanvas2DFallback(mesh, targetCanvas, opts) {
  const ctx = targetCanvas.getContext?.("2d");
  if (!ctx) return false;
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  ctx.clearRect(0, 0, w, h);

  const rx = degToRad(opts.rotation?.x ?? 14);
  const ry = degToRad((opts.rotation?.y ?? -28) + (opts.camera?.azimuth ?? 32));
  const rz = degToRad(opts.rotation?.z ?? 0);
  const scale = (opts.scale ?? 1) * Math.min(w, h) * 0.34;
  const cx = w * 0.5;
  const cy = h * 0.5;

  const modelMat = mat4EulerXYZ(rx, ry, rz, 1);
  const { positions, indices, faceCount } = mesh;
  const maxDrawTris = 4000;
  const step = Math.max(1, Math.floor(faceCount / maxDrawTris));
  const [cr, cg, cb] = hexToRgb(opts.color);

  const tris = [];
  for (let t = 0; t < faceCount; t += step) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const pts = [i0, i1, i2].map((idx) => {
      const px = positions[idx], py = positions[idx + 1], pz = positions[idx + 2];
      const tx = modelMat[0] * px + modelMat[4] * py + modelMat[8] * pz;
      const ty = modelMat[1] * px + modelMat[5] * py + modelMat[9] * pz;
      const tz = modelMat[2] * px + modelMat[6] * py + modelMat[10] * pz;
      return [tx, ty, tz];
    });
    const ax = pts[1][0] - pts[0][0], ay = pts[1][1] - pts[0][1], az = pts[1][2] - pts[0][2];
    const bx = pts[2][0] - pts[0][0], by = pts[2][1] - pts[0][1], bz = pts[2][2] - pts[0][2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    if (nz <= 0 && !opts.wireframe) continue;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const shade = Math.max(0.18, ((nx * 0.5 + ny * 0.7 + nz * 0.6) / nLen) * 0.7 + 0.35);
    const zAvg = (pts[0][2] + pts[1][2] + pts[2][2]) / 3;
    tris.push({ pts, zAvg, shade });
  }
  tris.sort((a, b) => a.zAvg - b.zAvg);

  for (const tri of tris) {
    ctx.beginPath();
    ctx.moveTo(cx + tri.pts[0][0] * scale, cy - tri.pts[0][1] * scale);
    ctx.lineTo(cx + tri.pts[1][0] * scale, cy - tri.pts[1][1] * scale);
    ctx.lineTo(cx + tri.pts[2][0] * scale, cy - tri.pts[2][1] * scale);
    ctx.closePath();
    if (opts.wireframe) {
      ctx.strokeStyle = "rgba(167,255,212,0.55)";
      ctx.lineWidth = 0.75;
      ctx.stroke();
    } else {
      const r = Math.min(255, Math.round(cr * 255 * tri.shade));
      const g = Math.min(255, Math.round(cg * 255 * tri.shade));
      const b = Math.min(255, Math.round(cb * 255 * tri.shade));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fill();
    }
  }
  return true;
}

/**
 * Renders a parsed GLB mesh onto `targetCanvas` using WebGL2 (with Canvas2D
 * fallback in headless environments).
 */
export function renderGlbMeshToCanvas(mesh, targetCanvas, modelOptions = {}) {
  if (!mesh || !targetCanvas) return false;
  const width = Math.max(32, Math.min(1024, Math.round(targetCanvas.width || 360)));
  const height = Math.max(32, Math.min(1024, Math.round(targetCanvas.height || 360)));
  if (targetCanvas.width !== width) targetCanvas.width = width;
  if (targetCanvas.height !== height) targetCanvas.height = height;

  const glState = ensureSharedWebGL();
  if (!glState) {
    return renderCanvas2DFallback(mesh, targetCanvas, modelOptions);
  }

  const { gl, program, canvas: glCanvas } = glState;
  if (glCanvas.width !== width) glCanvas.width = width;
  if (glCanvas.height !== height) glCanvas.height = height;

  gl.viewport(0, 0, width, height);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(program);

  const { posBuf, normBuf, idxBuf } = buffersFor(gl, mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  const posLoc = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
  const normLoc = gl.getAttribLocation(program, "aNorm");
  gl.enableVertexAttribArray(normLoc);
  gl.vertexAttribPointer(normLoc, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);

  const cam = modelOptions.camera ?? {};
  const az = degToRad(cam.azimuth ?? 32);
  const el = degToRad(cam.elevation ?? 18);
  const dist = Math.max(0.5, cam.distance ?? 3.3);
  const fov = degToRad(cam.fov ?? 40);
  const eye = [
    dist * Math.cos(el) * Math.sin(az),
    dist * Math.sin(el),
    dist * Math.cos(el) * Math.cos(az),
  ];

  const rot = modelOptions.rotation ?? {};
  const modelMat = mat4EulerXYZ(
    degToRad(rot.x ?? 14),
    degToRad(rot.y ?? -28),
    degToRad(rot.z ?? 0),
    modelOptions.scale ?? 1,
  );
  const viewMat = mat4LookAt(eye, [0, 0, 0], [0, 1, 0]);
  const projMat = mat4Perspective(fov, width / height, 0.05, 100);
  const viewProj = mat4Multiply(projMat, viewMat);

  gl.uniformMatrix4fv(gl.getUniformLocation(program, "uModel"), false, modelMat);
  gl.uniformMatrix4fv(gl.getUniformLocation(program, "uViewProj"), false, viewProj);
  gl.uniform3fv(gl.getUniformLocation(program, "uColor"), hexToRgb(modelOptions.color));
  gl.uniform3fv(gl.getUniformLocation(program, "uCameraPos"), eye);
  gl.uniform1f(gl.getUniformLocation(program, "uExposure"), modelOptions.exposure ?? 1.0);
  gl.uniform1f(gl.getUniformLocation(program, "uRoughness"), modelOptions.roughness ?? 0.68);
  gl.uniform1f(gl.getUniformLocation(program, "uMetalness"), modelOptions.metalness ?? 0.12);
  gl.uniform1f(
    gl.getUniformLocation(program, "uEnvWarm"),
    modelOptions.environment === "neutral" ? 0.3 : 0.85,
  );

  gl.drawElements(
    modelOptions.wireframe ? gl.LINES : gl.TRIANGLES,
    mesh.indices.length,
    gl.UNSIGNED_INT,
    0,
  );

  const dstCtx = targetCanvas.getContext?.("2d");
  if (!dstCtx) return false;
  dstCtx.clearRect(0, 0, width, height);
  dstCtx.drawImage(glCanvas, 0, 0, width, height);
  return true;
}
