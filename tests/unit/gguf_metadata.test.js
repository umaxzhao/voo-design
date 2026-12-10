import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  llmShapeFromGgufMetadata,
  readGgufMetadata,
  validateGgufFile,
} from "../../electron/gguf_metadata.js";

const cleanups = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function u32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}
function u64(value) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}
function str(value) {
  const bytes = Buffer.from(value, "utf8");
  return Buffer.concat([u64(bytes.length), bytes]);
}
function scalar(type, value) {
  if (type === 8) return str(value);
  if (type === 4) return u32(value);
  if (type === 10) return u64(value);
  if (type === 11) {
    const buffer = Buffer.alloc(8);
    buffer.writeBigInt64LE(BigInt(value));
    return buffer;
  }
  if (type === 12) {
    const buffer = Buffer.alloc(8);
    buffer.writeDoubleLE(value);
    return buffer;
  }
  throw new Error(`unsupported test type ${type}`);
}

function writeGguf(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-gguf-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "model.gguf");
  const header = Buffer.concat([Buffer.from("GGUF"), u32(3), u64(0), u64(entries.length)]);
  const body = entries.map(([key, type, value]) =>
    Buffer.concat([str(key), u32(type), scalar(type, value)]),
  );
  // One string array entry after the scalars: the reader must skip it.
  const array = Buffer.concat([
    str("tokenizer.ggml.tokens"),
    u32(9),
    u32(8),
    u64(2),
    str("hello"),
    str("world"),
  ]);
  fs.writeFileSync(file, Buffer.concat([header, ...body, array]));
  return file;
}

describe("GGUF metadata reader", () => {
  it("reads scalars, skips arrays and derives the LLM KV shape", () => {
    const file = writeGguf([
      ["general.architecture", 8, "qwen3"],
      ["qwen3.block_count", 4, 36],
      ["qwen3.attention.head_count", 4, 32],
      ["qwen3.attention.head_count_kv", 4, 8],
      ["qwen3.attention.key_length", 4, 128],
      ["qwen3.attention.value_length", 4, 128],
      ["qwen3.embedding_length", 4, 2560],
      ["qwen3.context_length", 4, 40960],
      ["qwen3.some_uint64", 10, 42],
      ["qwen3.some_int64", 11, -7],
      ["qwen3.some_float64", 12, 1.5],
    ]);
    const metadata = readGgufMetadata(file);
    expect(metadata["general.architecture"]).toBe("qwen3");
    expect(metadata["qwen3.block_count"]).toBe(36);
    expect(metadata["qwen3.some_uint64"]).toBe(42);
    expect(metadata["qwen3.some_int64"]).toBe(-7);
    expect(metadata["qwen3.some_float64"]).toBe(1.5);
    expect(metadata["tokenizer.ggml.tokens"]).toBeUndefined();
    expect(llmShapeFromGgufMetadata(metadata)).toEqual({
      architecture: "qwen3",
      layers: 36,
      kvHeads: 8,
      keyLength: 128,
      valueLength: 128,
      trainedContext: 40960,
    });
  });

  it("derives the head dim from embedding length when key length is absent", () => {
    const file = writeGguf([
      ["general.architecture", 8, "llama"],
      ["llama.block_count", 4, 28],
      ["llama.attention.head_count", 4, 32],
      ["llama.attention.head_count_kv", 4, 8],
      ["llama.embedding_length", 4, 4096],
    ]);
    expect(llmShapeFromGgufMetadata(readGgufMetadata(file))).toMatchObject({
      layers: 28,
      kvHeads: 8,
      keyLength: 128,
      valueLength: 128,
    });
  });

  it("rejects non-GGUF files", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-gguf-bad-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "bad.gguf");
    fs.writeFileSync(file, "not a gguf");
    expect(() => readGgufMetadata(file)).toThrow(/Not a GGUF/);
  });
});

describe("GGUF integrity check", () => {
  it("accepts a well-formed header", () => {
    const file = writeGguf([
      ["general.architecture", 8, "qwen3"],
      ["qwen3.block_count", 4, 36],
    ]);
    expect(validateGgufFile(file)).toMatchObject({ ok: true, version: 3, tensorCount: 0 });
  });

  it("rejects a corrupted header whose byte length is unchanged", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-gguf-corrupt-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "corrupt.gguf");
    const header = Buffer.alloc(24);
    header.write("GGUF", 0, "ascii");
    header.writeUInt32LE(3, 4);
    header.writeBigUInt64LE(0n, 8); // no tensors: valid
    header.writeBigUInt64LE(0n, 16);
    fs.writeFileSync(file, header);
    expect(validateGgufFile(file)).toMatchObject({ ok: true, tensorCount: 0 });

    // Same length, but the tensor count now claims a table that is not there.
    header.writeBigUInt64LE(1n, 8);
    fs.writeFileSync(file, header);
    const result = validateGgufFile(file);
    expect(result.ok).toBe(false);
    expect(result.code).toBe("gguf_header_truncated");
    expect(result.message).toContain("truncated");
  });

  it("rejects a file with a bad magic", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-gguf-magic-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "bad.gguf");
    fs.writeFileSync(file, Buffer.alloc(32, 7));
    expect(validateGgufFile(file)).toMatchObject({ ok: false, code: "gguf_bad_magic" });
  });
});
