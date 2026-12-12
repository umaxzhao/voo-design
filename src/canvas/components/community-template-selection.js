import { createDocument, createImageNode } from "../editor/scene_doc_factory.js";
import { createRectNode } from "../editor/scene_model_node_builders.js";
import { createTextNode } from "../editor/scene_model_text_effects.js";

export function localizedTemplateValue(value, locale) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return [value[locale], value.en, value.zh].find((item) => typeof item === "string" && item.trim().length) || "";
}

export function communityPrompt(template, locale) {
  return localizedTemplateValue(template.prompt, locale) || localizedTemplateValue(template.body, locale);
}

function wrapLines(text, maxChars = 64, maxLines = 8) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lines = [];
  let cursor = 0;
  while (cursor < clean.length && lines.length < maxLines) {
    lines.push(clean.slice(cursor, cursor + maxChars).trim());
    cursor += maxChars;
  }
  if (cursor < clean.length && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, maxChars - 1)}…`;
  }
  return lines.join("\n");
}

/** Builds an editable VOO canvas document from an online visual/prompt template. */
export function createPromptTemplateDoc(template, locale) {
  const width = Number(template.width) > 0 ? Number(template.width) : 1440;
  const height = Number(template.height) > 0 ? Number(template.height) : 900;
  const title = localizedTemplateValue(template.title, locale) || template.id || "Community Template";
  const prompt = communityPrompt(template, locale);
  const description = localizedTemplateValue(template.description, locale);
  const doc = createDocument(width, height, "#111114");

  const nodes = [];
  if (template.preview) {
    nodes.push(
      createImageNode({
        x: 0,
        y: 0,
        width,
        height,
        src: template.preview,
        name: title,
      }),
    );
  } else {
    const pad = 72;
    const cardW = width - pad * 2;
    const cardH = height - pad * 2;
    nodes.push(
      createRectNode({
        x: pad,
        y: pad,
        width: cardW,
        height: cardH,
        fill: "#18181C",
        stroke: "#2A2A32",
        strokeWidth: 1,
      }),
      createTextNode({
        x: pad + 56,
        y: pad + 64,
        text: title,
        fill: "#FFFFFF",
        fontSize: 40,
      }),
      createTextNode({
        x: pad + 56,
        y: pad + 144,
        text: wrapLines(description || prompt, 60, 10),
        fill: "#A1A1AA",
        fontSize: 20,
      }),
    );
  }

  doc.nodes = nodes;
  if (prompt) doc.templatePrompt = prompt;
  return doc;
}

/** Builds an editable Design Style starter board with real tokens applied to the document. */
export function createStyleTemplateDoc(style, locale) {
  const width = 1440;
  const height = 900;
  const colors = style?.designTokens?.colors ?? {};
  const bg = colors.canvas || colors.bg || colors.background || "#0E0F12";
  const surface = colors.surface || colors.card || "#17181D";
  const surfaceMuted = colors.surfaceMuted || colors.muted || "#24262E";
  const text = colors.text || colors.foreground || "#FFFFFF";
  const muted = colors.textMuted || colors.secondary || colors.muted || "#9CA3AF";
  const accent = colors.action || colors.accent || colors.primary || "#A7FFD4";
  const accentText = colors.actionText || colors.primaryText || bg;
  const border = colors.divider || colors.border || "#2A2B32";
  const name =
    locale === "zh"
      ? style?.nameZh || style?.name || style?.id || "Design Style"
      : style?.name || style?.nameZh || style?.id || "Design Style";
  const tagline =
    locale === "zh"
      ? style?.taglineZh || style?.tagline || ""
      : style?.tagline || style?.taglineZh || "";

  const doc = createDocument(width, height, bg);
  const nodes = [
    // Header
    createRectNode({ x: 0, y: 0, width, height: 80, fill: surface, stroke: border, strokeWidth: 1 }),
    createTextNode({ x: 56, y: 26, text: name, fill: text, fontSize: 24 }),
    createRectNode({ x: width - 196, y: 20, width: 140, height: 40, fill: accent, stroke: "transparent", strokeWidth: 0 }),
    createTextNode({
      x: width - 164,
      y: 31,
      text: locale === "zh" ? "开始设计" : "Get Started",
      fill: accentText,
      fontSize: 14,
    }),

    // Left showcase: title + tagline + token swatches + sample card
    createTextNode({ x: 56, y: 132, text: name, fill: text, fontSize: 48 }),
    ...(tagline
      ? [createTextNode({ x: 56, y: 204, text: wrapLines(tagline, 46, 2), fill: muted, fontSize: 18 })]
      : []),

    // Color token swatches
    ...[
      { label: "Canvas", color: bg },
      { label: "Surface", color: surface },
      { label: "Muted", color: surfaceMuted },
      { label: "Accent", color: accent },
      { label: "Text", color: text },
    ].flatMap((swatch, idx) => {
      const sx = 56 + idx * 144;
      const sy = 280;
      return [
        createRectNode({ x: sx, y: sy, width: 124, height: 76, fill: swatch.color, stroke: border, strokeWidth: 1 }),
        createTextNode({ x: sx, y: sy + 88, text: swatch.label, fill: muted, fontSize: 12 }),
        createTextNode({ x: sx, y: sy + 106, text: String(swatch.color), fill: text, fontSize: 12 }),
      ];
    }),

    // Sample UI Card styled with the preset's tokens
    createRectNode({ x: 56, y: 444, width: 700, height: 376, fill: surface, stroke: border, strokeWidth: 1 }),
    createTextNode({
      x: 92,
      y: 486,
      text: locale === "zh" ? "组件与排版示例" : "Component & Typography Sample",
      fill: text,
      fontSize: 24,
    }),
    createTextNode({
      x: 92,
      y: 530,
      text: wrapLines(
        tagline || (locale === "zh" ? "当前画布已应用该设计风格的色彩与间距规范，可直接编辑或继续使用 AI 扩展。" : "Design tokens from this style are applied to this canvas. Edit directly or continue with AI."),
        48,
        3,
      ),
      fill: muted,
      fontSize: 16,
    }),
    createRectNode({ x: 92, y: 720, width: 168, height: 48, fill: accent, stroke: "transparent", strokeWidth: 0 }),
    createTextNode({
      x: 132,
      y: 734,
      text: locale === "zh" ? "主要按钮" : "Primary CTA",
      fill: accentText,
      fontSize: 15,
    }),
    createRectNode({ x: 280, y: 720, width: 168, height: 48, fill: surfaceMuted, stroke: border, strokeWidth: 1 }),
    createTextNode({
      x: 320,
      y: 734,
      text: locale === "zh" ? "次要操作" : "Secondary",
      fill: text,
      fontSize: 15,
    }),

    // Right column: editable vector screen mockup styled with exact preset tokens
    createRectNode({ x: 816, y: 132, width: 568, height: 688, fill: surface, stroke: border, strokeWidth: 1 }),
    createRectNode({ x: 856, y: 172, width: 488, height: 220, fill: surfaceMuted, stroke: border, strokeWidth: 1 }),
    createTextNode({ x: 888, y: 212, text: name, fill: text, fontSize: 32 }),
    createTextNode({
      x: 888,
      y: 264,
      text: wrapLines(tagline || style?.fits || "Visual system preview", 36, 3),
      fill: muted,
      fontSize: 15,
    }),
    createRectNode({ x: 856, y: 424, width: 232, height: 168, fill: bg, stroke: border, strokeWidth: 1 }),
    createTextNode({ x: 880, y: 456, text: "Typography", fill: text, fontSize: 18 }),
    createTextNode({ x: 880, y: 492, text: "Aa Bb Cc 123", fill: muted, fontSize: 22 }),
    createRectNode({ x: 1112, y: 424, width: 232, height: 168, fill: bg, stroke: border, strokeWidth: 1 }),
    createTextNode({ x: 1136, y: 456, text: "Accent", fill: text, fontSize: 18 }),
    createRectNode({ x: 1136, y: 496, width: 184, height: 44, fill: accent, stroke: "transparent", strokeWidth: 0 }),
    createTextNode({ x: 1184, y: 510, text: "Action", fill: accentText, fontSize: 14 }),
    createRectNode({ x: 856, y: 620, width: 488, height: 160, fill: bg, stroke: border, strokeWidth: 1 }),
    createTextNode({
      x: 884,
      y: 656,
      text: style?.mode === "dark" ? "DARK SYSTEM" : "LIGHT SYSTEM",
      fill: accent,
      fontSize: 12,
    }),
    createTextNode({
      x: 884,
      y: 688,
      text: wrapLines(style?.fits || tagline || name, 42, 2),
      fill: muted,
      fontSize: 14,
    }),
  ];

  if (typeof style?.coverImage === "string" && style.coverImage.trim()) {
    nodes.push(
      createImageNode({
        name: `${name} Preview`,
        x: 856,
        y: 172,
        width: 488,
        height: 220,
        src: style.coverImage.trim(),
      }),
    );
  }

  doc.nodes = nodes;
  if (style?.designTokens) doc.designTokens = structuredClone(style.designTokens);
  if (typeof style?.designMd === "string") doc.designMd = style.designMd;
  if (style?.id) doc.designSystemId = style.id;
  return doc;
}

/** Builds a canvas-ready template descriptor for any Design Style preset. */
export function prepareCommunityDesignStyle(style, locale) {
  if (!style || typeof style !== "object") throw new Error("Design style is invalid");
  const title =
    locale === "zh"
      ? style.nameZh || style.name || style.id || "DesignStyle"
      : style.name || style.nameZh || style.id || "DesignStyle";
  return {
    title,
    category: "design-systems",
    assets: {},
    createDoc: () => createStyleTemplateDoc(style, locale),
  };
}

/** Local factories and downloaded documents must open through the same flow. */
export function prepareCommunityTemplate(template, locale) {
  if (typeof template.createDoc === "function") return { type: "design", template };
  const kind = template.kind || template.type || (template.document ? "design" : "prompt");
  const prompt = communityPrompt(template, locale);
  if (kind !== "design" || (!template.document && prompt.trim())) {
    if (!prompt.trim() && !template.preview) throw new Error("Template prompt is empty");
    return {
      type: "prompt",
      prompt,
      canvasTemplate: {
        title: localizedTemplateValue(template.title, locale) || template.id || "CommunityTemplate",
        category: template.categories?.[0] || template.category || "web",
        assets: {},
        createDoc: () => createPromptTemplateDoc(template, locale),
      },
    };
  }
  const envelope = typeof template.document === "string" ? JSON.parse(template.document) : template.document;
  const document = envelope?.document ?? envelope;
  if (
    !document ||
    typeof document !== "object" ||
    (!Array.isArray(document.nodes) && !Array.isArray(document.pages))
  ) {
    throw new Error("Template document is invalid");
  }
  return {
    type: "design",
    template: {
      title: localizedTemplateValue(template.title, locale) || template.id,
      category: template.categories?.[0] || template.category || "web",
      assets: structuredClone(envelope?.assets ?? template.assets ?? {}),
      createDoc: () => structuredClone(document),
    },
  };
}
