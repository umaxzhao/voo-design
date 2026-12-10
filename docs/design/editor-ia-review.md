# Editor IA Review & Bottom AI Toolbar Spec

> 角色：设计工具的专业设计师（对标 Figma 的 UX/IA）。本文只做设计与规格，不改产品代码。
>
> | 项 | 值 |
> | --- | --- |
> | 文档状态 | Draft, ready for handoff |
> | 日期 | 2026-12-11 |
> | 分支 | `umaxzhao/voo-design-tool-designer` |
> | 源码基线 | `617f2806` |
> | 对应实现任务 | `voo-bottom-ai-toolbar` |
> | 走查方式 | 源码静态走查（未启动应用、未做运行时截图） |
> | 适用范围 | `src/canvas/components/editor_*`, `src/app_title_bar.jsx`, `src/App.jsx` |
>
> UI 文案一律以 i18n key 为准；本文中的英文/中文标签只用于说明。

---

## 0. 结论摘要

### Top 5 结构问题

1. **AI 入口碎裂，AI 的语义不一致。** 同一个 AI 动作会同时出现在底部主行、AI 菜单和 More 菜单；右侧检查器、顶部修复工具和 Web AI 还有各自的 AI 入口；有些 AI 项点一下立即执行，有些却打开输入框，外观完全一样。
2. **底部同时存在两套工具条，且两个 “More” 同名同图标。** 一个是上下文操作条（BAT 的前身），一个是缩放/视图条；后者也把菜单叫 “More actions”。上下文条还会随画板位置漂移，可能跑出视口。
3. **同一动作有 3 到 5 个入口，各入口的能力集合还不一致。** 删除、复制、排列、编组、布尔、裁剪都在多个 surface 重复，但有的入口有 “置顶/置底”，有的只有 “上移/下移”，有的在锁定图层上仍可点。
4. **顶部工具栏缺少分组、优先级和溢出模型。** 一行里混着选择、变换、矢量创建、像素绘制、修复、3D 和手形；窄宽度下靠 `overflow-x-auto no-scrollbar` 直接藏掉，没有可见的溢出入口。
5. **文档/页面导航有三套并存的模型。** 顶部文档标签、左下角页面切换器、图层面板里的 canvas pages 各自为政；加画布入口也有四个。

### 底部工具栏规格摘要

- **一个实例、固定停靠。** 底部只保留一条 BAT，固定在缩放条上方（桌面 `bottom: 48px`），不再按画板/页面各挂一条，也不再随选中对象上下漂移。
- **四段式结构。** `身份 chip`（可省略）+ `AI 区`（主按钮 + 最多 3 个快捷 AI）+ `编辑区`（最多 3 个）+ `More`。More 永远在最后且不滚动。
- **AI 主入口是 split button。** 主按钮打开 AI 输入框，chevron 打开 AI 动作菜单；不再用一个 sparkle 按钮同时承担两种行为。
- **按状态给动作，不按字符串 fallback。** 明确的状态判定顺序：readOnly → transform → pen → pixel selection → multi → single → idle。未知类型不再默默落到 `shape`。
- **优先级溢出，不横向滚动。** 对象态下 P0（AI 主按钮、More）永远显示；P1 按宽度填充；P2 进对应菜单（AI → AI 菜单，非 AI → More）。
- **AI 语义可预测。** 会打开输入框的动作统一加 “…” 并带 prompt 图标；立即执行的动作不加省略号，忙碌时原位换成 spinner。
- **键盘是一等公民。** `role="toolbar"` + roving tabindex + 左右方向键 + Home/End + Down 打开菜单 + Esc 归位；菜单内上下方向键导航。
- **视图菜单改名。** 缩放条的 More 改叫 “View options / 视图选项”，换用 sliders/eye 图标，和选择操作 More 彻底区分。

---

## 1. 方法与范围

### 1.1 做了什么

- 逐个读取编辑器外壳、顶部工具栏、图层面板、属性面板、底部上下文条、缩放条、页面切换器、上下文菜单、命令面板及其测试。
- 以 Figma 的编辑器 IA 作为对标：稳定的全局 chrome、左侧导航与对象、右侧属性与模式、上下文操作小而 transient、AI 作为动作提供者而不是独立工具条。
- 把发现整理成可实施规格，交给 `voo-bottom-ai-toolbar` 实现。

### 1.2 没做什么

- 没有运行应用、没有截图、没有真机测试；所有结论来自源码与现有测试。
- 没有改产品代码；唯一产出是本文档。
- 没有合并 `main`、没有强推、没有部署。

### 1.3 判定用词

| 词 | 含义 |
| --- | --- |
| 重复入口 | 同一个动作在两个或更多 surface 出现 |
| 分叉 | 同一动作在不同入口有不同可用性、文案或行为 |
| 漂移 | 位置、宽度或状态随选择变化而不稳定 |
| 隐藏入口 | 没有可见 affordance 的溢出或快捷键入口 |
| P0/P1/P2 | 底部条动作的显示优先级 |

---

## 2. 现状走查：VOO 编辑器

### 2.1 全局外壳

```
VOO Create (App)
├─ AppTitleBar (40px, draggable)
│  ├─ Brand / Home ................ VOO logo + "VOO Create" → 切换 Welcome
│  ├─ Document tabs ............... CanvasTabBar → CanvasTabStrip
│  │                                桌面：可滚动标签 + New；移动：项目菜单
│  ├─ Collaboration avatars ....... CollabAvatars
│  ├─ Comments launcher ........... CommentLauncherHost → EditorCommentsLauncher
│  ├─ Open ........................ voo:file-open
│  ├─ Export / New ................ 白色主按钮
│  ├─ Browser toggle .............. Globe → BrowserDrawer
│  ├─ Settings .................... Bolt → SettingsDrawer
│  └─ Window controls ............. DesktopWindowControls
├─ ReleaseUI ...................... 更新 toast / About 对话框
├─ Editor shell (ImageEditor，薄荷绿外框)
│  ├─ Stage
│  │  ├─ EditorToolbar ............ 顶部居中浮动，z-30
│  │  ├─ EditorLayers ............. 左侧浮动，w-64，z-30，可 resize / 换边
│  │  ├─ Inspector slot ........... 右侧浮动，w-72，z-30
│  │  │  ├─ EditorProperties ...... 默认
│  │  │  ├─ EditorHistoryPanel .... 历史打开时
│  │  │  └─ EditorCommentsPanel ... 评论打开时
│  │  ├─ Artboard(s) .............. 页面标题 / 尺寸预设 / add canvas
│  │  ├─ EditorContextualTaskBar .. 每个聚焦画板一条 / root canvas 时 docked
│  │  ├─ EditorZoom ............... 底部居中，z-30
│  │  ├─ PageSwitcher ............. 左下角，z-60
│  │  ├─ Rulers / guides ........... 覆盖层
│  │  ├─ Comment pins ............. 覆盖层
│  │  ├─ Status notices ........... 顶部居中，z-50
│  │  └─ 各种浮层 / 模态
│  └─ (shell 外)
│     ├─ Agent panel .............. 右侧 aside，376px
│     ├─ Browser drawer
│     └─ Design bot dock
└─ Mobile: title bar menu + MobileEditSheet + canvas/bot split
```

### 2.2 顶部标题栏

| 区块 | 控件 | 说明 |
| --- | --- | --- |
| 左 | Brand/Home、文档标签、New tab | 标签可滚动、可关闭；移动端折叠成项目菜单 |
| 中 | 无 | 没有文件名/面包屑的独立中区 |
| 右 | 协作头像、评论、Open、Export/New、浏览器、设置、窗口按钮 | Export 是唯一白色主按钮 |

备注：应用内没有可见的 File/Edit/View 菜单。全局命令只能通过 `⌘K` 命令面板、快捷键或画布右键到达。

### 2.3 顶部浮动工具栏（EditorToolbar）

位置：`absolute top-[14px] left-1/2 -translate-x-1/2 z-30`，胶囊 `rounded-2xl bg-black/90`，一行 `overflow-x-auto no-scrollbar`。

```
EditorToolbar (12 个入口 / 约 43 个子工具或模式)
├─ Select family (5) ............. Select, Crop, Distort, Perspective, Puppet warp
├─ Hand (1)
├─ Frame family (2) .............. Frame, Section
├─ Marquee family (7) ............ Object select (AI), Lasso, Rect, Ellipse, Polygon, Magnetic, Wand
├─ Brush family (7) .............. Normal, Smudge, Blur, Sharpen, Dodge, Burn, Sponge
├─ Eraser family (2) ............. Eraser, Remove background
├─ Text (1)
├─ Pen family (3) ................ Pen, Curvature pen, Free pen
├─ Shape family (6) .............. Rect, Ellipse, Line, Polygon, Star, Arrow
├─ Fill family (2) ............... Fill, Gradient
├─ Healing family (4) ............ AI repair, Spot healing, Patch, Clone
└─ 3D object menu (3, beta) ...... Box, Sphere, Plane
```

结构观察：

- 一行里混了 **选择/变换**（select、crop、distort、perspective、puppet、hand）、**创建**（frame、section、shape、pen、text）、**像素编辑**（brush、eraser、fill、healing）、**选区**（marquee）和 **3D**。
- 每个 family 的 chevron 菜单和主按钮行为不同：有的主按钮只是切到默认工具，有的会打开菜单。
- 窄宽度下没有 chevron 溢出入口，只有不可见的横向滚动。
- `variant="motion"` 会删掉像素工具，说明工具栏是模式相关的，但分组没有表达出来。

### 2.4 左侧图层面板（EditorLayers）

```
EditorLayers (aside, w-64, 可 resize, 可换边)
├─ Header
│  ├─ Tabs ....................... Layers | Assets
│  ├─ Search toggle .............. 展开搜索输入
│  └─ Swap side ................. 面板换边
├─ Opacity + Blend mode row ...... ScrubField + FlatSelect
├─ Layer tree
│  ├─ 页面 / canvas pages ........ 场景文档里的 canvas 层级
│  ├─ 图层行 .................... 展开、缩略图、重命名、可见性、锁定、拖拽排序
│  └─ 行右键菜单 ................ Rename, Hide/Show, Lock/Unlock, Duplicate,
│                                 Bring to front, Send to back, Rasterize, Convert to path, Delete
├─ Footer
│  ├─ 多选：Group, Merge
│  ├─ 单选：Mask, Adjustment, New layer
│  └─ Delete selected
└─ Popovers ...................... adjustment picker 等
```

### 2.5 右侧检查器（Inspector slot）

同一个右侧槽位随状态换身份：

```
Inspector slot (w-72, 可换边)
├─ EditorProperties
│  ├─ Tabs ....................... Design | Prototype | Code（仅在默认节点属性视图出现）
│  ├─ Header ..................... 图层名/类型、Mask、Prototype、Inspect、换边
│  ├─ Sections ................... Transform, Layout/Auto layout, Constraints,
│  │                               Text, Shape, Appearance, Fill, Stroke, Effects,
│  │                               Export, Variables/Styles, Modifiers ...（最多约 18 个）
│  ├─ Tool properties ............ Brush / Pen / Healing / Crop ...
│  ├─ Mask toolbar ............... Feather、mask 操作
│  ├─ Pen edit panel ............. Anchor 编辑
│  └─ Background panel ........... 无选择时的画布属性 + Delete canvas
├─ or EditorHistoryPanel ......... Actions | Versions 两个 tab
└─ or EditorCommentsPanel ........ 评论列表 + add mode + 详情
```

结构观察：

- Tabs 只在默认属性视图出现；工具属性、背景、mask、pen、实例面板都没有 tabs，头部会跳。
- 历史面板和评论面板不是独立入口，而是 **替换整个右侧检查器**。用户会丢失当前属性上下文。
- `imageAiActions` 从 `image_editor.jsx` 传进了 `EditorProperties`，但 `editor_properties/index.jsx` 从未渲染它（死接线）。

### 2.6 底部三件套（本次重点）

当前底部其实有两到三条东西：

```
底部区域
├─ EditorContextualTaskBar (上下文操作条, z-40)
│  ├─ 位置
│  │  ├─ full page：画板下方 (docRect.bottom + 6)
│  │  ├─ free canvas：每个聚焦画板下方
│  │  ├─ root canvas：docked above zoom bar (bottom: 3.25rem)
│  │  └─ mobile：portal 到 MobileEditSheet / 抽屉
│  ├─ 展开区（向上）
│  │  ├─ AI prompt island ....... 输入框、目标 chip、展开/收起、提交
│  │  ├─ Storyboard review
│  │  └─ Motion timeline (embedded)
│  └─ 动作行
│     ├─ 模式态 ................ Apply/Cancel transform, Finish path,
│     │                          Transform/Invert/Deselect pixel selection
│     ├─ Web AI ................ ChatGPT, Gemini（品牌图标）
│     ├─ AI tools menu ......... sparkle → 按选中类型的动作列表
│     ├─ AI primary row ........ 图片：Remove BG, Repaint, Expand, Upscale
│     ├─ 类型动作 .............. Frame preview, Video mute, 3D orbit/snapshot/GLB
│     └─ More menu ............. AI extras, Crop/Replace/Adjust, Auto layout,
│                                Flip, Boolean, Arrange, Duplicate, Lock, Hide,
│                                Delete, Create/Detach component
├─ EditorZoom (缩放/视图条, z-30, bottom-3 centered)
│  ├─ Add canvas (3D), Undo, Redo
│  ├─ Zoom −, %, +, Fit
│  └─ More menu (同名 "More actions")：Fit, Rulers, Guides, Clear guides,
│                                      Grid, Snap to grid, Grid size
└─ PageSwitcher (bottom-left, z-60)
   └─ 页面列表：切换、重命名、复制、删除、上下移动、添加
```

关键量化（图片选中时）：

- **10 个唯一 AI 动作占了 16 个按钮位**：主行 4 个 + AI 菜单 6 个 + More 菜单里重复的 6 个。
- 图片的 More 菜单最多可到 **约 16 项**：6 个重复 AI + 3 个基础工具 + 6 个图层/排列动作 + 1 个组件动作。
- 底部有 **两个 IconMore、两个 “More actions”** 的可访问名称。

### 2.7 浮层、菜单与对话框清单

| 类别 | 入口 |
| --- | --- |
| 工具菜单 | 顶部 10 个 family chevron、Select 菜单、3D 菜单、pie menu |
| 上下文菜单 | 画布右键、图层行右键、More 菜单、AI 菜单、缩放条 More、页面切换器 |
| 面板 / 抽屉 | Layers、Properties、History、Comments、Agent、Browser、Settings、PageSwitcher、MobileEditSheet |
| 对话框 / 模态 | Export、Presentation Export、Shortcuts、SVG Edit、Icon Picker、Command Palette (`⌘K`)、Find/Replace (`⌘F`)、Image to 3D、AI Repair Download、Chrome Extension Guide、Crash Recovery、Exit prompt、About |
| 画布内浮层 | Frame preview / Prototype runner、Presentation viewer、Motion timeline、Pen subbar、Mask toolbar、Status notices |

### 2.8 模式与响应式状态

| 维度 | 状态 |
| --- | --- |
| 画布类型 | Design（当前唯一 workbench；3D / Motion 由节点与时间线表达） |
| 工具栏 variant | `design` / `motion` |
| 面板 | normal、swapped、hidden、mobile expanded、comments 替代、history 替代 |
| 底部条 | per-artboard、docked、mobile portal、AI expanded、timeline expanded、storyboard |
| 响应式 | JS 用 768px 判断移动分屏；CSS 多用 640px；另有 920px / 560px 断点 |

断点事实：`Design.md` 写 mobile = 768px，`App.jsx` 用 `matchMedia("(max-width: 768px)")`，而 `editor_mobile_*.css` 主要用 640px，`index.css` 又有 920px / 560px。这是一个真实的规范漂移。

---

## 3. Figma IA 对标

### 3.1 Figma 编辑器结构树

```
Figma editor
├─ Top toolbar
│  ├─ File menu (logo) ........... New, Open, Save, Import, Export, Settings ...
│  ├─ Tools .................... Move, Frame/Section/Slice, Shape, Pen/Pencil,
│  │                             Text, Hand, Comment, Actions/AI
│  ├─ File name / breadcrumb .... 中区
│  └─ Right .................... Collaborators, Present, Share, Dev Mode, Zoom %
├─ Left sidebar
│  ├─ Pages .................... 页面列表（Figma 的 “page” 只在这里）
│  └─ Layers | Assets .......... tabs + search
├─ Canvas
│  ├─ Artboards / frames
│  ├─ Comment pins
│  ├─ Selection handles
│  └─ Small contextual action toolbar near the selection
├─ Right sidebar
│  ├─ Design | Prototype | Inspect tabs
│  ├─ Align, Position/Size, Appearance, Fill/Stroke, Effects, Export
│  └─ Local styles / variables
└─ Overlays
   ├─ Context menu（穷举当前对象的所有动作）
   ├─ Command palette / Quick actions
   ├─ Plugins / widgets
   ├─ Share dialog
   └─ Presentation
```

### 3.2 Figma vs VOO 映射

| 能力 | Figma | VOO 现状 | 判断 |
| --- | --- | --- | --- |
| 文档标签 | 顶部浏览器式标签 | 顶部 tabs | 基本对齐 |
| 全局菜单 | 左上 File 菜单 | 无可见菜单，只有 `⌘K` | 缺一个可发现的全局入口 |
| 工具入口 | 顶部工具栏，按 “选择 / 创建 / 评论 / Actions” 分组 | 顶部 12 个 family 一行 | 分组不足 |
| 选择上下文操作 | 选区附近的小工具条 + 右面板 | 画板下方整条 taskbar | 过重、位置漂移 |
| AI | Actions/AI 作为动作提供者，按上下文出现 | 主行、AI 菜单、More、检查器、Web AI 多处 | 严重碎裂 |
| 图层 | 左侧 Layers，Pages 在其上方 | 左侧 Layers，Pages 在左下角 | 导航模型分叉 |
| 属性 | 右侧固定 tabbed inspector | 右侧浮动面板，可被历史/评论替换 | 槽位身份不稳定 |
| 底部条 | 没有常驻底部工具条；缩放右上 | 两条底部工具条 | 结构差异最大 |
| 评论 | 顶部评论按钮 + pins | 标题栏 launcher + pins | 基本对齐 |
| Assets | 左侧 tab | 左侧 tab | 对齐 |
| 历史 | 菜单/面板 | 占用右侧 inspector | 可接受但打断上下文 |
| 命令面板 | `⌘/` | `⌘K` | 对齐（键位不同） |
| 快捷键参考 | `?` | `⌘/` 或 `?` | 对齐 |
| Prototype | 右面板 tab | 右面板 tab（条件出现） | 部分对齐 |
| Dev inspect | 右面板 tab | 右面板 tab（条件出现） | 部分对齐 |
| 移动端 | 独立移动布局 | 独立的 MobileEditSheet + 工具列表 | 分叉实现 |

### 3.3 Figma IA 的六条可借用原则

1. **稳定的 chrome，transient 的操作。** 常驻区域不随选择移动；随选择出现的东西要小而短命。
2. **左侧是导航与对象，右侧是属性与模式。** Pages 属于左侧，不属于底部。
3. **一个动作一个入口。** 上下文菜单可以穷举，但工具条只放高频项；同一动作不在两个工具条各来一遍。
4. **AI 是动作提供者，不是独立工具条。** AI 项和普通动作共用一套菜单、禁用、忙碌和键盘规则。
5. **溢出要有优先级。** 窄屏不是把东西藏进横向滚动，而是按优先级收进 More。
6. **搜索/命令面板是逃生口。** 任何找不到的动作都应该能在命令面板找到，并显示快捷键。

---

## 4. 结构问题清单

### 4.1 Top 5（按严重度排序）

#### P1：AI 入口碎裂，AI 语义不一致

**现象**

- 同一个 AI 动作出现在底部主行、AI 菜单和 More 菜单；右侧检查器、顶部修复工具和 Web AI 按钮又各自有一套 AI 入口（右侧的 `imageAiActions` 有接线但从未渲染）。
- 有的 AI 项点击后立即执行（Remove background、Smart layout、Polish、Upscale），有的打开输入框（Redesign、Restyle、Rewrite），但两者的行样式、图标颜色和 hover 完全一样。
- ChatGPT / Gemini 的 Web AI 按钮和 VOO 自己的 AI 并排，用户无法判断这是同一个 AI 还是两个系统。

**证据**

- `src/canvas/components/editor_contextual_taskbar.jsx:1009-1013`：图片时 `aiTools = secondaryImageTools`；同一份 `secondaryImageTools` 又被渲染进 AI 菜单（`:1029` 起）和 More 菜单（`:1783` 起）。
- `src/canvas/components/editor_ai_taskbar_buttons.jsx:175`：`EditorAiMenuSection` 是另一套 AI 菜单，但全仓库没有 import（死代码）。
- `src/canvas/components/image_editor.jsx:2318`：传了 `imageAiActions`；`editor_properties/index.jsx:89` 只声明参数，从未渲染。
- `src/canvas/components/editor_contextual_ai_input.jsx:128-131`：`bot`、`bots`、`suggestions` 都只有声明和 propTypes，没有渲染。

**影响**

- 用户无法预测 “点这个 sparkle 会发生什么”。
- 同一个动作在不同入口的可用性、禁用条件和结果不一致，测试也无法覆盖所有组合。
- AI 是产品差异化能力，但现在没有一个稳定的心智模型。

**建议**

- 一个 AI 区：split primary（打开 prompt）+ chevron（动作菜单）。
- 立即执行 vs 打开 prompt 用文案和图标区分：prompt 动作统一加 “…” 和 prompt glyph。
- Web AI 移到 More → Web AI，不再和 VOO AI 并排。
- 删除死代码和死接线，AI 动作只保留一个数据源。

---

#### P2：底部两套工具条，两个 “More”

**现象**

- 上下文条和缩放条都在底部，都有 IconMore，aria-label 都是 “More actions”。
- 上下文条的位置有三种规则：画板下方、每个聚焦画板下方、root canvas 时 docked；移动端还会 portal。
- 画板靠下时，上下文条可能落到视口外：`clampQuickbar` 只夹水平方向，不夹垂直。

**证据**

- `src/canvas/components/editor_zoom.jsx:83,167-188`：`editor-bottom-toolbar`，More trigger 的 `aria-label` 是 `editor.taskbar.more`。
- `src/canvas/components/editor_contextual_taskbar.jsx:865`：另一个 More，同样用 `label("more")`（即 `editor.taskbar.more`）。
- `editor_contextual_taskbar.jsx:164-172`：`clampQuickbar` 返回 `top: docRect.y + docRect.height + gap`，没有 viewport 底部约束。
- `editor_contextual_taskbar.jsx:1474-1480`：`docked` 时才 `bottom: 3.25rem`，否则 `top` 跟随 `docRect`。
- Git 历史 `9c1dbd5e`（“merge duplicated bottom toolbars into one bar”）和 `192c40e9`（“no zoom-bar duplicates”）说明这类重复以前就修过一次，现在又长回来了。

**影响**

- 两个 “More” 让用户无法建立 “More 里有什么” 的预期。
- 工具条随选择移动，破坏空间记忆；在小画布/低窗口时直接不可见。
- 同一个功能（撤销、网格、排列）分散在两条 bar。

**建议**

- 缩放条 More 改名 “View options / 视图选项”，换 eye/sliders 图标；aria-label 不再复用 `editor.taskbar.more`。
- 上下文条全局只有一个实例，固定 dock 在缩放条上方 8px；删除 per-artboard 定位和 `clampQuickbar` 的运行时依赖。
- 视图类动作（fit、rulers、guides、grid）归视图菜单；选择类动作归 BAT。

---

#### P3：同一动作多入口，能力集合还不一致

**现象**

| 动作 | 出现位置 | 不一致 |
| --- | --- | --- |
| Delete | 图层面板 footer、BAT More、画布右键、图层行右键、`⌫` | 图层行右键锁定时会禁用；BAT More 不检查 locked |
| Duplicate | BAT More、画布右键、图层行右键、`⌘D` | 各入口的菜单分组不同 |
| Arrange | BAT More 只有上移/下移；右键有置顶/置底；快捷键四个都支持 | 同一概念两套粒度 |
| Group / Ungroup | Layers footer（多选）、BAT More、右键、`⌘G` / `⇧⌘G` | 不同状态显示不同 |
| Crop | 顶部 Select family、图片 BAT More | 工具 vs 一次性动作混用 |
| Boolean | BAT More、右键菜单、顶部 Combine 区域 | 入口条件不同 |

**证据**

- `editor_layers_footer.jsx`：Group、Merge、Mask、Adjustment、New layer、Delete。
- `editor_contextual_taskbar.jsx:1783` 起：More 里 Duplicate、Lock、Hide、Delete、Bring forward、Send backward。
- `editor_layer_context_menu.jsx`：Rename、Hide、Lock、Duplicate、Bring to front、Send to back、Rasterize、Convert to path、Delete。
- `editor_context_menu.jsx` 与 `editor_context_object_items.jsx`：另一套 Cut/Copy/Duplicate/Delete/Frame/Group/Section/Ungroup/Arrange/Boolean/Component。
- `Design.md` 的 “同类选项只保留一个入口” 原则被直接违反。

**影响**

- 维护上：每加一个动作要改 3 到 5 处，容易漏。
- 体验上：用户不知道哪个入口是 “完整” 的，也不知道为什么某个按钮在这个入口是灰的。
- 测试上：每个入口各自有测试，组合爆炸。

**建议**

- 建一个 action registry：每个动作声明 `id`、`labelKey`、`icon`、`availability(state)`、`surfaces: ["bat","context-menu","layers","palette"]`。
- 右键菜单保持穷举；BAT 只放当前状态的高频 3 到 5 个；图层面板 footer 只放 panel-local 动作。
- 锁定/只读/多选规则由 registry 统一计算，不在各组件各自判断。

---

#### P4：顶部工具栏没有分组、优先级和溢出模型

**现象**

- 一行 12 个入口，混合了选择、变换、创建、像素绘制、修复、3D、手形。
- `overflow-x-auto no-scrollbar` 在窄宽度直接藏掉工具，没有任何可见的溢出入口。
- Select family 里同时有 Select、Crop、Distort、Perspective、Puppet warp：一个 “选择” 入口里混进了四种变换模式。
- 像素工具（brush、eraser、fill、healing）和矢量工具（frame、shape、pen、text）并列，`variant="motion"` 才临时删掉像素工具。

**证据**

- `editor_toolbar.jsx:94`：单行 `overflow-x-auto no-scrollbar`。
- `editor_toolbar.jsx:97-210`：上述 12 个入口的 DOM 顺序。
- `editor_select_menu.jsx:57-61`：Select family 的 5 项。
- `tool_families.js`：family 定义与快捷键。

**影响**

- 新用户无法理解 “这里的组织逻辑是什么”。
- 窄屏工具被静默藏掉，用户只能靠猜或快捷键。
- 加新工具没有明确的放置规则。

**建议**

- 分成 4 组，用 divider 表达：
  1. **Select & transform**：Select（含 Transform 子菜单）、Hand。
  2. **Create**：Frame/Section、Shape、Pen、Text。
  3. **Image**：Brush、Eraser、Fill、Healing、Marquee。
  4. **3D**：3D object（beta）。
- 右侧固定一个 “More tools” 入口，窄屏时把低优先级 family 收进去。
- AI 不应该只活在底部；顶部应有一个稳定的 Actions/AI 入口（与 BAT 共享数据源）。
- Crop/Distort/Perspective/Puppet 从 Select family 移到 Transform 子菜单或 Image 组。

---

#### P5：文档/页面导航三套并存

**现象**

- 顶部：文档标签（打开的多个项目）。
- 左下：PageSwitcher（页面）。
- 左侧图层面板：canvas pages（画布页面层级）。
- 加画布入口：缩放条（3D）、画板旁按钮、PageSwitcher 的添加、移动端 More。

**证据**

- `src/app_title_bar.jsx`：CanvasTabBar。
- `page_switcher.jsx`：底部 `absolute bottom-4 left-4 z-[60]`。
- `docs/pages-artboards.md` 明确写：“The layers panel also exposes canvas pages inside scene documents; those are a separate hierarchy, not the bottom-left page list.”
- `editor_full_page.jsx:202` 与 `editor_free_page.jsx:183` 各有一个 `editor-add-canvas-btn`；`editor_zoom.jsx:91` 还有一个 3D 的 add canvas。

**影响**

- “页面” 在 VOO 里到底指文档 tab、PageSwitcher 项，还是 canvas page，用户无法回答。
- 三套模型各自持久化、各自有快捷键和删除行为。
- 左下角还与 Release 更新 toast 争夺同一个位置（toast `bottom-5 left-5 z-110`）。

**建议**

- 采用 Figma 模型：文档 tabs 在顶部；Pages 在左侧图层面板上方；删除左下角 PageSwitcher（桌面），移动端保留一个 sheet。
- 画布内层级（section/frame）继续留在 Layers tree，不再叫 “page”。
- 每个上下文只保留一个 “Add” 入口。

---

### 4.2 次要问题

| ID | 问题 | 证据 | 建议 |
| --- | --- | --- | --- |
| S1 | 右侧槽位身份不稳定：属性 / 历史 / 评论互相替换 | `image_editor.jsx:668,3062`；`use_comments_history_switch.js` | 评论和历史改为独立 drawer 或左侧 tab；右侧始终是 inspector |
| S2 | 属性面板 tabs 只在默认视图出现，工具/背景/mask/pen/实例视图头部跳动 | `editor_properties/index.jsx` 各 return 分支 | 统一 shell：tabs 常驻，内容区切换 |
| S3 | 双面板可换边，空间记忆不稳定；窄屏只剩一列 | `editor_panel_layout.js`；`swapPanels` | 默认固定左 Layers / 右 Inspector；换边作为偏好而非默认可见按钮 |
| S4 | 响应式断点漂移：768 / 640 / 920 / 560 | `Design.md`；`App.jsx`；`editor_mobile_*.css`；`index.css` | 建一份 breakpoint token，CSS 和 JS 共用 |
| S5 | 死代码 / 死接线：`editor_actions.jsx` 只在 toolbar re-export；`editor_taskbar_action_menu.jsx` 无人引用；`EditorAiMenuSection` 无人引用；`imageAiActions` 不渲染；AI input 的 bot/bots/suggestions 不渲染 | 见附录 A | 删除或真正接线；不要让两套 AI 按钮并存 |
| S6 | `canvasInstance` 在 BAT type 映射里落到 `shape` | `editor_contextual_taskbar.jsx:337` 的三元链 | 显式 `instance` 状态 |
| S7 | 反馈离动作太远：AI 错误在顶部 status notice，BAT 本身没有错误态 | `editor_status_notices.jsx`（top-28/36/40） | BAT 内联错误条 + 重试；全局通知只留文档级事件 |
| S8 | 无可见全局菜单，`⌘K` 是唯一穷举入口 | `app_title_bar.jsx`；`use_editor_palette_actions.js` | 顶部加 Actions 菜单或在工具栏放一个 “All actions” 入口 |
| S9 | Web AI 模式受 onboarding 设置影响，AI 主按钮的默认行为会静默改变 | `defaultAiInputMode()` in `editor_contextual_taskbar.jsx` | VOO AI 主按钮固定为 agent；Web AI 只在显式菜单里 |
| S10 | 移动端另起一套工具列表和面板 | `mobile_edit_sheet.jsx:MOBILE_TOOLS` | 复用同一 action registry / 工具定义 |

---

## 5. 底部 AI 工具栏（BAT）设计规格

### 5.1 目标与非目标

**目标**

1. 底部只有一个 AI/上下文操作条，位置稳定，永远可见。
2. 选中任何对象时，用户能在 1 秒内回答：这是对什么操作、AI 能做什么、编辑能做什么、更多在哪。
3. AI 动作和普通动作共享同一套分组、禁用、忙碌、键盘规则。
4. 与 `voo-bottom-ai-toolbar` 的实现可以直接对照验收。

**非目标**

- 不在本文定义顶部工具栏重排（P4 作为后续工作）。
- 不定义 AI 模型、推理后端或 prompt 内容。
- 不定义右侧属性面板的完整 section 列表。
- 不做产品代码修改。

### 5.2 术语与状态模型

**BAT** = Bottom AI Toolbar，`EditorContextualTaskBar` 的继任者，包含动作行、AI prompt island 和两个菜单。

**状态判定顺序**（从高到低，先命中先返回）：

```
resolveBottomBarState(input):
  1. input.readOnly            → { kind: "readonly" }
  2. input.transformActive     → { kind: "mode", mode: "transform" }
  3. input.penEditing          → { kind: "mode", mode: "pen" }
  4. input.pixelSelection      → { kind: "mode", mode: "pixel-selection" }
  5. selectionCount > 1        → { kind: "multi",
                                   homogeneous: allSameNormalizedKind,
                                   nodeKind: homogeneous ? kind : null }
  6. selectionCount === 1      → { kind: "single", nodeKind: normalizeKind(node) }
  7. otherwise                 → { kind: "idle" }
```

**`normalizeKind(node)`**

| 条件 | kind |
| --- | --- |
| `isSectionNode` / `kind === "section"` | `section` |
| `isFrame` / `kind === "frame"` / `kind === "artboard"` / `type === "imageEditor"` | `frame` |
| `kind === "canvasInstance"` / `kind === "instance"` | `instance` |
| `kind === "group"` | `group` |
| `kind === "image"` | `image` |
| `kind === "video"` | `video` |
| `kind === "model3d"` | `model3d` |
| `kind === "text"` | `text` |
| `kind === "adjustment"` | `adjustment` |
| 其余（rect、ellipse、path、boolean、region…） | `shape` |

规则：**未知 kind 必须显式落到一个有意义的状态**。如果无法判断，显示 `shape` 的通用动作并在开发模式打 warning；不能静默。

### 5.3 布局与解剖

桌面宽屏：

```
┌────────────────────────────────────────────────────────────────────────────┐
│  ▲ AI prompt island（向上展开，独立容器，不挤动动作行）                      │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ [目标 chip]  输入框…                            [展开] [↑ 提交]      │  │
│  │ 建议： [Redesign…] [Restyle…] [Translate…]                            │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
├────────────────────────────────────────────────────────────────────────────┤
│ [▣ Image] │ [✦ AI ▾] │ [◧ Remove BG] [✎ Repaint…] [⤢ Expand…] │ [▦ Adjust…] [⌘ More] │
└────────────────────────────────────────────────────────────────────────────┘
     ▲ identity    ▲ AI main + chevron   ▲ AI quick actions          ▲ edit quick   ▲ overflow
```

规则：

- 容器 `nav`，`role="toolbar"`，`aria-label` 用 `editor.bottomBar.actions`（新增 i18n key）。
- 高度：动作行 32px（`h-8`），容器 `px-1.5 py-1`；AI island 展开时向上生长，不改变动作行位置。
- 最大宽度：`min(640px, calc(100% - 16px))`；窄容器用 container query，不用 viewport media query。
- 位置：固定 dock，`bottom: 48px`（缩放条 12px + 28px + 8px gap）；移动端 `bottom: calc(env(safe-area-inset-bottom) + 8px)`。
- z-index：动作行 `z-30`，菜单通过 portal 到 `z-[100]`，prompt island 与动作行同层。
- 身份 chip 不参与 tab 顺序。
- 动作行不滚动；溢出由优先级决定。

窄容器（< 480px）：

```
┌──────────────────────────────────┐
│ [✦ AI ▾] │ [✎ Repaint…] │ [⋯]     │
└──────────────────────────────────┘
```

### 5.4 分组、优先级与溢出

**分组**

| Group | `role="group"` label | 内容 | 顺序 |
| --- | --- | --- | --- |
| Identity | 非交互 | 类型图标 + 名称/数量 + lock/eye 状态 | 最左 |
| AI | `editor.bottomBar.aiGroup` | AI 主按钮、chevron、AI 快捷动作 | 第二 |
| Edit | `editor.bottomBar.editGroup` | 类型相关的非 AI 快捷动作 | 第三 |
| Overflow | 无（单个 menuitem trigger） | More | 最右 |

分隔线：组之间 `role="separator"`，`h-3.5 w-px bg-white/15 mx-1`。组内 `gap-0.5`，组间 `gap-1`。

**优先级**

| 优先级 | 规则 | 例子 |
| --- | --- | --- |
| P0 | 永远显示 | AI 主按钮 + chevron、More |
| P1 | 宽度允许时显示，最多 3 个 | Remove BG、Repaint、Expand、Redesign、Rewrite、Crop |
| P2 | 只进对应菜单（AI → AI 菜单；非 AI → More） | Upscale 4×、Auto enhance、Vectorize、Translate、Snapshot、Flip、Boolean |

**溢出算法**

1. 先计算容器可用宽度。
2. 放入 P0。
3. 按每种状态定义的顺序，依次放入 P1，直到下一个会超出 `maxWidth`。
4. AI 动作进 AI 菜单；非 AI 动作按目录归入 More 的对应分组（Edit / Arrange / Layer / Component / Web AI / Delete）。
5. 不允许横向滚动；不允许隐藏 More。

**More 分组顺序（固定）**

```
Edit
Arrange
Layer
Component
Web AI
Delete
```

More **不承载 AI 动作**：AI 动作只有一个家，即 AI 菜单（外加主行最多 3 个快捷动作）。这是本规格对当前重复问题的硬性修复。

空组不渲染；组之间有 separator；组标题 `text-[9px] uppercase tracking-wide text-neutral-500`。

### 5.5 选中状态矩阵（核心）

> 图例：`✦` = AI 主按钮（打开 prompt）；`▾` = AI 菜单；`⏎` = 立即执行；`…` = 打开 prompt。
> `T` = 固定尾部：`Arrange → Layer → Component → Web AI → Delete`，对所有对象态一致；More 列只写 `T` 之前的额外分组。
> 所有 AI 快捷动作都必须通过“该动作对当前每个选中节点可用”的检查。表格按状态列举，不代表优先级；判定顺序以 5.2 为准。

| ID | 状态 / 触发 | 身份 chip | AI 主按钮默认 prompt | AI 快捷动作（按顺序） | 编辑快捷动作 | More 额外分组 |
| --- | --- | --- | --- | --- | --- | --- |
| S0 | idle：无选择、非模式 | 不显示 | 不显示动作行 | — | — | — |
| S1 | transform 手势 | `Transform` | — | — | `✓ Apply`, `✕ Cancel` | 不显示 More |
| S2 | pixel selection 存在 | `Selection` | `Repaint…`（有 handler 时） | — | `Transform`, `Invert`, `Deselect` | 不显示 More |
| S3 | pen 编辑中 | `Path` | — | — | `✓ Finish path` | Convert anchor, Delete anchor |
| S4 | 单个 image | `Image` | `Ask AI`（agent） | `Remove background` ⏎, `Repaint…`, `Expand…` | `Crop`, `Replace…`, `Adjust…` | T |
| S5 | frame | `Frame` | `Ask AI` | `Redesign…`, `Smart layout` ⏎, `Restyle…` | `Preview` | Edit (auto layout), T |
| S6 | text | `Text` | `Ask AI` | `Rewrite…`, `Polish` ⏎, `Translate…` | — | T |
| S7 | shape | `Shape`（或具体类型） | `Ask AI` | `Edit shape…`, `Restyle…`, `Render shape…` | — | Edit (flip, boolean), T |
| S8 | group | `Group` | `Ask AI` | `Redesign…`, `Smart layout` ⏎, `Restyle…` | — | T |
| S9 | section | `Section` | `Ask AI` | `Redesign…`, `Smart layout` ⏎, `Restyle…` | — | T |
| S10 | multi，同类 | `N layers` | `Ask AI` | 该类 P1 的交集，最多 3 | 该类编辑动作的交集，最多 2 | T |
| S11 | multi，混合 | `N layers` | `Ask AI` | `Redesign…`, `Smart layout` ⏎ | — | T |
| S12 | video | `Video` | `Ask AI` | `Video to video…` | `Mute` | T |
| S13 | model3d | `3D object` | `Ask AI` | `Edit 3D…` | `Orbit`, `Snapshot`, `Export GLB` | T |
| S14 | canvas instance | `Instance` | `Ask AI` | — | `Open source`, `Reset view`, `Lock view` | T |
| S15 | adjustment | `Adjustment` | `Ask AI` | — | `Adjust…` | T |
| S16 | readOnly | `Read only` | — | — | `Preview`, `Export` | Copy |

**S0 说明**：空选择时隐藏整条，而不是显示一堆与选择无关的 AI。AI 仍可从顶部 Actions、命令面板或画板右键进入。如果实现方要求空选择也保留 AI 入口，则只显示一个 28px 的 `✦ AI` 按钮，不显示 Web AI、不显示类型动作。

**模式态说明**：S1–S3 不强制显示 AI 区；只有该模式自己定义了 AI 动作（S2 的 Repaint selection）时才显示。

**S2 说明**：像素选区是“区域”，不是图层。身份 chip 不显示图层名；AI 只保留 Repaint selection。Invert/Deselect/Transform 是选区操作，不是图层操作。

**S10 说明**：同类多选（例如 2 张图片）比当前一律 `multi` 更精确；混合多选才用通用生成动作。

### 5.6 动作目录

> `testid` 以 `editor-bottom-` 开头的是新规格建议；已有的 `editor-taskbar-*` 在迁移期保留别名，避免现有测试同时失败。

#### A. 模式动作

| ID | testid | label key | 图标 | 行为 | 启用条件 |
| --- | --- | --- | --- | --- | --- |
| mode-transform | `editor-bottom-mode-transform` | `editor.taskbar.transform` | IconCrop | 进入选区变换 | 有像素选区或图层选区 |
| mode-apply-transform | `editor-bottom-mode-apply-transform` | `editor.taskbar.applyTransform` | IconCheck | 应用变换 | transform 手势中 |
| mode-cancel-transform | `editor-bottom-mode-cancel-transform` | `editor.taskbar.cancelTransform` | IconClose | 取消变换 | transform 手势中 |
| mode-invert | `editor-bottom-mode-invert` | `editor.taskbar.invert` | IconSwap | 反选 | 有像素选区 |
| mode-deselect | `editor-bottom-mode-deselect` | `editor.taskbar.deselect` | IconClose | 取消选区 | 有像素选区 |
| mode-finish-path | `editor-bottom-mode-finish-path` | `editor.pen.closeEdit` | IconCheck | 结束路径编辑 | pen editing |
| mode-convert-anchor | `editor-bottom-mode-convert-anchor` | `editor.pen.convertAnchor` † | IconCurvaturePen | 转换锚点 | pen 且选中锚点 |
| mode-delete-anchor | `editor-bottom-mode-delete-anchor` | `editor.taskbar.deleteAnchor` | IconTrash | 删除锚点 | pen 且选中锚点 |

#### B. AI 动作

| ID | testid 后缀 | label key | 图标 | 类型 | 行为 |
| --- | --- | --- | --- | --- | --- |
| ai-ask | `ai-primary` | `editor.bottomBar.askAi` | QuickbarAiIcon | 全类型 | 打开 prompt（agent 默认） |
| ai-menu | `ai-menu` | `editor.bottomBar.aiMenu` | IconChevronDown | 全类型 | 打开 AI 菜单 |
| ai-remove-bg | `ai-remove-bg` | `editor.taskbar.matting` | IconMask | image | 立即去除背景 |
| ai-repaint | `ai-repaint` | `editor.taskbar.repaint` | IconPaint | image / pixel | 打开 repaint prompt |
| ai-expand | `ai-expand` | `editor.taskbar.outpaint` | IconExpand | image | 打开扩图 |
| ai-upscale-2x | `ai-upscale-2x` | `editor.upscale.2x` | IconImageUpscale | image | 立即 2× |
| ai-upscale-4x | `ai-upscale-4x` | `editor.upscale.4x` | IconImageUpscale | image | 立即 4× |
| ai-upscale-anime | `ai-upscale-anime` | `editor.upscale.anime` | IconImageUpscale | image | 立即 anime 4× |
| ai-enhance | `ai-enhance` | `editor.taskbar.autoEnhance` | IconWand | image | 立即增强 |
| ai-retouch | `ai-retouch` | `editor.taskbar.retouch` | IconSticker | image | 展开人像滑块 |
| ai-split-layers | `ai-split-layers` | `editor.taskbar.splitLayers` | IconLayers | image | 立即拆分 |
| ai-vectorize | `ai-vectorize` | `editor.taskbar.vectorize` | IconBend | image | 立即矢量化 |
| ai-image-to-3d | `ai-image-to-3d` | `hy3d.action` | IconBox3 | image | 打开 Image to 3D |
| ai-image-to-video | `ai-image-to-video` | `editor.taskbar.imageToVideo` | Film | image | 派发 image-to-video |
| ai-redesign | `ai-redesign` | `editor.taskbar.aiRedesign` | IconSparkles | frame/group/multi | 打开 redesign prompt |
| ai-web-design | `ai-web-design` | `editor.taskbar.webDesign` | Code2 | image/frame | 打开 web design prompt |
| ai-smart-layout | `ai-smart-layout` | `editor.taskbar.aiSmartLayout` | LayoutTemplate | frame/group/multi | 立即布局 |
| ai-restyle | `ai-restyle` | `editor.taskbar.aiRestyle` | Palette | 全类型 | 打开 restyle prompt |
| ai-edit-shape | `ai-edit-shape` | `editor.taskbar.aiEditShape` | IconVectorSquare | shape | 打开 shape prompt |
| ai-render-shape | `ai-render-shape` | `editor.taskbar.aiRenderShape` | IconWand | shape | 打开 render prompt |
| ai-rewrite | `ai-rewrite` | `editor.taskbar.aiRewrite` | PenLine | text | 打开 rewrite prompt |
| ai-polish | `ai-polish` | `editor.taskbar.aiPolish` | IconWand | text | 立即润色 |
| ai-translate | `ai-translate` | `editor.taskbar.aiTranslate` | Languages | text | 打开 translate prompt |
| ai-gen-image | `ai-gen-image` | `editor.taskbar.aiGenImage` | IconImage | group/multi | 打开生成图片 |
| ai-gen-video | `ai-gen-video` | `editor.taskbar.aiGenVideo` | Film | group/multi | 打开生成视频 |
| ai-gen-html | `ai-gen-html` | `editor.taskbar.aiGenHtml` | Code2 | group/multi | 打开生成 HTML |
| ai-gen-3d | `ai-gen-3d` | `editor.taskbar.aiGen3d` | IconBox3 | group/multi | 打开生成 3D |
| ai-video-to-video | `ai-video-to-video` | `editor.taskbar.videoToVideo` | Sparkle | video | 打开 video edit |
| ai-edit-3d | `ai-edit-3d` | `editor.taskbar.aiEdit3d` | IconSparkles | model3d | 打开 3D edit |

图标规则：AI 一律紫色 `text-accent-purple`；普通动作 `text-neutral-300`；激活态 `bg-white/15 text-white`。不要给 AI 图标加实心紫色底。

注：`†` 表示新增 i18n key；其余 key 已存在，直接复用。

#### C. 编辑动作

| ID | testid | label key | 图标 | 类型 | 启用条件 |
| --- | --- | --- | --- | --- | --- |
| edit-crop | `edit-crop` | `editor.taskbar.crop` | IconCrop | image | 单图、非锁定 |
| edit-replace | `edit-replace` | `editor.taskbar.replace` | IconSwap | image | 单图、非锁定 |
| edit-adjust | `edit-adjust` | `editor.taskbar.adjust` | IconAdjust | image | 单图、非锁定 |
| edit-preview | `edit-preview` | `toolbar.preview` | IconPlay | frame | frame 可预览 |
| edit-mute | `edit-mute` | `editor.taskbar.muteVideo` | Volume2 / VolumeX | video | 有 media |
| edit-orbit | `edit-orbit` | `hy3d.orbitOnCanvas` | Rotate3d | model3d | 3D 节点 |
| edit-snapshot | `edit-snapshot` | `hy3d.snapshotToImage` | Camera | model3d | 3D 节点 |
| edit-export-glb | `edit-export-glb` | `hy3d.exportGlb` | Download | model3d | 3D 节点 |
| edit-open-source | `edit-open-source` | `editor.component.openSource` † | IconFolder | instance | 有 source |
| edit-detach | `edit-detach` | `editor.component.detach` | IconUnlink | instance | 可 detach |
| edit-reset-view | `edit-reset-view` | `editor.instance.resetView` | IconSwap | instance | 3D instance |
| edit-lock-view | `edit-lock-view` | `editor.instance.lockView` / `editor.instance.unlockView` | IconLock / IconUnlock | instance | 3D instance |

#### D. More / 图层动作

| ID | testid | label key | 图标 | 快捷键 | 启用条件 |
| --- | --- | --- | --- | --- | --- |
| more-duplicate | `more-duplicate` | `editor.menu.duplicate` | IconCopy | `⌘D` | 非只读 |
| more-bring-forward | `more-bring-forward` | `editor.menu.bringForward` | IconChevronUp | `]` | 非只读 |
| more-send-backward | `more-send-backward` | `editor.menu.sendBackward` | IconChevronDown | `[` | 非只读 |
| more-bring-front | `more-bring-front` | `editor.menu.bringToFront` | IconChevronUp（双线） | `⌘]` | 非只读 |
| more-send-back | `more-send-back` | `editor.menu.sendToBack` | IconChevronDown（双线） | `⌘[` | 非只读 |
| more-group | `more-group` | `editor.menu.group` | IconFolder | `⌘G` | 多选 |
| more-ungroup | `more-ungroup` | `editor.menu.ungroup` | IconUnlink | `⇧⌘G` | group/section |
| more-lock | `more-lock` | `editor.lock` / `editor.unlock` | IconLock / IconUnlock | — | 非只读 |
| more-hide | `more-hide` | `editor.hide` / `editor.show` | IconEyeOff / IconEye | — | 非只读 |
| more-flip-h | `more-flip-h` | `editor.taskbar.flipH` | IconFlipH | — | shape |
| more-flip-v | `more-flip-v` | `editor.taskbar.flipV` | IconFlipV | — | shape |
| more-boolean-union | `more-boolean-union` | `editor.props.combine.union` | OperationIcon | — | 可布尔 |
| more-boolean-subtract | `more-boolean-subtract` | `editor.props.combine.subtract` | OperationIcon | — | 可布尔 |
| more-boolean-intersect | `more-boolean-intersect` | `editor.props.combine.intersect` | OperationIcon | — | 可布尔 |
| more-boolean-exclude | `more-boolean-exclude` | `editor.props.combine.exclude` | OperationIcon | — | 可布尔 |
| more-auto-layout | `more-auto-layout` | `editor.taskbar.autoLayout` | IconLayers | — | frame |
| more-create-component | `more-create-component` | `editor.component.create` | IconDiamond | — | 可创建 |
| more-detach-instance | `more-detach-instance` | `editor.component.detach` | IconUnlink | — | instance |
| more-web-chatgpt | `more-web-chatgpt` | `editor.taskbar.chatgptWeb` | Brand icon | — | Web AI 已配置 |
| more-web-gemini | `more-web-gemini` | `editor.taskbar.geminiWeb` | Brand icon | — | Web AI 已配置 |
| more-delete | `more-delete` | `editor.menu.delete` | IconTrash | `⌫` | 非只读、非锁定 |

### 5.7 AI 菜单分组

AI 菜单 = 点击 `▾` 打开，`role="menu"`，`w-60`，`max-h-[320px] overflow-y-auto`，组标题 + item。

**Image**

```
AI
├─ Generate
│  ├─ Redesign…                 ✦
│  ├─ Web design…               Code2
│  ├─ Image to video            Film
│  └─ Image to 3D               IconBox3
├─ Edit
│  ├─ Repaint…                  IconPaint
│  ├─ Expand…                   IconExpand
│  └─ Remove background         IconMask
└─ Enhance
   ├─ Upscale 2× / 4× / Anime    IconImageUpscale ×3
   ├─ Auto enhance              IconWand
   ├─ Portrait retouch ▸        IconSticker（展开滑块）
   ├─ Split layers             IconLayers
   └─ Vectorize                IconBend
```

**Frame**

```
AI
├─ Generate
│  ├─ Redesign…                 IconSparkles
│  └─ Web design…               Code2
├─ Layout
│  └─ Smart layout              LayoutTemplate
└─ Style
   └─ Restyle…                  Palette
```

**Text**

```
AI
├─ Rewrite…                     PenLine
├─ Polish                       IconWand
└─ Translate…                   Languages
```

**Shape**

```
AI
├─ Edit shape…                  IconVectorSquare
├─ Render shape…                IconWand
└─ Restyle…                     Palette
```

**Group / Section / Multi**

```
AI
├─ Generate
│  ├─ Image…                    IconImage
│  ├─ Video…                    Film
│  ├─ HTML…                     Code2
│  └─ 3D…                       IconBox3
├─ Edit
│  ├─ Redesign…                 IconSparkles
│  └─ Smart layout              LayoutTemplate
└─ Style
   └─ Restyle…                  Palette
```

**Video**：`Video to video…`

**3D**：`Edit 3D…`

**Instance**：`Open source`、`Detach`、`Reset view`、`Lock view`

规则：

- AI 菜单里的立即执行项不加 “…”，prompt 项加 “…”。
- 每个 item 右侧可以显示快捷键（如果有）；没有就不占位。
- 超过 7 项时显示搜索框（可选，Phase 2）。
- AI 菜单和 More **不能重复**：More 不渲染任何 AI 动作；数据源可以共享，但每个动作只能有一个入口。
- `Image to 3D` 的设置在它打开的 popover 里，不单独放 gear 图标。

### 5.8 More 菜单规格

```
More actions
├─ Edit
│  ├─ Crop                       IconCrop
│  ├─ Replace image…             IconSwap
│  ├─ Adjust image…              IconAdjust
│  ├─ Auto layout                IconLayers
│  ├─ Flip horizontal            IconFlipH
│  ├─ Flip vertical              IconFlipV
│  └─ Boolean ▸                  (Union / Subtract / Intersect / Exclude)
├─ Arrange
│  ├─ Bring forward         ]
│  ├─ Send backward         [
│  ├─ Bring to front        ⌘]
│  └─ Send to back          ⌘[
├─ Layer
│  ├─ Duplicate             ⌘D
│  ├─ Group                 ⌘G
│  ├─ Ungroup               ⇧⌘G
│  ├─ Lock / Unlock
│  └─ Hide / Show
├─ Component
│  ├─ Create component
│  └─ Detach instance
├─ Web AI
│  ├─ ChatGPT
│  └─ Gemini
└─ Delete                    ⌫    （danger，最后一项）
```

规格：

- `w-56`（224px），`max-h-[70vh] overflow-y-auto`，`rounded-xl bg-neutral-900 p-2`。
- 每个 item `min-h-7 rounded-lg px-2.5 py-1.5 text-[11px]`；hint 第二行 `text-[10px] text-neutral-500`；快捷键右对齐 `font-mono text-[10px] text-neutral-400`。
- 组标题不可聚焦。
- 锁定图层：AI/Edit/Arrange 全禁用；Layer 只保留 Unlock；Delete 禁用；身份 chip 显示 lock。
- 多选时单选专属动作 **隐藏**，不显示为禁用，减少噪音。
- Web AI 没有配置时禁用，hint 说明去哪里配置。
- “Web AI” 指外部 Web 助手（ChatGPT / Gemini），不是 AI 菜单里的 “Web design”（后者由 VOO 生成 HTML）。

### 5.9 禁用、忙碌、错误、锁定规则

| 条件 | 影响 | 展示 | 原因文案（tooltip / hint） |
| --- | --- | --- | --- |
| `locked` | 所有会改文档的动作 | `disabled` + 灰；More 里 Unlock 可用 | `editor.bottomBar.reason.locked` |
| `readOnly` | 所有会改文档的动作 | 隐藏；只留 Preview/Export | — |
| 多选且不全部支持 | 该动作 | 隐藏（不是禁用） | — |
| 单节点专属动作 | 多选状态 | 隐藏 | — |
| `busy`（该动作） | 该动作 | spinner 替换 icon，`aria-busy="true"`，禁用重复点击 | 动作名 + working |
| `busy`（冲突动作） | 其它会并发的动作 | 禁用 | `editor.bottomBar.reason.busy` |
| 能力缺失（web 平台、模型） | 该动作 | 禁用 + hint | `editor.bottomBar.reason.desktopOnly` / `reason.modelMissing` |
| 当前选择不适用 | 该动作 | 隐藏 | — |
| 网络/运行错误 | 动作行 | 动作行下方一条 inline error（rose-400，带 Retry/Dismiss），2 行截断 | 具体错误 |

关键原则：**禁用必须带原因**。没有 tooltip 的灰按钮是不可接受的。

### 5.10 键盘模型与焦点顺序

**动作行**

| 键 | 行为 |
| --- | --- |
| `Tab` | 进入/离开工具栏；进入时落到上次聚焦的控件，否则第一个可用的 AI 主按钮 |
| `←` / `→` | 在可见且启用的动作之间前后移动 |
| `Home` / `End` | 第一个 / 最后一个可用动作 |
| `Enter` / `Space` | 执行动作 |
| `↓` | 打开当前按钮对应的菜单（若有） |
| `Esc` | 关闭打开的菜单 / prompt，焦点回到触发按钮 |

**焦点顺序**（与视觉顺序一致）：

```
1. AI 主按钮（prompt）
2. AI chevron（menu）
3. AI 快捷动作 1..n
4. 编辑快捷动作 1..n
5. More
```

- 身份 chip 不可聚焦。
- 禁用按钮不进 roving 顺序（`tabindex=-1` 且不是 arrow target）；但仍在 DOM，供屏幕阅读器读到（`aria-disabled=true`）。
- `Tab` 不困在工具栏内；离开后到下一个可聚焦区域。
- 选择变化时 **不抢焦点**。如果当前聚焦的按钮消失，焦点移到同组的下一个可用按钮，否则移到 More。
- 菜单：`↑` / `↓` 循环，`Home` / `End`，`→` 打开子菜单，`←` 关闭子菜单，`Esc` 关闭并回到 trigger。
- prompt island：打开时焦点进输入框；`Esc` 关闭并回到 AI 主按钮；折叠态 `Enter` 提交，展开态 `⌘/Ctrl+Enter` 提交；提交后焦点回到 AI 主按钮（或保持输入框，视 busy 而定）。
- 屏幕阅读器：AI 执行进度放在 `aria-live="polite"` 的独立 status 区，不要放在工具栏内部。

### 5.11 响应式与移动端

**容器查询断点**（以编辑器 stage 宽度为准，不以 viewport 为准；Agent 面板展开会让 stage 变窄）：

| 容器宽度 | 身份 | AI 快捷 | 编辑快捷 | More |
| --- | --- | --- | --- | --- |
| ≥ 640px | 图标 + 文本 | 最多 3 | 最多 3 | 显示 |
| 480–639px | 仅图标 | 最多 2 | 最多 2 | 显示 |
| < 480px | 隐藏 | 最多 1 | 最多 1 | 显示 |
| `pointer: coarse` | 同宽度规则，但按钮 32px、容器高 40px | 最多 2 | 最多 2 | 显示 |

**移动端**

- 同一组件，不做第二套按钮列表。
- 在 MobileEditSheet 中作为底部动作行；AI island 展开为全宽 sheet，上面留 `env(safe-area-inset-bottom)`。
- 不允许在移动端出现两个 AI/工具条。
- `MOBILE_TOOLS` 的独立工具列表应复用顶部工具栏的定义，而不是另写一份（Phase 3）。

**断点治理**

- 本文不改现有断点，但建议把 `768`（移动布局）、`640`（紧凑控件）、`920`（宽/窄编辑器）、`560`（超窄）写入一个共享 token；CSS 与 JS 都从它读。
- BAT 自身只用容器查询，不依赖上述 viewport 断点。

### 5.12 视觉规格

| 元素 | 规格 | Token |
| --- | --- | --- |
| 容器 | `rounded-xl bg-neutral-900/95 backdrop-blur-xl px-1.5 py-1 text-[11px] text-neutral-200` | 面板/浮层 |
| 动作行 | `h-8 flex items-center gap-1` | — |
| 图标按钮 | `h-7 w-7 rounded-lg flex items-center justify-center` | 按钮 |
| 普通按钮 | `text-neutral-300 hover:bg-white/10 hover:text-white` | — |
| AI 按钮 | `text-accent-purple hover:bg-white/10 hover:text-white` | `#E5B2FF` |
| 激活按钮 | `bg-white/15 text-white hover:bg-white/20` | — |
| More / 菜单 trigger | 同普通按钮；`aria-haspopup="menu"` | — |
| 分隔线 | `h-3.5 w-px bg-white/15 mx-1` | line |
| 身份 chip | `text-[10px] uppercase tracking-wide text-neutral-400 max-w-[120px] truncate` | 字阶 10 |
| 菜单 | `w-56 rounded-xl bg-neutral-900 p-2` | 浮层 |
| 菜单项 | `rounded-lg px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-white/[0.08]` | — |
| 菜单 hint | `text-[10px] text-neutral-500` | 字阶 10 |
| 菜单快捷键 | `font-mono text-[10px] text-neutral-400` | 字阶 10 |
| 组标题 | `px-2.5 pt-1 pb-0.5 text-[9px] uppercase tracking-wide text-neutral-500` | 字阶 9 |
| 焦点环 | `focus-visible:ring-1 focus-visible:ring-[#a7ffd4]` | mint |
| 危险项 | `text-rose-400 hover:bg-rose-500/10` | rose |
| 忙碌 | `Loader2 size=14 animate-spin` | — |

阴影沿用 `shadow-pop` / `shadow-menu` / `shadow-panel`，在 token 里解析为 none；BAT 不引入新的视觉层级。

### 5.13 动效与反馈

- 动作组切换：120ms opacity crossfade；不做宽度动画（避免抖动）。`prefers-reduced-motion: reduce` 时 0ms。
- 菜单：120ms opacity + 2px translate；reduced motion 时直接出现。
- AI prompt island：向上展开 160ms ease-out；reduced motion 时直接出现。
- 忙碌：spinner；进度百分比在 prompt island 的 status 行，不进动作行。
- 错误：动作行下方 inline error，`role="alert"`，2 行截断，带 Retry / Dismiss。
- 成功：不弹 toast；动作完成后按钮恢复，必要的结果反馈由画布/属性面板承担。

### 5.14 与 `voo-bottom-ai-toolbar` 的交接与验收标准

**必须满足（可测）**

- [ ] 任意时刻 DOM 中只有一个 BAT 实例（`document.querySelectorAll('[data-testid="editor-bottom-ai-toolbar"]').length === 1`），不再按画板渲染。
- [ ] BAT 固定在缩放条上方 8px；在 320px 宽、640px 高的窗口里不重叠、不出视口。
- [ ] 缩放条的 More 不再使用 `editor.taskbar.more` 作为 aria-label；改名为 View options。
- [ ] 状态矩阵 S0–S16 每一行都有快照测试；`canvasInstance` 断言为 Instance，不再是 Shape。
- [ ] 同一 AI 动作不会同时出现在 AI 菜单和 More 菜单。
- [ ] Web AI 的 ChatGPT/Gemini 不在主行动作行。
- [ ] 每个禁用按钮都有 `title` 或 tooltip 说明原因。
- [ ] 动作行 `role="toolbar"`，roving tabindex，`←/→/Home/End/↓/Esc` 全部可用。
- [ ] 菜单内 `↑/↓/Home/End/Esc` 可用，焦点回到 trigger。
- [ ] 选择变化不抢焦点；聚焦按钮消失时焦点有明确 fallback。
- [ ] 不做横向滚动；溢出只进 More。
- [ ] 颜色、字阶、圆角、焦点环通过 `npm run lint:design`。
- [ ] `prefers-reduced-motion` 下无过渡。

**建议测试文件**

- `tests/unit/bottom_ai_toolbar_matrix.test.jsx`（S0–S16）
- `tests/unit/bottom_ai_toolbar_overflow.test.jsx`（优先级与宽度）
- `tests/unit/bottom_ai_toolbar_keyboard.test.jsx`（roving、菜单、焦点回退）
- `tests/unit/bottom_ai_toolbar_dedupe.test.jsx`（AI 动作只出现一次）
- `tests/e2e/bottom-ai-toolbar.e2e.mjs`（真实窗口下的位置、重叠、点击）
- 更新 `tests/unit/selection_quickbar.test.jsx`、`tests/unit/editor_taskbar_fixed_controls.test.jsx`

### 5.15 分阶段迁移

| Phase | 内容 | 风险 |
| --- | --- | --- |
| 0 | 删除死代码/死接线；登记现有 testid；把 `type` 三元链换成 `resolveBottomBarState` | 低 |
| 1 | 单实例 dock；视图 More 改名；固定分组（identity/AI/Edit/More） | 中 |
| 2 | AI split button；AI 菜单分组；More 去重；prompt suggestions 接线 | 中 |
| 3 | 优先级溢出；容器查询；移动端复用 | 中高 |
| 4 | 键盘/无障碍；内联错误；验收测试全绿 | 中 |
| 5 | 顶部工具栏 P4、页面导航 P5、右侧槽位 S1 等更大范围 IA 收口 | 高，另开任务 |

迁移期策略：

- 保留旧 `editor-taskbar-*` testid 作为 alias，至少一个版本；新测试用 `editor-bottom-*`。
- 如果实现分支已有自己的 testid，保留并登记在本文附录，不要为了名字对齐破坏现有测试。
- 每个 Phase 独立可回滚；不要把 0–4 全部塞进一个 commit。

---

## 6. ASCII 线框

### 6.1 现状：full page（底部条在画板下方）

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VOO Create   [doc A] [doc B]          avatars  💬  Open  Export  🌐  ⚙  ●●●  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌Layers──────┐        ┌──────────── artboard ────────────┐      ┌Properties─┐ │
│ │ Layers Assets│       │                                  │      │ Design     │ │
│ │ ◉ 100% ▾    │       │                                  │      │ Prototype  │ │
│ │ ▸ Frame 1   │       │            artwork               │      │ Code       │ │
│ │   ▸ Image   │       │                                  │      │ ─────────  │ │
│ │   ▸ Text    │       │                                  │      │ Align      │ │
│ │             │       │                                  │      │ Transform  │ │
│ │ [mask][+][🗑]│       └──────────────────────────────────┘      │ Fill       │ │
│ └─────────────┘                ┌─ contextual taskbar ─┐          │ Effects    │ │
│      ▲ top toolbar (center)    │ ✦ ▾  [BG][✎][⤢][↗] ⋯ │          │ Export     │ │
│ ┌───────────────────────────┐  └───────────────────────┘          └───────────┘ │
│ │ V H F M B E T P R G J 3D │                                                    │
│ └───────────────────────────┘                                                  │
│      [page switcher]                 [− 100% + fit  ⋯]                          │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 6.2 现状：free canvas（每个聚焦画板一条）

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ┌ Frame A ─────────────────────┐    ┌ Frame B ─────────────────────┐         │
│ │                              │    │                              │         │
│ │         artwork              │    │         artwork              │         │
│ │                              │    │                              │         │
│ └──────────────────────────────┘    └──────────────────────────────┘         │
│        ┌─ taskbar A ─┐                        ┌─ taskbar B ─┐                   │
│        │ ✦ ▾ ⋯      │                        │ ✦ ▾ ⋯      │                   │
│        └────────────┘                        └────────────┘                   │
│                                                                              │
│  [page switcher]                    [− 100% + fit  ⋯]                        │
└──────────────────────────────────────────────────────────────────────────────┘
   ▲ 每个画板都挂了 EditorContextualTaskBarSlot；只有聚焦的那一条渲染，
     所以可见的只有一条，但位置随聚焦画板跳动。
```

### 6.3 Figma（对标）

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ▣  ▸  ◻  ✎  T  ✋  💬  ✦ Actions        file / breadcrumb     avatars  Present  │
│                                                               Share  Dev 100% │
├──────────────────────────────────────────────────────────────────────────────┤
│ Pages                │                                                       │
│  Page 1              │                                                       │
│  Page 2              │                       canvas                            │
│ ─────────────────    │                                                       │
│ Layers  Assets       │        ┌── small contextual actions near selection ─┐  │
│ ▸ Frame 1            │        │  ✦  Edit object  ⋯                         │  │
│   ▸ Image            │        └─────────────────────────────────────────────┘  │
│   ▸ Text             │                                                       │
│                      │                                          ┌ Design ──┐  │
│                      │                                          │ Prototype│  │
│                      │                                          │ Inspect  │  │
└──────────────────────┴──────────────────────────────────────────┴───────────┘
   ▲ 没有常驻底部工具条；视图控件在右上角。
```

### 6.4 目标：单一 dock 的 BAT

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VOO Create   [doc A] [doc B]          avatars  💬  Open  Export  🌐  ⚙  ●●●  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌Layers──────┐        ┌──────────── artboard ────────────┐      ┌Properties─┐ │
│ │ Layers Assets│       │                                  │      │ Design     │ │
│ │              │       │            artwork               │      │ Prototype  │ │
│ │ ▸ Frame 1    │       │                                  │      │ Code       │ │
│ │   ▸ Image    │       └──────────────────────────────────┘      │ ─────────  │ │
│ │   ▸ Text     │                                                 │ Align      │ │
│ │ [mask][+][🗑]│                                                 │ Transform  │ │
│ └──────────────┘                                                 │ Fill       │ │
│                                                                  │ Effects    │ │
│ ┌──────────────────────────────────────────────────────────────┐ │ Export     │ │
│ │ ▣ Image │ ✦ AI ▾ │ ◧ BG  ✎ Repaint…  ⤢ Expand… │ ▦ Adjust  ⋯ │ └────────────┘ │
│ └──────────────────────────────────────────────────────────────┘                │
│                     [− 100% + fit  ▾ View options]                              │
│ [page switcher]                                                                 │
└──────────────────────────────────────────────────────────────────────────────┘
   ▲ 只有一个 BAT，固定停在缩放条上方；视图菜单改名并换图标。
```

### 6.5 目标：不同选中态的 BAT 动作行

```
Image（1 张）
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Image │ ✦ AI ▾ │ ◧ Remove BG  ✎ Repaint…  ⤢ Expand… │ ⌘ Adjust…  ⋯        │
└────────────────────────────────────────────────────────────────────────────┘

Frame
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Frame │ ✦ AI ▾ │ ✦ Redesign…  ▦ Layout  ◐ Restyle… │ ▶ Preview  ⋯        │
└────────────────────────────────────────────────────────────────────────────┘

Text
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Text │ ✦ AI ▾ │ ✎ Rewrite…  ✦ Polish  A Translate… │ ⋯                    │
└────────────────────────────────────────────────────────────────────────────┘

Shape
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Shape │ ✦ AI ▾ │ ✎ Edit shape…  ◐ Restyle…  ✦ Render… │ ⋯               │
└────────────────────────────────────────────────────────────────────────────┘

Multi（2+）
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ 3 layers │ ✦ AI ▾ │ ✦ Redesign…  ▦ Layout │ ⋯                          │
└────────────────────────────────────────────────────────────────────────────┘

Video
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Video │ ✦ AI ▾ │ ▶ Video to video… │ 🔊 Mute  ⋯                          │
└────────────────────────────────────────────────────────────────────────────┘

3D
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ 3D object │ ✦ AI ▾ │ ✦ Edit 3D… │ ⟳ Orbit  📷 Snapshot  ⇩ GLB  ⋯       │
└────────────────────────────────────────────────────────────────────────────┘

Pixel selection
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Selection │ ✂ Transform  ⇄ Invert  ✕ Deselect │ ✦ Repaint…              │
└────────────────────────────────────────────────────────────────────────────┘

Transform mode
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Transform │ ✓ Apply │ ✕ Cancel                                            │
└────────────────────────────────────────────────────────────────────────────┘

Pen editing
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Path │ ✓ Finish path │ ⋯                                               │
└────────────────────────────────────────────────────────────────────────────┘

Instance
┌────────────────────────────────────────────────────────────────────────────┐
│ ▣ Instance │ ✦ AI ▾ │ ▤ Open source  ⧉ Detach │ ⟳ Reset view  🔓 Lock  ⋯  │
└────────────────────────────────────────────────────────────────────────────┘
```

### 6.6 目标：AI split button 与菜单

```
        ┌───────────────┐
        │  ✦ AI   │  ▾  │      主按钮：打开 prompt；chevron：打开 AI 菜单
        └───────────────┘
```

```
┌─ AI ──────────────────────────┐
│ Generate                      │
│  ✦ Redesign…                  │
│  </> Web design…              │
│  ▶ Image to video             │
│  ◳ Image to 3D                │
│ Edit                          │
│  ✎ Repaint…                   │
│  ⤢ Expand…                    │
│  ◧ Remove background          │
│ Enhance                       │
│  ↗ Upscale 2×                 │
│  ✦ Auto enhance               │
│  ◉ Portrait retouch ▸         │
└───────────────────────────────┘
```

### 6.7 目标：窄容器降级

```
640px 以下
┌──────────────────────────────────────────────┐
│ ✦ AI ▾ │ ◧ BG  ✎ Repaint… │ ⋯                │
└──────────────────────────────────────────────┘

480px 以下
┌──────────────────────────────┐
│ ✦ AI ▾ │ ✎ Repaint… │ ⋯      │
└──────────────────────────────┘
```

### 6.8 目标：键盘焦点顺序

```
[Identity]  →  [AI main] → [AI chevron] → [AI quick 1] → [AI quick 2] → [Edit 1] → [More]
                 ▲                                                                    │
                 └──────────────────────── Esc 回到 trigger ──────────────────────────┘
                 ←/→ 在可用动作间移动；Home/End 到首尾；↓ 打开菜单；Tab 离开工具栏
```

---

## 7. 风险与未决问题

| # | 问题 | 影响 | 建议 |
| --- | --- | --- | --- |
| Q1 | `voo-bottom-ai-toolbar` 实现方可能已经定义了 testid / 分组 | 规格与实现冲突 | 以本文状态矩阵为准；testid 以实现分支为准并登记 |
| Q2 | 像素选区和图层选区同时存在时谁优先 | 底部条歧义 | 本规格：pixel selection 优先（S2），因为它更 transient |
| Q3 | 锁定图层是否允许 AI 只读分析 | 产品策略 | 本规格先禁用并提示解锁；若要只读 AI，另开状态 |
| Q4 | Web AI 是否应该完全离开底部条 | 产品策略 | 建议移到 More → Web AI；如果产品要求常驻，则至少加 “Web” 组标题 |
| Q5 | 是否保留空选择的 AI 入口 | 可发现性 | 本规格默认隐藏；若保留，只留一个 `✦ AI` |
| Q6 | 多选同类时 AI 动作是否真的支持批量 | 引擎能力 | 用 `every(node => supports(action,node))` 判断；不确定就隐藏 |
| Q7 | 移动端是否复用同一组件 | 维护成本 | 本规格要求复用；现有 `MOBILE_TOOLS` 另起一套，是债务 |
| Q8 | 右侧 History/Comments 是否迁出 | 范围大 | 本文只提建议，不在 BAT 任务内实施 |

---

## 附录 A：代码坐标与证据索引

| 主题 | 文件 | 关键位置 |
| --- | --- | --- |
| 顶部工具栏 | `src/canvas/components/editor_toolbar.jsx` | `:94` 单行 overflow；`:97-210` 工具顺序 |
| Select family | `src/canvas/components/editor_select_menu.jsx` | `:57-61` |
| 工具 family 定义 | `src/canvas/editor/tool_families.js` | marquee/brush/select 等 |
| 底部上下文条 | `src/canvas/components/editor_contextual_taskbar.jsx` | `:164-172` clamp；`:337` type 三元链；`:844` web AI；`:865` More；`:1009-1013` AI 列表复用；`:1029` AI 组；`:1474-1480` 定位；`:1783` More 菜单 |
| 缩放/视图条 | `src/canvas/components/editor_zoom.jsx` | `:83` testid；`:167-188` 同名 More |
| 图层面板 | `src/canvas/components/editor_layers.jsx` | `:185` aside |
| 图层 footer | `src/canvas/components/editor_layers_footer.jsx` | Group/Merge/Mask/Adjustment/New/Delete |
| 图层右键 | `src/canvas/components/editor_layer_context_menu.jsx` | Rename…Delete |
| 画布右键 | `src/canvas/components/editor_context_menu.jsx` + `editor_context_object_items.jsx` | 对象动作 |
| 属性面板 | `src/canvas/components/editor_properties/index.jsx` | `:89` imageAiActions 死参数；各 return 分支 |
| 属性 section 解析 | `src/canvas/components/editor_properties/resolve_panel_context.js` | type matrix |
| AI 输入框 | `src/canvas/components/editor_contextual_ai_input.jsx` | `:128-131` 未使用 props |
| AI 菜单（死代码） | `src/canvas/components/editor_ai_taskbar_buttons.jsx` | `:175` EditorAiMenuSection |
| 任务条动作菜单（死代码） | `src/canvas/components/editor_taskbar_action_menu.jsx` | 全文件无引用 |
| 编辑器动作（死代码） | `src/canvas/components/editor_actions.jsx` | 只在 `editor_toolbar.jsx:234` re-export |
| 面板布局 | `src/canvas/components/editor_panel_layout.js` | 断点/insets |
| 面板可见性 | `src/canvas/components/image_editor.jsx` | `:666-710` |
| 页面切换器 | `src/canvas/components/page_switcher.jsx` | 左下角 |
| 页面/画板模型 | `docs/pages-artboards.md` | “separate hierarchy” |
| 属性面板文档 | `docs/properties-panel.md` | 类型矩阵 |
| 设计规范 | `Design.md` | 复杂度原则、颜色、字阶、交互 |
| 历史/评论切换 | `src/canvas/components/editor_hooks/use_comments_history_switch.js` | 互斥 |
| 移动端工具列表 | `src/canvas/components/mobile_edit_sheet.jsx` | `MOBILE_TOOLS` |
| 断点 | `Design.md` / `App.jsx` / `editor_mobile_*.css` | 768 / 640 / 920 / 560 |

## 附录 B：现有 i18n key 对照

新增 key 建议（`extended-en.js` / `extended-zh.js`）：

| key | en | zh |
| --- | --- | --- |
| `editor.bottomBar.actions` | Selection actions | 选区操作 |
| `editor.bottomBar.aiGroup` | AI actions | AI 操作 |
| `editor.bottomBar.editGroup` | Edit actions | 编辑操作 |
| `editor.bottomBar.askAi` | Ask AI | 询问 AI |
| `editor.bottomBar.aiMenu` | AI actions menu | AI 操作菜单 |
| `editor.bottomBar.reason.locked` | Unlock the layer to edit | 解锁图层后可编辑 |
| `editor.bottomBar.reason.busy` | Another AI job is running | 另一个 AI 任务正在运行 |
| `editor.bottomBar.reason.desktopOnly` | Requires the VOO desktop app | 需要 VOO 桌面版 |
| `editor.bottomBar.reason.modelMissing` | Model not installed | 模型未安装 |
| `editor.bottomBar.viewOptions` | View options | 视图选项 |
| `editor.pen.convertAnchor` | Convert anchor | 转换锚点 |
| `editor.component.openSource` | Open source canvas | 打开源画布 |

复用现有 key：`editor.taskbar.*`、`editor.menu.*`、`editor.component.*`、`hy3d.*`、`storyboard.*`。不要复制同一句文案到新 key。
