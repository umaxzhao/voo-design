import { describe, expect, it } from "vitest";
import {
  DESIGN_ARCHETYPE,
  formatDesignPrejudgmentPrompt,
  normalizeAgentFrameNesting,
  prejudgeDesignBrief,
  selectToolsForTurn,
} from "../../src/canvas/agent/design_prejudgment.js";
import { executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { shouldUseHtmlPipeline } from "../../src/canvas/agent/html_pipeline/pipeline.js";
import {
  DESIGN_SKILL_PRESETS,
  formatEnabledSkillsPrompt,
  selectRelevantSkills,
} from "../../src/shared/agent_skills.js";

describe("design_prejudgment (Juice-style one-shot pre-judgment)", () => {
  it("pre-judges compact centered card geometry for card/component prompts", () => {
    const result = prejudgeDesignBrief(
      "在画布中央画一个简洁的深色音乐播放器卡片，包含封面、歌名和播放按钮",
      { width: 1200, height: 800, nodes: [] },
    );
    expect(result.archetype).toBe(DESIGN_ARCHETYPE.CARD);
    expect(result.width).toBe(360);
    expect(result.height).toBe(460);
    expect(result.x).toBe(420);
    expect(result.y).toBe(170);
    expect(result.polarity).toBe("dark");
    expect(result.canvasEmpty).toBe(true);
  });

  it("pre-judges mobile, poster, slide, page, and explicit WxH overrides", () => {
    expect(prejudgeDesignBrief("设计一个 iOS 手机端设置页面").archetype).toBe(
      DESIGN_ARCHETYPE.MOBILE,
    );
    expect(prejudgeDesignBrief("做一张音乐节海报").archetype).toBe(
      DESIGN_ARCHETYPE.POSTER,
    );
    expect(prejudgeDesignBrief("Create a 800x600 pricing card")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.CARD,
      width: 800,
      height: 600,
    });
    expect(prejudgeDesignBrief("设计一个欧洲电动超跑品牌官网落地页")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.PAGE,
      width: 1440,
      height: 2400,
    });
    expect(prejudgeDesignBrief("设计一个电动超跑官网首屏")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.PAGE,
      width: 1440,
      height: 960,
    });
    expect(prejudgeDesignBrief("设计一个京都爵士酒吧官网首页：首屏大图、中段唱片表、底部页脚")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.PAGE,
      width: 1440,
      height: 2400,
    });
    expect(prejudgeDesignBrief("Create a 1440x3200 full product website")).toMatchObject({
      archetype: DESIGN_ARCHETYPE.PAGE,
      width: 1440,
      height: 3200,
    });
  });

  it("pre-judges diverse design formats: App home, square vinyl sleeve, keynote slide, VI brand board, and dashboard", async () => {
    const { detectDesignFormat } = await import("../../src/canvas/agent/html_pipeline/generate_html.js");
    const app = prejudgeDesignBrief("做一个极简精品咖啡点单 App 首页");
    expect(app).toMatchObject({ archetype: DESIGN_ARCHETYPE.MOBILE, width: 390, height: 844 });
    expect(detectDesignFormat("做一个极简精品咖啡点单 App 首页", app)).toBe("mobile");

    const cover = prejudgeDesignBrief("设计一张独立电子音乐黑胶唱片封面");
    expect(cover).toMatchObject({ archetype: DESIGN_ARCHETYPE.POSTER, width: 1080, height: 1080 });
    expect(detectDesignFormat("设计一张独立电子音乐黑胶唱片封面", cover)).toBe("poster");

    const slide = prejudgeDesignBrief("做一个 16:9 工业设计发布会 PPT 封面页");
    expect(slide).toMatchObject({ archetype: DESIGN_ARCHETYPE.SLIDE, width: 1440, height: 810 });
    expect(detectDesignFormat("做一个 16:9 工业设计发布会 PPT 封面页", slide)).toBe("slide");

    const board = prejudgeDesignBrief("做一个独立烘焙品牌的品牌 VI 视觉识别规范板");
    expect(board).toMatchObject({ archetype: DESIGN_ARCHETYPE.POSTER, width: 1440, height: 1080 });
    expect(detectDesignFormat("做一个独立烘焙品牌的品牌 VI 视觉识别规范板", board)).toBe("brandBoard");

    const dash = prejudgeDesignBrief("做一个暗黑极简智能音频硬件控制仪表盘");
    expect(dash).toMatchObject({ archetype: DESIGN_ARCHETYPE.PAGE, width: 1440, height: 960 });
    expect(detectDesignFormat("做一个暗黑极简智能音频硬件控制仪表盘", dash)).toBe("dashboard");
  });

  it("includes zero-waste and non-vision guardrails in formatted prompt", () => {
    const prejudgment = prejudgeDesignBrief("画一个深色音乐播放器卡片", {
      width: 1200,
      height: 800,
      nodes: [],
    });
    const textOnlyPrompt = formatDesignPrejudgmentPrompt(prejudgment, {
      supportsVision: false,
    });
    expect(textOnlyPrompt).toContain("empty 1200x800 canvas");
    expect(textOnlyPrompt).toContain("360x460");
    expect(textOnlyPrompt).toContain("clipsContent: true");
    expect(textOnlyPrompt).toContain("Probe");
    expect(textOnlyPrompt).toContain("do NOT loop on capture_canvas");
  });

  it("routes Chinese 画 + card creation prompts on empty canvas to html pipeline", () => {
    const prevDoc = globalThis.document;
    globalThis.document = { createElement: () => ({}) };
    try {
      const editor = { getDocument: () => ({ nodes: [] }) };
      expect(
        shouldUseHtmlPipeline({
          editor,
          userText: "在画布中央画一个简洁的深色音乐播放器卡片",
        }),
      ).toBe(true);
      expect(
        shouldUseHtmlPipeline({
          editor,
          userText: "修改一下现有卡片的颜色",
        }),
      ).toBe(false);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("includes the 6 new curated craft skills and routes only top relevant skills on demand", () => {
    const presetIds = new Set(DESIGN_SKILL_PRESETS.map((p) => p.id));
    for (const id of [
      "preset-swiss-grid",
      "preset-linear-dark",
      "preset-editorial-type",
      "preset-bento-layout",
      "preset-data-viz",
      "preset-brand-poster",
    ]) {
      expect(presetIds.has(id)).toBe(true);
    }

    const allEnabled = DESIGN_SKILL_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      content: p.content,
      enabled: true,
    }));

    const mobileChosen = selectRelevantSkills(allEnabled, {
      userText: "设计一个 iOS 手机端音乐播放页面",
      archetype: DESIGN_ARCHETYPE.MOBILE,
      maxSkills: 3,
    });
    expect(mobileChosen).toHaveLength(3);
    expect(mobileChosen.some((s) => s.id === "preset-apple-design")).toBe(true);

    const kpiChosen = selectRelevantSkills(allEnabled, {
      userText: "生成一个 KPI 数据仪表盘看板",
      archetype: DESIGN_ARCHETYPE.PAGE,
      maxSkills: 3,
    });
    expect(kpiChosen.some((s) => s.id === "preset-data-viz")).toBe(true);

    const customSkill = {
      id: "custom-brand-rules",
      name: "My Brand",
      description: "Custom brand rules",
      content: "Use #FF3300 accent.",
      enabled: true,
    };
    const promptWithCustom = formatEnabledSkillsPrompt([customSkill, ...allEnabled], {
      userText: "画一个深色音乐播放器卡片",
      archetype: DESIGN_ARCHETYPE.CARD,
      maxSkills: 3,
    });
    expect(promptWithCustom).toContain("My Brand");
    expect(promptWithCustom).toContain("VOO Design");
    expect(promptWithCustom).toContain("VOO Design Skill v4.6");
    expect((promptWithCustom.match(/### Skill:/g) || []).length).toBe(4);

    // Custom motion skills should lead on motion briefs, not hijack static page prompts.
    const vooDesign = {
      id: "voo-design-custom",
      name: "VOO Design Skill",
      description: "Editable VOO designs and web pages with distinct composition.",
      content: "Editorial layout rules.",
      enabled: true,
    };
    const vooMotion = {
      id: "voo-motion-custom",
      name: "VOO Motion Skill",
      description: "Storyboard composition, shot pacing, motion, and video delivery.",
      content: "Expo-out bezier timing.",
      enabled: true,
    };
    const lottieMotion = {
      id: "lottie-motion-custom",
      name: "LottieFiles Motion Design",
      description: "Motion design and animation choreography. 动效、分镜、关键帧。",
      content: "Keyframe easing.",
      enabled: true,
    };
    const staticPageSkills = selectRelevantSkills([lottieMotion, vooDesign, vooMotion, ...allEnabled], {
      userText: "设计一个京都黑胶爵士酒吧官网首页",
      archetype: DESIGN_ARCHETYPE.PAGE,
      maxSkills: 3,
    });
    expect(staticPageSkills.map((s) => s.id)).toContain("voo-design-custom");
    expect(staticPageSkills.map((s) => s.id)).not.toContain("voo-motion-custom");
    expect(staticPageSkills.map((s) => s.id)).not.toContain("lottie-motion-custom");

    const motionBriefSkills = selectRelevantSkills([lottieMotion, vooDesign, vooMotion, ...allEnabled], {
      userText: "做一个 9 秒产品宣传片动效分镜和关键帧动画",
      archetype: DESIGN_ARCHETYPE.PAGE,
      maxSkills: 3,
    });
    expect(motionBriefSkills.map((s) => s.id)).toContain("voo-motion-custom");
    expect(motionBriefSkills.map((s) => s.id)).toContain("lottie-motion-custom");
  });

  it("does not treat a short skill name as mentioned inside another word", () => {
    const skill = (id, name) => ({ id, name, description: "", content: "x", enabled: true });
    const chosen = selectRelevantSkills(
      [skill("custom-poster", "Poster"), skill("custom-grid", "Grid"), skill("custom-motion", "Motion"), skill("custom-ui", "UI")],
      { userText: "build a quick landing page", maxSkills: 2 },
    );
    // "UI" is not mentioned by "quick" or "build"; all four tie on being custom.
    expect(chosen.map((entry) => entry.id)).toEqual(["custom-poster", "custom-grid"]);
  });

  it("slims irrelevant specialized tool schemas per turn while preserving core tools", () => {
    const mk = (name) => ({ type: "function", function: { name } });
    const fullTools = [
      mk("build_layout"),
      mk("create_frame"),
      mk("create_shape"),
      mk("mutate_layer_style"),
      mk("mutate_layer_layout"),
      mk("mutate_layer_text"),
      mk("create_icon"),
      mk("generate_image"),
      mk("inspect_layer_tree"),
      mk("capture_canvas"),
      mk("align_layers"),
      mk("delete_layer"),
      mk("place_model3d"),
      mk("list_comments"),
      mk("create_variable"),
      mk("export_code"),
    ];

    const cardTools = selectToolsForTurn(fullTools, "画一个深色音乐播放器卡片").map(
      (t) => t.function.name,
    );
    expect(cardTools).toContain("build_layout");
    expect(cardTools).toContain("create_frame");
    expect(cardTools).not.toContain("place_model3d");
    expect(cardTools).not.toContain("list_comments");
    expect(cardTools).not.toContain("create_variable");
    expect(cardTools).not.toContain("export_code");

    const model3dTools = selectToolsForTurn(fullTools, "放一个 3D 模型并导出 React code").map(
      (t) => t.function.name,
    );
    expect(model3dTools).toContain("place_model3d");
    expect(model3dTools).toContain("export_code");
  });

  it("auto-nests create_frame sub-frames inside an enclosing main frame", async () => {
    const nodes = [
      { id: "card-1", kind: "group", isFrame: true, name: "Music Player Card", x: 100, y: 100, width: 360, height: 460, parentId: null },
    ];
    let seq = 1;
    const editor = {
      getDocument: () => ({ nodes }),
      addRectAt: ({ x, y }) => {
        const node = { id: `sub-${seq++}`, kind: "rect", x, y, width: 100, height: 100, parentId: null };
        nodes.push(node);
        return node;
      },
      updateNode: (id, patch) => {
        const target = nodes.find((n) => n.id === id);
        if (target) Object.assign(target, patch);
      },
      commitEditorDocument: () => {},
    };

    const prevWin = globalThis.window;
    globalThis.window = { __vooEditor: editor };
    try {
      const res = await executeCanvasTool("create_frame", { x: 120, y: 120, width: 320, height: 240, name: "Cover" }, { editor });
      expect(res.ok).toBe(true);
      expect(res.parentId).toBe("card-1");
      expect(nodes.find((n) => n.id === res.layerId)?.parentId).toBe("card-1");

      // Explicit parentId: null keeps it top-level
      const topRes = await executeCanvasTool("create_frame", { x: 120, y: 120, width: 200, height: 200, name: "Overlay", parentId: null }, { editor });
      expect(topRes.parentId).toBeUndefined();
      expect(nodes.find((n) => n.id === topRes.layerId)?.parentId).toBeNull();
    } finally {
      globalThis.window = prevWin;
    }
  });

  it("removes stray Probe frames and nests orphan inner frames under the main root frame", () => {
    let doc = {
      nodes: [
        { id: "existing-1", kind: "group", isFrame: true, name: "Existing", x: 0, y: 0, width: 100, height: 100, parentId: null },
        { id: "main-card", kind: "group", isFrame: true, name: "Music Player Card", x: 400, y: 100, width: 360, height: 460, parentId: null },
        { id: "orphan-cover", kind: "group", isFrame: true, name: "Cover", x: 420, y: 120, width: 320, height: 260, parentId: null },
        { id: "probe-1", kind: "group", isFrame: true, name: "Probe", x: 500, y: 80, width: 48, height: 48, parentId: null },
        { id: "probe-child", kind: "path", name: "Play Glyph", x: 510, y: 90, width: 16, height: 16, parentId: "probe-1" },
      ],
    };
    const editor = {
      getDocument: () => doc,
      setDoc: (next) => { doc = next; },
    };

    const summary = normalizeAgentFrameNesting(editor, new Set(["existing-1"]));
    expect(summary).toEqual({ nested: 1, removed: 2 });
    expect(doc.nodes.find((n) => n.id === "probe-1")).toBeUndefined();
    expect(doc.nodes.find((n) => n.id === "probe-child")).toBeUndefined();
    expect(doc.nodes.find((n) => n.id === "orphan-cover")?.parentId).toBe("main-card");
    expect(doc.nodes.find((n) => n.id === "main-card")?.parentId).toBeNull();
  });
});
