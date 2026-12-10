/**
 * Minimal MP4 audio-track inspection. It only reads the moov metadata
 * (handler, timescale, duration, sample entry) and never decodes media.
 * Used to explain multi-track sources; selecting a second track still needs a
 * real demuxer plus AudioDecoder.
 */

function readBoxes(bytes, start, end) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = Number(view.getBigUint64(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({ type, start: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function child(bytes, box, type) {
  return readBoxes(bytes, box.start, box.end).find((entry) => entry.type === type) ?? null;
}

function children(bytes, box, type) {
  return readBoxes(bytes, box.start, box.end).filter((entry) => entry.type === type);
}

function readLanguage(value) {
  const chars = [(value >> 10) & 0x1f, (value >> 5) & 0x1f, value & 0x1f];
  return chars.every((code) => code >= 1 && code <= 26)
    ? chars.map((code) => String.fromCharCode(96 + code)).join("")
    : null;
}

function readMdhd(bytes, box) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = bytes[box.start];
  if (version === 1) {
    return {
      timescale: view.getUint32(box.start + 20),
      duration: Number(view.getBigUint64(box.start + 24)),
      language: readLanguage(view.getUint16(box.start + 32)),
    };
  }
  return {
    timescale: view.getUint32(box.start + 12),
    duration: view.getUint32(box.start + 16),
    language: readLanguage(view.getUint16(box.start + 20)),
  };
}

function readAudioSampleEntry(bytes, stsd) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = stsd.start + 8; // version/flags + entry_count
  if (offset + 8 > stsd.end) return null;
  const size = view.getUint32(offset);
  const codec = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
  const content = offset + 8;
  if (content + 28 > stsd.end || size < 36) return { codec, channels: null, sampleRate: null };
  return {
    codec,
    channels: view.getUint16(content + 16),
    sampleRate: view.getUint32(content + 24) >>> 16,
  };
}

/** @returns {Array<{index:number, codec:string, channels:number|null, sampleRate:number|null, timescale:number|null, durationSeconds:number|null, language:string|null}>} */
export function listMp4AudioTracks(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) return [];
  const moov = readBoxes(bytes, 0, bytes.length).find((box) => box.type === "moov");
  if (!moov) return [];
  const tracks = [];
  for (const trak of children(bytes, moov, "trak")) {
    const mdia = child(bytes, trak, "mdia");
    if (!mdia) continue;
    const hdlr = child(bytes, mdia, "hdlr");
    if (!hdlr) continue;
    const handler = String.fromCharCode(bytes[hdlr.start + 8], bytes[hdlr.start + 9], bytes[hdlr.start + 10], bytes[hdlr.start + 11]);
    if (handler !== "soun") continue;
    const mdhd = child(bytes, mdia, "mdhd");
    const timing = mdhd ? readMdhd(bytes, mdhd) : { timescale: null, duration: null, language: null };
    const stbl = child(bytes, child(bytes, mdia, "minf") ?? { start: 0, end: 0 }, "stbl");
    const stsd = stbl ? child(bytes, stbl, "stsd") : null;
    const sample = stsd ? readAudioSampleEntry(bytes, stsd) : null;
    tracks.push({
      index: tracks.length,
      codec: sample?.codec ?? null,
      channels: sample?.channels ?? null,
      sampleRate: sample?.sampleRate ?? null,
      timescale: timing.timescale,
      durationSeconds: timing.timescale ? timing.duration / timing.timescale : null,
      language: timing.language,
    });
  }
  return tracks;
}
