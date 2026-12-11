import { describe, expect, it } from "vitest";
import { buildPresentationPptx, nodeReason } from "../../src/canvas/presentation/presentation-pptx.js";

const text = {
  id: "t1", kind: "text", name: "标题", text: "今日训练",
  x: 24, y: 40, width: 200, height: 40,
  fontSize: 28, fontWeight: 700, lineHeight: 1.2,
  fill: "#F5F4EC", fillOpacity: 1,
  opacity: 1, rotation: 0,
};

const rect = {
  id: "r1", kind: "rect", name: "卡片",
  x: 0, y: 0, width: 120, height: 60,
  fill: "#1A1D1B", fillOpacity: 1,
  stroke: "transparent", strokeWidth: 0,
  opacity: 1, rotation: 0,
};

const decode = async (blob) =>
  new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));

const build = (nodes, options = {}) => {
  const { page = {}, ...rest } = options;
  return buildPresentationPptx(
    {
      title: "deck",
      width: 393,
      height: 852,
      pages: [
        { id: "p1", doc: { version: 2, width: 393, height: 852, nodes, ...page }, notes: "" },
      ],
    },
    { renderPage: async () => ({ bytes: new Uint8Array([1]), width: 1, height: 1 }), ...rest },
  );
};

const TINY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

describe("presentation PPTX", () => {
  it("accepts a plain text layer", () => {
    expect(nodeReason(text)).toBeNull();
  });

  it("exports a same-size native page as editable shapes instead of an image", async () => {
    const { blob, warnings } = await build([text], {
      renderPage: async () => {
        throw new Error("must not rasterise");
      },
    });
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain("今日训练");
    expect(xml).not.toContain("ppt/media/");
  });

  it("flattens plain groups into their leaves", async () => {
    const group = {
      id: "g1", kind: "group", name: "卡片组",
      x: 0, y: 0, width: 200, height: 120,
      opacity: 1, rotation: 0,
    };
    const { blob, warnings } = await build([
      group,
      { ...rect, id: "r2", parentId: "g1" },
      { ...text, id: "t2", parentId: "g1" },
    ]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain("今日训练");
    expect(xml).toContain('name="卡片"');
  });

  it("folds group opacity when children do not overlap, keeps the reason when they do", async () => {
    const group = {
      id: "g1", kind: "group", name: "半透明组",
      x: 0, y: 0, width: 200, height: 200,
      opacity: 0.5, rotation: 0,
    };
    const single = await build([group, { ...rect, id: "r2", parentId: "g1", x: 0, y: 0 }]);
    expect(single.warnings).toEqual([]);
    expect(await decode(single.blob)).toContain('<a:alpha val="50000"/>');

    const overlapping = { ...group, id: "g2" };
    const first = { ...rect, id: "r3", parentId: "g2", x: 0, y: 0 };
    const second = { ...rect, id: "r4", parentId: "g2", x: 10, y: 10 };
    const { warnings } = await build([overlapping, first, second], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "group-opacity" }]);
  });

  it("folds fill opacity into the solid fill alpha", async () => {
    const { blob } = await build([{ ...rect, fillOpacity: 0.5 }]);
    const xml = await decode(blob);
    expect(xml).toContain('<a:alpha val="50000"/>');
  });

  it("applies text case instead of rasterising the page", async () => {
    const { blob, warnings } = await build([
      { ...text, text: "vo", textTransform: "uppercase" },
    ]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain(">VO<");
  });

  it("keeps rich text effects native", async () => {
    const { blob, warnings } = await build([
      {
        ...text,
        baselineShift: 7,
        highlight: "#C8F04A",
        stroke: "#000000",
        strokeWidth: 1,
        direction: "vertical",
        shadow: { enabled: true, color: "#000000", blur: 4, offsetX: 2, offsetY: 2 },
      },
    ]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toMatch(/baseline="\d+"/);
    expect(xml).toContain("<a:highlight>");
    expect(xml).toContain('vert="eaVert"');
    expect(xml).toContain("<a:outerShdw");
  });

  it("exports shape shadows as DrawingML instead of dropping them", async () => {
    const { blob } = await build([
      { ...rect, shadow: { enabled: true, color: "#000000", blur: 8, offsetX: 4, offsetY: 4, opacity: 50 } },
    ]);
    const xml = await decode(blob);
    expect(xml).toContain("<a:outerShdw");
    expect(xml).toMatch(/dir="2700000"/);
    expect(xml).toMatch(/<a:alpha val="50000"\/>/);
  });

  it("flattens clipping frames only when nothing is clipped", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const inside = { ...rect, id: "r2", parentId: "c1", x: 10, y: 10, width: 50, height: 40 };
    expect((await build([clip, inside])).warnings).toEqual([]);
    const outside = { ...text, id: "t3", parentId: "c1", x: 90, y: 90, width: 50, height: 40 };
    const { warnings } = await build([clip, outside], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "group-clip" }]);
  });

  it("drops layers the clip hides completely and trims plain rects", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const hidden = { ...text, id: "t2", parentId: "c1", text: "框外文字", x: 150, y: 10, width: 60, height: 20 };
    const wide = { ...rect, id: "r2", parentId: "c1", x: 80, y: 20, width: 60, height: 30 };
    const { blob, warnings } = await build([clip, hidden, wide]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).not.toContain("框外文字");
    // Trimmed to x 80..100, y 20..50: 20 x 30 px.
    expect(xml).toContain('<a:ext cx="286190" cy="429285"/>');
  });

  it("maps an ancestor clip on an image to a native srcRect crop", async () => {
    const clip = {
      id: "c1", kind: "group", name: "图片裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const image = {
      id: "i1", kind: "image", name: "照片", imageId: "img1", parentId: "c1",
      x: 50, y: 0, width: 100, height: 100,
      fill: "transparent", opacity: 1, rotation: 0,
    };
    const { blob, warnings } = await build([clip, image], {
      resolveImage: async () => ({ bytes: TINY_PNG, width: 200, height: 100, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain('<a:srcRect l="0" t="0" r="50000" b="0"/>');
  });

  it("composes an existing image crop with the clip", async () => {
    const clip = {
      id: "c1", kind: "group", name: "图片裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const image = {
      id: "i1", kind: "image", name: "照片", imageId: "img1", parentId: "c1",
      x: 50, y: 0, width: 100, height: 100,
      crop: { x: 0, y: 0, width: 100, height: 100 },
      fill: "transparent", opacity: 1, rotation: 0,
    };
    const { blob } = await build([clip, image], {
      resolveImage: async () => ({ bytes: TINY_PNG, width: 200, height: 100, mimeType: "image/png" }),
    });
    const xml = await decode(blob);
    expect(xml).toContain('<a:srcRect l="0" t="0" r="75000" b="0"/>');
  });

  it("treats a clip exactly on the edge as no clip", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 120, height: 60,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const { warnings } = await build([clip, { ...rect, id: "r2", parentId: "c1" }]);
    expect(warnings).toEqual([]);
  });

  it("keeps a rounded corner that the clip does not touch and squares fully hidden ones", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 20, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const rounded = { ...rect, id: "r2", parentId: "c1", x: 0, y: 0, width: 100, height: 100, cornerRadius: 10 };
    const { blob, warnings } = await build([clip, rounded]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    // Two corners survive, two are squared off: a custom geometry, not a roundRect.
    expect(xml).toContain("<a:custGeom>");
  });

  it("refuses a clip that cuts through a rounded corner, a stroke or a rotation", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 5, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const cases = [
      { ...rect, id: "r1", parentId: "c1", x: 0, y: 0, width: 100, height: 100, cornerRadius: 10 },
      { ...rect, id: "r2", parentId: "c1", x: 0, y: 0, width: 100, height: 100, stroke: "#ffffff", strokeWidth: 2 },
      { ...rect, id: "r3", parentId: "c1", x: 0, y: 0, width: 100, height: 100, rotation: 15 },
    ];
    for (const leaf of cases) {
      const { warnings } = await build([clip, leaf], {
        renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
      });
      expect(warnings, leaf.id).toEqual([{ pageId: "p1", reason: "group-clip" }]);
    }
  });

  it("maps layer rotation to DrawingML rot, normalising negative angles", async () => {
    const right = await decode((await build([{ ...rect, rotation: 90 }])).blob);
    expect(right).toContain('rot="5400000"');
    const left = await decode((await build([{ ...rect, rotation: -90 }])).blob);
    expect(left).toContain('rot="16200000"');
    const full = await decode((await build([{ ...rect, rotation: 450 }])).blob);
    expect(full).toContain('rot="5400000"');
  });

  it("keeps nested groups and their rotation native", async () => {
    const outer = {
      id: "g1", kind: "group", name: "外层", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, rotation: 90,
    };
    const innerGroup = {
      id: "g2", kind: "group", name: "内层", parentId: "g1", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, rotation: 0,
    };
    const child = { ...rect, id: "r2", parentId: "g2", x: 40, y: 0, width: 20, height: 20 };
    const { blob, warnings } = await build([outer, innerGroup, child]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    // Both groups survive as native group shapes, the outer one carrying the rotation.
    expect(xml.match(/<p:grpSp><p:nvGrpSpPr>/g)).toHaveLength(2);
    expect(xml).toContain('rot="5400000"');
    // The child keeps its own coordinates instead of being pre-rotated.
    expect(xml).toContain('<a:off x="572380" y="0"/>');
  });

  it("keeps an image crop intact when the picture is rotated", async () => {
    const { blob, warnings } = await build(
      [
        {
          ...rect,
          id: "i1",
          kind: "image",
          name: "照片",
          imageId: "img1",
          crop: { x: 0, y: 0, width: 100, height: 100 },
          fill: "transparent",
          rotation: 45,
        },
      ],
      { resolveImage: async () => ({ bytes: TINY_PNG, width: 200, height: 100, mimeType: "image/png" }) },
    );
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain('rot="2700000"');
    expect(xml).toContain('<a:srcRect l="0" t="0" r="50000" b="0"/>');
  });

  it("keeps rotated leaves whole inside a clip and refuses trimming them", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const inside = { ...rect, id: "r2", parentId: "c1", x: 40, y: 40, width: 20, height: 20, rotation: 45 };
    expect((await build([clip, inside])).warnings).toEqual([]);
    const crossing = { ...rect, id: "r3", parentId: "c1", x: 90, y: 40, width: 20, height: 20, rotation: 45 };
    const { warnings } = await build([clip, crossing], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "group-clip" }]);
  });

  it("refuses a rotated clipping container", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 30,
    };
    const child = { ...rect, id: "r2", parentId: "c1", x: 10, y: 10, width: 20, height: 20 };
    const { warnings } = await build([clip, child], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "group-clip" }]);
  });

  it("keeps the explicit reason for partially clipped ellipses and paths", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const ellipse = {
      ...rect, id: "e1", kind: "ellipse", parentId: "c1", x: 80, y: 20, width: 60, height: 40,
    };
    const path = {
      ...rect, id: "p1", kind: "path", parentId: "c1", x: 80, y: 20, width: 60, height: 40,
      points: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 30, y: 40 }],
    };
    for (const leaf of [ellipse, path]) {
      const { warnings } = await build([clip, leaf], {
        renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
      });
      expect(warnings, leaf.id).toEqual([{ pageId: "p1", reason: "group-clip" }]);
    }
  });

  it("exports linear and radial gradients as native gradFill", async () => {
    const linear = {
      ...rect,
      gradient: {
        type: "linear",
        angle: 180,
        stops: [
          { color: "#0C0C0A", position: 0, opacity: 100 },
          { color: "#C8F04A", position: 100, opacity: 50 },
        ],
      },
    };
    const xml = await decode((await build([linear])).blob);
    expect(xml).toContain("<a:gradFill");
    expect(xml).toContain('<a:lin ang="5400000" scaled="0"/>');
    expect(xml).toContain('<a:gs pos="0">');
    expect(xml).toContain('<a:gs pos="100000">');
    expect(xml).toContain('<a:alpha val="50000"/>');

    const radial = {
      ...rect,
      gradient: {
        type: "radial",
        geometry: { centerX: 30, centerY: 40, width: 100, height: 100 },
        stops: [
          { color: "#ffffff", position: 0 },
          { color: "#000000", position: 100 },
        ],
      },
    };
    const radialXml = await decode((await build([radial])).blob);
    expect(radialXml).toContain('<a:path path="circle">');
    expect(radialXml).toContain('<a:fillToRect l="30000" t="40000" r="70000" b="60000"/>');
  });

  it("falls back for a blend mode page and reports the reason", async () => {
    const blended = { ...rect, id: "r-blend", blendMode: "multiply" };
    expect(nodeReason(blended)).toBe("blend-mode");
    const { warnings, blob } = await build([text, blended], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "blend-mode" }]);
    // The whole page is one picture, so the native text is gone by design.
    expect(await decode(blob)).not.toContain("今日训练");
  });

  it("crops a single topmost blend leaf on an opaque page", async () => {
    const blended = { ...rect, id: "r-blend", blendMode: "multiply" };
    const { blob, warnings } = await build([text, blended], {
      page: { backgroundColor: "#ffffff" },
      renderPage: async () => ({ bytes: TINY_PNG, width: 393, height: 852, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    expect(xml).toContain("今日训练");
    expect(xml).toMatch(/<a:srcRect[^>]*\/>/);
  });

  it("still rasterises when a layer paints above the blend", async () => {
    const blended = { ...rect, id: "r-blend", blendMode: "multiply" };
    const { warnings } = await build([blended, text], {
      page: { backgroundColor: "#ffffff" },
      renderPage: async () => ({ bytes: TINY_PNG, width: 393, height: 852, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "blend-mode" }]);
  });

  it("keeps an image shadow instead of silently dropping it", async () => {
    const image = { id: "img-shadow", kind: "image", imageId: "img1", x: 10, y: 10, width: 100, height: 80,
      fill: "transparent", opacity: 1, rotation: 0,
      shadow: { enabled: true, color: "#000000", opacity: 50, blur: 4, offsetX: 2, offsetY: 2 } };
    const { blob } = await build([image], {
      resolveImage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(await decode(blob)).toContain("outerShdw");
  });

  it("falls back only for conic gradients", async () => {
    const conic = {
      ...rect,
      gradient: { type: "conic", angle: 0, stops: [{ color: "#ffffff", position: 0 }, { color: "#000000", position: 100 }] },
    };
    const { warnings } = await build([conic], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "conic-gradient" }]);
  });

  it("reports an image gradient instead of dropping it", async () => {
    const gradientImage = {
      id: "i-gradient", kind: "image", imageId: "img1", x: 0, y: 0, width: 100, height: 80,
      opacity: 1, rotation: 0,
      gradient: { type: "linear", angle: 0, stops: [{ color: "#ffffff", position: 0 }, { color: "#000000", position: 100 }] },
    };
    expect(nodeReason(gradientImage)).toBe("image-gradient");
    const { warnings } = await build([gradientImage], {
      renderPage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
      resolveImage: async () => ({ bytes: TINY_PNG, width: 1, height: 1, mimeType: "image/png" }),
    });
    expect(warnings).toEqual([{ pageId: "p1", reason: "image-gradient" }]);
  });

  it("fills text with a native gradient and keeps combined effects native", async () => {
    const gradientText = {
      ...text,
      gradient: { type: "linear", angle: 90, stops: [{ color: "#C8F04A", position: 0, opacity: 100 }, { color: "#ffffff", position: 100, opacity: 50 }] },
      rotation: 15,
    };
    const gradientShape = {
      ...rect,
      id: "r2",
      gradient: { type: "radial", geometry: { centerX: 40, centerY: 60, width: 100, height: 100 }, stops: [{ color: "#ffffff", position: 0 }, { color: "#000000", position: 100 }] },
    };
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 200, width: 300, height: 200,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const clipped = { ...rect, id: "r3", parentId: "c1", x: 10, y: 210, width: 100, height: 60 };
    const { blob, warnings } = await build([gradientText, gradientShape, clip, clipped]);
    expect(warnings).toEqual([]);
    const xml = await decode(blob);
    // One gradient for the text run, one for the shape, none flattened to a solid colour.
    expect(xml.match(/<a:gradFill/g)).toHaveLength(2);
    expect(xml).toMatch(/<a:rPr[^>]*><a:gradFill[\s\S]*?<\/a:gradFill>/);
    expect(xml).toContain('<a:alpha val="50000"/>');
    expect(xml).toContain('rot="900000"');
  });

  it("reports page progress and stops cleanly when cancelled", async () => {
    const controller = new AbortController();
    const seen = [];
    const deck = {
      title: "cancel",
      width: 393,
      height: 852,
      pages: [
        { id: "p1", doc: { version: 2, width: 393, height: 852, nodes: [{ ...rect }] }, notes: "" },
        { id: "p2", doc: { version: 2, width: 393, height: 852, nodes: [{ ...rect }] }, notes: "" },
      ],
    };
    await expect(
      buildPresentationPptx(deck, {
        signal: controller.signal,
        onProgress: (progress) => {
          seen.push(progress.page);
          if (progress.page === 1) controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual([1]);
  });

  it("never mutates the source document", async () => {
    const clip = {
      id: "c1", kind: "group", name: "裁切", x: 0, y: 0, width: 100, height: 100,
      opacity: 1, clipContent: true, rotation: 0,
    };
    const nodes = [clip, { ...rect, id: "r2", parentId: "c1", x: 80, y: 20, width: 60, height: 30 }];
    const before = JSON.stringify(nodes);
    await build(nodes);
    expect(JSON.stringify(nodes)).toBe(before);
  });
});
