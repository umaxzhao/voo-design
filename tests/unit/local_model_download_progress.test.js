import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LocalModelDownloadProgress, {
  announcementPercent,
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
