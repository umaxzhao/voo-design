import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LocalModelDownloadProgress, {
  announcementPercent,
  downloadSpeedBytesPerSecond,
  estimateEtaSeconds,
  formatDownloadSize,
  formatEtaSeconds,
  smoothSpeedBytesPerSecond,
} from "../../src/canvas/components/local_model_download_progress.jsx";

const t = (key, vars) =>
  key === "localEngine.panel.downloading" ? `Downloading… ${vars.percent}%` : key;

describe("download progress announcements", () => {
  it("rounds to coarse 10% steps so a 600 ms poll is not announced every tick", () => {
    expect(announcementPercent(0)).toBe(0);
    expect(announcementPercent(42)).toBe(40);
    expect(announcementPercent(48)).toBe(40);
    expect(announcementPercent(99)).toBe(90);
    expect(announcementPercent(100)).toBe(100);
    expect(announcementPercent(-5)).toBe(0);
    expect(announcementPercent("nope")).toBe(0);
  });

  it("renders an accessible progressbar with visible and polite text", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, { percent: 42, t }),
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-valuenow="42"');
    expect(html).toContain("Downloading… 42%");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Downloading… 40%");
  });

  it("clamps out-of-range percentages", () => {
    const high = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, { percent: 140, t }),
    );
    expect(high).toContain('aria-valuenow="100"');
    const low = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, { percent: -3, t }),
    );
    expect(low).toContain('aria-valuenow="0"');
  });
});

describe("download transfer text", () => {
  it("formats byte counts across units", () => {
    expect(formatDownloadSize(0)).toBe("0 B");
    expect(formatDownloadSize(1536)).toBe("2 KB");
    expect(formatDownloadSize(5 * 1024 ** 2)).toBe("5.0 MB");
    expect(formatDownloadSize(2.5 * 1024 ** 3)).toBe("2.50 GB");
  });

  it("derives speed from consecutive samples", () => {
    expect(
      downloadSpeedBytesPerSecond(
        { at: 1000, downloadedBytes: 1_000 },
        { at: 2000, downloadedBytes: 3_000 },
      ),
    ).toBe(2_000);
    expect(
      downloadSpeedBytesPerSecond(
        { at: 2000, downloadedBytes: 3_000 },
        { at: 2000, downloadedBytes: 4_000 },
      ),
    ).toBe(0);
    expect(downloadSpeedBytesPerSecond(null, { at: 1, downloadedBytes: 1 })).toBe(0);
  });

  it("renders downloaded / total and speed beside the bar", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, {
        percent: 42,
        downloadedBytes: 10 * 1024 ** 2,
        totalBytes: 2.5 * 1024 ** 3,
        speedBytesPerSecond: 1.5 * 1024 ** 2,
        t,
      }),
    );
    expect(html).toContain("10.0 MB / 2.50 GB · 1.5 MB/s");
  });

  it("shows a paused state without a speed", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, {
        percent: 42,
        downloadedBytes: 10 * 1024 ** 2,
        totalBytes: 2.5 * 1024 ** 3,
        speedBytesPerSecond: 1.5 * 1024 ** 2,
        paused: true,
        t,
      }),
    );
    expect(html).toContain("localEngine.panel.paused");
    expect(html).toContain('aria-label="localEngine.panel.paused"');
    expect(html).not.toContain("MB/s");
  });
});

describe("download ETA", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatEtaSeconds(0)).toBe("");
    expect(formatEtaSeconds(-4)).toBe("");
    expect(formatEtaSeconds(30)).toBe("~30s left");
    expect(formatEtaSeconds(130)).toBe("~2 min left");
    expect(formatEtaSeconds(5400)).toBe("~1 h 30 min left");
    expect(formatEtaSeconds(7200)).toBe("~2 h left");
  });

  it("derives the ETA from remaining bytes and speed, or nothing when unknown", () => {
    expect(
      estimateEtaSeconds({
        downloadedBytes: 10 * 1024 ** 2,
        totalBytes: 130 * 1024 ** 2,
        speedBytesPerSecond: 1024 ** 2,
      }),
    ).toBe(120);
    expect(
      estimateEtaSeconds({ downloadedBytes: 10, totalBytes: 100, speedBytesPerSecond: 0 }),
    ).toBe(0);
    expect(
      estimateEtaSeconds({ downloadedBytes: 100, totalBytes: 100, speedBytesPerSecond: 10 }),
    ).toBe(0);
  });

  it("smooths speed samples without dropping to zero on a stall", () => {
    expect(smoothSpeedBytesPerSecond(0, 200)).toBe(200);
    expect(smoothSpeedBytesPerSecond(100, 200, 0.5)).toBe(150);
    expect(smoothSpeedBytesPerSecond(150, 0)).toBe(150);
    expect(smoothSpeedBytesPerSecond(undefined, undefined)).toBe(0);
  });

  it("renders the ETA only when a speed is known", () => {
    const withSpeed = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, {
        percent: 10,
        downloadedBytes: 10 * 1024 ** 2,
        totalBytes: 130 * 1024 ** 2,
        speedBytesPerSecond: 1024 ** 2,
        t,
      }),
    );
    expect(withSpeed).toContain("~2 min left");
    const withoutSpeed = renderToStaticMarkup(
      React.createElement(LocalModelDownloadProgress, {
        percent: 10,
        downloadedBytes: 10 * 1024 ** 2,
        totalBytes: 130 * 1024 ** 2,
        speedBytesPerSecond: 0,
        t,
      }),
    );
    expect(withoutSpeed).not.toContain("left");
  });
});
