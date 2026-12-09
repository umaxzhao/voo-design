import { describe, expect, it } from "vitest";
import { coverImageProps, retrySource } from "../../src/canvas/components/community_cover_image.jsx";

describe("community cover sources", () => {
  it("maps a brand card to its thumbnail and WebP srcset", () => {
    const source = coverImageProps({ id: "brand-figma" });
    expect(source.src).toBe("community/brand-references/thumbs/figma.png");
    expect(source.srcSet).toContain("thumbs/webp/figma-320.webp 320w");
    expect(source.sizes).toContain("320px");
  });

  it("returns nothing for a style without a cover", () => {
    expect(coverImageProps({ id: "unknown-style" })).toEqual({});
  });

  it("cache-busts both src and every srcset candidate on retry", () => {
    const source = {
      src: "a.png",
      srcSet: "a-320.webp 320w, a-640.webp 640w",
      sizes: "320px",
    };
    expect(retrySource(source, 0)).toEqual(source);
    expect(retrySource(source, 2)).toEqual({
      src: "a.png?retry=2",
      srcSet: "a-320.webp?retry=2 320w, a-640.webp?retry=2 640w",
      sizes: "320px",
    });
    expect(retrySource({ src: "a.png?v=1" }, 1).src).toBe("a.png?v=1&retry=1");
  });
});
