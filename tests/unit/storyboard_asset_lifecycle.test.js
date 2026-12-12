import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { releaseMovieUrls, releaseShotAssetUrls } from "../../src/canvas/storyboard/storyboard_asset_lifecycle.js";

describe("storyboard asset lifecycle", () => {
  it("revokes each object URL once across repeated releases", () => {
    const revoke = vi.fn();
    const released = new Set();
    const shots = [
      { videoAsset: { url: "blob:a" } },
      { videoAsset: { url: "blob:a" } },
      { videoAsset: { url: "blob:b" } },
      { videoAsset: { url: "https://example.com/clip.mp4" } },
      { videoAsset: null },
    ];
    releaseShotAssetUrls(shots, released, revoke);
    releaseShotAssetUrls(shots, released, revoke);
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(["blob:a", "blob:b"]);
  });

  it("releases the movie and SRT URLs once", () => {
    const revoke = vi.fn();
    const released = new Set();
    const movie = { url: "blob:mp4", srtUrl: "blob:srt" };
    releaseMovieUrls(movie, released, revoke);
    releaseMovieUrls(movie, released, revoke);
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(["blob:mp4", "blob:srt"]);
  });

  it("declares the release helpers before any effect can reference them", () => {
    const source = readFileSync(
      "src/canvas/components/editor_contextual_taskbar.jsx",
      "utf8",
    );
    for (const name of ["releaseStoryboardAssets", "cancelPendingShot", "dropMovie"]) {
      expect(source).toMatch(new RegExp(`function\\s+${name}\\b`));
      expect(source).not.toMatch(new RegExp(`const\\s+${name}\\b`));
    }
  });
});
