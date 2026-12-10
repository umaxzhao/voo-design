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

## Phase 5 Roadmap (5a–5d)

> 一页总览。详细规格：5a §12，5b §13，5c §14，5d §15。

```
5a Pages in left panel ──▶ 5b Layers focused page ──▶ 5c PageSwitcher retired ──▶ 5d Naming cleanup
       低风险                    中风险                        中–高风险                  低–中风险
```

| 顺序 | Phase | 交付 | Flag | 依赖 | 回滚 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 5a | Pages section 进左侧面板；与 PageSwitcher 共享数据和动作 | `pagesInLeftPanel` | 无 | Flag off / revert | Spec ready (§12) |
| 2 | 5b | Layers 只显示 focused page；每页滚动/行焦点记忆 | `layersFocusedPageOnly` | 5a（推荐；Pages 是隐藏其它页后的导航 fallback） | Flag off / revert | Spec ready (§13) |
| 3 | 5c | 桌面退役 PageSwitcher；Add page 收口到 Pages header | `desktopPageSwitcherRetired` | 5a + 5b | Flag off / revert | Spec ready (§14) |
| 4 | 5d | 词汇、i18n、组件名清理；删除三个 flag 与遗留分支 | 无（alias 窗口） | 5a–5c 已发布并验收，至少一个版本 | Revert 子 commit | Spec ready (§15) |

**推荐实施顺序：5a → 5b → 5c → 5d。**

理由：

1. 5a 是纯增量，不删任何入口，先把 Pages 面建好。
2. 5b 把 Layers 收成单页；此时 PageSwitcher 仍在，不会让其它页失去入口。
3. 5c 才删桌面 PageSwitcher，并统一 Add 入口；这一步依赖 5a 的 Pages 与 5b 的单页 Layers。
4. 5d 最后做命名与 flag 清理，避免在 5a–5c 迁移期间反复改 key/testid。

不推荐把 5c 提前：Layers 还会显示多页时删 PageSwitcher，会让用户失去跨页入口。也不推荐 5d 提前：alias 与旧 testid 会在迁移中反复变动。

通用规则：每个 Phase 一个 PR、测试先行、flag 默认关闭到验收通过；全部阶段不改文档 schema，不做数据迁移。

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
| `pointer: coarse` | 同宽度规则，但按钮 40px、容器高 48px | 最多 2 | 最多 2 | 显示 |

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

> 本节保留为设计摘要；实施签收以第 10 节的验收清单为准。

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

## 8. 顶部工具栏设计规格（Top Toolbar Spec）

### 8.1 目标

1. 一行容纳全部工具，且每个工具在任何支持宽度都可达。
2. 分组表达任务，而不是图标形状。
3. 溢出按优先级收进 More，不横向滚动、不静默消失。
4. 与 family 菜单、pie menu、快捷键共享同一份工具定义。

非目标：不改工具行为、不改快捷键、不改 family 菜单内部的工具顺序。

### 8.2 几何与解剖

```
[Select▾][Hand] │ [Frame▾][Shape▾][Pen▾][T] │ [Marquee▾][Brush▾][Eraser▾][Fill▾][Healing▾] │ [3D▾] [⋯]
```

| 元素 | 规格 |
| --- | --- |
| 容器 | 顶部居中浮动，`top-[14px] left-1/2 -translate-x-1/2 z-30`，`rounded-2xl bg-black/90 backdrop-blur-md px-1 py-1`，`max-w-[calc(100%-16px)]` |
| 工具按钮 | `h-8 w-8 rounded-full`，默认 `text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100`；激活 `bg-white text-black` |
| AI 工具激活 | `bg-[#E5B2FF] text-black`（与现有 marquee AI 态一致） |
| Chevron | 9px，居中贴在按钮底部，`pointer-events-none`；表示该按钮有 family 菜单 |
| 分隔线 | `h-4 w-px bg-white/10 mx-0.5`，只在组之间 |
| More | 与工具按钮同尺寸，`IconMore`，`aria-haspopup="menu"`，仅在有溢出时渲染 |
| 焦点环 | `focus-visible:ring-2 focus-visible:ring-[#a7ffd4] focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900` |
| Tooltip | 工具名 + 快捷键，`side="top"`，11px |

动作行不可滚动。Phase 4 完成后删除 `overflow-x-auto no-scrollbar`。

### 8.3 分组与顺序

目标顺序（从左到右）：

| 组 | 成员 | 为什么 | 分隔线 |
| --- | --- | --- | --- |
| Select & transform | Select family, Hand | 指针与视图，最高频 | 组后 |
| Create | Frame family, Shape family, Pen family, Text | 创建矢量对象 | 组后 |
| Image | Marquee family, Brush family, Eraser family, Fill family, Healing family | 像素选区与绘制 | 组后 |
| 3D | 3D object menu（beta） | 专门能力，放最后 | 无 |

顺序理由：从通用指针到创建，再到像素处理，最后到 3D。相比现状，主要变化是把 `Text` 从 `Eraser` 后面移到 Create 组，把 `Frame` 放到 Create 组首位。

### 8.4 优先级

| 优先级 | Family | 规则 |
| --- | --- | --- |
| P0-core | Select, Hand, Shape, Pen | 任何支持宽度都保留 |
| P0-tail | Frame, Text | < 360px 进 More |
| P1 | Marquee, Brush, Eraser | < 480px 进 More |
| P2 | Fill, Healing, 3D | < 640px 进 More |

优先级只决定“是否在面上”，不改变 family 内部顺序。这里的 P 级只用于顶部工具栏，和 5.4 的 BAT P0/P1/P2 是两套独立优先级。

### 8.5 溢出模型

触发：测量 `toolbar.scrollWidth > toolbar.clientWidth`；不是单纯按断点猜测。断点只作为测试目标。

```
More tools
├─ Select & transform
│  ├─ Select ▸ ................ Select, Crop, Distort, Perspective, Puppet warp
│  └─ Hand
├─ Create
│  ├─ Frame ▸ ................. Frame, Section
│  ├─ Shape ▸ ................. Rectangle, Ellipse, Line, Polygon, Star, Arrow
│  ├─ Pen ▸ ................... Pen, Curvature pen, Free pen
│  └─ Text
├─ Image
│  ├─ Selection ▸ ............. Object select, Lasso, Rect, Ellipse, Polygon, Magnetic, Wand
│  ├─ Paint ▸ ................. Normal, Smudge, Blur, Sharpen, Dodge, Burn, Sponge
│  ├─ Eraser ▸ ................ Eraser, Remove background
│  ├─ Fill ▸ .................. Fill, Gradient
│  └─ Retouch ▸ ............... AI repair, Spot healing, Patch, Clone
└─ 3D
   └─ 3D object ▸ .............. Box, Sphere, Plane
```

规则：

- **整个 family 进 More，不拆半个 family。** Family 按钮在面上时，chevron 已经能到达全部成员；不在面上时，整组进 More。
- More 只渲染当前溢出的 family，按上面固定组顺序。
- 单成员 family（Hand、Text）是直接菜单项；多成员 family 是带 `▸` 的子菜单。
- 子菜单项显示图标、名称、快捷键、激活勾选；不可用项显示原因。
- More 菜单 `max-h-[70vh] overflow-y-auto`，不允许把 More 自己挤出屏幕。
- More 里不出现视图动作（Fit、Rulers、Guides、Grid）；那些属于缩放条的 View options。
- 键盘：More `Enter`/`↓` 打开；`↑`/`↓` 移动；`→` 打开子菜单；`←` 关闭子菜单；`Esc` 关闭并回到 More。

### 8.6 响应式断点

容器查询，以工具栏可用宽度为准（不是 viewport）：

| 容器宽度 | 面上 family | More 内容 |
| --- | --- | --- |
| ≥ 640px | 全部 12 个 | 不显示 More |
| 480–639px | 9 个：Select, Hand, Frame, Shape, Pen, Text, Marquee, Brush, Eraser | Fill, Healing, 3D |
| 360–479px | 6 个：Select, Hand, Frame, Shape, Pen, Text | Marquee, Brush, Eraser, Fill, Healing, 3D |
| < 360px | 4 个：Select, Hand, Shape, Pen + More | Frame, Text, Marquee, Brush, Eraser, Fill, Healing, 3D |
| `pointer: coarse` | 同优先级；按钮 40px、容器高 48px | 同上，按测量结果溢出 |

说明：640 与现有紧凑断点对齐；480/360 是工具栏内容阈值。支持的最小宽度是 320px。

### 8.7 交互与状态规则

- 工具按钮是模式，**永不 disabled**；只有 family 菜单里的命令可以 disabled。
- Family 主按钮执行该 family 的默认成员（现有行为）；chevron 只负责打开菜单。
- 激活态同时表达“当前 tool”与“当前 family 成员”：按钮显示当前成员图标，`aria-pressed`。
- 触屏：点按主按钮选默认成员；长按（450ms）或点 chevron 打开 family 菜单。
- 键盘：工具条 roving tabindex；`←/→` 移动，`Home/End` 首尾，`↓` 打开 family 菜单，`Esc` 关闭并回到触发按钮。
- Family 菜单打开后焦点进第一个可用项；`↑/↓/Home/End` 循环；`Enter` 选择；`Esc` 关闭。
- 切换工具不抢焦点；菜单关闭后焦点回到触发按钮。
- Tooltip 只在 hover/focus 显示；触屏不依赖 tooltip 获取信息。
- Pie menu 与单键快捷键继续作为并行入口，不是可达性的唯一保障。

### 8.8 现有动作分布（43 个子工具全部可达）

| Family | 全部成员 | 组 | 优先级 | 溢出行为 |
| --- | --- | --- | --- | --- |
| Select | Select (V), Crop (C), Distort (Q), Perspective (Q), Puppet warp (Q) | Select & transform | P0-core | 永不出面溢出（最小宽度仍保留） |
| Hand | Hand (H) | Select & transform | P0-core | 永不溢出 |
| Frame | Frame (F), Section (⇧S) | Create | P0-tail | < 360px 进 More |
| Shape | Rectangle (R), Ellipse (O), Line, Polygon, Star, Arrow (⇧L) | Create | P0-core | 永不溢出 |
| Pen | Pen (P), Curvature pen (P), Free pen (⇧P) | Create | P0-core | 永不溢出 |
| Text | Text (T) | Create | P0-tail | < 360px 进 More |
| Marquee | Object select (Z), Lasso (L), Rect (M), Ellipse (M), Polygon (M), Magnetic (L), Magic wand (W) | Image | P1 | < 480px 进 More |
| Brush | Normal, Smudge, Blur, Sharpen, Dodge, Burn, Sponge (B) | Image | P1 | < 480px 进 More |
| Eraser | Eraser (E), Remove background | Image | P1 | < 480px 进 More |
| Fill | Fill (G), Gradient (G) | Image | P2 | < 640px 进 More |
| Healing | AI repair (J), Spot healing (J), Patch (J), Clone (S) | Image | P2 | < 640px 进 More |
| 3D object | Box, Sphere, Plane（beta） | 3D | P2 | < 640px 进 More |

合计：12 个 family，43 个子工具/模式。每一行都在面上或 More 里有唯一位置。

未在顶部工具栏的现有工具（作为 Phase 4 的可选项）：

- Dropper (I)：存在于快捷键、命令面板和移动端，但顶部没有按钮；建议加入 Image 组，若加入则总数变 44。
- Select region (⌘T)：只由快捷键进入；建议并入 Select family 的 Transform 小节，或明确保留为快捷键专用。

### 8.9 与现状的差异

- **删除**横向滚动，改为 More 溢出。
- **删除** `variant="motion"` 直接隐藏像素工具的规则；motion 只把 Image 组默认收进 More，工具仍可达。
- **重排**为 Select & transform → Create → Image → 3D；Phase 4 之前保持旧顺序，避免和溢出改造同 PR。
- **重命名** Select family 菜单内的分组：`Select` 与 `Transform`（Crop/Distort/Perspective/Puppet）。Family 本身不拆。
- **保留**所有 family 菜单内部条目、快捷键、pie menu 与现有命令面板入口（不因本次改造减少）。

### 8.10 顶部工具栏验收

- [ ] 640/480/360/320px 容器宽度下，43 个子工具全部可达（面上或 More）。
- [ ] 任何宽度都不出现横向滚动条。
- [ ] More 只在有溢出时出现，且永远在最后一个位置。
- [ ] Family 菜单、长按、chevron、键盘 `↓` 都能打开同一菜单。
- [ ] `pointer: coarse` 下按钮至少 40px，快捷键与菜单仍然可用。
- [ ] Pie menu、单键快捷键对同一工具仍然有效；命令面板现有条目不回归（palette 目前只覆盖部分工具，补齐是另一项工作）。

---

## 9. 五类结构问题的分阶段迁移计划

### 9.0 排序原则

按**风险从低到高**排序：先做表现层、可回滚的收益，再做跨 surface 的注册表，再做 AI 行为，最后做顶部工具栏和页面数据模型。每个 Phase 一个 PR、一个 flag、一次验收；1–4 不做数据迁移。

| Phase | 问题 | 风险 | 依赖 | 预计 |
| --- | --- | --- | --- | --- |
| 1 | P2 底部两套工具条 / 两个 More | 低–中 | 无 | 1 周 |
| 2 | P3 同一动作多入口 | 中 | Phase 1 的单一底部容器 | 2 周 |
| 3 | P1 AI 入口碎裂 | 中–高 | Phase 2 的 action registry | 2 周 |
| 4 | P4 顶部工具栏分组/溢出 | 高 | Phase 1–3 的容器与注册表 | 2–3 周 |
| 5 | P5 文档/页面导航三套并存 | 最高 | Phase 4 完成、页面测试齐备 | 3–4 周 |

通用规则：

- 每个 Phase 默认用 flag 关闭，测试与验收通过后打开。
- Rollback = 关 flag（或 revert 单个 PR）；不改用户数据、不做 schema 迁移。
- 测试先行：每个 Phase 的“先行测试”必须先合入或在同一 PR 先提交。
- 不合并 `main`，不强推，不部署。

### 9.1 Phase 1（1 周）：底部只留一条 AI 工具条

**移动**

- 把 `EditorContextualTaskBar` 的挂载从 `EditorFullPage` / `EditorFreePage` 挪到编辑器 stage 的单一 dock（`EditorBottomDock`），用 focused page context 供数据。
- 保留现有动作、AI 菜单和 More 的内容不变；本 Phase 只改位置与容器。
- 缩放条的 More 改名为 “View options / 视图选项”，换 eye/sliders 图标。

**移除**

- 删除 `editor-page-toolbar` 包装层与每个画板的 `EditorContextualTaskBarSlot` 挂载。
- 删除 `clampQuickbar` 的运行时定位依赖（保留函数到旧路径删除为止）。
- 删除缩放条 More 上的 `editor.taskbar.more` aria-label 复用。

**先行测试**

- 现有：`tests/unit/selection_quickbar.test.jsx`、`editor_taskbar_fixed_controls.test.jsx`、`contextual_taskbar_bounds.test.js`、`bottom_toolbar.test.jsx`。
- 新增单测：同一页面渲染 full + free 时只有一个 `editor-bottom-ai-toolbar`。
- 新增单测：两个 More 的可访问名称不同。
- 新增 e2e：`tests/e2e/bottom-bar-placement.e2e.mjs`，在 1440×900、768×600、320×640 下断言不重叠、不出视口、只有一个实例。

**Rollback**

- Flag `editorSingleBottomDock` 默认开；旧 slot 路径保留在 `!flag` 下。
- 无持久化状态改动；revert PR 即可恢复。

**退出标准**

- 三种窗口尺寸全绿；旧路径在一个版本后删除。

**一周排期**

| 天 | 内容 |
| --- | --- |
| 1 | 写测试、加 flag、确认旧路径行为 |
| 2–3 | 抽 `EditorBottomDock`、挪挂载、接 context |
| 4 | 改名 View options、清理重复 label、修样式 |
| 5 | e2e 三种尺寸、回归、PR |

范围守卫：如果 focused page context 接入超过 3 天，Phase 1 只交付 full page / root canvas 的单一 dock 与 View options 改名，free canvas 留在旧路径并在 Phase 1b 收口；不把 Phase 1 拖成两周。

### 9.2 Phase 2（2 周）：Action registry 与去重

**移动**

- 新建 action registry：每个动作声明 `id`、`labelKey`、`icon`、`availability(state)`、`surfaces`、`shortcut`。
- BAT More、图层面板 footer、画布右键、命令面板逐步改为读 registry。
- 锁定、只读、多选、忙碌的可用性集中到 registry 计算。

**移除**

- 删除 BAT More 与图层 footer 中重复的 Delete / Duplicate / Group / Arrange 项（右键菜单保留穷举）。
- 删除 `editor_actions.jsx`、`editor_taskbar_action_menu.jsx` 等无引用组件，或真正接线后只留一套。

**先行测试**

- Registry contract：每个动作都有 id/labelKey/icon/availability/surfaces。
- 每个 surface 的快照：BAT、右键、图层 footer、命令面板。
- Locked / readOnly / multi 的可用性矩阵。
- 重复检测：同一 action id 在同一 surface 只出现一次。
- 右键菜单覆盖测试：BAT 有的动作，右键必须有或登记例外。

**Rollback**

- Registry 是新增层；旧组件在 `editorActionRegistry` flag 关闭时继续工作。无数据迁移。

**退出标准**

- 所有 surface 读同一可用性；无重复 testid；旧组件删除。

### 9.3 Phase 3（2 周）：AI 入口收口

**移动**

- AI 主按钮改 split button：主按钮开 prompt，chevron 开 AI 菜单。
- AI 菜单按 Generate / Edit / Enhance / Style 分组。
- ChatGPT/Gemini 移到 More → Web AI。
- 把 `suggestions` 真正渲染成 prompt island 的 3 个建议 chip。

**移除**

- 从 More 移除全部 AI 动作。
- 删除无人引用的 `EditorAiMenuSection`、`imageAiActions` 死接线、AI input 的 `bot`/`bots` 死 props。

**先行测试**

- `bottom_ai_toolbar_matrix.test.jsx`（S0–S16）。
- `bottom_ai_toolbar_dedupe.test.jsx`（同一 AI 动作只出现一次）。
- `bottom_ai_prompt_modes.test.jsx`（立即执行 vs 打开 prompt）。
- `bottom_ai_busy_disabled.test.jsx`。
- 更新 `selection_quickbar.test.jsx`、`editor_taskbar_web_ai.test.jsx`。

**Rollback**

- Flag `bottomAiToolbarV2`；旧 taskbar AI 路径保留。无数据迁移。

**退出标准**

- 矩阵全绿；AI 不在 More 重复；Web AI 不在一级行。

### 9.4 Phase 4（2–3 周）：顶部工具栏分组与 More 溢出

**移动**

- 按 8.3 重排为 4 组；按 8.4 定义优先级；按 8.5 实现 More。
- Family 菜单保持不变；Select 菜单内部分为 Select / Transform 两个小节。

**移除**

- 删除工具栏横向滚动。
- 删除 `variant="motion"` 直接隐藏像素工具的规则，改为默认收进 More。
- 删除 3D 在窄屏无入口的状态。

**先行测试**

- `top_toolbar_reachability.test.jsx`：640/480/360/320 下 43 个工具全部可达。
- `top_toolbar_keyboard.test.jsx`：roving、family 菜单、Esc。
- `top_toolbar_order.test.jsx`：目标顺序快照。
- e2e：四种宽度的截图/点击与无横向滚动断言。
- Family 菜单回归：每个 family 的全部成员仍可选。

**Rollback**

- Flag `topToolbarV2`；旧 `EditorToolbar` 路径保留。纯表现层，无数据迁移。

**退出标准**

- 43/43 可达；无滚动；快捷键、pie menu、命令面板不受影响。

### 9.5 Phase 5（3–4 周）：页面/文档导航收口

> 详细目标模型、键盘与子阶段见第 11 节；本节只保留风险级摘要。

**移动**

- 把页面列表放进左侧面板 Layers 上方（Pages / Layers / Assets 三段或 Pages 折叠区）。
- Add canvas 只保留一个入口（左侧 Pages 区）。
- 移动端保留 page sheet，不复用桌面 PageSwitcher。

**移除**

- 删除桌面左下角 `PageSwitcher`。
- 删除画板旁、缩放条里、移动端 More 中重复的 add-canvas 入口。
- 消除 “page” 的歧义：文档 tab、Pages 列表、canvas pages 三层分别命名。

**先行测试**

- 页面 CRUD 对等：add / rename / duplicate / delete / reorder / focus。
- 相机快照恢复：切换页面后视图恢复。
- 空页面状态与删除最后一页。
- 持久化 roundtrip：保存、重开、页面顺序与焦点不变。
- e2e：页面切换、重命名、删除、拖拽排序。
- `docs/pages-artboards.md` 的现有契约测试。

**Rollback**

- Flag `pagesInLayersPanel`；PageSwitcher 在关闭时继续挂载。
- 不做 schema 迁移；现有存储字段不动。

**退出标准**

- 页面操作对等清单全绿；桌面只有一个 Add 入口；无页面丢失。

---

## 10. 底部工具栏验收清单（refines 5.14）

> 范围：仅 BAT。签收以本节为准；5.14 保留为设计摘要。
> 图例：`[ ]` 未验，`[x]` 通过，`[~]` 有理由豁免。

| # | Area | Check | Pass criteria / evidence |
| --- | --- | --- | --- |
| BT-01 | Structure | 只有一个 BAT | `querySelectorAll('[data-testid="editor-bottom-ai-toolbar"]').length === 1`；full、free、root canvas 都断言；不再按画板挂载 |
| BT-02 | Structure | 固定且不出视口 | 桌面 `bottom: 48px`；320×640 下与 `editor-bottom-toolbar` 不重叠、完整可见 |
| BT-03 | Structure | 视图菜单改名 | 缩放条 More 的 aria-label 是 View options，不再等于 `editor.taskbar.more` |
| BT-04 | Structure | 空选择不显示整条 | S0 返回 null；若产品保留入口，则只有一个 `✦ AI` |
| BT-05 | State | S0–S16 矩阵 | 每一行有快照测试；`canvasInstance` 是 Instance，不是 Shape |
| BT-06 | State | 多选区分 | 同类多选走该类交集动作；混合多选走通用 Redesign/Layout |
| BT-07 | State | 模式优先级 | transform > pen > pixel selection > multi > single > idle |
| BT-08 | State | 未知 kind 不静默 | 落到通用 shape 时开发模式有 warning，不允许 undefined 动作 |
| BT-09 | AI | AI 不重复、Web AI 不在一级行 | 同一 AI action 在 AI 菜单与 More 最多一次；ChatGPT/Gemini 只在 More → Web AI |
| BT-10 | AI | Split button 与文案约定 | 主按钮只开 prompt，chevron 只开菜单；prompt 项带 “…”，立即项不带 |
| BT-11 | AI | 忙碌反馈 | 忙碌动作原位 spinner + `aria-busy`，不可重复点击 |
| BT-12 | AI | AI 菜单分组与滚动 | Generate/Edit/Enhance/Style 分组；超高可滚动 |
| BT-13 | AI | Prompt 建议 | 最多 3 个 chip；点击进入对应 prompt mode |
| BT-14 | Overflow | 无横向滚动 | 任何宽度 `scrollWidth <= clientWidth` |
| BT-15 | Overflow | P0 与 More | AI 主按钮、chevron、More 永远保留；有溢出时 More 在最后，无溢出时不渲染 |
| BT-16 | Overflow | 收起顺序 | 640/480/360 三个容器宽度按 5.11 的规则收起 |
| BT-17 | Overflow | 触控尺寸 | `pointer: coarse` 下按钮 ≥ 40px，菜单可点 |
| BT-18 | Disabled | 禁用必有原因 | 每个 disabled 控件有 tooltip/hint；锁定图层时改文档动作禁用、Unlock 可用、Delete 禁用、身份 chip 显示 lock |
| BT-19 | Disabled | 冲突忙碌 | 并发动作按规格禁用，原因文案正确 |
| BT-20 | Error | 内联错误 | 动作行下方 `role="alert"`，有 Retry / Dismiss，2 行截断 |
| BT-21 | Keyboard | 工具栏语义与 roving | `role="toolbar"`；单一 tab stop；`←/→/Home/End` 可用 |
| BT-22 | Keyboard | 菜单键盘 | `↓` 打开；菜单内 `↑/↓/Home/End`；`Esc` 回 trigger |
| BT-23 | Keyboard | 焦点回退 | 选择变化不抢焦点；聚焦控件消失时回同组下一个或 More；Tab 不被困 |
| BT-24 | A11y | 可访问名称唯一 | 页面内没有两个 “More actions”；图标按钮都有 aria-label |
| BT-25 | Visual | 设计 token | `npm run lint:design` 通过；颜色/字阶/圆角/焦点环合规 |
| BT-26 | Visual | Reduced motion | `prefers-reduced-motion` 下无过渡动画 |
| BT-27 | Visual | 对比度与层级 | 文本 ≥ 3:1；占位符 ≥ 4.5:1；无新阴影层级 |
| BT-28 | Tests | 单测与 e2e 齐全 | matrix、overflow、keyboard、dedupe 四个单测文件 + 一个真实窗口 e2e 通过 |
| BT-29 | Tests | 旧测试不回归 | `selection_quickbar`、`editor_taskbar_fixed_controls`、`bottom_toolbar` 全绿 |
| BT-30 | Delivery | 证据与回滚 | PR 记录测试输出、截图/视频路径、flag 名称与回滚步骤 |

豁免记录：

| # | 理由 | 批准人 | 日期 |
| --- | --- | --- | --- |
|  |  |  |  |

签收：

| 角色 | 名字 | 日期 |
| --- | --- | --- |
| Implementer |  |  |
| Designer |  |  |
| Reviewer |  |  |

## 11. 文档/页面导航整合设计（P5）

> 本节细化 9.5。如果 9.5 与本节冲突，以本节为准。

### 11.1 问题与目标

现状有三个“页面”来源：

1. 顶部文档标签（`CanvasTabBar` / `CanvasTabStrip`）：打开的多个项目。
2. 左下角页面切换器（`PageSwitcher`）：当前文档的页面列表。
3. 图层面板里的 canvas pages（`EditorLayers` → `canvasPages`）：同一批页面又以图层树根节点出现。

外加四个 “Add canvas” 入口：画板旁按钮、缩放条（3D）、页面切换器、移动端 More。

注：`docs/pages-artboards.md` 把左下页面列表与 Layers 里的 canvas pages 描述为 “separate hierarchy”；源码里 `canvasPages` 是由 `editingNodeIds`（mounted 子集）映射而来（`use_editor_component_context.js:108-122`），所以它们是同一批 Page 的两种呈现。本节以源码为准，5d 修正文档。

目标：

- **一个页面导航面**：左侧面板纵向分为 `Pages` 与 `Layers`；桌面不再有左下角页面切换器。
- **三个层级各司其职**：Document（顶部 tab）→ Page（左侧 Pages）→ Layer（左侧 Layers）。
- **不丢能力**：页面的 add / rename / duplicate / delete / reorder / focus / camera restore 全部保留。
- **不迁数据**：继续使用 `nodes`、`editingNodeId`、`editingNodeIds`、`editorPageCameras`；本设计不改 schema。

### 11.2 术语与层级模型

| 术语 | 定义（VOO 现状） | 存储 | 不叫什么 |
| --- | --- | --- | --- |
| Document | 一个打开的项目标签 | `openDocuments`, `activeDocumentId` | 不叫 page |
| Page | `nodes` 里一个 `type: "imageEditor"` 的顶层画布节点；在 board view 里就是共享画布上的一块画板 | `nodes`, `editingNodeId`, `editingNodeIds`, `editorPageCameras` | 不叫 tab、不叫 frame |
| Frame | 某个 page 文档内部的 `isFrame` 节点，可有子图层 | page doc 的 `nodes` | 不叫 page |
| Section | page 文档内部的 `isSectionNode` 容器，可包 frame / 图层 | page doc 的 `nodes` | 不叫 page |
| Group | 非 frame 的普通容器 | page doc 的 `nodes` | 不是导航层 |
| Canvas instance | 引用另一个 page 的 `canvasInstance` 图层 | page doc 的 `nodes` | 不在 Pages 里重复出现 |
| Focused page | 当前 `editingNodeId` 对应的 page；Layers 只跟随它 | `editingNodeId` | 不叫 active tab |
| Board view | 共享画布上挂载一个或多个 page 的视图；`multi` 在 `editingNodeIds.length > 0` 时成立，多画板时最明显 | `editingNodeIds`, `editorCamera` | 不是另一套页面模型 |

**关键澄清**：VOO 的 Page 是“顶层画布/画板”，不是 Figma 那种一次只看一个的 Page。board view 里多块画板可以同时可见，但任何时候只有一个 focused page，Layers 只显示它的内容。点击画布上的其它画板会切换 focused page。

### 11.3 目标结构

```
Level 0  Document  ──  顶部 tab strip（唯一文档级入口）
           │
Level 1  Page      ──  左侧 Pages section（唯一页面级入口）
           │
Level 2  Layer     ──  左侧 Layers section（只显示 focused page）
           ├─ Frame
           ├─ Section
           ├─ Group / image / text / shape / instance / background
```

硬性规则：

- 页面只能在 Pages 里 add / delete / reorder / rename / focus。
- 图层只能在 Layers 里 reorder / group / hide / lock / delete。
- Layers 不出现 page 根行；Pages 不出现 frame 或 layer 行。
- 桌面左下角不再有 PageSwitcher。
- “Add page” 只出现在 Pages header。

为什么 document 不搬进左侧：document 切换是窗口级、跨画布的状态，Figma 也用顶部文件 tab；把它和 Pages 放进同一列会让“关文档”与“删页面”两个破坏性动作相邻。这里的“一个导航面”指页面与图层合并到左侧同一个面，document 仍是顶部的唯一入口。

桌面目标线框：

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VOO Create  [doc A ×] [doc B ×] [doc C]        avatars  💬  Open Export 🌐 ⚙ │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌ Pages (5)          [+] ┐  ┌──────────── canvas ────────────┐ ┌ Inspector┐ │
│ │ ⌕ Search pages…       │  │                                │ │ Design   │ │
│ │ ▤ Home          ◉  ⋯  │  │        Page: Home              │ │          │ │
│ │ ▤ Landing          ⋯  │  │        ┌ Frame A ────────────┐  │ │          │ │
│ │ ▤ Components  ◇ 12 ⋯  │  │        │                    │  │ │          │ │
│ │ ▤ 3D Scene     ◳   ⋯  │  │        └────────────────────┘  │ │          │ │
│ ├──────────────────────┤  │                                │ │          │ │
│ │ Layers · Home    ⌕ ⇄ │  │                                │ │          │ │
│ │  ▸ Frame A            │  │                                │ │          │ │
│ │    ▸ Section hero     │  │                                │ │          │ │
│ │      ▸ Image          │  │                                │ │          │ │
│ │  ▸ Frame B            │  │                                │ │          │ │
│ │  [mask][adj][+][🗑]    │  │                                │ │          │ │
│ └──────────────────────┘  └────────────────────────────────┘ └───────────┘ │
│                                                    [− 100% + fit  ▾ View]     │
└──────────────────────────────────────────────────────────────────────────────┘
   ▲ 没有左下角 PageSwitcher；Pages 与 Layers 共用一个左侧面
```

### 11.4 各级表示规格

| 级别 | Surface | 行内容 | 徽标 | 主要动作 | 绝不显示 |
| --- | --- | --- | --- | --- | --- |
| Document | 顶部 tab | 文件名、dirty 点、关闭 | active tab 底色 | switch、close、new、open | 页面名 / 图层 |
| Page | 左侧 Pages | 图标 + 名称（可内联重命名） | focused 实心点；mounted 空心点；component 菱形 + uses 数 | add、rename、duplicate、delete、reorder、focus | frame / layer 子行 |
| Frame | Layers 行 | frame 图标 + 名称 + 可选尺寸 | 锁 / 眼睛 / 子层数 | select、rename、reorder、group、hide、lock、delete | 页码、相机 |
| Section | Layers 行 | section 图标 + 名称 + 子项数 | 折叠箭头 | 折叠、select、rename、reorder、delete | 页码、相机 |
| Group | Layers 行（缩进） | 文件夹图标 + 名称 | 折叠箭头 | 折叠、select、rename、reorder | 页码 |
| Canvas instance | Layers 行 | 实例图标 + 名称 | 源 page 徽标 / source 名称 | select、open source、detach | Pages 里再列一遍 |
| Background | Layers 底部伪行 | 画布背景色块 + 文案 | 无 | select background | 页码 |

Page 行解剖：

```
┌──────────────────────────────────────┐
│ ▤ Home                      ◉     ⋯ │  focused
│ ▤ Landing                         ⋯ │
│ ▤ Components              ◇ 12    ⋯ │  component / uses
│ ▤ 3D Scene                ◳      ⋯ │  type
│ ▤ Page 5                  ○      ⋯ │  mounted, not focused
└──────────────────────────────────────┘
   ↑ 图标 + 名称          ↑ 徽标   ↑ hover/focus 菜单
```

规则：

- 行高 28px（触屏 40px），`rounded-lg`，active 左侧 2px mint 条 + `text-white`。
- 双击名称进入内联重命名；`Esc` 取消，`Enter` 提交，失焦提交。
- 名称空白不允许提交；重名允许，但 tooltip 显示序号。
- component/uses 徽标只在该 page 被实例引用时出现，含义与现有 `editor-component-uses` 一致。
- type 图标目前 design = frame 图标；将来 3D = cube，motion = timer。

### 11.5 Pages 面板规格

```
Pages (N)                    [+]  [⌄]
⌕ Search pages…              （> 8 页时才出现）
────────────────────────────────
[page rows, 28px each, scroll]
```

- Header 高度 28px；`+` 是唯一 Add page 入口；chevron 折叠整个 Pages section。
- 列表 `role="listbox"`、`aria-label="Pages"`、`aria-activedescendant`；行 `role="option"`、`aria-selected`。
- 最大高度 `min(45%, 320px)`；超出滚动，active 行在 focus 变化时 `scrollIntoView({ block: "nearest" })`。
- 搜索：页数 > 8 时显示；按名称过滤；`Esc` 清空；无结果时 `pages.noMatch`。
- 页数 ≥ 50 时窗口化渲染（固定 28px 行高）。
- 行 hover/focus 显示 `⋯` 菜单：Rename、Duplicate、Delete、Move up、Move down、Focus。触屏常显。
- 拖拽排序；拖到顶部/底部边缘自动滚动；drop indicator 与现有页面切换器一致。
- 删除 focused page：焦点落到下一个 page；没有 page 时落到 “Create page”。
- 点击 page 调用 `focusEditorPage(id, { rememberCamera: true, exclusive: true })`，保留现有相机恢复语义。
- board view 里点击画布上的其他画板，Pages 的 focused 行同步更新，但不抢键盘焦点。
- Read-only 文档：隐藏 add/rename/duplicate/delete/reorder，只保留 focus。

### 11.6 Layers 面板规格

```
Layers · Home               ⌕  ⇄
────────────────────────────────
▸ Frame A
  ▸ Section hero
    ▸ Image
▸ Frame B
────────────────────────────────
[mask][adjustment][+ layer][🗑]
[background pseudo-row]
```

- Header 的 `Home` 是 breadcrumb，不是一行：点击它把焦点送到 Pages 里的对应行。
- 只显示 focused page 的图层。其它 mounted page 不显示；要选它们，点画布或 Pages。
- 删除 page 根行、page 折叠箭头、inactive canvas layer 区块。
- 搜索范围是 focused page；结果不再跨页。
- Layer 操作不变：rename、reorder、group、mask、hide、lock、delete、clip、instance source。
- 跨 page 移动图层：不支持拖拽；用 cut / paste（与 Figma 一致）。
- Canvas instance 行仍可双击 open source，source page 在 Pages 中被聚焦。
- Background 伪行保留在最底部。

### 11.7 键盘模型

**全局**

| 键 | 行为 | 状态 |
| --- | --- | --- |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 下一个 / 上一个 document | 新增 |
| `⌘W` | 关闭 active document | 已存在（native menu） |
| `⌘N` / `⌘O` | 新建 / 打开 document | 已存在（native menu） |
| `⌥⌘N` | 新建 page | 新增；`⌘N` 已被 document 占用 |
| `⌘K` | 命令面板 | 已存在 |

**Document tab strip**

| 键 | 行为 |
| --- | --- |
| `←` / `→` | 在 tab 间移动（roving tabindex） |
| `Home` / `End` | 第一个 / 最后一个 tab |
| `Enter` / `Space` | 切换到该 document |
| `⌫` / `Delete` | 关闭该 tab（dirty 走现有确认） |
| `Shift+F10` | tab 上下文菜单 |

**Pages list**

| 键 | 行为 |
| --- | --- |
| `↑` / `↓` | 在 page 行间移动 |
| `Home` / `End` | 第一页 / 最后一页 |
| `Enter` / `Space` | Focus 该 page |
| `F2` | 重命名 |
| `⌘D` | 复制当前 page（焦点在 Pages 时捕获并 `preventDefault`；否则仍是复制图层） |
| `⌫` / `Delete` | 删除当前 page（与 PageSwitcher 一致，无确认；5c 再决定是否加确认/撤销） |
| `⌘↑` / `⌘↓` | 上移 / 下移 page |
| `/` | 聚焦 page 搜索（搜索可见时） |
| `Esc` | 清空搜索 / 取消重命名 / 关闭菜单 |
| `Shift+F10` | page 行菜单 |

**Layers tree**

- 保持现有 listbox 键盘：方向键、Home/End、Enter、Shift 范围、⌘ 多选、折叠、F2、Delete。
- 新增：从 Pages 切页后，Layers 的 `aria-activedescendant` 重置到新 page 的第一行或 background；键盘焦点仍留在 Pages。

**焦点与播报**

- Tab 顺序：title bar → Pages list → Layers list → inspector → bottom bar。
- 切页不抢焦点；页面变化通过 `aria-live="polite"` 播报 “Page 2 of 5: Landing”。
- 删除 page 后焦点落到下一个 page；没有 page 时落到 Create page 按钮。
- 重排后焦点跟随被移动的 page。

### 11.8 空状态与多页状态

| 状态 | Surface | UI | 动作 |
| --- | --- | --- | --- |
| 没有打开 document | 全局 | Welcome dashboard | Open / New |
| Document 里 0 个 page | Pages | `No pages yet` + 主按钮 `Create page` | `+` / Create page |
| 0 个 page | Layers | `Select a page`（禁用态） | 无 |
| 0 个 page | Stage | 空网格 + 居中 `Create your first page` | Create page |
| 1 个 page | Pages | 正常单行，不显示搜索 | rename / focus |
| 2–8 个 page | Pages | 列表，不显示搜索 | 全部动作 |
| 9–49 个 page | Pages | 搜索出现；列表滚动；active 自动可见 | 全部动作 |
| 50+ 个 page | Pages | 窗口化；搜索 + 计数 | 全部动作 |
| Page 里 0 个 layer | Layers | `This page is empty` + `Add layer` / `Import media` | 新增图层 |
| 搜索无结果 | Pages / Layers | `No pages match` / 现有 `editor.layers.noMatch` | 清空搜索 |
| 很多 document | Title bar | 现有 tab 溢出 chevron | 滚动 / 切换 |
| Read-only document | Pages / Layers | 导航可用，变更动作隐藏 | focus / copy |
| 删除最后一个 page | Pages / Stage | 回到 0 page 空状态 | Create page |

多页时的规则：

- Pages header 始终显示总数 `Pages (N)`。
- 搜索框 sticky 在 header 下，不随列表滚动消失。
- active 行必须始终在可视范围内；用户手动滚动后，只有再次切页才强制滚回。
- 折叠 Pages section 后，header 仍显示当前 page 名与计数，例如 `Pages · Home (5) ⌄`。
- 多选 page？不支持；Pages 是单焦点导航，不做多选。

### 11.9 响应式与移动端

| 宽度 | 布局 | Pages | Layers |
| --- | --- | --- | --- |
| ≥ 920px | 双面板 | 完整列表，最大 45% 高 | flex-1 |
| 640–919px | 单列面板 | 折叠为 active page chip | 占满剩余高度 |
| < 640px | 底部 sheet | 与 Documents、Layers 三段切换 | 同组件 |
| `pointer: coarse` | 行高 40px | `⋯` 常显 | 同现有触控规则 |

移动端：

- 一个底部 sheet，segmented control：`Documents` / `Pages` / `Layers`。
- 不再同时出现项目菜单、页面切换器、图层面板三套入口。
- sheet 打开时保留画布上下文；关闭回到画布。
- 安全区：`env(safe-area-inset-bottom)`。

### 11.10 迁移计划（tests-first，带 rollback flag）

> 本节把 9.5 拆成可独立回滚的四个子阶段。每个子阶段一个 PR、一个 flag、一次验收。不合并 main，不强推，不部署。

| 子阶段 | 内容 | Flag | 风险 | 预计 |
| --- | --- | --- | --- | --- |
| 5a | Pages section 进左侧面板（additive） | `pagesInLeftPanel` | 低 | 1 周 |
| 5b | Layers 只显示 focused page | `layersFocusedPageOnly` | 中 | 1 周 |
| 5c | 退役桌面 PageSwitcher 与重复 Add 入口 | `desktopPageSwitcherRetired` | 中–高 | 1 周 |
| 5d | 命名、i18n、文档与 flag 清理 | 无 | 低 | 2–3 天 |

#### 5a：Pages section 进左侧面板

> 实施规格见第 12 节。

**移动**

- 在 `EditorLayers` 顶部挂 `EditorPagesSection`，复用 `focusEditorPage`、`addEditorPage`、`duplicateEditorPage`、`deleteEditorPage`、`reorderEditorPage`、`renameEditorPage`。
- 把 PageSwitcher 的行样式、拖拽排序、内联重命名抽成共享组件。

**移除**

- 本阶段不删除任何东西；PageSwitcher 仍在左下角。

**先行测试**

- 现有 `tests/unit/pages_polish.test.js`、`tests/e2e/pages_dnd.e2e.mjs`。
- 新增 `tests/unit/pages_panel.test.jsx`：CRUD、搜索、键盘、空状态、read-only。
- 新增 e2e：Pages section 与 PageSwitcher 对同一状态同步；相机恢复一致。

**Rollback**

- Flag 关闭时左侧面板完全回到现状；无数据迁移。

**退出标准**

- 页面操作对等清单全绿；键盘可用；两个入口同步。

#### 5b：Layers 只显示 focused page

> 实施规格见第 13 节。

**移动**

- `canvasPages` 从 Layers 根行数据改为 Pages section 数据；Layers 只拿 `activePage`。
- Header 加 breadcrumb `Layers · <Page>`。

**移除**

- 删除 Layers 里的 page 根行、page 折叠箭头、inactive canvas layer 区块。
- 不再为未聚焦 page 渲染图层行。

**先行测试**

- 现有 `tests/unit/editor_layer_tree_cache.test.js`、`tests/unit/nested-mask-layer-tree.test.js`、`tests/unit/editor_canvas_tree_row.test.js`、`tests/unit/editor-canvas-tree-index.test.js`。
- 现有 `tests/e2e/editor-layers-composition.e2e.mjs`。
- 新增：点击另一个 mounted artboard 会切换 focused page，Layers 跟随；跨 page 复制/粘贴仍工作。

**Rollback**

- `layersFocusedPageOnly` 关闭时恢复 page 根行与 inactive canvas 区块。

**退出标准**

- 任何图层都能通过画布或 Pages 到达；没有搜索跨页回归；图层操作测试全绿。

#### 5c：退役桌面 PageSwitcher 与重复 Add 入口

> 实施规格见第 14 节。

**移动**

- 桌面所有页面切换、添加、删除、重排都走 Pages section。
- 移动端保留一个 page sheet（或底部 sheet 的 Pages 段）。
- Add page 唯一入口：Pages header 的 `+`。

**移除**

- 桌面左下角 `PageSwitcher`。
- `editor-add-canvas-btn` 在画板旁、缩放条、移动端 More 中的重复实例；3D 专用 add canvas 也归 Pages header。

**先行测试**

- `tests/e2e/pages_dnd.e2e.mjs`、`tests/e2e/mobile-control-targets.e2e.mjs`。
- 新增 `tests/e2e/pages_navigation.e2e.mjs`：桌面不存在 PageSwitcher；只有 Pages header 的 Add；移动端 sheet 可用。
- 新增空状态测试：删到 0 page 后可创建。

**Rollback**

- `desktopPageSwitcherRetired` 关闭时重新挂载 PageSwitcher；Add 入口保持旧路径。

**退出标准**

- 桌面只有一个 Add 入口；所有页面操作从左侧完成；移动端不回归。

#### 5d：命名与清理

> 实施规格见第 15 节。移动端 PageSwitcher 在 5d 只改名保留，不删除；最终删除属于移动端 sheet 任务。

**移动**

- UI 文案统一到 `editor.pages.*` 与 `documentTabs.*`；旧 key 保留一个版本作为 alias。
- 文档里的 “canvas page” 统一改为 “Page”；Layers 里的叫 “Layer / Frame / Section”。

**移除**

- 删除桌面遗留分支、旧组件与三个 flag（发布一个版本后）。
- 删除重复的 add-canvas i18n 与不再使用的 testid。

**先行测试**

- i18n key parity；`grep` 不再有旧 key/flag；`docs/pages-artboards.md` 链接更新。

**Rollback**

- Revert 5d 的子 commit；alias 提供一个版本窗口；不涉及数据。

**退出标准**

- 代码与文档只剩一套页面导航词汇。

### 11.11 验收清单

- [ ] 桌面上只有一个 page 导航面（左侧 Pages），没有 PageSwitcher。
- [ ] Layers 中没有 page 根行；breadcrumb 显示 focused page。
- [ ] 七个页面操作（add/rename/duplicate/delete/reorder/focus/camera restore）全部对等。
- [ ] 0 page、1 page、8 pages、50+ pages 四种状态都有测试。
- [ ] 0 layer 的 page 有空状态与 add/import 动作。
- [ ] Pages 支持键盘全流程（↑/↓、Enter、F2、⌘D、⌫、⌘↑/↓、菜单键）。
- [ ] 删除 active page 后焦点与 camera 有确定 fallback。
- [ ] 点击画布上的其它 artboard 会切 focused page，但不抢键盘焦点。
- [ ] 跨 page 通过 cut/paste 仍可移动图层。
- [ ] Read-only 文档可导航但不可改页面。
- [ ] 移动端只有一个 sheet，包含 Documents / Pages / Layers。
- [ ] 没有 schema 迁移；`nodes`、`editingNodeId(s)`、`editorPageCameras` 字段不变。
- [ ] 每个子阶段都有 flag、rollback 步骤和测试证据。

## 12. Phase 5a 实施规格：Pages in Left Panel

> 范围：只做 5a。5b/5c/5d 见 11.10。不改 schema，不删 PageSwitcher，不动 Layers 的页面根行。

### 12.1 目标与非目标

**目标**

- 在左侧面板顶部增加 `Pages` 区块，与左下角 `PageSwitcher` 共享同一份数据与同一套动作。
- 用户可以在左侧完成页面的 add / rename / duplicate / delete / reorder / focus。
- 提供键盘全流程、空状态、搜索、多页窗口化。
- 整个能力在 `pagesInLeftPanel` flag 后面，关闭时 UI 与现状逐像素一致。

**非目标（5b–5d 才做）**

- 不把 page 根行从 Layers 删除。
- 不删除桌面 `PageSwitcher`。
- 不合并 Add canvas 入口。
- 不重命名 `pageSwitcher.*` i18n key。
- 不改 `nodes`、`editingNodeId(s)`、`editorPageCameras` 的存储结构。

### 12.2 组件与文件落点

| 文件 | 变更 | 内容 |
| --- | --- | --- |
| `src/canvas/components/editor_pages_section.jsx` | 新增 | `EditorPagesSection`（pure，`model` prop）+ 行子组件 |
| `src/canvas/components/use_editor_pages_model.js` | 新增 | 共享数据/动作/拖拽/重命名模型 |
| `src/canvas/components/page_switcher.jsx` | 重构 | 改用同一 hook；DOM 与行为保持不变 |
| `src/canvas/components/editor_layers.jsx` | 小改 | 新增可选 `pagesModel` prop；有值时在 header 上方挂 `<EditorPagesSection model={pagesModel} />` |
| `src/canvas/components/editor_panel_preferences.js` | 小改 | 新增 flag 读取与 `pages` 折叠状态 key |
| `src/shared/i18n/extended-en.js` / `extended-zh.js` | 小改 | 只加 5a 缺的 key（搜索、无结果、展开/折叠） |
| `tests/unit/use_editor_pages_model.test.js` | 新增 | 模型单测 |
| `tests/unit/editor_pages_section.test.jsx` | 新增 | UI/键盘/状态单测 |
| `tests/e2e/pages_left_panel.e2e.mjs` | 新增 | 两个入口同步与位置 |

`EditorLayers` 只加一个可选 `pagesModel` prop（默认 `null`），不传时与现状完全一致，现有 EditorLayers 单测不受影响。`ImageEditor` 现有 props 不变；它在内部调 `useEditorPagesModel` 并把 model 传给 EditorLayers。

### 12.3 数据流

```
design_store
  ├ nodes: PageNode[]
  ├ editingNodeId
  ├ editingNodeIds
  └ actions: focusEditorPage, addEditorPage, deleteEditorPage,
             duplicateEditorPage, renameEditorPage, reorderEditorPage
          │
          ▼
use_editor_pages_model({ listRef, t })
  ├ pageItems: PageItem[]
  ├ activePage
  ├ renamingId / startRename / finishRename
  ├ drag / beginRowDrag / cancelDrag
  └ handlers: focusPage, addPage, renamePage, duplicatePage,
              deletePage, movePage, dropPage
          │
          ├── ImageEditor → EditorLayers(pagesModel) → EditorPagesSection
          └── PageSwitcher       （左下角，5c 前保留）
```

`PageItem` 形状：

```js
{
  id,                 // node.id
  index,              // 在 nodes 中的顺序
  title,              // label || title || `${t("pageSwitcher.page")} ${index+1}`
  type,               // node.data.canvasType || getCanvasType(editorDoc) || "design"
  isActive,           // id === editingNodeId
  isMounted,          // editingNodeIds.includes(id)
  isComponent,        // editorDoc.isComponent || componentUses > 0
  componentUses,      // countInstances(all page docs).get(canvasId) ?? 0
}
```

实现规则：

- 用 `useDesignStore(state => state.nodes)`、`editingNodeId`、`editingNodeIds` 订阅；动作用 `useDesignStore.getState()` 取，避免每次 render 重建订阅。
- `componentUses` 用 `countInstances(nodes.map(node => node.data?.editorDoc).filter(Boolean))`，按 `nodes` 引用 memo。
- 页面标题用一个共享 `resolvePageTitle(node, index, t)`，与 `ImageEditor.pageTitle` 保持同一规则。
- `editingNodeIds` 是数组，订阅时用 `join(",")` 或浅比较，避免无变化时重渲。

动作语义：

| Handler | Store call | 说明 |
| --- | --- | --- |
| `focusPage(id)` | `focusEditorPage(id, { rememberCamera: true, exclusive: true })` | 与 PageSwitcher 一致；恢复相机并独占挂载 |
| `addPage()` | `addEditorPage({ label: nextPageLabel() })` | 5a 保持 PageSwitcher 语义；不继承当前画布尺寸 |
| `renamePage(id, name)` | `renameEditorPage(id, name.trim())` | 空白不提交 |
| `duplicatePage(id)` | `duplicateEditorPage(id, { copySuffix: t("pageSwitcher.copySuffix"), defaultLabel: t("pageSwitcher.page") })` | 与 PageSwitcher 相同 |
| `deletePage(id)` | `deleteEditorPage(id)` | 不用 `handleDeleteCanvas`；后者有 `nodeIds.length > 1` 的 mounted 守卫 |
| `movePage(id, dir)` | `reorderEditorPage(id, dir)` | `dir` 只能是 -1 / 1 |
| `dropPage(src, target, edge)` | `movePageToEdge(actions, nodes, src, target, edge)` | 复用现有插入算法 |

已知语义差异（5a 保留，5c 统一）：`PageSwitcher` 的 Add 用默认尺寸，画板旁的 Add canvas 继承当前画布尺寸；`handleDeleteCanvas` 用 mounted 数量守卫，`deleteEditorPage` 允许删到 0 页。5a 选 PageSwitcher 语义，保证两个页面入口一致。

### 12.4 布局与 UI 状态

DOM 位置：

```
<aside data-testid="editor-layers-panel">
  <EditorPagesSection model={pagesModel} />  // 5a 新增，位于 header 上方；pagesModel 可选
  <EditorLayersHeader />
  <EditorLayersResize />
  <EditorLayersControls />
  <EditorLayersTree />
  <EditorLayersFooter />
</aside>
```

展开态：

```
┌ Pages (5)           [+] [⌄] ┐   ← header 28px
│ ⌕ Search pages…             │   ← > 8 页时
│ ▤ Home             ◉   ⋯  │   ← row 28px，active
│ ▤ Landing              ⋯  │
│ ▤ Components    ◇ 12   ⋯  │
│ ▤ 3D Scene         ◳   ⋯  │
│ ▤ Page 5            ○   ⋯  │
│ … scroll …                 │
└─────────────────────────────┘
```

折叠态：

```
┌ Pages · Home (5)     [+] [⌃] ┐
└─────────────────────────────┘
```

空态：

```
┌ Pages (0)           [+] [⌄] ┐
│  No pages yet              │
│  [ Create page ]           │
└─────────────────────────────┘
```

多页态：

```
┌ Pages (24)          [+] [⌄] ┐
│ ⌕ Search pages…             │
│ ▤ Active page      ◉  ⋯  │
│ ▤ Page 2              ⋯  │
│ … 窗口化 + 滚动 …          │
└─────────────────────────────┘
```

尺寸与样式：

| 元素 | 规格 |
| --- | --- |
| 区块容器 | `shrink-0 mb-2 border-b border-white/[0.06] pb-2` |
| Header | `flex h-7 items-center gap-1 px-1`；标题 `text-[10px] uppercase tracking-wide text-neutral-400`；计数 `tabular-nums` |
| Header 按钮 | `h-6 w-6 rounded-md text-neutral-400 hover:bg-white/10 hover:text-white` |
| 行 | `h-7 rounded-lg px-1.5 gap-1.5 text-[11px]`；默认 `text-neutral-300 hover:bg-white/[0.06]`；active `bg-white/[0.08] text-white` + 左侧 2px mint 条 |
| 行图标 | 12px，`shrink-0` |
| 行名称 | `min-w-0 flex-1 truncate` |
| 徽标 | `text-[9px] tabular-nums text-neutral-400`；component `IconDiamond size=9` |
| mounted 点 | `size-1.5 rounded-full border border-neutral-500`；active 为 `bg-[#a7ffd4] border-[#a7ffd4]` |
| `⋯` 按钮 | `h-6 w-6 rounded-md`；默认 `opacity-0`，`group-hover:opacity-100 group-focus-within:opacity-100`；`pointer: coarse` 常显 |
| 搜索框 | `h-7 w-full rounded-lg bg-neutral-900 px-2 text-[11px] placeholder:text-neutral-400`，sticky |
| 列表 | `max-h-[min(45%,320px)] overflow-y-auto no-scrollbar`；上下各 8px fade mask |
| 拖拽指示线 | `absolute inset-x-1 h-px bg-[#a7ffd4]` |
| 拖拽自动滚动 | 指针进入列表上下 24px 内时，以 8px/帧 rAF 滚动；离开边缘或 drop 取消 |
| 行高（触屏） | 40px |

UI 状态：

| 状态 | 触发 | Header | Body | 动作 |
| --- | --- | --- | --- | --- |
| Expanded | 默认 / 用户展开 | `Pages (N)` + `+` + `⌄` | 搜索（按需）+ 列表 | 全部 |
| Collapsed | 用户折叠 / 持久化 true | `Pages · <active> (N)` + `+` + `⌃` | 无 | `+` 仍可新增 |
| Empty | N = 0 | `Pages (0)` | `No pages yet` + `Create page` | 新增 |
| Search | N > 8 或 query 非空 | 同 Expanded | 搜索 + 过滤列表 | 全部 |
| No match | query 无命中 | 同 Search | `No pages match` + clear | 清搜索 |
| Renaming | F2 / 双击 | 同行 | 行内 input | Enter/Esc/blur |
| Dragging | pointer 拖动 | 同行 | 源行 60% 透明 + drop 线 | drop/cancel |
| Many | N ≥ 50 | 同 Expanded | 窗口化列表 | 全部 |
| Assets tab | Layers/Assets 切到 Assets | Pages 仍显示 | 不变 | 全部 |
| Narrow | < 640px | CSS 隐藏（`hidden sm:flex`，不占空间） | 不渲染 | PageSwitcher 接管 |
| Read-only | `model.readOnly` | 同 Expanded | 行可 focus | 变更动作隐藏（5a 默认 false，5c 接真值） |

5a 的 `Read-only` 只在 EditorPagesSection 的 model 字段上支持；当前面板没有 document-level readOnly 来源，默认 `false`，5c 再接共享文档状态。

### 12.5 行菜单规格

- 触发器：`⋯`，`aria-haspopup="menu"`，`aria-expanded`。
- 菜单 portal 到 `body`，用 `useContextMenuBounds` 或 `AnchoredGlobalPopover` 夹在视口内，不能被面板 `overflow` 裁剪。
- `role="menu"`，项 `role="menuitem"`，分隔线 `role="separator"`。
- 打开后焦点到第一个可用项；`↑/↓/Home/End` 循环；`Esc` 关闭并回到 `⋯`；`Tab` 关闭。
- 菜单项：`Focus`（active 时隐藏）、`Rename`、`Duplicate`、`Move up`（首项 disabled）、`Move down`（末项 disabled）、`Delete`（rose，最后，分隔线前）。
- 菜单项显示快捷键列：Rename `F2`、Duplicate `⌘D`、Delete `⌫`、Move `⌘↑/⌘↓`。

### 12.6 键盘行为

| 上下文 | 键 | 行为 |
| --- | --- | --- |
| 全局 | `⌥⌘N` | 新建 page；焦点留在原处，Pages 列表滚到新行 |
| 全局 | `Ctrl+Tab` / `Ctrl+Shift+Tab` | 下一个 / 上一个 document（若平台未占用） |
| Pages 列表 | `↑` / `↓` | 在行间移动（roving，active 不变） |
| Pages 列表 | `Home` / `End` | 第一行 / 最后一行 |
| Pages 列表 | `Enter` / `Space` | Focus 当前行 page |
| Pages 列表 | `F2` | 进入重命名 |
| Pages 列表 | `⌘D` | 复制当前 page；`preventDefault` + `stopPropagation` |
| Pages 列表 | `⌫` / `Delete` | 删除当前 page；`preventDefault` + `stopPropagation` |
| Pages 列表 | `⌘↑` / `⌘↓` | 上移 / 下移 page |
| Pages 列表 | `/` | 聚焦搜索（搜索可见时） |
| Pages 列表 | `Esc` | 清搜索 → 取消重命名 → 关闭菜单 |
| Pages 列表 | `Shift+F10` / 菜单键 | 打开行菜单 |
| 重命名 input | `Enter` | 提交 |
| 重命名 input | `Esc` | 取消 |
| 重命名 input | `Tab` / blur | 提交并退出 |
| 搜索 input | `Esc` | 清空并回到列表 |
| 行菜单 | `↑`/`↓`/`Home`/`End` | 移动 |
| 行菜单 | `Enter`/`Space` | 执行 |
| 行菜单 | `Esc` | 关闭并回到 `⋯` |

焦点规则：

- Pages 列表容器是单一 tab stop（`tabIndex=0`，`aria-activedescendant` 指向当前行）；行本身 `tabIndex=-1`。
- Header 的 `+`、折叠按钮、`⋯`、重命名 input、菜单项是可聚焦子控件；`⋯` 在列表中不作为第二个 tab stop（`tabIndex=-1`），用 `Shift+F10` 打开。
- 删除 active page 后：焦点落到下一行；没有下一行落到上一行；没有 page 落到 `Create page`。
- 重排后焦点跟随被移动的 page。
- 画布点击切页只更新 active 行与 `aria-live`，不抢键盘焦点。
- `aria-live="polite"` 播报：`Page 2 of 5: Landing`。

### 12.7 测试先行

以下测试必须在实现 PR 里先失败、后通过（或同 PR 先提交测试）：

| 文件 | 类型 | 必须断言 |
| --- | --- | --- |
| `tests/unit/use_editor_pages_model.test.js` | 新增 | pageItems 顺序/标题/type/active/mounted/componentUses；focus 传 `{rememberCamera:true,exclusive:true}`；add 用 next label；duplicate 的 suffix/defaultLabel；delete 用 `deleteEditorPage`；move/drop 调用正确 |
| `tests/unit/editor_pages_section.test.jsx` | 新增 | 展开/折叠/空态/搜索/无结果/多页；行菜单项与 disabled；键盘全流程；flag 关闭返回 null；折叠状态持久化 |
| `tests/unit/pages_polish.test.js` | 现有 | 保持全绿，特别是“删到 0 页”与相机 |
| `tests/unit/page_switcher_drag.test.js` | 现有 | `pageSlotAt` 不变；新增自动滚动的边界测试（顶部/底部/取消） |
| `tests/e2e/pages_left_panel.e2e.mjs` | 新增 | 左侧与左下两个入口同步；点行恢复相机；重命名/复制/拖拽/删除；640px 可见、<640px 隐藏；键盘 walk |
| `tests/e2e/pages_dnd.e2e.mjs` | 现有 | 拖拽排序不回归 |

测试数据建议：3 页（Home、Landing、Components），其中 Components 被 2 处实例引用、且非 mounted；另用 12 页测搜索、60 页测窗口化。

### 12.8 Rollback flag

- Setting：`voo.editor.pagesInLeftPanel`，定义在 `editor_panel_preferences.js`。
- 默认：5a 合入时 `true`；开发期可用 `setSetting` 或 localStorage 覆盖为 `false`。这是开发/QA 快速开关，不是远程 kill switch；生产回滚仍靠 revert PR + 重新发布。
- 读取：`pagesInLeftPanelEnabled = () => getSetting(PAGES_IN_LEFT_PANEL_SETTING) !== false`。
- 关闭时：`EditorPagesSection` 返回 `null`；`PageSwitcher`、Layers、Add 入口全部保持现状。
- 折叠状态：`EDITOR_PANEL_SECTIONS_SETTING` 的 `pages` key；flag 关闭时残留值无害，5d 清理。
- Rollback 步骤：1）设 flag=false 并重载；2）确认左面板与基线一致；3）确认 PageSwitcher 的 CRUD/相机正常；4）跑上述单测与 e2e；5）必要时 revert 单个 PR。
- 文档数据影响：无。不改 `nodes`、`editingNodeId(s)`、`editorPageCameras`；只新增 UI 设置键（flag 与折叠状态）。

### 12.9 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 两个页面入口行为分叉 | 用户在不同入口得到不同结果 | 共享 `use_editor_pages_model`；对等测试；5a 明确沿用 PageSwitcher 语义 |
| `⌘D` / `⌫` / `⌘↑↓` 与图层/画布快捷键冲突 | 误删、误复制 | 只在 Pages 列表有焦点时捕获并 `preventDefault` + `stopPropagation`；键盘 e2e |
| `focusEditorPage(exclusive:true)` 改变 mounted 集合 | 未挂载 page 被隐藏，相机异常 | 与 PageSwitcher 完全一致；相机恢复 e2e；不在 5a 改语义 |
| Pages 区块挤压 Layers 高度 | 小窗口下层列表不可用 | `max-h-[min(45%,320px)]`；可折叠且持久化；600px 高窗口测试 |
| 删除页面无确认/撤销 | 误删内容 | 5a 与现状一致；风险条目；5c 评估 confirm 或 undo toast |
| 拖拽 + 自动滚动在触屏上抢滚动 | 列表无法滚动 | 复用 `usePageSwitcherDrag` 的 hold 机制；自动滚动只在 armed 后启用；touch e2e |
| 未挂载 page 的 component/uses 徽标可能过期 | 信息不准 | 从 store 的 editorDoc 计算并 memo；不读 engine；必要时 tooltip 标明估算 |
| Read-only 来源缺失 | 只读用户可能看到可写动作 | 5a EditorPagesSection 的 model 支持 `readOnly` 字段，默认 false；5c 接共享文档状态前不做承诺 |
| Assets tab 下 Pages 占位 | Assets 列表变矮 | Pages 保持可见但可一键折叠；截图对比 640px 高 |
| board view 多画板下 active 行与 Layers 不同步 | 用户迷失 | 只同步 active 行，不抢焦点；点击画布切页 e2e |
| i18n key 重复/漂移 | 文案不一致 | 5a 只复用 `pageSwitcher.*`，新增 key 集中登记；5d 统一迁移 |
| e2e 拖拽 flaky | CI 不稳定 | 固定行高、等待 `data-page-id`、使用真实 pointer 事件、必要时重试一次 |

### 12.10 5a 验收清单

- [ ] `Pages` 区块出现在左侧面板 header 上方，640px 以上可见，<640px 隐藏（不占空间）。
- [ ] `pagesInLeftPanel=false` 时，左侧面板与基线一致，PageSwitcher 正常。
- [ ] 页面 CRUD、重排、聚焦、相机恢复与 PageSwitcher 完全对等。
- [ ] 行显示 title、type、active、mounted、component/uses。
- [ ] 空态、搜索、无结果、50+ 页窗口化、重命名、拖拽状态都有测试。
- [ ] 键盘：↑/↓、Home/End、Enter、F2、⌘D、⌫、⌘↑/↓、/、Esc、Shift+F10 全部可用。
- [ ] `⌘D` / `⌫` 在 Pages 外不改变原行为。
- [ ] 删除 active page 后焦点有确定 fallback。
- [ ] 点击画布切页不会抢键盘焦点，`aria-live` 播报正确。
- [ ] 折叠状态跨会话持久化。
- [ ] 无文档 schema 或文档数据变更；只新增 UI 设置键。
- [ ] `npm run lint:design` 通过；新旧单测与 e2e 全绿。

## 13. Phase 5b 实施规格：Layers Focused Page Only

> 范围：只做 5b。5a 的 Pages section 已存在；5c/5d 见 11.10。目标是把 Layers 从“所有 mounted page 的合成树”改为“只显示 focused page”。不改文档 schema，不删 Pages section，不删 PageSwitcher。

### 13.1 目标与非目标

**目标**

- 无论画布上同时挂载多少 page，Layers 只显示 `editingNodeId` 对应的那一页。
- 删除 Layers 里的 page 根行、page 折叠箭头、inactive canvas layer 区块。
- 切页时恢复每页的滚动位置与行焦点；真实对象选择仍由各页 engine 拥有，Layers 不伪造选择。
- 键盘模型在单页范围内保持完整：方向键、范围选择、组折叠、重命名、删除、背景行。
- 整个能力在 `layersFocusedPageOnly` flag 后面，关闭时恢复现状。

**非目标（5c/5d）**

- 不删除 PageSwitcher。
- 不合并 Add page 入口。
- 不重命名 `pageSwitcher.*`。
- 不改 `focusEditorPage` 的 `exclusive` 语义。
- 不做跨 page 拖拽图层。

### 13.2 术语与多页状态

- **focused page**：`editingNodeId`。
- **mounted page**：`editingNodeIds` 里的 page，画布上可能同时可见。
- **active rows**：focused page 的 engine 当前产生的图层行。
- **inactive page**：mounted 但非 focused。

| 场景 | `editingNodeId` | `editingNodeIds` | Layers 显示 | 画布 | Pages 列表 |
| --- | --- | --- | --- | --- | --- |
| 单页 | A | [A] | A 的图层 | A | A active + mounted |
| 多页挂载，A focused | A | [A,B,C] | 只看 A | A/B/C 可见 | A 实心点；B/C 空心点 |
| 多页挂载，B focused | B | [A,B,C] | 只看 B | A/B/C 可见 | B 实心；A/C 空心 |
| 点击 B 画板 | B | [A,B,C]（不 exclusive） | 只看 B | A/B/C | B 实心 |
| 从 Pages 切到 B | B | [B]（exclusive） | 只看 B | 只剩 B | B 实心 |
| 删除 focused B | 下一可用页或 null | 更新 | 下一页或空态 | 更新 | 更新 |
| 0 个 page | null | [] | `Select a page` 空态 | 空画布 | 空态 |
| 嵌套实例选中 | 不变 | 不变 | 仍是 focused page | 不变 | 不变 |
| 搜索中 | 不变 | 不变 | 只搜 focused page | 不变 | 不变 |

关键规则：

- 多页挂载时，Layers 永远只有一个 page 的内容；其它页不是折叠，而是不显示。
- 其它页仍在画布上可见、可点；点击它们的图层先切 focused page，再落到对应行。
- 其它页的 engine 状态不被 5b 修改；它们的组折叠状态继续保存在 `collapsedGroupIdsByCanvas`。
- Layers 不做跨页多选。需要跨页移动时用 cut/paste。

### 13.3 Layers 显示什么

目标 DOM：

```
<aside data-testid="editor-layers-panel">
  <EditorPagesSection />                  // 5a
  <EditorLayersHeader />                  // Layers | Assets tabs + search + swap
  <EditorLayersResize />
  <div data-layers-breadcrumb>Layers · Home</div>   // 5b 新增，Assets tab 时隐藏
  <EditorLayersControls />                // opacity + blend，作用于 active object
  <div role="listbox" ref={listRef}>
    <EditorWindowedLayerRows />           // 只含 focused page 的行
    <div id="layer-row-canvas-background" /> // background 伪行
  </div>
  <EditorLayersFooter />
</aside>
```

明确不渲染：

- `EditorCanvasTreeRow`（page 根行）
- `EditorCanvasInactiveLayers`（非 focused page 的图层）
- page 折叠 chevron
- inactive page 的 `canvas-row-*` / `inactive-layer-*` DOM id

布局：

```
┌ Layers · Home                  ⌕ ⇄ ┐
│ ◉ 100%  ▾  Normal                 │
│─────────────────────────────────│
│ ▸ Frame A                         │
│   ▸ Section hero                 │
│     ▸ Image                      │
│ ▸ Frame B                         │
│ ● Canvas background  #525252      │
│─────────────────────────────────│
│ [mask][adj][+ layer][🗑]          │
└─────────────────────────────────┘
```

- Breadcrumb 高度 20px，`text-[10px] text-neutral-500`，page 名 `truncate`；点击把焦点送到 Pages 列表的对应行。
- Assets tab 激活时 breadcrumb 隐藏（Assets 是 document-wide）。
- 行缩进从 0 开始：focused page 的顶层 frame/section 是 depth 0，不再为 page 根行加 +1。
- Background 伪行保留在列表最底部。
- Footer 动作只作用于 focused page。

### 13.4 数据流与缓存

数据源不变：

```
useDesignStore
  ├ nodes
  ├ editingNodeId
  └ editingNodeIds
       │
       ▼
useEditorComponentContext → canvasPages（mounted 子集的 Page 描述）
       │
       ├── Assets tab          （继续用完整 canvasPages）
       └── Layers tree         （5b 只取 focusedPage）
```

`focusedPage` 解析：

```js
const focusedPage =
  canvasPages.find(page => page.id === activeCanvasId) ??
  (canvasPages.length === 1 ? canvasPages[0] : null);
```

模型字段：

| 字段 | 5b 行为 |
| --- | --- |
| `canvasPages` | 不变；Assets 仍需要全部 mounted page |
| `treeCanvasPages` | `layersFocusedPageOnly ? (focusedPage ? [focusedPage] : []) : canvasPages` |
| `activeCanvasId` | `focusedPage?.id ?? null` |
| `hideCanvasRows` | `layersFocusedPageOnly` |
| `collapsedCanvasIds` | flag 开启时传空 Set；page 折叠不再存在 |
| `selectedCanvasIds` | 保留 prop 但 tree 不再读；5d 清理 |
| `collapsedGroupIdsByCanvas` | 保留 Map；只有 focused page 的 entry 被读 |

树构建：

- `buildVisibleTreeItems` 增加 `hideCanvasRows` 选项；为 true 时不 push `type: "canvas"` 项。
- 只有一个 page 且它就是 active，所以 `inactive-layer` 分支不会进入。
- `depth = row.depth`（不再 `+1`）。
- `activeCanvasTitleMatches` 和 `checkCanvasMatch` 从 Layers 搜索路径移除；page 名搜索归 Pages。

缓存：

- `editor_layer_tree_cache.js` 的 `snapshot` 在 flag 开启时用 `treeCanvasPages` 而不是全部 `canvasPages`。
- `canvases` 集合在 flag 开启时忽略（传空 Set），避免非 focused page 的折叠/选择状态导致重建。
- 其它 page 的 `selectedIds` 改变不应重建 focused tree；`editor_layer_tree_cache.test.js` 要加这条断言。
- Assets 不经此 cache，继续读 `canvasPages`。

### 13.5 选择、焦点与滚动恢复

**选择归属**

- 真实对象选择由各 page 的 engine 拥有；5b 不在切页时调用 `selectExactly`、不改选择、不写历史。
- `selectedIds`、`isBackgroundSelected`、`activeIndex` 仍来自 focused engine。
- 若 focused page 有选择，Layers 的行光标优先落在选择上。
- 若 page 因 `exclusive` 被卸载后重挂，engine 选择可能已不存在；5b 只恢复行光标，不伪造对象选择。

**每页内存（session-only）**

```js
// useRef(new Map())，不持久化
PageViewMemory = {
  scrollTop: number,
  focusedTreeKey: string | null,
  anchorLayerId: string | null,
}
```

流程：

1. 滚动时（rAF 节流）把 `listRef.current.scrollTop` 写回当前 page 的 memory。
2. `activeCanvasId` 变化时，在 layout effect 里先保存旧 page 的 `{ scrollTop, focusedTreeKey, anchorLayerId }`。
3. `anchorIdRef.current = null`；范围选择的 anchor 不跨页。
4. `validKeys = new Set(visibleTreeItems.map(item => item.key))`。
5. `selectionKey = fallbackTreeKey`（由当前 engine 选择/背景/activeIndex 推导，不再回退到 canvas 行）。
6. `nextKey = selectionKey ?? (validKeys.has(memory.focusedTreeKey) ? memory.focusedTreeKey : null) ?? firstVisibleKey ?? "canvas-background"`。
7. `setFocusedTreeKey(nextKey)`；`setFocusedSelectionKey(getSelectionKey(nextPageId))`。
8. 若 memory 有 `scrollTop`，在行渲染后恢复并 clamp 到 `[0, scrollHeight - clientHeight]`；否则把 `aria-activedescendant` 行 `scrollIntoView({ block: "nearest" })`。
9. 删除 page 时：对比 `nodes` id，`memory.delete(id)`。

纯函数接口（供单测）：

```js
resolvePageViewRestore({
  memory,          // PageViewMemory 或 undefined
  pageId,
  fallbackKey,     // 由 engine 选择/背景/activeIndex 推导
  visibleKeys,     // string[]
  scrollHeight,
  clientHeight,
}) // → { focusedTreeKey, scrollTop }
```

**切页时必须取消的临时状态**

| 状态 | 处理 |
| --- | --- |
| 行重命名 | `cancelRenameRef.current = true`；`setRenamingId(null)`；不提交到新页 |
| 行菜单 / 调整 popover | 关闭 |
| 拖拽 | `cancelDrag()`；不 drop |
| 范围 anchor | 清空 |
| 搜索 | 保留 query，应用到新 page（不自动清空） |

**滚动恢复与 windowing**

- `EditorWindowedLayerRows` 在 rows > 40 时启用；恢复 scrollTop 后它自己会收到 scroll 事件并重算窗口。
- 若恢复值被 clamp，优先保证 active descendant 可见。
- 不要在 windowing 测量前写入一个会回弹的旧值；在 `visibleTreeItems` 提交后的 layout effect 里写。

### 13.6 键盘模型

| 键 | 行为 | 备注 |
| --- | --- | --- |
| `↑` / `↓` | 上一行 / 下一行 | 只在 focused page 的行与 background 间移动 |
| `Home` / `End` | 第一行 / 最后一行 | End 到 background（若显示） |
| `Enter` | 图层：开始重命名；背景：选背景 | 与现状一致 |
| `Space` | 选中当前行 | 与现状一致 |
| `F2` | 开始重命名 | 5b 新增别名 |
| `Shift+↑/↓` | 范围选择 | 不跨 page；只有一页所以天然成立 |
| `←` | 组已展开：折叠；否则跳到父组 | 顶层行无父组时 no-op，不再找 canvas 行 |
| `→` | 组已折叠：展开；否则进入第一个子行 | 与现状一致 |
| `Delete` / `Backspace` | 删除选中图层 | 只在 layer 行生效 |
| `Tab` | 进入行内控件 / 离开列表 | 保留现有 row controls 可达性 |
| `Esc` | 清搜索 → 取消重命名 → 关闭菜单 | 不切页 |
| 行菜单 | `↑/↓/Home/End`、`Enter`、`Esc` | 与全局菜单规范一致 |

焦点规则：

- 列表容器是单一 tab stop；`aria-activedescendant` 指向当前行。
- 切页不改变键盘焦点：焦点在 Pages 就留在 Pages；焦点在 Layers 就留在 Layers，只更新 active descendant。
- 如果切页导致当前聚焦的行控件（重命名 input、行菜单）卸载，焦点回到 Layers listRef。
- 删除当前行后，光标落到同方向下一行；没有则上一行；没有则 background。
- 背景行可被方向键到达，`Enter/Space` 选背景。

### 13.7 搜索、空态与多页状态

| 状态 | Layers UI | 行为 |
| --- | --- | --- |
| 无 focused page | `Select a page` + 页图标 | 列表和 background 不渲染；footer 禁用 |
| Page 为空 | `This page is empty` + `Add layer` 按钮 + background 行 | Add 调 `onAddLayer` |
| 搜索无匹配 | 现有 `editor.layers.noMatch` | 清搜索恢复 |
| 正常 | 行 + background | windowed if > 40 |
| 大量图层 | 窗口化（阈值 40 不变） | 滚动恢复仍有效 |
| 搜索中切页 | query 保留 | 应用到新 page；无匹配显示 noMatch |
| 多页挂载 | 只显示 focused | 其它页在画布与 Pages 中 |
| Assets tab | 不受影响 | 仍显示所有 component pages |
| Read-only page | 行可浏览 | 变更动作由 engine/现有禁用规则处理 |
| 删除 active page | 下一 available page 或空态 | memory 清理 |

搜索规则：

- 范围 = focused page（含该页内 canvas instance 的 source 搜索，现有 `subtreeMatcher` 行为不变）。
- 不再搜索其它 page 的 title 或 layers。
- Breadcrumb 明确当前页；占位符可继续用 `editor.layers.search`。
- 折叠组在搜索时临时展开，清空后恢复（现有行为）。

### 13.8 测试先行

| 文件 | 类型 | 必须断言 |
| --- | --- | --- |
| `tests/unit/layers_focused_page_only.test.jsx` | 新增 | 多 page 时只渲染 focused page 的行；无 canvas 根行、无 inactive-layer；depth 从 0；background 行存在 |
| `tests/unit/layers_page_memory.test.js` | 新增 | `resolvePageViewRestore`：选择优先、有效 key 恢复、失效 key 丢弃、scroll clamp、无记录时回退首行/background；删除页清 memory |
| `tests/unit/layers_keyboard_single_page.test.jsx` | 新增 | 方向键不跨页；Shift 范围不跨页；顶层 `←` no-op；`F2` 重命名；背景行可达 |
| `tests/unit/editor_layer_tree_cache.test.js` | 现有更新 | 非 focused page 的 selectedIds 变化不触发 tree rebuild |
| `tests/unit/nested-mask-layer-tree.test.js` | 现有 | focused page 内的嵌套 mask/clip 不回归 |
| `tests/unit/editor_canvas_tree_row.test.js` | 现有 | 组件单元测试保留；EditorLayers 不再渲染它 |
| `tests/unit/editor_layers_hit_targets.test.jsx` | 现有 | 单页行命中与 row controls 不回归 |
| `tests/unit/editor_layer_focus.test.js` | 现有 | 重命名后焦点回列表的规则不变 |
| `tests/e2e/editor-layers-composition.e2e.mjs` | 现有更新 | 多页场景改为单页断言；切页后树更新 |
| `tests/e2e/layers_focused_page.e2e.mjs` | 新增 | 两页 mounted：切 A/B 时 Layers 只显示 active；breadcrumb；滚动/行焦点恢复；点另一画板切页；Pages 徽标不变 |
| `tests/e2e/layer-canvas-hover.e2e.mjs` | 现有 | hover 高亮仍只作用于 active rows |

测试数据：

- A 页：3 个 frame、1 个 section、嵌套 5 层、总计 45 行（触发 windowing）。
- B 页：2 个 frame、不同选择、不同滚动位置。
- A 页选择 `frame-a`；B 页无选择。
- 断言切回 A 时 scrollTop 与 `aria-activedescendant` 恢复；切到 B 时回退首行/background。

### 13.9 Rollback flag

- Setting：`voo.editor.layersFocusedPageOnly`，定义在 `editor_panel_preferences.js`。
- 默认：5b 合入时 `true`；开发/QA 可用 `setSetting` 或 localStorage 设为 `false`。这不是远程 kill switch；生产回滚 = revert PR + 重新发布。
- 读取：`layersFocusedPageOnlyEnabled = () => getSetting(LAYERS_FOCUSED_PAGE_ONLY_SETTING) !== false`。
- 关闭时：`treeCanvasPages = canvasPages`、`hideCanvasRows = false`、`collapsedCanvasIds` 恢复原逻辑；page 根行与 inactive layers 全部回来。
- PageViewMemory 与折叠状态残留无害；不写文档数据。
- Rollback 步骤：1）设 flag=false 并重载；2）确认多页 Layers 与基线一致；3）跑 13.8 的现有测试与 e2e；4）必要时 revert 单个 PR。

### 13.10 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 跨页图层一览能力被移除 | 习惯在 Layers 管多页的用户失去入口 | Pages 列表 + 画布点击 + cut/paste；flag 可回滚；发布说明 |
| `exclusive` 切页导致 engine 选择丢失 | 回到页面时没有原来的选择 | 不伪造选择；只恢复行光标与滚动；5c 再评估 non-exclusive |
| 滚动恢复与 windowing 冲突 | 恢复位置被 clamp 或跳回 | layout effect 后写、clamp、active row 优先；单测纯函数 + e2e |
| 旧 focusedTreeKey 指向已不存在的行 | `aria-activedescendant` 为空 | 恢复前用 validKeys 校验；回退选择/首行/background |
| 搜索仍被当作全局 | 用户搜不到其它页 | Breadcrumb 显示页名；文档与提示；Pages 有自己的搜索 |
| 切页时重命名/菜单/拖拽未取消 | 写错页或幽灵 drop | 13.5 的取消表；对应 e2e |
| Cache 仍比较全部 canvasPages | 其它页选择变化导致重建 | `treeCanvasPages` + 空 collapsed set；缓存单测 |
| Assets tab 误用 tree pages | 组件页消失 | `canvasPages` 与 `treeCanvasPages` 严格分开；Assets 快照测试 |
| 现有测试/e2e 依赖 page 根行 | CI 大面积失败 | 先在 13.8 更新或替换；分 PR 提交；flag 默认关闭到全绿 |
| Canvas instance open source 切页 | 行光标/滚动突然变页 | 走同一 memory 流程；关闭菜单后再切 |
| 嵌套实例编辑 | 可能误判 page | 嵌套选择不改 `editingNodeId`；Layers 仍 active page |
| 性能收益未验证 | 不知是否值得 | 用 `__vooTestLayerTreeBuilds` 对比多页时的 build 次数 |

### 13.11 5b 验收清单

- [ ] 多页 mounted 时 Layers 只显示 focused page。
- [ ] 无 page 根行、无 inactive canvas layers、无 page 折叠 chevron。
- [ ] Breadcrumb 显示 `Layers · <Page>`；Assets tab 时隐藏。
- [ ] 顶层 frame/section 的 depth 从 0 开始。
- [ ] 切页时保存并恢复 scrollTop 与行焦点；失效 key 有回退。
- [ ] 切页不调用 `selectExactly`，不改 engine 选择。
- [ ] 切页取消重命名、菜单、拖拽；anchor 清空。
- [ ] 删除 page 时清理 memory。
- [ ] 搜索只作用于 focused page；无匹配有现有 noMatch。
- [ ] 空 page、无 page、50+ 图层、Assets tab 四种状态有测试。
- [ ] 键盘：↑/↓、Home/End、Enter、Space、F2、Shift 范围、←/→、Delete、Esc 全部可用。
- [ ] `layersFocusedPageOnly=false` 时多页 Layers 与基线一致。
- [ ] 非 focused page 的选择变化不触发 tree rebuild。
- [ ] 无文档 schema 或文档数据变更；PageViewMemory 只存在内存。

## 14. Phase 5c 实施规格：Desktop PageSwitcher Retired

> 范围：只做 5c。5a（Pages section）与 5b（Layers focused page）已存在。不改文档 schema，不删移动端 PageSwitcher，不做 5d 的命名迁移。

### 14.1 目标与非目标

**目标**

- 桌面（≥ 640px）不再挂载左下角 `PageSwitcher`；Pages section 是唯一页面导航面。
- 桌面只保留 Pages header 的 `+` 作为 Add page 入口。
- 移动端（< 640px）保留 `PageSwitcher`，因为它暂时是手机上唯一的页面入口。
- 用户仍能发现页面：常驻 Pages header、可点击 breadcrumb、空态 CTA、命令面板。
- 整个能力在 `desktopPageSwitcherRetired` flag 后面，关闭时回到 5b 后的状态。

**非目标（5d）**

- 不把移动端 PageSwitcher 换成底部 sheet。
- 不重命名 `pageSwitcher.*`。
- 不删除 PageSwitcher 组件本身。
- 不改页面数据模型或相机语义。

### 14.2 什么替代了 PageSwitcher

| 宽度 | 5c 后的页面入口 | 说明 |
| --- | --- | --- |
| ≥ 640px | `EditorPagesSection`（左侧面板） | 5a 已建；5c 起它是唯一桌面入口 |
| < 640px | `PageSwitcher`（浮动 chip） | 5c 不改；5d 换底部 sheet |
| 0 个 page，桌面 | Pages 空态 + `Create page` | PageSwitcher 不再自动弹出 |
| 0 个 page，移动 | PageSwitcher 自动打开（现有） | 保持 |

桌面左下角只剩 Release 更新 toast（`bottom-5 left-5 z-110`），不再与页面切换器争位置。

桌面目标：

```
┌ AppTitleBar [doc A][doc B] ... ┐
├─────────────────────────────────┤
│ ┌ Pages (5)        [+] [⌄] ┐    │
│ │ ▤ Home           ◉  ⋯  │    │
│ │ ▤ Landing           ⋯  │    │
│ ├──────────────────────┤    │
│ │ Layers · Home   ⌕ ⇄  │    │
│ │  ▸ Frame A            │    │
│ │  ▸ Frame B            │    │
│ └──────────────────────┘    │
│                                 │
│              [− 100% + fit ▾]  │
└─────────────────────────────────┘
   ▲ 左下角无 PageSwitcher
```

移动端保持：

```
┌ AppTitleBar ┐
│ [Page chip] │   ← top: 5rem（现有 CSS）
│             │
│   canvas    │
└─────────────┘
```

### 14.3 精确 UI 状态

| 条件 | PageSwitcher | Pages section | 备注 |
| --- | --- | --- | --- |
| ≥ 640px，flag on | `display:none`（`sm:hidden`） | 显示 | 桌面目标态 |
| < 640px，flag on | 显示 | 隐藏（5a 的 `hidden sm:flex`） | 移动保持现状 |
| ≥ 640px，flag off | 显示 | 显示 | 5b 后状态，回滚态；两个入口并存 |
| < 640px，flag off | 显示 | 隐藏 | 与现在一致 |
| 640–768px | 隐藏 | 显示 | 即使 JS 仍判为 mobile split，也只有一个页面面 |
| Welcome 打开 | 不渲染 | 编辑器不渲染 | 现有 |
| Browser drawer 打开 | 不渲染（现有 App 条件） | 编辑器可在 drawer 后 | 不在 5c 改 |
| 0 个 page | 移动自动打开；桌面隐藏 | 桌面空态 CTA | 不允许“无入口” |
| 多个 page | 移动列表；桌面隐藏 | 搜索 + 滚动 | 5a 已定义 |
| Read-only | 可导航 | 可导航 | 变更动作按 5a 规则 |

实现细节：

- `PageSwitcher` 根节点加 `data-desktop-retired={flag}`；CSS `@media (min-width: 640px) { [data-desktop-retired="true"] { display: none } }`，或直接条件 `className={flag ? "sm:hidden" : ""}`。
- 不使用 `isMobileViewport`（768）做判断，因为 Pages section 的可见性是 640；否则 641–768 会出现两个或零个入口。
- App 仍然挂载 PageSwitcher，只是 CSS 在桌面隐藏；这样移动端无需第二套 mount 逻辑。

### 14.4 Add page 入口收口

| 入口 | 位置 | 5c 处理 |
| --- | --- | --- |
| Pages header `+` | 左侧 Pages | **保留**，桌面唯一 Add |
| 画板旁 `editor-add-canvas-btn` | `editor_full_page.jsx:202` / `editor_free_page.jsx:183` | 移除 |
| 缩放条 `editor-add-canvas-btn` | `editor_zoom.jsx:91`（3D） | 移除 |
| 缩放条 More → Add canvas | `editor_zoom.jsx` mobile-more-command | 移除 |
| PageSwitcher `+ New page` | 移动端左下 | 保留到 5d |
| 组件创建时的内部 add | `commitComponent` 等 | 保留函数，不是用户入口 |

尺寸语义：

- 5a 的 `addPage` 沿用 PageSwitcher 的默认尺寸。5c 改为：优先用 `editorPageDocumentReader(editingNodeId)` 读当前 focused doc 的 `width/height`，否则用默认尺寸，再调 `addEditorPage({ width, height, label })`。
- 同一个 `resolvePageSize()` helper 供 `use_editor_pages_model.addPage` 与 `handleAddCanvas` 使用，避免两套公式。
- 这样移动端 PageSwitcher 与桌面 Pages `+` 行为一致，也不会丢掉画板旁 Add 的“继承当前尺寸”能力。
- `handleAddCanvas` 保留给 Pages `+` 和 presentation 的组件创建路径；删除不再使用的 `onAddCanvas` prop 链、`addCanvasRef` 与 UI。

### 14.5 现有用户如何发现 pages

1. **常驻 Pages section**：≥ 640px 时即使在 Assets tab 也显示在 Layers 上方；折叠时 header 仍显示 `Pages · Home (5)`。
2. **Layers breadcrumb**：`Layers · Home` 可点击，直接把焦点送到 Pages 对应行。
3. **画布同步**：点击其它画板时，Pages 的 active 行滚入视口并高亮，建立“画板 ↔ 页面行”映射。
4. **空态 CTA**：0 页时 Pages 显示 `No pages yet` + `Create page`，不让用户无处可点。
5. **命令面板**：新增 `New page`（⌥⌘N）、`Focus next page`、`Focus previous page`、`Search pages`、`Rename page`、`Duplicate page`、`Delete page`、`Show/hide Pages panel`；无页时除 `New page` 与 `Show/hide` 外的页面项禁用并说明原因。
6. 不做打断式 coach mark；如果 5d 的可用性数据表明仍有遗漏，再加一次性提示。

### 14.6 键盘模型

| 上下文 | 键 | 行为 |
| --- | --- | --- |
| 全局 | `⌥⌘N` | 新建 page |
| 全局 | `⌘K` | 命令面板（含 page 命令） |
| 全局 | `Ctrl+Tab` / `Ctrl+Shift+Tab` | 下一个 / 上一个 document |
| 全局 | `⌘W` | 关闭 active document（现有） |
| Pages 列表 | `↑`/`↓`、`Home`/`End` | 移动 |
| Pages 列表 | `Enter`/`Space` | Focus page |
| Pages 列表 | `F2` | 重命名 |
| Pages 列表 | `⌘D` / `⌫` | 复制 / 删除 page |
| Pages 列表 | `⌘↑`/`⌘↓` | 上移 / 下移 |
| Pages 列表 | `/` / `Esc` | 聚焦搜索 / 清空 |
| Pages 列表 | `Shift+F10` | 行菜单 |
| Layers 列表 | 见 13.6 | 单页键盘模型 |
| 命令面板 | `↑`/`↓`、`Enter`、`Esc` | 现有 |

焦点顺序：title bar tabs → Pages header → Pages list → Layers header → Layers list → Layers footer → inspector → bottom bar。

移除 PageSwitcher 后不要留下悬空焦点：如果 flag 在运行中切换（仅 QA），重新加载页面；不做运行时焦点迁移。

### 14.7 测试先行

| 文件 | 类型 | 必须断言 |
| --- | --- | --- |
| `tests/unit/page_switcher_desktop_retired.test.jsx` | 新增 | flag on 时 PageSwitcher 根有 `sm:hidden`/`data-desktop-retired`；flag off 时没有 |
| `tests/unit/pages_add_size.test.js` | 新增 | `addPage` 从 `editorPageDocumentReader` 继承宽高；无 reader 时用默认；`handleAddCanvas` 用同一 helper |
| `tests/unit/command_palette_pages.test.js` | 新增 | page 命令存在；无 page 时禁用；执行调用 focus/add/rename/duplicate/delete |
| `tests/unit/pages_polish.test.js` | 现有更新 | Add 尺寸语义变更；其它 CRUD/相机保持 |
| `tests/e2e/pages_navigation.e2e.mjs` | 新增 | 1440px 无 `page-switcher`；390px 有；桌面只有 Pages `+`；页面切换/重命名/复制/删除全走 Pages |
| `tests/e2e/pages_dnd.e2e.mjs` | 现有更新 | 拖拽改在 Pages section；移动端仍可拖 PageSwitcher |
| `tests/e2e/mobile-control-targets.e2e.mjs` | 现有 | 移动端 PageSwitcher 与触控目标不回归 |
| `tests/e2e/comment-panel-slot-checks.mjs` | 现有更新 | 页面准备步骤改用 Pages section（或移动端页） |
| `tests/e2e/impeccable-polish.e2e.mjs` | 现有更新 | PageSwitcher 定位断言改为桌面不存在 / 移动端保留 |

额外断言：

- `document.querySelectorAll('[data-testid="editor-add-canvas-btn"]').length === 0`（桌面，Pages `+` 除外；Pages `+` 用自己的 testid）。
- 1440px 下 `page-switcher` count = 0；390px count = 1。
- 新增 page 的宽高等于 focused page 的 doc 宽高。
- flag off 时 `page-switcher` 在 1440px 重新出现。

### 14.8 Rollback flag

- Setting：`voo.editor.desktopPageSwitcherRetired`，定义在 `editor_panel_preferences.js`。
- 默认：5c 合入时 `true`；开发/QA 可设 `false`。生产回滚 = revert PR + 重新发布；flag 不是远程 kill switch。
- 读取：`desktopPageSwitcherRetiredEnabled = () => getSetting(...) !== false`。
- 关闭时：PageSwitcher 在桌面重新显示（去掉 `sm:hidden`）；画板旁/缩放条/移动 More 的 Add 入口恢复；Pages section 仍在。这正是 5b 之后、5c 之前的状态。
- 无文档数据变更；PageSwitcher 的 open state 不持久化。
- Rollback 步骤：1）设 flag=false 并重载；2）确认 1440px 有 PageSwitcher、无重复 Add 丢失；3）跑 14.7 的现有测试与 e2e；4）必要时 revert 单个 PR。

### 14.9 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 桌面失去左下角显眼入口 | 用户找不到页面 | Pages 常驻 header + breadcrumb + 命令面板 + 空态 CTA |
| 640/768 断点错位 | 641–768 两个入口或零入口 | PageSwitcher 隐藏用 640 CSS，不用 `isMobileViewport`；e2e 覆盖 639/640/641/768 |
| Add 尺寸语义改变 | 新页面尺寸不符合预期 | 统一 `resolvePageSize`；单测 + 页面预设不变 |
| `⌥⌘N` 与系统/应用快捷键冲突 | 新页失败 | 实测 mac/win/linux；命令面板提供同动作 |
| 移动端与桌面两套页面 UI | 行为漂移 | 5a 共享 hook；5c 不改移动；5d 换 sheet |
| 命令面板 action 需要 focused engine | 无 page 时报错 | action 内部判空并禁用，原因文案 |
| flag 分支让代码变复杂 | 后续维护成本 | 5d 发布一版后删除 flag 与旧分支 |
| e2e 大面积依赖 PageSwitcher | CI 失败 | 14.7 先迁移测试：桌面改 Pages，移动保留 PageSwitcher |
| 3D 页的 add canvas 被移除 | 3D 用户少一个入口 | Pages `+` 覆盖；若 3D 需要专用尺寸，另开任务 |
| 删除画板旁 Add 后少了一个可见入口 | 首次使用者不会加页 | Pages `+` + 空态 CTA + `⌥⌘N` |
| 运行时切 flag 导致焦点悬空 | QA 迷惑 | 要求重载；不做运行时焦点迁移 |
| Release toast 与 PageSwitcher 重叠解决 | 正面变化 | 无 |

### 14.10 5c 验收清单

- [ ] 1440px 桌面不存在 `[data-testid="page-switcher"]`。
- [ ] 390px 移动端仍存在 PageSwitcher，且触控目标不回归。
- [ ] 桌面 Add page 只有 Pages header `+`。
- [ ] 画板旁、缩放条、移动 More 的重复 Add 已移除。
- [ ] 新页面继承 focused page 尺寸；无 focused page 时用默认。
- [ ] Pages 折叠时仍显示 active page 名与计数。
- [ ] Layers breadcrumb 可把焦点送到 Pages 行。
- [ ] 命令面板包含 page 命令，禁用态正确。
- [ ] `⌥⌘N` 新建 page；`Ctrl+Tab` 切文档不回归。
- [ ] 0 个 page 时桌面有 Pages 空态 CTA，移动端 PageSwitcher 自动打开。
- [ ] `desktopPageSwitcherRetired=false` 时 1440px PageSwitcher 与旧 Add 入口恢复。
- [ ] 无文档 schema 或文档数据变更；无合并 main、强推或部署。

## 15. Phase 5d 实施规格：Naming Cleanup

> 范围：只做 5d。5a–5c 已接受并发布；本节只改名称、文案、文档与遗留分支，不改行为。若与前文冲突，以本节为准。

### 15.1 目标与边界

**目标**

- 全产品只剩一套导航词汇：Document → Page → Frame / Section / Layer。
- i18n key 迁移到 `editor.pages.*` 与 `documentTabs.*`，旧 key 保留一个版本 alias。
- 删除 5a–5c 的遗留分支、组件与三个 flag。
- 同步文档、代码注释与测试名称。

**不做**

- 不改文档 schema：`canvasId`、`sourceCanvasId`、`isCanvasRoot` 不动。
- 不改 store 字段：`editingNodeId`、`editingNodeIds`、`editorPageCameras`、`editorArtboardLayouts` 不动。
- 不删除移动端 `PageSwitcher`；它只改名保留，最终删除属于移动端 sheet 任务。
- 不重命名 `data-testid="page-switcher"`（它仍然切换页面，且是 e2e 契约）。

### 15.2 词汇表（Canonical Glossary）

| 术语 | 含义 | 允许的说法 | 禁止的说法 |
| --- | --- | --- | --- |
| Document | 一个打开的项目标签 | document tab、open documents | canvas tab、project tab（UI） |
| Page | `nodes` 里一个顶层画布节点；board view 里的画板 | page、pages panel | canvas page、artboard（UI） |
| Frame | page 内部的 frame 节点 | frame | page、canvas |
| Section | page 内部的 section 容器 | section | page |
| Layer | Layers 列表里的任意行 | layer | canvas |
| Canvas | 绘图表面 / 尺寸 | canvas background、canvas size | page（除非字段名） |
| Artboard | 仅代码内部历史词 | artboard layout（字段名） | 用户可见文案 |
| Board view | 多 page 同时挂在共享画布的视图 | board view | pages list |

规则：用户可见文案里，“canvas” 只能指绘图表面、背景或尺寸；指“页面”时必须用 “Page”。

### 15.3 重命名边界

| 类别 | 处理 | 例子 |
| --- | --- | --- |
| UI 文案 / i18n | 重命名 | `pageSwitcher.*` → `editor.pages.*`；`canvasTabs.*` → `documentTabs.*` |
| 组件名 | 重命名 | `CanvasTabBar` → `DocumentTabBar`；`PageSwitcher` → `MobilePageSwitcher` |
| 面板 props | 重命名 | `canvasPages` → `pages`；`activeCanvasId` → `activePageId`；`onFocusCanvas` → `onFocusPage` |
| 文档 schema | 保留 | `canvasId`, `sourceCanvasId`, `isCanvasRoot` |
| Store 字段 | 保留 | `editingNodeId`, `editingNodeIds`, `editorPageCameras`, `editorArtboardLayouts` |
| Engine API | 保留 | `CANVAS_TYPE`, `getCanvasType`, engine `canvas` API |
| 已死亡代码 | 删除 | `EditorCanvasTreeRow`, `EditorCanvasInactiveLayers`, page collapse 状态 |
| Testid | 保留 | `page-switcher`, `data-page-switcher-trigger`, `pages-empty`, `editor-pages` |

代码注释：保留的 `canvasId` / `editingNodeId` 字段旁加一行 “// canvasId here means Page id” 或链接本词汇表。

### 15.4 i18n 迁移

| 旧 key | 新 key | 备注 |
| --- | --- | --- |
| `pageSwitcher.label` | `editor.pages.title` | — |
| `pageSwitcher.add` | `editor.pages.add` | 与旧 `editor.pages.add` 合并 |
| `pageSwitcher.page` | `editor.pages.defaultName` | 与 `editor.canvas.defaultLabel` 合并 |
| `pageSwitcher.untitled` | `editor.pages.untitled` | — |
| `pageSwitcher.rename` | `editor.pages.rename` | — |
| `pageSwitcher.duplicate` | `editor.pages.duplicate` | 与 `editor.pages.duplicateCanvas` 合并 |
| `pageSwitcher.close` | `editor.pages.delete` | 与 `editor.pages.deleteCanvas` 合并 |
| `pageSwitcher.moveUp` / `moveDown` | `editor.pages.moveUp` / `moveDown` | — |
| `pageSwitcher.empty` | `editor.pages.empty` | 文案改为短句 + CTA |
| `pageSwitcher.copySuffix` | `editor.pages.copySuffix` | 与 `editor.canvas.copySuffix` 合并 |
| `canvasTabs.label` | `documentTabs.label` | 值改为 “Open documents” |
| `canvasTabs.close` | `documentTabs.close` | “Close document” |
| `canvasTabs.new` | `documentTabs.new` | “New document” |
| `canvasTabs.scrollLeft` / `scrollRight` | `documentTabs.scrollLeft` / `scrollRight` | — |
| `canvasTabs.selectProject` | `documentTabs.selectDocument` | key 与值都改 |
| `canvasTabs.unsaved` | `documentTabs.unsaved` | — |
| `editor.pages.toggleAxis` | `editor.panels.swapSide` | 值改为 “Swap panel side” |
| `editor.pages.page` | `editor.pages.defaultName` | “Page” |
| `editor.pages.deleteCanvas` | `editor.pages.delete` | 删除画布 → 删除页面 |
| `editor.pages.duplicateCanvas` | `editor.pages.duplicate` | 复制画布 → 复制页面 |
| `editor.canvas.defaultLabel` | `editor.pages.defaultName` | “Canvas/画板” → “Page/页面” |
| `editor.canvas.copySuffix` | `editor.pages.copySuffix` | — |
| `editor.canvas.expand` / `collapse` | `editor.pages.expand` / `collapse` | 只在页行组件删除前保留；随后删除 |
| `editor.canvasType.*` | `editor.pageType.*` | design/motion/threeD/presentation/2d |
| `editor.pages.unsaved` | 删除 | 无引用 |

新增 key：`editor.pages.search`、`editor.pages.noMatch`、`editor.pages.focus`、`editor.pages.menu`、`editor.pages.onCanvas`。

Alias 策略：

1. **5d-1**：添加新 key 并写目标值；旧 key 保留原值不动（保证未迁移代码行为不变），注释 `// Deprecated: use editor.pages.*`。
2. **5d-2**：所有代码改用新 key；`grep` 确认没有代码引用旧 key。
3. **5d-3**（一个版本后）：删除旧 key，添加 grep 测试。
4. en / zh 必须同时存在；不允许保留未翻译值。

关键文案变化：`Add canvas` → `New page`；`Delete canvas` → `Delete page`；`Duplicate canvas` → `Duplicate page`；`Switch between rows and columns` → `Swap panel side`；`Open projects` → `Open documents`。

### 15.5 代码重命名与删除

| 旧 | 新 | 动作 |
| --- | --- | --- |
| `CanvasTabBar` | `DocumentTabBar` | 重命名组件与文件 `canvas_tab_bar.jsx` → `document_tab_bar.jsx` |
| `CanvasTabStrip` | `DocumentTabStrip` | 重命名组件与文件 |
| `canvas_tab_label.js` | `document_tab_label.js` | 文件重命名 |
| `PageSwitcher` | `MobilePageSwitcher` | 组件重命名；文件 `page_switcher.jsx` → `mobile_page_switcher.jsx` |
| `page_switcher_interactions.js` | `pages_interactions.js` | 文件重命名 |
| `use_page_switcher_drag.js` | `use_pages_drag.js` | 文件重命名；测试同步 |
| `canvasPages` prop | `pages` | 面板 props / model |
| `activeCanvasId` | `activePageId` | 面板 props / model |
| `onFocusCanvas` | `onFocusPage` | 回调 |
| `selectedCanvasIds` | `selectedPageIds` | 若仍存在 |
| `onSelectCanvasLayer` | `onSelectPageLayer` | 若仍存在 |
| `EditorCanvasTreeRow` | — | 删除组件与其单测 |
| `EditorCanvasInactiveLayers` | — | 删除 |
| `buildInactiveCanvasRows`, `checkCanvasMatch` | — | 无引用后删除 |
| `getCollapsedCanvasPageIds` | — | 无引用后删除 |
| `handleCanvasRowFocus`, `toggleCanvasCollapse`, `handleSelectInactiveCanvasLayer` | — | 删除 |
| `manualCollapsedCanvasIds`, `collapsedCanvasIds`, `selectionDrivenCanvasRoots` | — | 删除 |
| `pagesInLeftPanel`, `layersFocusedPageOnly`, `desktopPageSwitcherRetired` | — | 删除 flag 与分支 |

执行顺序：先 `5d-1` 只加新 key；再按 namespace 分小 commit 做 `5d-2`（pages、document tabs、layers 各一个）；最后一个版本后做 `5d-3` 删 alias。

### 15.6 文档更新

- `docs/pages-artboards.md`：重写词汇表；删掉 “separate hierarchy” 旧说法；说明 Page = 顶层画布，Frame/Section 在 Page 内。
- `docs/properties-panel.md`：将 “canvas” 改为 “page”（除真正的画布尺寸/背景）。
- `docs/README.md`：加入 `design/editor-ia-review.md` 链接。
- `Design.md`：不改断点；在词汇处链接本文 15.2。
- `CHANGELOG.md`：一行 “Unified editor navigation vocabulary (Page / Document / Layer)” 。
- 源码注释：`canvasId`, `editingNodeId`, `editorPageCameras`, `editorArtboardLayouts` 旁标注 “legacy name; means Page”.

### 15.7 测试先行

| 文件 | 类型 | 必须断言 |
| --- | --- | --- |
| `tests/unit/navigation_glossary.test.js` | 新增 | 新 namespace 的 en/zh key 完全对齐；导航文案不含 “canvas page”；旧 key 只存在于 alias 块 |
| `tests/unit/i18n_key_parity.test.js` | 新增或扩展 | `editor.pages.*` 与 `documentTabs.*` 的 en/zh 集合相等 |
| `tests/unit/document_tabs.test.jsx` | 新增 | `DocumentTabBar` 渲染、关闭/新建/选择文案用新 key |
| `tests/unit/mobile_page_switcher.test.jsx` | 新增 | 重命名后的移动切换器 CRUD/拖拽/重命名不回归 |
| `tests/unit/pages_drag.test.js` | 由现有重命名 | `pageSlotAt` 不变 |
| `tests/unit/startup_tab_bar.test.jsx` | 现有更新 | 导入路径与文案 key |
| `tests/unit/titlebar_hit_targets.test.jsx` | 现有 | 标题栏按钮不变 |
| `tests/unit/close_project_tab.test.jsx` | 现有更新 | `documentTabs.*` |
| `tests/unit/document_tab_camera_restore.test.js` | 现有 | 相机不变 |
| `tests/unit/close_active_tab_action.test.js` | 现有 | `⌘W` 不变 |
| `tests/unit/pages_polish.test.js` | 现有 | mobile switcher 页操作不变 |
| `tests/unit/editor_layer_tree_cache.test.js` | 现有更新 | 单页 tree 不变；`buildInactiveCanvasRows` 断言随函数删除而移除 |
| `tests/unit/nested-mask-layer-tree.test.js` | 现有 | 嵌套 mask 不变 |
| `tests/unit/editor_canvas_tree_row.test.js` | 现有删除 | 组件删除后同步删除 |
| `tests/unit/ux_polish_3.test.jsx` | 现有更新 | 删除 `EditorCanvasTreeRow` 用例 |
| `tests/unit/i18n-editor-coverage.test.js` / `qa_titlebar_i18n.test.js` | 现有更新 | 新 key 覆盖；旧 key 只在 alias 块 |
| `tests/e2e/pages_navigation.e2e.mjs` | 现有 | 桌面 Pages；移动 PageSwitcher |
| `tests/e2e/pages_dnd.e2e.mjs` | 现有 | 移动端拖拽不回归 |
| `tests/e2e/mobile-control-targets.e2e.mjs` | 现有 | 触控目标 |
| `tests/e2e/editor-layers-composition.e2e.mjs` | 现有 | 单页 Layers |

额外 grep 断言（5d-3）：源码不再包含 `pageSwitcher.`、`canvasTabs.`、`pagesInLeftPanel`、`layersFocusedPageOnly`、`desktopPageSwitcherRetired`。

### 15.8 发布与回滚

| 子阶段 | 内容 | Flag | 回滚 |
| --- | --- | --- | --- |
| 5d-1 | 新 key + alias + 文档词汇 | 无 | Revert commit；旧 key 仍在 |
| 5d-2 | 代码改用新 key；组件/props 重命名；删除遗留分支与三个 flag | 无（删除旧 flag） | 按 namespace revert；flag 一起恢复 |
| 5d-3 | 删除 alias | 无 | Revert commit |

- 5d-2 必须在 5a–5c 已发布并验收后做；删除 flag 前先确认对应路径已是默认。
- Alias 至少保留一个发布版本。
- 没有新的远程 kill switch；生产回滚 = revert + 重新发布。
- 无数据迁移；无用户文档数据变化。

### 15.9 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| Alias 删得太早 | 文案缺失或回退到 key | 一个版本窗口 + grep 测试 |
| 大规模重命名与其它 worktree 冲突 | merge 冲突 | 最后做；按 namespace 小 commit；先 rebase |
| 删遗留组件破坏隐藏依赖 | 编译或测试失败 | 先 grep，再全量单测与 e2e |
| “canvas” 在非导航语境被过度重命名 | 概念混乱 | 15.2 边界；只改导航 namespace |
| `editor.pages.*` 命名空间合并冲突 | 重复 key | 15.4 映射表 + parity 测试 |
| zh/en 文案漂移 | 中文用户看到英文 | i18n parity + 人工审 |
| Testid 被一并重命名 | e2e 大面积失败 | 15.3 明确保留 testid |
| 三个 flag 删除后不能运行时回滚 | 只能 revert | 5d-2 拆小 commit；发布前验收 |
| 文档与代码不同步 | 新人继续用旧词 | 5d-1 同一 PR 改 docs；5d-3 再扫一遍 |
| `editor.canvasType.*` 被误删 | 3D/motion 页类型无文案 | 先改名为 `editor.pageType.*`，保留 alias |
| 移动端 PageSwitcher 被误删 | 手机没有页面入口 | 15.1 明确只改名；测试覆盖 |
| `editor.pages.unsaved` 仍有隐藏引用 | 运行时缺 key | 删除前 grep；如有引用则迁到 `documentTabs.unsaved` |

### 15.10 5d 验收清单

- [ ] 用户可见文案统一为 Document / Page / Frame / Section / Layer。
- [ ] 导航文案不再出现 “canvas page”“page switcher”“canvas tabs” 指代页面/文档。
- [ ] `editor.pages.*` 与 `documentTabs.*` 在 en/zh 完整且对齐。
- [ ] 旧 key 只存在于 alias 块，并有删除日期记录。
- [ ] `DocumentTabBar` / `DocumentTabStrip` / `MobilePageSwitcher` 重命名完成。
- [ ] `canvasPages` / `activeCanvasId` / `onFocusCanvas` 等面板 props 已改新名。
- [ ] `EditorCanvasTreeRow` / `EditorCanvasInactiveLayers` 与相关函数删除。
- [ ] 三个 flag 与分支删除；grep 为 0。
- [ ] 移动端 PageSwitcher 改名后仍可用，未删除。
- [ ] `docs/pages-artboards.md`、`docs/properties-panel.md`、`docs/README.md` 更新。
- [ ] 无文档 schema 或文档数据变更。
- [ ] `npm run lint:design`、i18n parity、单测与 e2e 全绿。

## 16. 实现评审：`umaxzhao/voo-bottom-ai-toolbar`

### 16.1 评审基准

| 项 | 值 |
| --- | --- |
| Branch | `umaxzhao/voo-bottom-ai-toolbar` |
| Reviewed HEAD | `3cc11d38`（perf: measure bottom toolbar renders and dedupe More AI group） |
| Base | `617f2806` |
| Diff | 8 commits, 24 files, +2010/−431 |
| 参考规格 | 5.14（13 项）、第 10 节（细化清单）、第 5 节（BAT 详细规格） |
| 方法 | 静态源码与测试审阅；未改代码、未跑测试、未跑应用 |
| 说明 | 兄弟 worktree 有未提交的 helper 重命名与一个未跟踪 roving 测试；本次评审只看 branch HEAD，不包含未提交内容 |

**四个 IA 点**（本评审的横向框架）：

| ID | IA 点 | 问题 |
| --- | --- | --- |
| IA-1 | Surface & placement | 是否只有一个 BAT、固定 dock、没有第二个 More、没有横向滚动 |
| IA-2 | AI entry & semantics | AI 入口是否唯一、split 行为是否可预测、prompt vs instant 是否可辨、Web AI 是否分离 |
| IA-3 | Action grouping, priority & overflow | 四段分组、每类选择的快捷动作、优先级溢出、能力覆盖 |
| IA-4 | State, keyboard & accessibility | S0–S16 状态、禁用原因、roving/focus、菜单键盘、reduced motion |

Severity：**High** = 直接违反 5.14 项或产生错误动作；**Medium** = 规格漂移且有用户影响；**Low** = 命名、测试契约或清理。

### 16.2 结论与 5.14 记分卡

结论：基础方向正确。单 dock、固定位置、AI/More 去重、Web AI 移出一级行、无横向滚动、四段结构、AI split button 都已经做到。剩下的是状态模型不完整、键盘/焦点模型未完成、禁用原因与 reduced motion 未收口。

| # | 5.14 项 | 实现自评 | 本评审 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 单一 BAT 实例 | Done (legacy testid) | **Partial (legacy testid)** | 只有一个 slot；但 testid 仍是 `editor-contextual-taskbar`，5.14 的 `editor-bottom-ai-toolbar` 选择器返回 0 |
| 2 | 缩放条上方，320×640 不重叠 | Done | **Pass** | dock `bottom: 3.25rem`；窄屏 CSS 与 e2e 已补 |
| 3 | 缩放条 More 改名 View options | Remaining | **Fail** | `editor_zoom.jsx` 仍用 `editor.taskbar.more` |
| 4 | S0–S16 矩阵；instance 是 Instance | Remaining | **Fail** | 映射表无 Instance/Adjustment/ReadOnly；无完整矩阵 |
| 5 | 同一 AI 动作不在 AI 菜单和 More 重复 | Done | **Pass** | More 已无 AI 组 |
| 6 | ChatGPT/Gemini 不在主行 | Done | **Pass** | 已移入 AI 菜单的 Web AI 组 |
| 7 | 禁用按钮都有原因 | Partial | **Partial** | 部分 disabled 只有标签 tooltip；锁定图层规则未统一 |
| 8 | 动作行 roving + 方向键 | Partial | **Partial** | `role=toolbar` 有；动作行仍是原生 tab order |
| 9 | 菜单 ↑/↓/Home/End/Esc | Partial | **Partial** | AI 菜单完整；More 菜单无 roving，且缺 aria-label |
| 10 | 选择变化不抢焦点 + fallback | Remaining | **Fail** | 未实现 |
| 11 | 无横向滚动，溢出进菜单 | Done | **Pass** | `overflow-hidden` + width-aware quick limit |
| 12 | lint:design | Done | **Pass (reported)** | 实现方报告 clean；本评审未重跑 |
| 13 | reduced motion | Remaining | **Fail** | 仍有无条件 transition |

**Top deviations**：D1（状态分类与矩阵）、D2（动作行/More 键盘）、D3（焦点稳定性）、D4（每类选择的快捷 AI）、D5（禁用原因与锁定规则）。

### 16.3 四个 IA 点的判断

| IA 点 | 判断 | 理由 |
| --- | --- | --- |
| IA-1 Surface & placement | **基本通过** | 单 dock、固定位置、无横向滚动都做到；遗留 testid 与死 positioning 分支是 Low |
| IA-2 AI entry & semantics | **部分通过** | split button 正确；但主按钮默认可能开 Web AI，prompt/instant 无区分，AI 菜单分组过平 |
| IA-3 Grouping & overflow | **部分通过** | 四段结构与溢出算法存在；快捷 AI 只对 image 生效，其它类型只有菜单 |
| IA-4 State, keyboard & a11y | **未通过** | 状态分类不全、无完整矩阵、无动作行 roving、无焦点 fallback、无 reduced motion |

### 16.4 偏差详情

#### D1 [High] 状态分类不完整，S0–S16 矩阵缺失

**证据**

- `src/canvas/editor/ai_toolbar_catalog.js` 的 `AI_CONTEXT` 没有 `INSTANCE`、`ADJUSTMENT`、`READONLY`；`resolveAiContext` 对 `canvasInstance` 和 `adjustment` 都回退到 `SHAPE`。
- 多选一律 `MULTI`，没有同类多选（如两张图片）的交集动作。
- `tests/unit/ai_toolbar_selection_mapping.test.jsx` 覆盖 16 种输入，但没有 canvasInstance、adjustment、readOnly，也不是 S0–S16 矩阵。

**影响**：canvas instance 会显示 “Edit shape / Restyle / Render shape”，而不是实例相关动作；5.14 #4 无法签收。

**Exact fix**

1. 在 `AI_CONTEXT` 加 `INSTANCE`、`ADJUSTMENT`、`READONLY`。
2. `resolveAiContext` 最前面判 `readOnly`；在 frame/group/image 之前判 `node.kind === "canvasInstance" || node.kind === "instance"` → `INSTANCE`，`node.kind === "adjustment"` → `ADJUSTMENT`。
3. `AI_ACTION_IDS_BY_CONTEXT`：`INSTANCE: []`（Open source/Detach 是普通编辑动作，不是 AI）；`ADJUSTMENT: []` 或仅 `RESTYLE`（需产品确认）；`READONLY: []`。
4. 补 `AI_CONTEXT_LABEL_KEYS` 与 en/zh 文案。
5. 多选传入 `nodes`/`kinds`；全同类时返回 `multiKind` 并用该类的动作交集，混合时才用通用 `MULTI`。
6. 新增 `tests/unit/bottom_ai_toolbar_matrix.test.jsx`：表驱动 S0–S16，断言 identity、AI contexts、face AI ids、menu AI ids、edit ids、More 分组。

#### D2 [High] 动作行没有 roving tabindex，More 菜单没有键盘模型

**证据**

- 动作行是普通按钮序列；每个按钮都是 tab stop。AI 菜单有 `handleAiMenuKeyDown`，但 More 菜单（`data-testid="editor-taskbar-more-menu"`）只有 `role=menu`，没有 `onKeyDown`、没有 `aria-label`。
- `tests/unit/bottom_ai_toolbar_segments.test.jsx` 只断言顺序，不断言 `←/→/Home/End/↓/Esc`。

**影响**：5.14 #8、#9 只能算 partial；长动作行会产生大量 Tab stop。

**Exact fix**

1. 抽 `useRovingToolbarFocus(actionIds)`：容器 `role=toolbar`，只有当前项 `tabIndex=0`，其余 `-1`。
2. 支持 `←/→`、`Home/End`；`↓` 在 `aria-haspopup=menu` 的项上打开菜单；`Esc` 关闭菜单并回到 trigger。
3. More 菜单复用 AI 菜单的 roving helper，并加 `aria-label={t("editor.bottomBar.moreActions")}`。
4. 新增 `tests/unit/bottom_ai_toolbar_keyboard.test.jsx`：roving、菜单上下、Home/End、Esc 回 trigger。

#### D3 [High] 选择变化时的焦点稳定性未实现

**证据**：没有保存 focused action id；选择从 A 变到 B 后，若当前聚焦的快捷动作消失，React 会卸载它，焦点落到 `body`。5.14 #10 明确要求 fallback。

**Exact fix**

1. `focusedActionIdRef` 记录当前聚焦动作。
2. 选择变化后，如果该 id 仍存在，保持不变。
3. 若消失：同 segment 的下一个可用动作 → 上一个 → More → AI 主按钮；全部不存在则回到动作行容器。
4. 只有焦点原本在 BAT 内时才迁移；焦点在画布或其它面板时不抢。
5. 菜单打开且 trigger 消失时先关闭菜单。
6. 测试：A→B 使 focused quick action 消失，断言 `document.activeElement` 是新目标；焦点在画布时不动。

#### D4 [Medium] AI 快捷动作只对 image 生效

**证据**：`primaryImageTools` 只在 `aiContext === AI_CONTEXT.IMAGE` 时计算，`primaryImageActions` 也只渲染在 image 分支；text/frame/shape/group/multi 只有 AI split + 菜单。

**影响**：与 5.5 矩阵（S5/S6/S7/S8/S10 都应有最多 3 个快捷 AI）不一致；用户每次都要开菜单。

**Exact fix**

1. 在 catalog 加 `AI_QUICK_IDS_BY_CONTEXT`：image `[REMOVE_BG, REPAINT, OUTPAINT, UPSCALE]`；frame `[REDESIGN, LAYOUT, RESTYLE]`；text `[REWRITE, POLISH, TRANSLATE]`；shape/path `[EDIT_SHAPE, RESTYLE, RENDER_SHAPE]`；group/section/multi `[REDESIGN, LAYOUT, RESTYLE]`；video `[VIDEO_TO_VIDEO]`；model3d `[EDIT_3D]`；pixel `[PIXEL_REPAINT]`。
2. `primaryQuickTools` 对所有 context 计算，不再只 image；仍用 `quickAiLimit` 切片。
3. AI 菜单保留全部动作。
4. 测试每种 context 的面部 id 不超过 limit，且都在菜单里有备份。

#### D5 [Medium] 禁用原因不完整，锁定/只读规则没有统一

**证据**：`Action` 的 tooltip 只是 label；`MoreMenuItem` 只有传入 `title` 才有原因。More 菜单的 Delete/Duplicate/Arrange 对 locked 图层没有禁用。

**Exact fix**

1. 每个 action 增加 `disabledReasonKey`；`Action`/`MoreMenuItem` 在 disabled 时把 title 换成原因，并加 `aria-description`。
2. 统一 `canMutate = !node?.locked && !readOnly`；AI/Edit/Arrange/Delete 在不可变更时禁用，Lock 项保留 Unlock。
3. 测试：渲染每个状态，断言所有 `[disabled]` 元素都有非空 `title`；locked 时 Delete 禁用、Unlock 可用。

#### D6 [Medium] AI 主按钮可能默认打开 Web AI，而不是 VOO agent

**证据**：`defaultAiInputMode()` 仍按 onboarding 的 lightweight 平台返回 `gemini-web` / `chatgpt-web`；`toggleAiTools` 用它初始化模式。

**Exact fix**：VOO AI 主按钮固定 `agent`；Web AI 模式只由 AI 菜单的 Web AI 项显式设置（`openWebAiPlatform`）。加测试：onboarding 设 gemini/chatgpt 时，点主按钮的 prompt mode 仍是 agent。

#### D7 [Medium] Prompt vs instant 没有视觉区分

**证据**：`aiItemFactories` 里 Redesign/Restyle/Rewrite 打开 prompt，Remove BG/Layout/Polish/Upscale 立即执行；但菜单项样式、标签、图标相同，且没有省略号。

**Exact fix**

1. catalog 增加 `AI_ACTION_META[id] = { mode: "prompt"|"instant", group: "generate"|"edit"|"enhance"|"style"|"convert" }`。
2. prompt 项 label 追加 “…”，并显示 prompt glyph；instant 项不加。
3. busy 时 instant 项原位 spinner。
4. 测试 label 与 mode 一一对应。

#### D8 [Medium] AI 菜单分组太平

**证据**：图片菜单只有一个 `Image` 组标题，10 个动作平铺；5.7 要求 Generate / Edit / Enhance 分组。

**Exact fix**：用 D7 的 `AI_ACTION_META.group` 在 context 内再分小节；保持 context 组标题在最外层。测试标题顺序。

#### D9 [Medium] Reduced motion 未处理

**证据**：`transition-colors`、`transition-shadow`、`transition-[grid-template-rows,opacity,margin]` 没有 `motion-safe:` 或 reduced-motion 覆盖。

**Exact fix**：给 BAT 根加 `motion-safe:transition-*`，或在 `editor_compact_layout.css` 加 `@media (prefers-reduced-motion: reduce) { [data-testid="editor-contextual-taskbar"] *, [data-testid="editor-contextual-taskbar"] { transition: none !important; animation-duration: 0.01ms !important; } }`。测试 CSS 包含该媒体查询。

#### D10 [Medium] 空选择 + 选区工具时显示无关的生成 AI 与 More

**证据**：`active` 包含 `selectionTool`；`resolveAiContext` 对空节点返回 `NONE`，其动作列表是 Web design + 生成图片/视频/HTML/3D；动作行同时渲染 AI 段与 More。`tests/unit/bottom_ai_toolbar_segments.test.jsx` 还把此行为写成期望。

**Exact fix**：当 `!node && !count && !hasSelection` 时，只渲染选区模式动作（marquee/lasso）或直接返回 null；不渲染 AI 菜单与 More。更新该测试。

#### D11 [Medium] 缩放条 More 未改名，两个 “More actions” 仍在

**证据**：`editor_zoom.jsx:171-188` 仍 `aria-label={t("editor.taskbar.more")}`。5.14 #3 直接失败。

**Exact fix**：新增 `editor.bottomBar.viewOptions` (“View options / 视图选项”)，换 `IconSliders`/`IconEye` 图标，更新 `tests/unit/bottom_toolbar.test.jsx`，断言页面内没有两个同名 “More actions”。

### 16.5 Low / cleanup

| ID | 偏差 | 证据 | Exact fix |
| --- | --- | --- | --- |
| L1 | 新 testid 未落地 | 容器仍是 `editor-contextual-taskbar` | 设 `data-testid="editor-bottom-ai-toolbar"`，用一个版本 `data-legacy-testid="editor-contextual-taskbar"`，更新测试 |
| L2 | Web AI 位置与 5.8 不同 | 实现放在 AI 菜单，5.8 写 More → Web AI | 二选一：移到 More，或正式修订 5.8（推荐保持 AI 菜单，因为语义更近） |
| L3 | 验收文档引用旧规格 | `docs/audits/bottom-ai-toolbar-acceptance.md` 写 `d68efcb6` | 改为引用本节与 `370c9e17` 后的当前规格 |
| L4 | 窄屏尺寸用 viewport media query | `window.matchMedia("(max-width: 640px)")` 决定 48px | 用动作行容器宽度或 CSS container query；Agent 面板展开时 viewport ≠ 容器 |
| L5 | 非 docked 定位分支已死 | `EditorContextualTaskBar` 仍有 `docRect` / `position` 分支，slot 永远 `docked` | 删除 `docRect`、`position`、`clampQuickbar` 运行路径；保留纯函数测试或一并删除 |

### 16.6 建议修复顺序

1. **D1** 状态分类 + S0–S16 矩阵（先定行为，不然后面测试都建在错模型上）。
2. **D2** 动作行 roving + More 菜单键盘。
3. **D3** 焦点稳定性 fallback。
4. **D5** 禁用原因 + locked/readOnly 统一。
5. **D4** 每类 context 的快捷 AI。
6. **D6 / D7 / D8** AI 语义与菜单分组。
7. **D9** reduced motion。
8. **D10 / D11** 空选择与视图菜单改名。
9. **L1–L5** 清理与 testid/文档同步。

修复后重跑：`bottom_ai_toolbar_*` 全部单测、`ai_toolbar_selection_mapping`、`selection_quickbar`、`editor_taskbar_web_ai`、`taskbar-mobile-reachability.e2e.mjs`，以及 `npm run lint:design`。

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
| 页面 store 动作 | `src/store/design_store.js` | `:183-320` focus/add/delete/duplicate/rename/reorder |
| Canvas pages 数据源 | `src/canvas/components/editor_hooks/use_editor_component_context.js` | `:108-122` |
| Layers 页面根行 | `src/canvas/components/editor_layer_tree_model.js` | `:100-120` |
| 文档标签 | `src/canvas/components/canvas_tab_bar.jsx` / `canvas_tab_strip.jsx` | 顶部 tab strip |
| 页面测试 | `tests/unit/pages_polish.test.js` / `tests/e2e/pages_dnd.e2e.mjs` | 页面 CRUD、相机、拖拽 |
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
