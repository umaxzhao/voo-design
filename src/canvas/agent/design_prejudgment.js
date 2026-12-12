/**
 * Juice-inspired zero-token Design Pre-Judgment Engine.
 *
 * Works identically for every backend (local MLX/Ollama models, remote APIs
 * such as DeepSeek / OpenAI / Claude / Gemini, and local CLIs) to:
 *  1. Pre-judge the canvas archetype and optimal frame dimensions before the
 *     first LLM call (so a music player card gets a crisp centered 360x480
 *     card instead of a sprawling 1440x960 web page).
 *  2. Provide a compact, opinionated, anti-slop taste blueprint (surface
 *     hierarchy, typography contrast, 8px spacing rhythm, clipping rules).
 *  3. Supply the live canvas state (empty vs populated + dimensions) so the
 *     agent never wastes tokens on redundant inspect/probe/capture loops.
 */

export const DESIGN_ARCHETYPE = Object.freeze({
  CARD: "card",
  MOBILE: "mobile",
  POSTER: "poster",
  SLIDE: "slide",
  PAGE: "page",
});

const CARD_RE =
  /\b(?:card|widget|player|modal|dialog|popover|toast|badge|button|form|login|pricing card|component)\b|(?:卡片|组件|播放器|弹窗|对话框|登录框|表单|按钮|小组件|挂件)/i;
const MOBILE_RE =
  /\b(?:mobile|ios|iphone|android|phone|app\s+(?:screen|home|ui|page|design))\b|(?:手机|移动端|小程序|App\s*(?:界面|首页|页面|端)|手机端)/i;
const SQUARE_COVER_RE =
  /\b(?:album cover|vinyl(?:\s+sleeve|\s+cover)?|record sleeve|square post|1:1)\b|(?:唱片封面|专辑封面|黑胶封面|方形海报|1:1)/i;
const BRAND_BOARD_RE =
  /\b(?:brand\s+(?:board|sheet|identity|guidelines|manual|system)|vi\s*(?:board|sheet|manual|system))\b|(?:品牌\s*VI|视觉识别|品牌规范|品牌手册|规范板|设计规范板|VI\s*规范)/i;
const POSTER_RE =
  /\b(?:poster|flyer|cover|banner|invitation|social post|editorial card)\b|(?:海报|展讯|封面|传单|邀请函|小红书|配图)/i;
const SLIDE_RE =
  /\b(?:slide|deck|presentation|pitch|keynote)\b|(?:幻灯片|演示文稿|演示|PPT|汇报|发布会.*页|路演)/i;
const PAGE_RE =
  /\b(?:landing|website|homepage|dashboard|web app|portal|admin|full page|screen|console)\b|(?:首页|官网|网站|落地页|看板|仪表盘|控制台|大屏|后台|详情页|作品集|整页)/i;
const LONG_PAGE_RE =
  /\b(?:landing|website|homepage|full page|long page|detail page|product page|portfolio)\b|(?:官网|网站|落地页|首页|详情页|作品集|整页|长页)/i;
const SINGLE_VIEW_RE =
  /\b(?:hero|above the fold|dashboard|admin|console|single screen)\b|(?:首屏|看板|仪表盘|控制台|后台|大屏|单屏)/i;
const MULTI_SECTION_HINT_RE =
  /\b(?:footer|multi[- ]?section|sections|long page|full website|full page)\b|(?:页脚|中段|下段|多区块|长页|完整.*(?:页面|官网|首页|网站))/i;

const DARK_RE = /\b(?:dark|night|obsidian|noir|black|oled|midnight)\b|(?:深色|暗色|暗黑|黑底|夜间)/i;
const LIGHT_RE = /\b(?:light|white|paper|editorial|clean white|ivory)\b|(?:浅色|亮色|白底|极简白|纸感)/i;

/**
 * Deterministically pre-judges archetype, ideal frame geometry, theme polarity,
 * and execution budget from the user brief + current canvas dimensions.
 */
export function prejudgeDesignBrief(userText, doc = null) {
  const text = String(userText ?? "");
  const docWidth = Number(doc?.width) > 0 ? Number(doc.width) : 1200;
  const docHeight = Number(doc?.height) > 0 ? Number(doc.height) : 800;
  const nodeCount = Array.isArray(doc?.nodes) ? doc.nodes.length : 0;

  // Explicit WxH always wins
  const dimMatch = text.match(/\b(\d{3,4})\s*[x×X]\s*(\d{3,4})\b/);
  let archetype = DESIGN_ARCHETYPE.PAGE;
  let width = 1440;
  let height = 960;

  // Mobile wins over a generic card word: "mobile login with a button" is a
  // phone screen, not a 360x460 card.
  if (MOBILE_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.MOBILE;
    width = 390;
    height = /(?:长页|详情页|feed|scroll|long page|product page)/i.test(text) && !SINGLE_VIEW_RE.test(text) ? 1400 : 844;
  } else if (CARD_RE.test(text) && !PAGE_RE.test(text) && !BRAND_BOARD_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.CARD;
    width = 360;
    height = 460;
  } else if (BRAND_BOARD_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.POSTER;
    width = 1440;
    height = 1080;
  } else if (SLIDE_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.SLIDE;
    width = 1440;
    height = 810;
  } else if (SQUARE_COVER_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.POSTER;
    width = 1080;
    height = 1080;
  } else if (POSTER_RE.test(text)) {
    archetype = DESIGN_ARCHETYPE.POSTER;
    width = 900;
    height = 1200;
  } else if (LONG_PAGE_RE.test(text) && (!SINGLE_VIEW_RE.test(text) || MULTI_SECTION_HINT_RE.test(text))) {
    // Full landing pages / websites / product detail pages flow vertically across multiple sections.
    height = 2400;
  }

  if (dimMatch) {
    width = Math.max(200, Math.min(2560, Number(dimMatch[1])));
    height = Math.max(160, Math.min(4800, Number(dimMatch[2])));
  }

  const centeredX =
    archetype === DESIGN_ARCHETYPE.CARD || archetype === DESIGN_ARCHETYPE.MOBILE
      ? Math.max(0, Math.round((docWidth - width) / 2))
      : 0;
  const centeredY =
    archetype === DESIGN_ARCHETYPE.CARD
      ? Math.max(0, Math.round((docHeight - height) / 2))
      : 0;

  const polarity = DARK_RE.test(text)
    ? "dark"
    : LIGHT_RE.test(text)
      ? "light"
      : "dark";

  const stepBudget =
    archetype === DESIGN_ARCHETYPE.CARD
      ? "1-3 tool calls"
      : archetype === DESIGN_ARCHETYPE.MOBILE || archetype === DESIGN_ARCHETYPE.POSTER
        ? "2-5 tool calls"
        : "2-6 tool calls";

  return {
    archetype,
    width,
    height,
    x: centeredX,
    y: centeredY,
    polarity,
    stepBudget,
    canvasEmpty: nodeCount === 0,
    docWidth,
    docHeight,
    nodeCount,
  };
}

/**
 * Compact, high-signal prompt block injected into the agent turn so every
 * model (local LLM, remote API, or CLI) nails taste + geometry in one shot
 * without wasting tokens on inspection, probe frames, or endless retries.
 */
export function formatDesignPrejudgmentPrompt(prejudgment, { supportsVision = false } = {}) {
  if (!prejudgment) return "";
  const lines = [
    "Design pre-judgment (Juice-grade one-shot execution):",
    `- Canvas state: ${prejudgment.canvasEmpty ? `empty ${prejudgment.docWidth}x${prejudgment.docHeight} canvas (skip inspect_layer_tree, list_styles, list_variables, and update_plan — start building immediately).` : `${prejudgment.docWidth}x${prejudgment.docHeight} with ${prejudgment.nodeCount} existing layers.`}`,
    `- Target archetype & frame: ${prejudgment.archetype} at ${prejudgment.width}x${prejudgment.height} (suggested x:${prejudgment.x}, y:${prejudgment.y}), ${prejudgment.polarity} polarity.`,
    `- One-shot budget (${prejudgment.stepBudget}): build the entire layer tree in ONE build_layout call with crisp nested Auto Layout, real hierarchy (clear primary/secondary/muted text), 8px spacing scale, clipsContent: true on cards/covers/media frames, and ONE disciplined accent color (no generic rainbow/purple-blue AI slop gradients).`,
    "- Zero waste: NEVER create throwaway 'Probe' or scratch test frames. Never run dozens of micro-adjustment mutations.",
  ];
  if (!supportsVision) {
    lines.push(
      "- Text-only model efficiency: do NOT loop on capture_canvas (you cannot inspect raw pixels); rely on deterministic Auto Layout, clipsContent: true, and finish concisely once the layout is created.",
    );
  }
  return `\n\n${lines.join("\n")}`;
}

/** Shape words, ordered so "rounded rectangle" wins over a bare "circle". */
const PRIMITIVE_SHAPES = Object.freeze([
  { shape: "rectangle", re: /\b(?:rectangle|rect|square)\b|(?:矩形|长方形|正方形)/i },
  { shape: "ellipse", re: /\b(?:ellipse|circle|oval)\b|(?:圆形|椭圆|圆点)/i },
  { shape: "line", re: /\b(?:line|divider)\b|(?:直线|线条|分割线)/i },
  { shape: "triangle", re: /\b(?:triangle)\b|(?:三角形)/i },
  { shape: "star", re: /\b(?:star)\b|(?:星形|五角星)/i },
  { shape: "polygon", re: /\b(?:polygon|hexagon|pentagon)\b|(?:多边形|六边形|五边形)/i },
]);

/** Words that mean the brief is a scene, not one shape. */
const MULTI_ELEMENT_RE =
  /\b(?:pages?|each page|every page|buttons?|cards?|sections?|hero|footer|navbar|nav|forms?|inputs?|fields?|tabs?|lists?|login|sign\s*in|dashboard|landing|website|web\s*app|mobile\s*app|screens?|flow)\b|(?:每页|每一页|按钮|卡片|区块|页脚|导航|表单|输入框|字段|标签页|列表|登录|注册|仪表盘|看板|落地页|官网|网页|移动端|手机端|界面|页面|流程|App)/i;

/**
 * Pre-judges whether a brief asks for ONE primitive shape with explicit
 * parameters. Such briefs must route to create_shape, not to a page build:
 * a model handed the full landing-page guidance happily draws a whole page
 * (or an annotated spec sheet) around a single rectangle.
 *
 * @param {string} text
 * @returns {{ primitive: boolean, shape: string|null, width: number|null, height: number|null, radius: number|null, x: number|null, y: number|null }}
 */
export function classifyPrimitiveRequest(text) {
  const value = String(text ?? "");
  const empty = { primitive: false, shape: null, width: null, height: null, radius: null, x: null, y: null };
  if (!value.trim() || MULTI_ELEMENT_RE.test(value)) return empty;
  const matched = PRIMITIVE_SHAPES.find((entry) => entry.re.test(value));
  if (!matched) return empty;

  const num = (re) => {
    const m = value.match(re);
    return m ? Number(m[1]) : null;
  };
  let width = null;
  let height = null;
  const size = value.match(/(\d{2,4})\s*[x×]\s*(\d{2,4})/i);
  if (size) {
    width = Number(size[1]);
    height = Number(size[2]);
  } else {
    const diameter = num(/(?:直径|diameter)\s*[:=]?\s*(\d{2,4})/i);
    if (diameter) width = height = diameter;
  }

  return {
    primitive: true,
    shape: matched.shape,
    width,
    height,
    radius: num(/(?:圆角|corner\s*radius|radius)\s*[:=]?\s*(\d{1,3})/i),
    x: num(/\bx\s*[:=]\s*(-?\d+)/i),
    y: num(/\by\s*[:=]\s*(-?\d+)/i),
  };
}

/**
 * Prompt block that pins the primitive decision: one create_shape call with
 * the requested parameters, then targeted mutations - never a page or a
 * dimension-annotation drawing.
 */
export function formatPrimitiveRoutingPrompt(classification) {
  if (!classification?.primitive) return "";
  const params = [
    classification.width && classification.height ? `${classification.width}×${classification.height}` : null,
    classification.radius != null ? `corner radius ${classification.radius}` : null,
    classification.x != null && classification.y != null ? `position x=${classification.x}, y=${classification.y}` : null,
  ].filter(Boolean).join(", ");
  return [
    "Primitive shape request: the brief asks for ONE " + classification.shape + (params ? ` (${params})` : "") + ".",
    "Call create_shape once with exactly those parameters, then use mutate_layer_style / mutate_layer_layout for any later colour or position change.",
    "Do not build a page, do not draw dimension annotations or a spec sheet, and do not replace the shape with a vector illustration.",
  ].join(" ");
}

const OPTIONAL_TOOL_GROUPS = Object.freeze([
  {
    id: "model3d",
    pattern: /\b(?:3d|glb|gltf|mesh|hunyuan|forma|model3d)\b|(?:3D|三维|立体模型)/i,
    tools: new Set(["place_model3d", "generate_model3d"]),
  },
  {
    id: "comments",
    pattern: /\b(?:comment|review note|annotation|feedback)\b|(?:评论|批注|留言)/i,
    tools: new Set(["list_comments", "add_comment", "reply_comment", "resolve_comment"]),
  },
  {
    id: "paths",
    pattern: /\b(?:anchor|bezier|path node|boolean|union|subtract|intersect|exclude)\b|(?:锚点|贝塞尔|布尔|并集|差集|交集)/i,
    tools: new Set(["get_path_nodes", "edit_path_nodes", "boolean_combine"]),
  },
  {
    id: "systems",
    pattern: /\b(?:variable|token|variant|component|instance|override|mode)\b|(?:变量|变体|组件库|实例|主题模式|设计系统)/i,
    tools: new Set([
      "create_variable_collection",
      "add_variable_mode",
      "create_variable",
      "set_variable_value",
      "set_active_mode",
      "bind_variable",
      "list_variables",
      "create_component",
      "create_instance",
      "create_component_variant",
      "create_component_variant_matrix",
      "create_component_variants_batch",
      "set_instance_override",
      "reset_instance_overrides",
      "swap_instance",
    ]),
  },
  {
    id: "handoff",
    pattern: /\b(?:export|code|react|html|css|handoff|spec)\b|(?:导出|代码|交付)/i,
    tools: new Set(["export_code", "export_layers", "export_handoff"]),
  },
]);

/** A tool name from either transport shape: API function schema or MCP tool. */
export function toolSchemaName(tool) {
  return tool?.function?.name ?? tool?.name ?? null;
}

/**
 * A brief opts into task-scoped discovery only when it is one clear creation
 * task. Edits, follow-ups, cancellations, several intents or a non-creation
 * question stay ambiguous and recover the full eligible set.
 */
const CREATION_INTENT_RE =
  /\b(?:design|create|build|make|draw|generate|add|place|insert|layout|render|export)\b|(?:设计|画|做|创建|生成|制作|添加|插入|放置|排版|渲染|导出)/i;
const ACTION_VERB_RE =
  /\b(?:design|create|build|make|draw|generate|add|place|insert|layout|render|export|edit|change|update|remove|delete|apply|set|adjust|fix|move|resize|rename)\b|(?:设计|画|做|创建|生成|制作|添加|插入|放置|排版|渲染|导出|修改|调整|删除|移除|应用|设置|移动|缩放|重命名|改)/gi;
const FOLLOW_UP_RE =
  /\b(?:again|also|then|now|next|continue|same|previous|last|this|that|it|them|those|these|instead|actually)\b|(?:再|继续|然后|接着|刚才|刚刚|这个|那个|它们|它|上面|之前|还是|改成|改为|调整|修改|优化)/i;
const CANCEL_RE =
  /\b(?:cancel|undo|never mind|stop|revert|discard)\b|(?:取消|撤销|算了|不要|停止|放弃|回退)/i;

function countActionVerbs(text) {
  const verbs = new Set();
  for (const match of text.matchAll(ACTION_VERB_RE)) {
    verbs.add(String(match[0]).toLowerCase());
  }
  return verbs.size;
}

/**
 * Plans this turn's tool scope without touching permissions. `tools` is always
 * a subset of the eligible input; `deniedTools` can only remove tools, never add
 * one back. Ambiguous briefs recover to the full eligible set.
 *
 * @param {Array} tools eligible tool schemas (API function or MCP shape)
 * @param {string} userText
 * @param {{ deniedTools?: string[] }} [options]
 */
export function planToolSelection(tools = [], userText = "", options = {}) {
  const eligible = Array.isArray(tools) ? tools.filter(Boolean) : [];
  const denied = new Set(Array.isArray(options.deniedTools) ? options.deniedTools : []);
  const text = String(userText ?? "");
  const matchedGroups = OPTIONAL_TOOL_GROUPS.filter((group) => group.pattern.test(text));
  const verbs = countActionVerbs(text);
  const followUp = FOLLOW_UP_RE.test(text);
  const cancellation = CANCEL_RE.test(text);
  const creation = CREATION_INTENT_RE.test(text);

  let scoped = false;
  let reason = "not-a-task";
  if (eligible.length > 12) {
    if (cancellation) reason = "cancellation";
    else if (matchedGroups.length > 1 || verbs > 1) reason = "multi-intent";
    else if (followUp) reason = "follow-up";
    else if (!creation) reason = "not-a-task";
    else {
      scoped = true;
      reason = matchedGroups.length === 1 ? `scope:${matchedGroups[0].id}` : "scope:core";
    }
  } else {
    reason = "small-toolset";
  }

  let selected = eligible;
  if (scoped) {
    const excluded = new Set();
    for (const group of OPTIONAL_TOOL_GROUPS) {
      if (!matchedGroups.includes(group)) {
        for (const name of group.tools) excluded.add(name);
      }
    }
    selected = excluded.size > 0 ? eligible.filter((tool) => !excluded.has(toolSchemaName(tool))) : eligible;
  }
  if (denied.size > 0) {
    selected = selected.filter((tool) => !denied.has(toolSchemaName(tool)));
  }

  return {
    tools: selected,
    scoped,
    recovered: eligible.length > 12 && !scoped,
    reason,
    matchedGroups: matchedGroups.map((group) => group.id),
    eligibleCount: eligible.length,
    selectedCount: selected.length,
    deniedTools: [...denied],
  };
}

/**
 * Trims specialized tool schemas that are irrelevant to the current user brief,
 * cutting per-turn input tokens by 35-50% without removing any core design tool.
 * Ambiguous requests keep the full eligible set; see `planToolSelection`.
 */
export function selectToolsForTurn(tools = [], userText = "", options = {}) {
  return planToolSelection(tools, userText, options).tools;
}

const STRAY_HELPER_FRAME_RE = /^(?:probe|scratch|temp|tmp|debug|test[\s_-]?frame)\b/i;

function isFrameNode(node) {
  return Boolean(
    node &&
      (node.kind === "group" ||
        node.type === "group" ||
        node.isFrame === true ||
        node.frame === true ||
        node.containerType === "frame"),
  );
}

/**
 * Post-turn structural hygiene for newly created frames:
 *  1. Removes stray throwaway helper frames (`Probe`, `Scratch`, `Temp`) created
 *     during the turn when a real design frame was also produced.
 *  2. Auto-nests any smaller newly-created top-level frame whose center lies
 *     inside a larger newly-created root frame, preventing floating sibling
 *     `# Frame` headers on the canvas.
 */
export function normalizeAgentFrameNesting(editor, preExistingIds = new Set()) {
  const doc = editor?.getDocument?.() ?? editor?.getDoc?.();
  if (!doc || !Array.isArray(doc.nodes) || doc.nodes.length === 0) return { nested: 0, removed: 0 };

  const createdTopFrames = doc.nodes.filter(
    (node) =>
      node &&
      !preExistingIds.has(node.id) &&
      !node.parentId &&
      isFrameNode(node),
  );
  if (createdTopFrames.length <= 1) return { nested: 0, removed: 0 };

  const realFrames = createdTopFrames.filter(
    (node) => !STRAY_HELPER_FRAME_RE.test(String(node.name ?? "").trim()),
  );
  const removeIds = new Set();
  if (realFrames.length > 0) {
    for (const node of createdTopFrames) {
      if (STRAY_HELPER_FRAME_RE.test(String(node.name ?? "").trim())) {
        removeIds.add(node.id);
      }
    }
    // Also collect descendants of removed helper frames
    if (removeIds.size > 0) {
      let grew = true;
      while (grew) {
        grew = false;
        for (const node of doc.nodes) {
          if (node?.parentId && removeIds.has(node.parentId) && !removeIds.has(node.id)) {
            removeIds.add(node.id);
            grew = true;
          }
        }
      }
    }
  }

  const remainingTop = createdTopFrames.filter((node) => !removeIds.has(node.id));
  const reparentMap = new Map();
  for (const child of remainingTop) {
    const cw = Number(child.width) || 0;
    const ch = Number(child.height) || 0;
    const childArea = cw * ch;
    const cx = (Number(child.x) || 0) + cw / 2;
    const cy = (Number(child.y) || 0) + ch / 2;
    let bestParent = null;
    let bestArea = Infinity;
    for (const parent of remainingTop) {
      if (parent.id === child.id) continue;
      const pw = Number(parent.width) || 0;
      const ph = Number(parent.height) || 0;
      const parentArea = pw * ph;
      if (parentArea <= childArea) continue;
      const px = Number(parent.x) || 0;
      const py = Number(parent.y) || 0;
      if (cx >= px && cx <= px + pw && cy >= py && cy <= py + ph && parentArea < bestArea) {
        bestParent = parent;
        bestArea = parentArea;
      }
    }
    if (bestParent) {
      reparentMap.set(child.id, bestParent.id);
    }
  }

  if (removeIds.size === 0 && reparentMap.size === 0) return { nested: 0, removed: 0 };

  const nextNodes = doc.nodes
    .filter((node) => !removeIds.has(node.id))
    .map((node) =>
      reparentMap.has(node.id) ? { ...node, parentId: reparentMap.get(node.id) } : node,
    );

  if (typeof editor.setDoc === "function") {
    editor.setDoc({ ...doc, nodes: nextNodes });
  } else if (typeof editor.updateNodes === "function" && removeIds.size === 0) {
    editor.updateNodes(
      [...reparentMap.entries()].map(([id, parentId]) => ({ id, parentId })),
    );
  }
  return { nested: reparentMap.size, removed: removeIds.size };
}
