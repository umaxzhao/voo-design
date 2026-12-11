/**
 * Demux and decode a chosen MP4 audio track. mp4box extracts the encoded
 * samples; WebCodecs AudioDecoder turns them into PCM. Track selection is real
 * decoding, unlike the media element's first-track-only behaviour.
 */
import * as MP4BoxModule from "mp4box";

const MP4Box = MP4BoxModule.default ?? MP4BoxModule;

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** AAC-LC AudioSpecificConfig for AudioDecoder. */
export function audioSpecificConfig(sampleRate, channels) {
  const index = AAC_RATES.indexOf(Number(sampleRate));
  if (index < 0) throw Object.assign(new Error("AUDIO_SAMPLE_RATE_UNSUPPORTED"), { code: "AUDIO_SAMPLE_RATE_UNSUPPORTED" });
  const value = (2 << 11) | (index << 7) | ((Math.max(1, Number(channels) || 1) & 0xf) << 3);
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

/** Encoded samples of one audio track, via mp4box. */
export function extractMp4AudioTrack(bytes, trackIndex = 0, { MP4BoxImpl = MP4Box, timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const file = MP4BoxImpl.createFile();
    let track = null;
    let expected = 0;
    const collected = [];
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) return reject(error);
      resolve({
        track,
        samples: collected.map((sample) => ({
          timestamp: sample.cts,
          duration: sample.duration,
          timescale: sample.timescale,
          data: new Uint8Array(sample.data),
        })),
      });
    };
    const timer = setTimeout(() => finish(collected.length ? null : new Error("MP4_AUDIO_EXTRACT_TIMEOUT")), timeoutMs);
    file.onError = (error) => finish(new Error(String(error)));
    file.onReady = (info) => {
      const tracks = info.audioTracks ?? [];
      track = tracks[trackIndex] ?? null;
      if (!track) return finish(Object.assign(new Error("AUDIO_TRACK_MISSING"), { code: "AUDIO_TRACK_MISSING" }));
      expected = Number(track.nb_samples) || 0;
      file.setExtractionOptions(track.id, null, { nbSamples: expected || 1000 });
      file.start();
    };
    file.onSamples = (_id, _user, samples) => {
      collected.push(...samples);
      if (expected && collected.length >= expected) finish(null);
    };
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    buffer.fileStart = 0;
    file.appendBuffer(buffer);
    file.flush();
  });
}

function copyAudioData(data) {
  const channels = [];
  for (let channel = 0; channel < data.numberOfChannels; channel += 1) {
    const samples = new Float32Array(data.numberOfFrames);
    data.copyTo(samples, { planeIndex: channel, format: "f32-planar" });
    channels.push(samples);
  }
  return { sampleRate: data.sampleRate, numberOfFrames: data.numberOfFrames, channels };
}

/** Decode one MP4 audio track to PCM with WebCodecs AudioDecoder. */
export async function decodeMp4AudioTrack(bytes, trackIndex = 0, { AudioDecoderImpl = globalThis.AudioDecoder } = {}) {
  if (typeof AudioDecoderImpl !== "function") {
    throw Object.assign(new Error("AUDIO_DECODER_UNAVAILABLE"), { code: "AUDIO_DECODER_UNAVAILABLE" });
  }
  const { track, samples } = await extractMp4AudioTrack(bytes, trackIndex);
  const sampleRate = track.audio?.sample_rate ?? 48000;
  const numberOfChannels = track.audio?.channel_count ?? 2;
  const config = {
    codec: track.codec || "mp4a.40.2",
    sampleRate,
    numberOfChannels,
    description: audioSpecificConfig(sampleRate, numberOfChannels),
  };
  const decoded = [];
  let error = null;
  const decoder = new AudioDecoderImpl({
    output: (data) => { decoded.push(copyAudioData(data)); data.close(); },
    error: (next) => { error = next; },
  });
  decoder.configure(config);
  for (const sample of samples) {
    decoder.decode(new EncodedAudioChunk({
      type: "key",
      timestamp: Math.round((sample.timestamp / sample.timescale) * 1e6),
      duration: Math.round((sample.duration / sample.timescale) * 1e6),
      data: sample.data,
    }));
  }
  await decoder.flush();
  decoder.close();
  if (error) throw error;
  return { track: { id: track.id, codec: track.codec, sampleRate, numberOfChannels }, config, frames: decoded };
}

/** Concatenate decoded AudioData frames into one PCM track. */
export function framesToPcm(frames) {
  if (!frames?.length) return { sampleRate: 0, channels: [new Float32Array(0)] };
  const sampleRate = frames[0].sampleRate;
  const channelCount = frames[0].channels.length;
  const total = frames.reduce((sum, frame) => sum + frame.numberOfFrames, 0);
  const channels = Array.from({ length: channelCount }, () => new Float32Array(total));
  let offset = 0;
  for (const frame of frames) {
    frame.channels.forEach((data, channel) => {
      channels[Math.min(channel, channelCount - 1)].set(data, offset);
    });
    offset += frame.numberOfFrames;
  }
  return { sampleRate, channels };
}

/** The selected decoded track, after mixing (one track at unity gain). */
export function mixDecodedTracks(tracks, selectedIndex = 0) {
  const selected = tracks?.[selectedIndex];
  if (!selected) {
    throw Object.assign(new Error("AUDIO_TRACK_MISSING"), { code: "AUDIO_TRACK_MISSING" });
  }
  return mixPcmTracks([selected], [1]);
}

/** Sum PCM tracks with per-track gains; used to assert a chosen track wins. */
export function mixPcmTracks(tracks, gains = []) {
  if (!tracks?.length) return { sampleRate: 0, channels: [new Float32Array(0)] };
  const sampleRate = tracks[0].sampleRate;
  const channelCount = Math.max(1, ...tracks.map((track) => track.channels.length));
  const length = Math.max(...tracks.map((track) => track.channels[0]?.length ?? 0));
  const channels = Array.from({ length: channelCount }, () => new Float32Array(length));
  tracks.forEach((track, index) => {
    const gain = Number(gains[index] ?? 1);
    track.channels.forEach((data, channel) => {
      const target = channels[Math.min(channel, channelCount - 1)];
      for (let i = 0; i < data.length; i += 1) target[i] += data[i] * gain;
    });
  });
  return { sampleRate, channels };
}
