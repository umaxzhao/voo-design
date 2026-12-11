import { describe, expect, it } from "vitest";
import { buildPresentationPdf } from "../../src/canvas/presentation/presentation-pdf.js";

const deck = {
  width: 100,
  height: 50,
  pages: [
    { id: "p1", title: "One" },
    { id: "p2", title: "Two" },
    { id: "p3", title: "Three" },
  ],
};

const jpegPage = () => ({
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
  mimeType: "image/jpeg",
  width: 100,
  height: 50,
});

describe("buildPresentationPdf partial success", () => {
  it("keeps the pages that rendered and reports the failed one", async () => {
    const result = await buildPresentationPdf(deck, {
      renderPage: async (page) => {
        if (page.id === "p2") throw new Error("RENDER_FAILED");
        return jpegPage();
      },
    });
    expect(result.blob.type).toBe("application/pdf");
    expect(result.blob.size).toBeGreaterThan(0);
    expect(result.warnings).toEqual([
      expect.objectContaining({ pageId: "p2", message: expect.stringContaining("RENDER_FAILED") }),
    ]);
    const text = new TextDecoder().decode(await result.blob.arrayBuffer());
    expect(text).toContain("/Count 2");
  });

  it("fails clearly when no page rendered", async () => {
    await expect(
      buildPresentationPdf(deck, { renderPage: async () => { throw new Error("RENDER_FAILED"); } }),
    ).rejects.toThrow(/EXPORT_ALL_PAGES_FAILED|RENDER_FAILED/);
  });
});
