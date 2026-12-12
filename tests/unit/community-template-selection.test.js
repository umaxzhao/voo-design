import { expect, it } from "vitest";
import {
  prepareCommunityDesignStyle,
  prepareCommunityTemplate,
} from "../../src/canvas/components/community-template-selection.js";

it("keeps offline design factories usable when the online catalog is unavailable", () => {
  const template = { title: "Local template", createDoc: () => ({ nodes: [] }) };
  const result = prepareCommunityTemplate(template, "zh");
  expect(result.type).toBe("design");
  expect(result.template).toBe(template);
});

it("opens a serialized design envelope with image assets and independent document copies", () => {
  const result = prepareCommunityTemplate({ id: "design", title: "Plain title", document: JSON.stringify({
    document: { width: 500, height: 400, nodes: [{ id: "image", kind: "image", assetId: "asset" }] },
    assets: { asset: { data: "image-bytes" } },
  }) }, "zh");
  expect(result.template.title).toBe("Plain title");
  expect(result.template.assets.asset.data).toBe("image-bytes");
  const first = result.template.createDoc();
  first.nodes[0].id = "changed";
  expect(result.template.createDoc().nodes[0].id).toBe("image");
});

it("localizes prompt templates and rejects malformed or empty designs", () => {
  expect(prepareCommunityTemplate({ body: { zh: "页面提示", en: "Page prompt" } }, "zh").prompt).toBe("页面提示");
  expect(() => prepareCommunityTemplate({ kind: "design", document: "invalid" }, "en")).toThrow();
  expect(() => prepareCommunityTemplate({ kind: "design" }, "en")).toThrow();
  expect(prepareCommunityTemplate({ prompt: { zh: "中文提示词" }, body: "other" }, "zh").prompt).toBe("中文提示词");
  expect(prepareCommunityTemplate({ kind: "design", preview: "/a", body: { en: "Image prompt" } }, "zh").prompt).toBe("Image prompt");
  expect(() => prepareCommunityTemplate({ body: "" }, "en")).toThrow();
});

it("builds canvas-ready documents for online visual/prompt templates", () => {
  const result = prepareCommunityTemplate(
    {
      id: "sport-ad",
      categories: ["photography"],
      title: { en: "Sport Advertising", zh: "Sport Advertising" },
      body: { en: "A blurred silhouette of a cyclist in motion" },
      preview: "https://voo.run/api/v1/template-images/sport.jpg",
    },
    "zh",
  );
  expect(result.type).toBe("prompt");
  expect(result.canvasTemplate.title).toBe("Sport Advertising");
  const doc = result.canvasTemplate.createDoc();
  expect(doc.width).toBe(1440);
  expect(doc.height).toBe(900);
  expect(doc.nodes).toHaveLength(1);
  expect(doc.nodes[0]).toMatchObject({
    kind: "image",
    src: "https://voo.run/api/v1/template-images/sport.jpg",
  });
  expect(doc.templatePrompt).toContain("cyclist");
});

it("builds canvas-ready starter documents with tokens for community design styles", () => {
  const tpl = prepareCommunityDesignStyle(
    {
      id: "swiss-minimal",
      name: "Swiss Minimal",
      nameZh: "瑞士极简",
      taglineZh: "高对比网格排版",
      coverImage: "https://voo.run/styles/swiss.png",
      designTokens: {
        colors: { bg: "#101012", surface: "#1A1A1E", text: "#FFFFFF", muted: "#9CA3AF", accent: "#A7FFD4", border: "#2A2A32" },
      },
      designMd: "# Swiss Minimal\nGrid-first typography.",
    },
    "zh",
  );
  expect(tpl.title).toBe("瑞士极简");
  const doc = tpl.createDoc();
  expect(doc.width).toBe(1440);
  expect(doc.height).toBe(900);
  expect(doc.designSystemId).toBe("swiss-minimal");
  expect(doc.designMd).toContain("Swiss Minimal");
  expect(doc.nodes.length).toBeGreaterThan(10);
  expect(doc.nodes.some((node) => node.kind === "image" && node.src === "https://voo.run/styles/swiss.png")).toBe(true);
});
