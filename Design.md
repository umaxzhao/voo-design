---
name: VOO Design
theme: dark-only
sourceOfTruth: design/tokens.cjs
gate: npm run lint:design
surfaces:
  page: "#000000"         # html / body / #root
  panel: "#171717"        # neutral-900 — 浮动面板、工具条、抽屉（可配 95% + backdrop-blur）
  raised: "#262626"       # neutral-800 — 面板内控件、输入底、卡片
  hover: "#404040"        # neutral-700 — 优先用 alpha wash: bg-white/[0.08]
  stage: "#525252"        # neutral-600 — .canvas-stage 画布底
lines:
  default: "rgba(255, 255, 255, 0.06)"  # border-line
  strong: "rgba(255, 255, 255, 0.14)"   # border-line-strong
shell:
  outerBorder: "2px solid #b2ffd6"      # .editor-shell (radius 16px)
  innerRadius: "12px"                   # .editor-shell-inner (bg #000; embed 模式去边框与圆角)
breakpoints:
  compact: "920px"
  mobile: "768px"                       # 单行 56px 顶栏、底部互斥抽屉、pointer: coarse 触控优化
  narrow: "560px"
accents:
  frame: "#b2ffd6"        # 绿色外框（产品特色，严禁移除）及图像端口
  mint: "#a7ffd4"         # 系统强调、连接状态、选中与 Focus Ring
  purple: "#E5B2FF"       # AI 动作、蒙版、编辑器高亮（紫底文字用 #eed0ff）
  yellow: "#ffe066"       # 素材库与资源高亮
  portText: "#b2ccff"     # 文本端口
semantic:
  neutral: "结构层级唯一灰阶（禁用 zinc / gray / stone / slate 及偏色灰 hex）"
  emerald: "成功 / 就绪（优先 bg-emerald-500/10 text-emerald-400）"
  amber: "警告 / 待处理"
  rose: "错误 / 危险"
typography:
  ui: "OpenMono, system-ui, -apple-system, sans-serif"
  mono: "OpenMono, Intel One Mono, monospace"
  scalePx: [9, 10, 11, 12, 15]   # 12px 可写 text-xs；15px 仅用于单一展示标题（如 Agent 欢迎语）
  weights:
    body: "font-normal (400)"
    title: "font-medium (500)"
    display: "font-bold (700) — 仅允许与 text-[15px] 或 brand-name 同用"
radius:
  md: "6px  — 色块、缩略图、小标签"
  lg: "8px  — 按钮、菜单项、小型控件"
  xl: "12px — 输入框、属性行、卡片"
  2xl: "16px — 面板、浮层 Popover"
  3xl: "24px — 抽屉、大型弹窗"
  full: "胶囊、状态圆点、头像、滑块拇指"
shadows:
  pop: "0 8px 24px rgba(0, 0, 0, 0.5)   — Tooltip、胶囊浮条"
  menu: "0 14px 36px rgba(0, 0, 0, 0.55) — 下拉菜单、Select"
  panel: "0 24px 64px rgba(0, 0, 0, 0.6) — 抽屉、弹窗、大型面板"
icons:
  strokeWidth: 1.5
  emojiInUi: forbidden
---

# VOO 界面设计原则与视觉规范

本文件是 VOO Design 的界面设计总规范，同时约束**产品复杂度**与**视觉语言**。
所有视觉数值与机器校验规则以 [design/tokens.cjs](design/tokens.cjs) 和 `npm run lint:design` 为单一真相源。

---

## 一、产品复杂度原则（最高优先级）

### 第一条：不要做特别复杂的事

这是默认原则，不是建议。遇到“可以再加一个选项”的时候，先问：

1. 能不能**不做**？
2. 能不能**合并**到已有控件？
3. 能不能**自动**替用户决定？
4. 只有前三项都不可行，才增加新控件。

**在“功能更丰富”和“界面更简单”之间，选简单。** 更复杂的能力可以有，但必须放到二级入口，不能增加默认界面的负担。

### 默认界面只放主任务

- 首屏只保留完成当前任务必须的控件；
- 一个区域只承担一个主要任务；
- 同类选项只保留一个入口，不能出现两个地方控制同一个属性；
- 默认值能覆盖大多数场景时，不要把它变成显式选项；
- 解释“为什么”的说明段落默认不常驻，收进 `?` 提示或设置页。

验收标准：用户第一眼能说清楚“这里主要让我做什么”，不需要先读一排选项或说明文字。

### 渐进披露

高级能力放在一个清楚的入口后面，而不是平铺出来：

- 一个设置按钮 / 一个“更多”菜单；
- 点击后出现一个浮层或抽屉；
- 关闭后默认界面恢复干净。

本仓库的实际范例：

- **欢迎页 Prompt**：默认只有输入框、附件、模型、发送；类型、风格、设计系统、候选数、画布尺寸全部收进一个设置浮层。
- **画笔面板**：默认只有颜色、粗细、透明度、画笔列表；硬度、流量、平滑、压力、圆度、角度收进点击画笔后的详情浮层。
- **Fill / Stroke**：默认一行只显示类型图标、颜色/渐变预览、透明度和可见性；类型切换使用一个紧凑菜单，不铺开所有 paint 选项。
- **外部 MCP 服务器**：默认折叠添加表单，常用预设（Forma / Claude Code / Figma 等）只在展开“添加服务器”后出现。

### 新增功能前先做减法

- 先检查是否已有组件、已有设置或已有入口可以复用；
- 两个控件表达同一件事时，删掉一个；
- 一个面板超过两屏才能看完时，先拆分或收纳，而不是继续加行；
- 不要为了“看起来完整”增加重复的说明、标题、分割线或状态标签。

### 例外

专业工具可以复杂，但复杂必须**有理由、可发现、默认收起**。如果某个能力确实需要同时展示很多参数，用一个独立的详情面板承载，不要污染主面板。

---

## 二、视觉语言规范（与 `lint:design` 对齐）

### 1. 风格定位与扁平原则

- **纯深色专业工具**（UI 对标 Figma，图像处理对标 Affinity，不做浅色版）。
- **绿色外框 `#b2ffd6` 是产品标志性特色，严禁移除**；Linux 隐藏系统顶栏与菜单栏，标题栏不放保存按钮。
- **扁平、克制、无拟物**：
  - 禁止 UI 渐变（`bg-gradient-to-*`）、内阴影（`shadow-inner`）、组件级阴影（`shadow-md` / `shadow-lg` / `drop-shadow`）与原生 `accent-color`（使用 `.flat-range` / `.flat-check`）。
  - 层次通过**明度阶梯**表达（`#000000` → `neutral-900` → `neutral-800` → `bg-white/[0.08]`），而非边框堆砌。

### 2. 色彩与对比度

- **结构灰阶**：严格使用 Tailwind `neutral-*`（R=G=B 无偏色）或语义 surface 类（`bg-surface-panel` / `bg-surface-raised` / `bg-surface-card`），禁用 `zinc` / `gray` / `stone` / `slate` 及偏色灰 hex。
- **双核心强调色**：
  - `#a7ffd4`（`accent-mint`，连同 `#b2ffd6` 外框/端口）：系统状态、聚焦环（`focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40`）、选中与连线。
  - `#E5B2FF`（`accent-purple`，紫底文字 `#eed0ff` / `accent-purpleText`）：AI 能力、蒙版与编辑器高亮。
- **语义色**：仅限 `emerald` / `amber` / `rose`；**禁止实心彩色徽章/标签**，一律采用低饱和底色 + 语义文字（如 `bg-rose-500/10 text-rose-400`），仅 `rounded-full` 小状态圆点允许实心。
- **多 Agent 身份色 & 第三方品牌色**：
  - `AGENT_IDENTITY_COLORS`（8 色）**仅限 `rounded-full` 小状态圆点**，禁止作为面板底色、文字或边框色；
  - 第三方品牌色及 Design Bot 头像色仅限各自图标内部，新增前必须先登记在 `design/tokens.cjs` 的 `BRAND_COLORS`。
- **对比度底线**：
  - 正文与标签禁止 `text-neutral-600` 及更暗色值（确保 ≥ 3:1）；
  - 输入占位符禁止 `placeholder:text-neutral-500` 及更暗色值（确保 ≥ 4.5:1）。

### 3. 排版与字阶

- **字体**：UI 英文与等宽数字使用 `OpenMono`（回退系统无衬线 / `Intel One Mono`）。
- **严格字阶**：仅允许 `text-[9px]`、`text-[10px]`、`text-[11px]`、`text-[12px]`（或 `text-xs`）以及单一展示标题 `text-[15px]`；禁止 `text-sm`、`text-base`、`text-lg` 等任意越阶字号。
- **字重克制**：正文 `font-normal`，标题 `font-medium`；`font-bold` 仅限 `text-[15px]` 或 `brand-name`；禁止 `font-extrabold` / `font-black`。

### 4. 边界、圆角与投影

- **边框为最后手段**：优先用背景明度区分层次；确需分隔时只用 `border-line`（`white/6`）、`border-line-strong`（`white/14`）或 `border-white/*` 半透明白线，禁止 `border-neutral-*` 等实色灰边。
- **应用外框（`.editor-shell`）**：独立窗口外层为 `2px solid #b2ffd6`、`16px` 圆角，内层 `.editor-shell-inner` 为 `12px` 圆角纯黑底；嵌入模式（`data-embed="true"`）自动去外框、去圆角铺满。
- **圆角阶梯**：只允许 `rounded-md` (6px)、`rounded-lg` (8px)、`rounded-xl` (12px)、`rounded-2xl` (16px)、`rounded-3xl` (24px) 与 `rounded-full`；禁止裸 `rounded` 或任意 `rounded-[Npx]`。
- **投影仅用于浮层**：只允许 `shadow-pop`、`shadow-menu`、`shadow-panel`（节点卡片用 `shadow-card`）；禁止 `shadow` / `shadow-sm` / `shadow-xl` / `shadow-2xl` 或手写黑色阴影。

### 5. 图标与反“AI 模板味”禁令

- **图标规范**：统一使用 Lucide 或自定义线性 SVG，默认 `strokeWidth={1.5}`；**界面文案与控件严禁出现 Emoji**。
- **反 AI 模板味**：
  - 图标裸放，禁止用无交互装饰底块（tinted tile）包裹图标；
  - 悬停只做颜色/明度变化（`transition-colors`），禁止 `hover:-translate-y-*` 卡片上浮；
  - 动效仅表达真实状态（加载用 `animate-spin`，运行中用 `animate-pulse`），禁止 `animate-bounce` / `animate-ping`。

### 6. 交互状态、无障碍与响应式

- **键盘焦点**：指针点击保持无框扁平（`:focus:not(:focus-visible) { outline: none }`），**严禁移除 `:focus-visible`**，所有可交互元素必须保留清晰键盘焦点环（`focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40`）。
- **动效降级**：所有持续动画与过渡必须尊重 `@media (prefers-reduced-motion: reduce)`。
- **响应式断点**：`<= 768px` 进入移动端编辑器布局（单行 `56px` 顶栏、底部全宽互斥抽屉）；`pointer: coarse` 触控环境下保证可点击热区不拥挤。

---

## 三、高频组件速查

| 组件 | 推荐形态 |
| --- | --- |
| **浮动面板 / 侧栏 / 抽屉** | `bg-neutral-900/95` + `rounded-2xl`（大抽屉 `rounded-3xl`）+ `shadow-panel`，内部控件用 `bg-neutral-800` 或 `bg-white/[0.04]` 提亮。 |
| **检查器属性行 / 数值输入** | 高度 `h-7`、`rounded-xl`、`text-[11px] font-mono`，数值调节优先复用 `ScrubField`，不重复造滑块+输入框组合。 |
| **表单原语（滑块 / 复选框）** | 统一使用 `.flat-range`（`3px` 半透明轨道 + `12px` `#f5f5f5` 圆形拇指）与 `.flat-check`（`12px` 方形、`3px` 圆角，已在 `tokens.cjs` 豁免），禁用原生 `accent-color`。 |
| **按钮（图标 / 次要 / 激活）** | 图标按钮 `h-7 w-7` 或 `h-8 w-8`，`rounded-lg`（顶栏胶囊内用 `rounded-full`），悬停 `hover:bg-white/[0.08]`；激活态 `bg-white text-black` 或系统强调色；统一带 `focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40`。 |
| **二级浮层（Popover / Menu）** | `rounded-2xl` + `shadow-menu` / `shadow-pop`，菜单项 `rounded-lg` + `text-[11px]`，关闭后不残留占位。 |

---

## 四、Review Checklist

提交 UI 改动前自查：

- [ ] 默认界面是否只有一个明确主任务？删掉一个控件后主任务仍能完成就删。
- [ ] 是否有选项在 80% 场景可用默认值却被常驻展示？高级项是否收在二级入口后？
- [ ] 是否有重复入口、重复文案、重复状态或越界装饰（渐变 / 实色边框 / 图标底块 / Emoji）？
- [ ] 颜色、字阶、圆角、阴影与对比度是否全部落在顶部 YAML Token 范围内？
- [ ] 是否已通过 `npm run lint:design`？
