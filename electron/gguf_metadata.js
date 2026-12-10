/**
 * Minimal GGUF metadata reader (Node).
 *
 * Only the header key/value table is read, and only scalars are materialised:
 * tokenizer arrays are skipped, so opening a multi-GB model costs a few small
 * reads. Used to derive the KV-cache shape (layers, KV heads, head dims).
 */
import fs from "node:fs";

const GGUF_MAGIC = "GGUF";

const GGUF_TYPE = Object.freeze({
  UINT8: 0,
  INT8: 1,
  UINT16: 2,
  INT16: 3,
  UINT32: 4,
  INT32: 5,
  FLOAT32: 6,
  BOOL: 7,
  STRING: 8,
  ARRAY: 9,
  UINT64: 10,
  INT64: 11,
  FLOAT64: 12,
});

const SCALAR_SIZES = Object.freeze({
  [GGUF_TYPE.UINT8]: 1,
  [GGUF_TYPE.INT8]: 1,
  [GGUF_TYPE.UINT16]: 2,
  [GGUF_TYPE.INT16]: 2,
  [GGUF_TYPE.UINT32]: 4,
  [GGUF_TYPE.INT32]: 4,
  [GGUF_TYPE.FLOAT32]: 4,
  [GGUF_TYPE.BOOL]: 1,
  [GGUF_TYPE.UINT64]: 8,
  [GGUF_TYPE.INT64]: 8,
  [GGUF_TYPE.FLOAT64]: 8,
});

function createReader(fd, fileSize = Infinity) {
  let offset = 0;
  const read = (length) => {
    if (offset + length > fileSize) {
      throw Object.assign(
        new Error(
          `GGUF header is truncated: needs ${length} bytes at offset ${offset}, file is ${fileSize} bytes`,
        ),
        { code: "gguf_header_truncated" },
      );
    }
    const buffer = Buffer.alloc(length);
    const readBytes = fs.readSync(fd, buffer, 0, length, offset);
    if (readBytes !== length) {
      throw Object.assign(
        new Error(`GGUF read stopped at ${offset + readBytes} of ${fileSize} bytes`),
        { code: "gguf_header_truncated" },
      );
    }
    offset += readBytes;
    return buffer;
  };
  return {
    read,
    skip: (length) => {
      offset += length;
    },
    readU32: () => read(4).readUInt32LE(0),
    readU64: () => Number(read(8).readBigUInt64LE(0)),
    readString: () => {
      const length = Number(read(8).readBigUInt64LE(0));
      return read(length).toString("utf8");
    },
    get offset() {
      return offset;
    },
  };
}

function readScalar(reader, type) {
  switch (type) {
    case GGUF_TYPE.UINT8:
      return reader.read(1).readUInt8(0);
    case GGUF_TYPE.INT8:
      return reader.read(1).readInt8(0);
    case GGUF_TYPE.UINT16:
      return reader.read(2).readUInt16LE(0);
    case GGUF_TYPE.INT16:
      return reader.read(2).readInt16LE(0);
    case GGUF_TYPE.UINT32:
      return reader.read(4).readUInt32LE(0);
    case GGUF_TYPE.INT32:
      return reader.read(4).readInt32LE(0);
    case GGUF_TYPE.FLOAT32:
      return reader.read(4).readFloatLE(0);
    case GGUF_TYPE.BOOL:
      return reader.read(1).readUInt8(0) !== 0;
    case GGUF_TYPE.STRING:
      return reader.readString();
    case GGUF_TYPE.UINT64:
      return Number(reader.read(8).readBigUInt64LE(0));
    case GGUF_TYPE.INT64:
      return Number(reader.read(8).readBigInt64LE(0));
    case GGUF_TYPE.FLOAT64:
      return reader.read(8).readDoubleLE(0);
    default:
      throw new Error(`Unsupported GGUF scalar type ${type}`);
  }
}

function skipArray(reader, elementType, count) {
  if (elementType === GGUF_TYPE.STRING) {
    for (let i = 0; i < count; i += 1) {
      const length = Number(reader.read(8).readBigUInt64LE(0));
      reader.skip(length);
    }
    return;
  }
  if (elementType === GGUF_TYPE.ARRAY) throw new Error("Nested GGUF arrays are not supported");
  const size = SCALAR_SIZES[elementType];
  if (!size) throw new Error(`Unsupported GGUF array element type ${elementType}`);
  reader.skip(size * count);
}

/**
 * Reads the GGUF metadata table. Optionally stops once every prefix in
 * `wantedPrefixes` has a matching key, which keeps model opening cheap.
 */
export function readGgufMetadata(filePath, { wantedPrefixes = null } = {}) {
  const fd = fs.openSync(filePath, "r");
  try {
    const reader = createReader(fd, fs.fstatSync(fd).size);
    const magic = reader.read(4).toString("ascii");
    if (magic !== GGUF_MAGIC) throw new Error(`Not a GGUF file: ${filePath}`);
    const version = reader.readU32();
    if (version < 2) throw new Error(`Unsupported GGUF version ${version}`);
    reader.read(8); // tensor count
    const kvCount = reader.readU64();
    const metadata = {};
    const wanted = Array.isArray(wantedPrefixes) ? [...wantedPrefixes] : null;
    for (let index = 0; index < kvCount; index += 1) {
      const key = reader.readString();
      const type = reader.readU32();
      if (type === GGUF_TYPE.ARRAY) {
        const elementType = reader.readU32();
        const count = reader.readU64();
        skipArray(reader, elementType, count);
      } else {
        metadata[key] = readScalar(reader, type);
      }
      if (wanted) {
        for (let i = wanted.length - 1; i >= 0; i -= 1) {
          if (key.startsWith(wanted[i])) wanted.splice(i, 1);
        }
        if (wanted.length === 0) break;
      }
    }
    return metadata;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Cheap post-download integrity check: the magic/version must be valid and
 * the file must be long enough for the metadata table and every tensor info
 * record it declares. Catches corruption that keeps the byte length intact.
 */
export function validateGgufFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const fileSize = fs.fstatSync(fd).size;
    const reader = createReader(fd, fileSize);
    const magic = reader.read(4).toString("ascii");
    if (magic !== GGUF_MAGIC) {
      return { ok: false, code: "gguf_bad_magic", message: `not a GGUF file (magic ${JSON.stringify(magic)})` };
    }
    const version = reader.readU32();
    if (version < 2 || version > 3) {
      return { ok: false, code: "gguf_unsupported_version", message: `unsupported GGUF version ${version}` };
    }
    const tensorCount = Number(reader.read(8).readBigUInt64LE(0));
    const kvCount = Number(reader.read(8).readBigUInt64LE(0));
    if (tensorCount > 1_000_000 || kvCount > 1_000_000) {
      return { ok: false, code: "gguf_header_invalid", message: `implausible header counts (${tensorCount} tensors, ${kvCount} metadata)` };
    }
    for (let index = 0; index < kvCount; index += 1) {
      reader.readString();
      const type = reader.readU32();
      if (type === GGUF_TYPE.ARRAY) {
        const elementType = reader.readU32();
        const count = reader.readU64();
        skipArray(reader, elementType, count);
      } else {
        readScalar(reader, type);
      }
    }
    for (let index = 0; index < tensorCount; index += 1) {
      reader.readString();
      const dimensions = reader.readU32();
      if (dimensions > 8) {
        return { ok: false, code: "gguf_header_invalid", message: `tensor ${index} declares ${dimensions} dimensions` };
      }
      for (let dim = 0; dim < dimensions; dim += 1) reader.read(8);
      reader.readU32(); // tensor type
      reader.read(8); // data offset
    }
    return { ok: true, version, tensorCount, kvCount, headerBytes: reader.offset, fileSize };
  } catch (error) {
    return {
      ok: false,
      code: error?.code || "gguf_invalid",
      message: error?.message || String(error),
    };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * KV-cache shape for a llama-family GGUF. Falls back to deriving the head dim
 * from embedding length when key/value length metadata is absent.
 */
export function llmShapeFromGgufMetadata(metadata) {
  if (!metadata) return null;
  const arch = metadata["general.architecture"];
  if (!arch) return null;
  const layers = Number(metadata[`${arch}.block_count`]) || 0;
  const headCount = Number(metadata[`${arch}.attention.head_count`]) || 0;
  const kvHeads = Number(metadata[`${arch}.attention.head_count_kv`]) || headCount;
  const embeddingLength = Number(metadata[`${arch}.embedding_length`]) || 0;
  const derivedHeadDim = headCount && embeddingLength ? Math.floor(embeddingLength / headCount) : 0;
  const keyLength = Number(metadata[`${arch}.attention.key_length`]) || derivedHeadDim;
  const valueLength = Number(metadata[`${arch}.attention.value_length`]) || keyLength;
  const trainedContext = Number(metadata[`${arch}.context_length`]) || 0;
  if (!layers || !kvHeads || !keyLength) return null;
  return { architecture: arch, layers, kvHeads, keyLength, valueLength, trainedContext };
}
