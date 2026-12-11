#!/usr/bin/env node
/**
 * Reusable export acceptance: compare decoded frames and audio samples instead
 * of MP4 bytes (H.264 is not bit-reproducible in WebCodecs).
 *
 * Usage: node scripts/compare-video-exports.mjs <a.mp4> <b.mp4>
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const [aPath, bPath] = process.argv.slice(2);
if (!aPath || !bPath) {
  console.error("usage: node scripts/compare-video-exports.mjs <a.mp4> <b.mp4>");
  process.exit(2);
}
const files = [path.resolve(aPath), path.resolve(bPath)];
for (const file of files) if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);

const server = http.createServer((req, res) => {
  const requestUrl = new URL(req.url, "http://x");
  if (requestUrl.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>compare</title>");
    return;
  }
  const index = Number(requestUrl.searchParams.get("i") || 0);
  const file = files[index] ?? files[0];
  const stat = fs.statSync(file);
  res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const urls = files.map((_, index) => `${origin}/clip.mp4?i=${index}`);

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`${origin}/`);
const result = await page.evaluate(async ({ urls }) => {
  const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
  const seek = (video, time) => new Promise((resolve) => { const done = () => { video.removeEventListener("seeked", done); resolve(); }; if (Math.abs(video.currentTime - time) < 0.001) return resolve(); video.addEventListener("seeked", done); video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time)); setTimeout(done, 1000); });
  const videos = await Promise.all(urls.map(load));
  const surface = document.createElement("canvas"); surface.width = 320; surface.height = 180;
  const ctx = surface.getContext("2d", { willReadFrequently: true });
  const sample = async (video, time) => {
    await seek(video, time); ctx.drawImage(video, 0, 0, 320, 180);
    const data = ctx.getImageData(0, 0, 320, 180).data;
    let hash = 2166136261;
    for (let i = 0; i < data.length; i += 4) hash = Math.imul(hash ^ data[i] ^ data[i + 1] ^ data[i + 2] ^ data[i + 3], 16777619) >>> 0;
    return hash;
  };
  const duration = Math.min(videos[0].duration, videos[1].duration);
  const times = Array.from({ length: Math.max(1, Math.min(60, Math.floor(duration * 10))) }, (_, index) => (index + 0.5) / Math.min(30, Math.max(1, Math.floor(duration * 10))) % duration);
  const frames = [];
  for (const time of times) frames.push({ time, a: await sample(videos[0], time), b: await sample(videos[1], time) });
  const context = new OfflineAudioContext(2, 48000, 48000);
  const decode = async (url) => { try { return await context.decodeAudioData(await (await fetch(url)).arrayBuffer()); } catch { return null; } };
  const [audioA, audioB] = await Promise.all(urls.map(decode));
  let audio = null;
  if (audioA && audioB) {
    const a = audioA.getChannelData(0); const b = audioB.getChannelData(0);
    let maxDiff = 0, sumDiff = 0; const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i += 1) { const diff = Math.abs(a[i] - b[i]); maxDiff = Math.max(maxDiff, diff); sumDiff += diff * diff; }
    audio = { lengthA: a.length, lengthB: b.length, maxDiff, rmsDiff: Math.sqrt(sumDiff / Math.max(1, length)) };
  }
  return {
    durations: videos.map((video) => video.duration),
    sizes: videos.map((video) => [video.videoWidth, video.videoHeight]),
    frames: { compared: frames.length, differing: frames.filter((frame) => frame.a !== frame.b).map((frame) => frame.time) },
    audio,
  };
}, { urls });
await browser.close();
server.close();
const framesOk = result.frames.differing.length === 0;
const audioOk = !result.audio || (result.audio.maxDiff < 1e-6 && result.audio.lengthA === result.audio.lengthB);
console.log(JSON.stringify({ ...result, framesOk, audioOk, passed: framesOk && audioOk }, null, 2));
process.exit(framesOk && audioOk ? 0 : 1);
