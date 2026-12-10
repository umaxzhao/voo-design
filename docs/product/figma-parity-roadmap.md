# VOO × Figma 能力对标与两周路线图

| 项 | 值 |
| --- | --- |
| 日期 | 2026-12-09 |
| 产品版本 | VOO Create `1.0.0-beta.16`（`package.json`） |
| 分支 | `umaxzhao/voo-product-manager` |
| 角色 | 资深产品经理（对标 Figma 级商业产品） |
| 产出性质 | 产品规划，不含产品代码 |
| 结论一句话 | 画布与“设计 + 图像 + Agent”的广度已经成立；真正的 Figma 级缺口集中在 **大文档性能、`.fig` 保真、原型深度、团队库与插件生态**。 |

---

## 0. 摘要（TL;DR）

- **能力矩阵（19 项：12 项 Figma 核心 + 7 项扩展）**：**已有 5 / 部分 10 / 缺失 2 / 明显更差 2**。若把“明显更差”并入“部分”，即 **已有 5 / 部分 12 / 缺失 2**。
- **不是“功能少”，而是“深度与规模不齐”**：VOO 在图像处理、多格式导入导出、本地 AI、Agent/MCP 上的覆盖面甚至超过 Figma；但大文档交互、原生 `.fig` 语义、原型与团队协作是数量级差距。
- **Top 5 优先级**：
  1. **大文档性能与 `.fig` 打开/交互**（P0，用户会直接放弃文件）
  2. **`.fig` 双向保真与“零静默丢失”清单**（P0，决定迁移成本）
  3. **无障碍门禁**（P1，高影响低成本，且能顺手修掉交互回归）
  4. **原型交互深度（Smart Animate、滚动/拖拽/悬停/延时）**（P1，Figma 的日常心智）
  5. **组件库发布 v0（发布 / 消费 / 更新）**（P1，设计系统从“单文件”走向“团队”）
- 两周内 **不做**：Figma 式插件市场上线、团队账户/权限后端、分支与合并、移动原生应用。插件生态只做 **RFC + 演示插件探针**。

---

## 1. 方法与证据

### 1.1 读了什么

| 类别 | 材料 |
| --- | --- |
| 产品总览 | `README.md`、`Design.md`、`CHANGELOG.md`、`docs/README.md` |
| 能力与模块登记 | `scripts/editor-module-catalog.mjs`（本提交：13 模块 / 199 项能力登记 / 155 个核心浏览器套件 / 12 项独立检查） |
| QA 与质量基线 | `docs/quality-progress.md`、`docs/quality-history-ui.md`、`docs/audits/qa3-round3.md`、`docs/archive/QA-REPORT-beta8.md`、`docs/qa-evidence/` |
| 专项审计 | `docs/audits/figma-import-audit.md`、`docs/audits/figma-feel-matrix.md`、`docs/audits/impeccable-review.md`、`docs/audits/benchmark-parity-audit.md`、`docs/audits/benchmark-parity-matrix.md`、`docs/audits/editor-ui-gaps.md`、`docs/audits/figma-text-fidelity.md` |
| 性能 | `docs/canvas-perf-benchmark.md`、`docs/canvas-perf-results.json`、`docs/performance/README.md`、`docs/performance/canvas-fps-*.md`、`docs/performance/wasm-engine*.md` |
| 功能规格 | `docs/properties-panel.md`、`docs/pages-artboards.md`、`docs/export-quality.md`、`docs/design-systems.md`、`docs/editor-resources.md`、`docs/agents.md`、`docs/mcp-server.md`、`docs/architecture.md` |
| 代码证据 | `src/canvas/editor/prototype_model.js`、`scene_variables.js`、`scene_styles.js`、`auto-layout-values.js`、`component_properties.js`、`component_variants.js`、`src/canvas/collab/`、`src/canvas/comments/`、`src/canvas/figma/`、`src/canvas/presentation/` |

### 1.2 关于“docs/qa/ 下已有 QA 报告”

本仓库**没有 `docs/qa/` 目录**。等价材料分布在：

- `docs/quality-progress.md`：持续维护的验收进度、未验证项与已知限制；
- `docs/audits/`：点时刻审计（含 `qa3-round3.md`、`figma-import-audit.md`、`figma-feel-matrix.md`）；
- `docs/archive/QA-REPORT-beta8.md`：beta.8 桌面安装包实机验收；
- `docs/performance/` 与 `docs/canvas-perf-*`：性能方法与原始数据；
- `docs/qa-evidence/`：截图证据；
- `tests/unit/`、`tests/e2e/`：可执行回归。

这不是文档缺失，而是命名不同。本文件按上述材料做基线，不把“没有 `docs/qa/`”当成“没有 QA”。

### 1.3 证据边界（必须明说）

1. **点时刻证据**：审计和 FPS 数字都有日期与硬件前提，不能继承到 beta.16 的任意提交。本文件引用时保留其原始语境。
2. **Figma 基线来自公开产品能力**：本次没有在会话中并排运行 Figma 做逐项对照；“对标”指公开的 Figma 产品能力面，而非某个具体版本的逐控件比对。
3. **测试登记 ≠ 测试通过**：模块目录登记的是“谁拥有、跑哪些套件、还剩什么”；是否通过必须以 `scripts/verify-editor-release.mjs` 在干净提交上的报告为准。
4. **单测计数是历史快照**：最近记录约 5.4k 项通过、4 项跳过（不同日期数字略有变化）。跳过原因在历史报告中未被推定，本文件也不推定。
5. **“明显更差”不是“没有”**：指在同一任务、同一规模下差距数量级，用户会直接感知。

---

## 2. VOO 当前能力清单

### 2.1 产品面（来自 README / Design.md）

VOO Create 是**本地优先的设计编辑器**：Skia/CanvasKit 场景渲染、React 界面、Electron + Tauri 桌面、浏览器 Web 版、MCP/Agent 连接。主要能力族：

- **画布编辑**：矢量/像素图层、Frame/Section/Page、钢笔与布尔、蒙版与裁剪、文字（含沿路径）、图片/视频/3D 图层、吸附与等距、标尺、布局网格、像素网格、触控与响应式。
- **设计与系统**：Auto Layout、约束、组件/实例/变体、组件属性、样式（paint/text/effect）、变量 v2（集合/模式/绑定）、三套签名设计系统、300+ Design Styles、设计 token lint。
- **原型**：热点 + 触发 + 动作 + 转场 + 起始 Frame + 预览运行器（深度见 §3）。
- **协作与评论**：WebRTC 房间、在线状态、远端光标、笔画同步、文档合并、本地撤销、画布评论线程。
- **AI 与 Agent**：内置设计 Agent、7 个 Design Bots、本地 LLM/图像/抠图/修复/超分/3D 引擎、MCP、Design System 生成、图片矢量化、Unlimited-SVG、网页生图、Agent Skills。
- **输入输出**：`.voo` 原生、`.fig` 导入/导出、PSD、SVG、PDF、PNG/JPEG/WebP、HTML 代码导出、HTML 导入、PPTX 演示、视频导出、`.abr` 画笔。
- **平台**：macOS/Windows/Linux 桌面（Electron）、macOS arm64（Tauri）、Web、Chrome 扩展、CLI 桥、MCP HTTP 网关、演示文稿。

### 2.2 工程登记（`scripts/editor-module-catalog.mjs`，本提交）

| 模块 | 能力登记 | 核心浏览器套件 | 代表能力 |
| --- | ---: | ---: | --- |
| Workspace and resources | 12 | 13 | 项目、封面、资源库、模板、项目标签页、位图导入 |
| Documents, persistence and history | 18 | 13 | 自动保存、撤销重做、版本历史、`.voo` 往返、PSD 层级往返、视频导入/导出 |
| Presentation decks | 4 | 5 | 演示元数据往返、PPTX 导出、超时与栅格回退报告 |
| Canvas, camera and snapping | 9 | 14 | 相机、世界坐标、吸附、性能、缩放预览、矢量裁剪、运动时间线、GPUI 视口 |
| Selection and transforms | 12 | 9 | 命中测试、椭圆框选、变换、取消、快捷键、连续创建、Frame 标题/跨 Frame 首击 |
| Layers, Frames and ownership | 10 | 11 | 嵌套、放置、重挂载、复制/删除/锁定、容器边界、图层面板宽度 |
| Masks, clipping and rendering | 12 | 7 | 自定义混合、容器模糊、PSD 矢量蒙版、蒙版缓存、Frame 裁剪、Alpha |
| Shapes, paths and Boolean | 15 | 11 | 路径编辑、钢笔、布尔、描边、格式损失、`.fig` 实例缩放、PSD 形状/钢笔 |
| Text editing and typography | 12 | 2 | `.fig` 曲线文字与保存、PSD 点文字、字形像素、字体加载、文本框尺寸、字距探针 |
| Image editing, filters and local AI | 9 | 14 | 修饰、像素选区、调整、本地模型、AI 修复、Unlimited-SVG、矢量化、BEN3 抠图 |
| Layout, constraints and design systems | 6 | 8 | Auto Layout、约束、变量、组件、重排共享、约束命中目标 |
| Inspector, menus and shared UI | 20 | 18 | 数值横拖、参数滑块、分区线、控件层级、统一 Fill、评论面板插槽、响应式 |
| Agent, runtime and platform | 60 | 30 | Agent 合约、MCP 桥、本地引擎 GPU 租约/显存保护、协作、原生窗口、桌面发布、插件市场 |
| **合计** | **199** | **155** | 另有 12 项独立检查（原生/硬件/外部/审计） |

> 读法：199 是**能力登记数**，不是“199 项已通过”。模块目录同时记录 `remaining`（未验收范围），例如物理触控笔、真实账户模型、签名安装包、GPU 驱动差异等。

### 2.3 QA 基线（现有报告说明了什么）

| 层面 | 基线 | 证据 | 不能声称什么 |
| --- | --- | --- | --- |
| 单元/集成 | 最近记录约 5.4k 通过、4 跳过；历史 beta.8 为 5,366 通过 / 4 跳过 | `docs/quality-progress.md`、`docs/archive/QA-REPORT-beta8.md` | 不能把旧计数当成 beta.16 当前计数 |
| 浏览器门禁 | 本提交登记 155 个核心套件 | 模块目录 | 未在本会话运行，不能声称全绿 |
| 独立检查 | 12 项：原生窗口、Claude/Codex/MCP CLI、Electron 冒烟、Linux chrome、critical flows、canvas FPS、image Electron/网络、hosted web image、UI 审计 | 模块目录 `ADDITIONAL_BROWSER_CHECKS` | 需要外部/硬件/认证条件的项不能由离线浏览器通过继承 |
| 跳过 | 4 个单测长期跳过；未推定原因 | 历史 QA 报告 | 不能把“跳过”解释成“平台限制”或“通过” |
| 已知历史问题 | `qa3-round3` 记录过保存丢节点（文件管理范围被排除，未修）；当前 `qa3_roundtrip` 已登记为回归套件 | `docs/audits/qa3-round3.md` | 本次未重跑，不能判定该问题当前已修或仍存在 |
| Figma 手感 | 11 行中 7 PASS、2 PARTIAL、2 FAIL（2026-12-09） | `docs/audits/figma-feel-matrix.md` | FAIL 行是具体回归，不是“整体手感结论” |

`figma-feel-matrix.md` 的 4 个未闭环项：双击进入文本编辑、Inspector Opacity spinbutton、Appearance Opacity range slider 的撤销回值、Alt 测距与图层/画布双向 hover 的浏览器断言。

---

## 3. Figma 能力矩阵

### 3.1 状态定义

| 状态 | 含义 |
| --- | --- |
| **已有** | 主路径可用，Figma 对应的核心能力有等价物；剩余差异是打磨项。 |
| **部分** | 主路径存在，但关键子能力缺失，或只在有限场景/有限规模可用。 |
| **缺失** | 没有 Figma 对应形态的用户能力；若有替代形态，在说明中注明。 |
| **明显更差** | 有能力，但在同一任务/规模下与 Figma 差距数量级，用户会直接感知。 |

### 3.2 核心 12 项

| # | 能力域 | Figma 基线（核心） | VOO 现状与证据（含差距） | 状态 |
| :-- | --- | --- | --- | :-- |
| 1 | **画布 / 编辑表面** | 无限画布；Page/Section/Frame；矢量网络；布尔；蒙版；文字；图片；吸附与智能参考线；标尺；布局网格；像素预览；缩放/平移；多人光标 | Skia/CanvasKit 渲染；Page/Section/Frame 齐全（`docs/pages-artboards.md`）；钢笔/路径/布尔/蒙版/裁剪；文字；图片/视频/3D；吸附/等距/标尺/布局网格/像素网格；触控与响应式。缺口：真实大文档交互（见 #11）；以贝塞尔路径为主，未登记 Figma Vector Network 等价能力；部分效果/SVG 保真有限（`docs/export-quality.md`） | **部分** |
| 2 | **自动布局（Auto Layout）** | 横/纵/网格；hug/fill/fixed；min/max；wrap；space-between；绝对定位；布局网格 | `auto-layout-values.js` / `auto-layout-reflow.js`：横纵方向、gap/padding、start/center/end/stretch、space-between、wrap、hug/fixed、min/max、重排共享；`layout_grid.js` 支持每 Frame 布局网格；约束与布局子项齐全。缺口：未见网格（grid）自动布局；基线对齐未登记；嵌套布局组合未穷尽 | **部分** |
| 3 | **组件与变体** | 组件/实例；变体集；组件属性（boolean/text/instance swap/variant/嵌套暴露）；覆盖；切换/脱离；库；插槽 | `component_variants.js`、`component_properties.js`：主组件/实例、`variantGroupId`/`variantName`、4 类属性（boolean/text/instanceSwap/variant）、覆盖清理、实例切换、Agent 组件工具。缺口：团队库发布/更新/跨文件消费；嵌套实例属性暴露；组件插槽的 Figma 级语义 | **部分** |
| 4 | **设计系统** | 样式（paint/text/effect/grid）；变量（集合、模式、别名、作用域、代码语法）；库发布与更新；团队共享 | `scene_styles.js`：paint/text/effect 三类样式；`scene_variables.js`：变量 v2（集合、模式、4 种类型、节点绑定、模式切换、旧 v1 镜像）；设计 token lint；三套签名系统 + 300+ Design Styles。缺口：grid 样式；变量别名/作用域/代码语法（源码明确 Deferred）；变量绑定到 Auto Layout 数值（明确 Deferred）；团队库发布 | **部分** |
| 5 | **原型（Prototyping）** | 触发（click/hover/press/drag/key/after delay/scroll）；动作（navigate/overlay/swap/scroll to/open URL/back/close/set variable/条件）；Smart Animate；交互组件；设备预览与分享 | `prototype_model.js`：触发仅 `click`、`whilePress`；动作仅 `navigate`、`back`、`overlay`、`closeOverlay`、`openLink`；6 种转场 + easing + duration + start frame；有运行器与面板。缺口：Smart Animate、滚动/拖拽/悬停/延时、条件与表达式、交互组件、分享预览 | **明显更差** |
| 6 | **协作** | 云端多人实时；光标；Follow Mode；团队/权限；分支；版本历史；评论 | `src/canvas/collab/`：WebRTC 房间、presence、远端光标、笔画总线、文档桥/合并、本地撤销、房间安全、资产范围、LAN loopback、分享密钥；评论与本地版本历史另有实现。缺口：Follow Mode（代码中未登记）；团队/组织与权限模型；分支/合并；云端大规模托管；跨设备通知 | **部分** |
| 7 | **评论** | 画布钉评论；线程回复；@提及；解决；表情回应；通知（邮件/Slack）；团队收件箱 | `comment_model.js`：文档级线程、回复、resolved、@提及（含 @Bot 快捷条）、本地“未读”通知、移动端评论弹层；评论随文档保存并可协作同步。缺口：表情回应、跨设备/邮件通知、团队收件箱 | **已有** |
| 8 | **插件 / Widgets** | 插件 API 与沙箱；Widgets；Dev Mode 插件；插件市场；社区 | 没有第三方插件/Widget 运行时或市场。替代扩展面：MCP server（`scripts/mcp-server.mjs`）、Claude Code/Codex/OpenCode/Antigravity/DeepSeek Harness 连接、Chrome 扩展、CLI 桥、DSH 插件市场（`docs/dsh-plugin-market.md`）。这些能扩展 Agent 工作流，但不等价于 Figma 的任意第三方插件 UI | **缺失** |
| 9 | **AI** | Figma AI：首稿、图像编辑、图层改名、搜索、翻译、Make 等（云端、与协作深度结合） | 内置设计 Agent + 7 个 Design Bots；本地引擎（LLM、图像、抠图、修复、超分、3D）；MCP；设计系统生成；图片矢量化；Unlimited-SVG；网页生图；prompt 扩展；Agent Skills。强项在本地/离线与 Agent 工具链；Figma 强在云端协作内嵌与托管体验。方向不同，不宜简单判胜负 | **已有** |
| 10 | **导入导出** | `.fig` 原生；SVG/PDF/PNG/JPG；复制为代码；Dev Mode 片段；插件导出；Slides/FigJam 导出 | 原生 `.voo`；`.fig` 导入（流式 worker）+ `.fig` 导出；PSD 导入/导出；SVG、PDF（栅格）、PNG/JPEG/WebP；HTML 代码导出（Tailwind/React/语义 HTML）；HTML 导入；PPTX；视频导出；`.abr`。缺口：`.fig` 语义保真（`docs/audits/figma-import-audit.md` 实测 Auto Layout 1,286、约束 13,209、实例 985 等大量属性丢失）；PDF 为栅格、无字体嵌入；SVG 效果/描边/文字运行部分不齐 | **部分** |
| 11 | **性能** | 大型设计文件仍可流畅平移/缩放/多人编辑 | 合成场景有实力：R-tree、视口裁剪、瓦片缓存、脏矩形；30 FPS 门禁在 1k/5k/20k 图层通过（20k 拖动最低 36.20 FPS，M4 Pro Chromium 记录）；20k 命中测试从 ~10.5ms 降到 ~39µs。真实大文件明显更差：253MB `.fig`、56,431 输出图层，Metal 下平移 1.26、缩放 0.52 次 rAF/秒，最长停顿 1.25/4.28s，导入 17–31s，JS heap ~368.5MB（`figma-import-audit.md`）。GPUI 原型把最长回调从 209ms 降到 19ms，但仍是实验性预览 | **明显更差** |
| 12 | **无障碍** | 键盘可达、焦点可见、ARIA、对比度、响应式（Figma 自身也不完美） | `Design.md` 明确要求 `focus-visible` 焦点环、`prefers-reduced-motion`、对比度底线、768px 移动布局、触控热区；设计 lint 有对比度/字阶/阴影规则；i18n 英/中；`impeccable-review.md` 发现并修复了“隐藏编辑器仍可聚焦”的 P1。缺口：没有正式 WCAG 2.2 AA 审计、没有读屏（VoiceOver/NVDA）验收、200% 缩放/Safari 未验收 | **部分** |

### 3.3 扩展 7 项（Figma 生态面）

| # | 能力域 | Figma 基线 | VOO 现状 | 状态 |
| :-- | --- | --- | --- | :-- |
| 13 | **页面 / 区块 / 组织** | Pages、Sections、文件内组织、标签页 | 页面列表支持重命名、复制、删除、排序与空态恢复；相机按页面保存/恢复；Section 节点与容器边界；文档标签页与每标签相机 | **已有** |
| 14 | **文件 / 工作区 / 版本历史** | 云端文件、团队项目、自动保存、命名版本、分支 | 本地工作区、项目封面、资源库、自动保存/草稿、命名版本历史、崩溃恢复、项目标签页。缺口：云端团队文件、分支/合并、跨设备版本库 | **部分** |
| 15 | **开发交付（Dev Mode）** | Dev Mode、Inspect、代码片段、Code Connect、状态/注释、Dev 资源 | Inspect 只读面板（几何/间距/样式/代码）、HTML/React/Tailwind 代码导出、`codegen/code_connect.js` 与 Agent 的 Code Connect 工具。缺口：完整 Dev Mode（状态、注释、Dev 资源、插件、代码片段管理） | **部分** |
| 16 | **演示（Slides）** | Figma Slides：编辑、演讲者视图、备注、转场、分享 | 演示文档模型、编辑器、查看器、备注、转场、PPTX/PDF 导出与 5 个浏览器套件（`presentation` 模块） | **已有** |
| 17 | **社区与资源** | Community：插件、Widgets、模板、文件、风格 | 创作者社区（Design Inspirations、Agent Skills、Prompts）、点赞/收藏/评论、设计板、模板、300+ 风格、工作区资源库 | **已有** |
| 18 | **团队 / 权限 / 开放 API** | 团队与组织、权限、REST API、Webhooks、Embed | 点对点分享密钥、房间安全、LAN loopback；没有团队/组织账户模型、权限系统、公开 REST API 或 Webhooks | **缺失** |
| 19 | **桌面 / 移动端** | 桌面应用、移动查看器/应用 | Electron 四平台 + Tauri macOS arm64；响应式 Web 编辑器；没有原生移动应用/查看器 | **部分** |

### 3.4 统计

| 状态 | 数量 | 条目 |
| --- | ---: | --- |
| **已有** | 5 | 评论、AI、页面/区块、演示、社区与资源 |
| **部分** | 10 | 画布、自动布局、组件变体、设计系统、协作、导入导出、无障碍、文件/工作区、开发交付、桌面/移动端 |
| **缺失** | 2 | 插件/Widgets、团队/权限/开放 API |
| **明显更差** | 2 | 原型、性能（大文档） |
| **合计** | **19** | 12 核心 + 7 扩展 |

> 三分类口径（把“明显更差”计入“部分”）：**已有 5 / 部分 12 / 缺失 2**。

### 3.5 读矩阵时的四个事实

1. **画布本身不弱，弱在规模**：功能面接近，真实 56k 图层文件的交互帧率是硬伤。
2. **`.fig` 是“能开”，不是“能无损迁移”**：导入器保留了大量视觉结果，但布局/约束/实例/变量/原型等语义丢失；这会直接影响 Figma 用户迁移。
3. **原型是骨架，不是 Figma 级原型**：2 种触发、5 种动作、没有 Smart Animate 和滚动。
4. **插件与团队云是结构性缺失**：不是补一个按钮，而是要补沙箱、API、权限、分发与后端；两周内只能做探针。

### 3.6 VOO 的相对优势（不要在 roadmap 中丢掉）

- **图像/像素处理**：调整、修饰、蒙版、AI 修复、抠图、超分、矢量化、BEN3，更接近 Affinity 人格。
- **多格式与代码出口**：PSD、HTML 导入/代码导出、PPTX、视频、SVG/PDF/PNG/JPEG/WebP、`.abr`，比 Figma 的出口面更宽（但保真度不一）。
- **本地优先 AI 与 Agent**：本地引擎、离线模型、MCP、CLI Agent、Design Bots，不依赖云端账户。
- **桌面 + Web + 扩展**：Electron/Tauri/Web/Chrome/MCP，部署形态更灵活。

路线图应补齐 Figma 的短板，而不是把上述优势削平。

---

## 4. 差距排序（用户影响 × 实现成本）

### 4.1 方法

- **用户影响 I（1–5）**：不做会不会阻塞核心任务、导致迁移失败或流失；参考证据中的真实失败，而非功能数量。
- **实现成本 C（1–5）**：工程复杂度 + 回归面 + 外部依赖（硬件/后端/私有 fixture）。
- **排序规则**：先按 I 降序（影响大者优先），同一 I 内按 `I/C`（性价比）降序；`I/C` 只用于同影响层，不拿“便宜的小事”压过 P0。
- **两周可行性**：`C≤3` 可在两周内交付可验收切片；`C≥4` 两周内只承诺“基线 + 首批收益 + 验收口径”，不承诺完全闭环。

### 4.2 差距清单与评分

| ID | 差距 | 证据锚点 | I | C | I/C | 两周判断 |
| :-- | --- | --- | ---: | ---: | ---: | --- |
| G01 | 大文档性能与 `.fig` 打开/交互 | `figma-import-audit.md` 0.52–1.26 rAF/s；`quality-progress.md` 20k 门禁 | 5 | 5 | 1.00 | P0：跨两周，先基线后首批收益 |
| G02 | `.fig` 双向保真与零静默丢失 | 导入审计的 12 类属性丢失；`figma/` 源码 | 5 | 5 | 1.00 | P0：跨两周，先 6 类关键字段 |
| G03 | 原型交互深度 | `prototype_model.js`：2 触发 / 5 动作 / 无 Smart Animate | 4 | 3 | 1.33 | P1：两周可交付 v2 切片 |
| G04 | 团队组件库发布/消费/更新 | 没有 library/publish 代码；样式/变量/组件已有 | 4 | 4 | 1.00 | P1：两周可交付 v0 |
| G05 | 插件/Widget 生态 | 无插件运行时；有 MCP/Agent 替代面 | 4 | 5 | 0.80 | 探针：RFC + demo，不上线 |
| G06 | 协作规模化：Follow Mode、权限、通知 | `collab/` 无 follow；无团队模型 | 4 | 4 | 1.00 | 后续；两周内可做 Follow Mode 小切片 |
| G07 | 无障碍门禁 | `impeccable-review.md` P1；无 WCAG/读屏验收 | 4 | 2 | 2.00 | P1：两周可门禁化 |
| G08 | 自动布局 Grid 模式 | `auto-layout-*` 无 grid；布局网格已有 | 3 | 2 | 1.50 | Stretch：两周可做 Grid |
| G09 | Dev Mode 深化 | Inspect + Code Connect 已有；无状态/注释/Dev 资源 | 3 | 3 | 1.00 | 后续 |
| G10 | 团队/开放 API | 无 REST API/Webhooks/团队模型 | 3 | 5 | 0.60 | 后续（需后端） |
| G11 | 移动端查看/应用 | 响应式 Web；无原生移动端 | 3 | 4 | 0.75 | 后续 |
| G12 | 文本排版深度（OpenType/RTL/变量字体/富文本 run） | `text` 模块登记 12 能力；`remaining` 明确列为未验收 | 3 | 4 | 0.75 | 后续 |
| G13 | 团队文件/版本历史/分支 | 本地版本历史；无分支 | 3 | 3 | 1.00 | 后续 |
| G14 | Figma 手感回归（已知 FAIL/PARTIAL） | `figma-feel-matrix.md` 2 FAIL + 2 PARTIAL | 3 | 1 | 3.00 | **立即修**（2 天） |

> `figma-feel-matrix.md` 的 4 项虽小，但是“专业手感”的直接证据，且成本最低，因此在两周路线图里作为 R0 先做，不与 P0 抢资源。

### 4.3 Top 5（按上述规则）

1. **G01 大文档性能**（I=5）
2. **G02 `.fig` 保真**（I=5）
3. **G07 无障碍门禁**（I=4，I/C=2.0，最高性价比）
4. **G03 原型交互深度**（I=4，I/C=1.33）
5. **G04 组件库发布 v0**（I=4，I/C=1.0；与 G06 同分，选 G04 因为它是设计系统的结构性前置）

第 6 位：G06 协作规模化。G05 插件生态排在第 7，但战略上必须保留探针，否则永远不会有生态。

---

## 5. 两周路线图

### 5.1 原则

- **先测后改**：性能与 `.fig` 保真都先建立可重复基线，再改代码；否则无法判断收益。
- **一条主干**：每个工作流只设一个 owner 角色，其他人作为 reviewer，不并行改同一片。
- **可验收切片**：两周结束必须能跑一条命令或一个 e2e，而不是“完成了 60%”。
- **不掩盖**：没做到就写进“未完成”，不用“部分通过”包装。

### 5.2 第 1 周

#### R0（2 天）Figma 手感回归包

- **目标**：把 `figma-feel-matrix.md` 的 4 个未闭环项清零。
- **范围**：
  1. `canvas-double-click`：双击进入文本编辑时 `textarea[aria-label="title"]` 必须在 30s 内可见；
  2. Inspector Opacity spinbutton 缺失；
  3. Appearance Opacity range slider 拖动后的撤销必须回到拖动前值；
  4. Alt 测距与图层/画布双向 hover 的直接浏览器断言。
- **验收标准**：同一矩阵 11 行全部 PASS（含原有 7 行不回归）；新增/修改的 e2e 在 Chromium 下稳定通过；不改设计 token。
- **负责人角色**：前端工程师（Inspector，owner）、画布交互工程师、QA（断言）。
- **依赖/风险**：滑块撤销牵涉历史合并，必须用“一个拖动 = 一个历史项”的断言，不能只测 UI。

#### R1（第 1 周起，跨两周）大文档性能与 `.fig` 交互基线

- **目标**：把“56k 图层打开后几乎不能平移/缩放”变成可量化、可回归的基线，并拿到首批收益。
- **范围**：固定私有 fixture（253MB `.fig`，本地保留 SHA-256，不入库）；生产构建；M4 Pro Metal Chromium 1440×1000；pan/zoom 各 64 个 wheel 事件；记录 rAF、最长停顿、导入时间、JS heap；优先攻击 mask compositing 与 ancestor frame clips（导入审计已指出约 21.6% / 8.6% CPU self-time），以及相机缓存复用。
- **验收标准（两周出口）**：
  - 平移 P95 ≥ **10 FPS**，缩放 P95 ≥ **5 FPS**（基线为 1.26 / 0.52 rAF/s 量级）；
  - 最长停顿 ≤ **1s**（基线 1.25/4.28s）；
  - 冷导入 ≤ **20s**（基线 17–31s，取同一环境同口径）；
  - JS heap ≤ **500MiB**；
  - 1k/5k/20k 合成场景的 30 FPS 门禁不回退。
  - **北极星（非两周承诺）**：50k 图层平移/缩放 ≥ 30 FPS。
- **负责人角色**：渲染/性能工程师（owner）、画布引擎工程师、QA（性能环境与记录）。
- **依赖/风险**：fixture 私有且大；不同 GPU/DPR 的数字不可平均；性能优化可能触及渲染正确性，必须用像素回归兜底。

#### R2（第 1 周起，跨两周）`.fig` 字段保留与“零静默丢失”

- **目标**：把“导入能看”升级为“迁移可信”：每一类丢失都有清单、有 warning、有保留率数字。
- **范围**：以导入审计的 12 类为清单；优先 6 类 P0：Auto Layout、Constraints、组件实例关系、Variables、Prototype interactions、Layout grids。导入器输出结构化 loss report；不可表达的字段在 UI 中提示，而不是静默丢弃。
- **验收标准（两周出口）**：
  - 6 类 P0 字段在 fixture 上的**保留率 ≥ 90%**，其中组件实例关系与 Auto Layout ≥ 95%；
  - **静默丢失 = 0**：每一个丢失的字段类别必须出现在 loss report 中；
  - `.voo` 保存/冷重开后，已保留字段 100% 保持；
  - `.fig` 导出前展示 per-format loss list（与 `docs/export-quality.md` 的“保存前提示”保持一致）。
  - 其余 6 类：保留率 ≥ 70% 或有明确“不可表达”说明。
- **负责人角色**：格式/导入导出工程师（owner）、渲染工程师、产品经理（loss list 与提示文案）。
- **依赖/风险**：私有 fixture 不能提交；Figma 语义与 VOO 场景模型不是一一对应（如实例展开），需要产品决策“保留关系 vs 烘焙结果”。

### 5.3 第 2 周

#### R3（第 1–2 周）无障碍门禁

- **目标**：把无障碍从“设计规范”变成“可执行门禁”。
- **范围**：5 个关键界面（欢迎、空编辑器、选中 Frame 的编辑器、评论、导出对话框）；键盘 Tab 顺序；隐藏层不可聚焦；`prefers-reduced-motion`；200% 缩放；对比度。
- **验收标准**：
  - axe-core critical/serious = **0**（5 个界面）；
  - 键盘：从欢迎页到画布、图层、Inspector、工具条、对话框，无隐藏焦点、无焦点陷阱；Esc 能关闭每个浮层；
  - 读屏 smoke：VoiceOver（macOS）与 NVDA（Windows，如有环境）各走通 3 条流程：打开/新建文档、绘制并选中并改属性、发一条评论；
  - `prefers-reduced-motion: reduce` 下无持续动画；200% 缩放无内容截断；
  - `npm run lint:design` 保持 clean。
- **负责人角色**：无障碍/前端工程师（owner）、QA、设计师（对比度与焦点视觉）。
- **依赖/风险**：真实辅助技术需要真机；CI 只能覆盖 axe + 键盘；读屏结果必须人工记录，不能自动化冒充。

#### R4（第 2 周）原型 v2

- **目标**：从“能点”升级到“能演示一个真实交互”。
- **范围**：
  - 触发：click、hover、drag、after delay、scroll（至少 5 种，替代/扩展现有 click/whilePress）；
  - 动作：navigate、overlay、back、close、openLink（保留现有）；
  - **Smart Animate**：匹配同 id/同名的图层，插值位置、尺寸、透明度、颜色（先做这 4 个属性）；
  - 预览：在现有 prototype runner/演示查看器中可用；交互随 `.voo` 保存/重开保持。
- **验收标准**：
  - 3 个示例流程的 e2e：悬停换态、300ms 后自动跳转、拖拽关闭 overlay；
  - Smart Animate 在 2 个 Frame 之间位置/透明度误差 ≤ 1px / ≤ 1%；
  - 保存 → 冷重开 → 交互和起始 Frame 100% 保持；
  - 现有 `prototype_model` 单测全绿，不破坏旧交互。
- **负责人角色**：原型/前端工程师（owner）、设计系统工程师（交互组件/变体状态）、QA。
- **依赖/风险**：Smart Animate 的匹配规则需要产品定义；滚动容器与现有画布滚动手势可能冲突。

#### R5（第 2 周）组件库发布 v0

- **目标**：让设计系统从“单文件”变成“可发布、可消费、可更新”。
- **范围**：从文档发布一个库（components + paint/text/effect styles + variables）；第二个文档消费；检测更新；覆盖/还原；脱离库；库缺失的可恢复状态。
- **验收标准**：
  - 发布 → 另一文档插入实例 → 修改主组件 → 更新 → 实例获得变更，且本地覆盖保留；
  - 版本号与变更列表可见；可以还原到上一版本；
  - 保存/冷重开后引用仍在；库文件丢失时提示可恢复，不崩溃；
  - 现有组件/变量/样式单测全绿。
- **负责人角色**：设计系统工程师（owner）、存储/文档工程师、前端工程师。
- **依赖/风险**：没有云端后端，v0 只能做本地/工作区库；不要把它伪装成 Figma 团队云库。

#### R6（第 2 周，探针）插件生态 RFC

- **目标**：决定“要不要做插件、以什么形态做”，而不是两周内上线市场。
- **范围**：沙箱模型（iframe/worker）、API 面（读文档、创建/修改节点、UI 面板、存储、网络策略）、manifest、权限、分发（本地/社区）；一个演示插件：读取选区、创建一个矩形 + 文本。
- **验收标准**：
  - RFC 文档：威胁模型、API 清单、权限、示例、与 MCP/Agent 扩展面的关系；
  - demo 插件在开发模式下运行，能读选区并创建节点；
  - 不进入生产菜单、不发布市场；
  - 结论三选一：继续/转向 MCP/放弃，并写明理由。
- **负责人角色**：架构师（owner）、产品经理、安全工程师。
- **依赖/风险**：插件沙箱与现有本地优先架构、MCP 扩展面可能重复；先做决策，不先做平台。

#### R7（Stretch，仅在 R0–R5 绿灯时）Auto Layout Grid

- **目标**：补上 Figma 的网格自动布局。
- **验收标准**：行列数、gap、子项跨列/跨行、hug/fixed/min/max 与现有 reflow 一致；3 个布局用例像素级回归；不破坏现有横纵布局。
- **负责人角色**：画布/布局工程师。

### 5.4 验收标准总表

| 项 | 两周出口（必须可测） | 负责人角色 |
| --- | --- | --- |
| R0 手感 | 11/11 PASS，0 回归 | 前端 Inspector + 画布交互 + QA |
| R1 性能 | pan ≥10 FPS、zoom ≥5 FPS、停顿 ≤1s、导入 ≤20s、heap ≤500MiB、20k 门禁不回退 | 渲染/性能 + 画布引擎 + QA |
| R2 `.fig` | 6 类 P0 保留率 ≥90%（其中 2 类 ≥95%）、静默丢失 0、保存重开 100% 保持 | 格式工程师 + 渲染 + PM |
| R3 无障碍 | axe 0 critical/serious、键盘全通、3 条读屏流程、减动效、200% 缩放 | 无障碍/前端 + QA + 设计 |
| R4 原型 | 5 触发、3 示例 e2e、Smart Animate 4 属性、保存重开保持 | 原型/前端 + 设计系统 + QA |
| R5 库 | 发布/消费/更新/还原/脱离/丢失恢复 6 条路径 | 设计系统 + 存储 + 前端 |
| R6 插件 RFC | RFC + demo 插件 + 三选一决策 | 架构师 + PM + 安全 |
| R7 Grid | 行列/gap/跨格/min-max + 3 个像素回归 | 画布/布局 |

### 5.5 负责人角色一览

| 角色 | 负责 |
| --- | --- |
| 产品经理（本文件） | 矩阵、优先级、验收口径、loss list 文案、决策记录 |
| 渲染/性能工程师 | 相机、缓存、裁剪/蒙版、FPS 基线 |
| 画布引擎工程师 | 场景模型、命中、布局、与性能的交叉 |
| 格式/导入导出工程师 | `.fig` 导入/导出、loss report、字段映射 |
| 设计系统工程师 | 组件/变体/属性、样式、变量、库 |
| 原型/前端工程师 | 交互模型、runner、预览 |
| 无障碍/前端工程师 | 焦点、ARIA、axe、读屏 |
| 存储/文档工程师 | `.voo` 序列化、版本、库引用 |
| 架构师 | 插件 RFC、沙箱与 API 边界 |
| 安全工程师 | 插件权限、网络策略、威胁模型 |
| QA | fixture、环境、断言、记录；不替工程改产品代码 |
| 设计师 | 对比度、焦点视觉、原型样例、Grid 用例 |

### 5.6 两周内明确不做

- 不做 Figma 式插件市场/Widget 运行时上线（只做 R6 探针）。
- 不做云端团队账户、组织权限、REST API、Webhooks（需要后端与运维）。
- 不做分支/合并（branching）。
- 不做原生移动应用/查看器。
- 不做 Smart Animate 的全属性（先 4 个：位置、尺寸、透明度、颜色）。
- 不做“为了矩阵好看”的状态调整；状态只随证据变化。
- 不合并 main、不强推、不部署。

### 5.7 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 性能与 `.fig` 导入相互耦合（实例展开、蒙版结构） | R1/R2 互相拖累 | 同一 fixture、同一环境、同一口径；先测后改；像素回归兜底 |
| 私有 fixture 不能入库 | 无法复现 | 本地保留 SHA-256、脚本、环境记录；报告只存脱敏数字 |
| `.fig` 语义与 VOO 模型不一一对应 | “保真”目标争议 | 产品经理定 loss list 与“关系 vs 烘焙”决策；先零静默丢失 |
| 无障碍依赖真实辅助技术 | CI 覆盖不足 | axe + 键盘自动化；VoiceOver/NVDA 人工记录，不冒充 |
| 原型/库跨模块 | 回归面大 | 复用现有单测 + e2e；一次只改一条主干 |
| 插件探针与 MCP 重复 | 方向错误 | RFC 必须给出“继续/转向 MCP/放弃”三选一 |
| 两周承诺过多 | 全部半成品 | R0–R5 为承诺，R6 探针，R7 仅绿灯后做；每周五复盘砍范围 |
| Figma 是移动目标 | 矩阵很快过时 | 每季度复核；状态变更必须附日期、提交与证据 |

---

## 6. 度量与门禁

### 6.1 每周看板

| 指标 | 目标 | 来源 |
| --- | --- | --- |
| 矩阵状态变化 | 只随证据变化；本季度净减少“明显更差/缺失” | 本文件 diff |
| 大文档 pan/zoom FPS、最长停顿、导入时间、heap | R1 门槛 | 性能脚本 + 原始 JSON |
| `.fig` 字段保留率、静默丢失数 | 6 类 ≥90%，静默丢失 0 | loss report + fixture 脚本 |
| axe critical/serious、键盘流程、读屏流程 | 0 / 全通 / 3 条 | e2e + 人工记录 |
| 原型 e2e、库路径 | 3 条 / 6 条 | 新套件 |
| 全量单测、设计 lint、模块目录 | 不新增失败；跳过项有记录 | 门禁命令 |
| 浏览器套件 | 155 个登记套件按环境分类执行 | 模块目录 |

### 6.2 门禁命令（来自仓库文档）

```bash
npm test                          # 单元测试（vitest）
npm run lint:design               # 设计 token / 视觉语言门禁
node scripts/editor-checks.mjs --check   # 模块目录有效性
npm run test:e2e:fps              # 浏览器 FPS 门禁（硬件/场景需说明）
node scripts/verify-editor-release.mjs   # 干净提交的发布验证
```

原则：**不把 CI 通过当成产品级通过**。原生、硬件、外部服务、辅助技术、真机输入要单独记录。

---

## 7. Top 3 详细规格

本节把 §5 的 R1 / R2 / R3 展开为可执行规格。每条包含：问题、目标指标、验收测试、依赖、负责人角色与粗略规模。规模用 T 恤码 + 人日区间，假设 1 名资深工程师；阈值是**产品目标**，启动时需与工程确认。所有数字都带口径，不用“更快”“更好”这类不可测的词。

### 7.1 R1 大文档性能与 `.fig` 交互

#### 问题

- **实测失败**：253MB `.fig`、56,431 个输出图层，Metal 下平移 1.26、缩放 0.52 次 rAF/秒，最长停顿 1.25 / 4.28s，导入 17–31s，JS heap ~368.5MB（`docs/audits/figma-import-audit.md`）。
- **不是相机数学问题**：20k 合成场景已通过 30 FPS 门禁（最低 36.20 FPS），命中测试从 ~10.5ms 降到 ~39µs。真实文件的瓶颈在**合成与重绘**：审计的 CPU self-time 指向 mask compositing（~21.6%）、ancestor frame clips（~8.6%）以及大量 Canvas2D state/draw/readback。
- **用户影响**：一个 Figma 用户打开真实文件后的第一印象是“应用坏了”。这不是打磨项，而是迁移漏斗的第一道门。
- **为什么现在**：`.fig` 导入是产品招牌；没有可交互的大文件，招牌能力无法交付。

#### 范围

**做**：私有 fixture 与可重复基线；相机/瓦片缓存复用；蒙版与祖先 Frame 裁剪的剔除/缓存；手势期间的渐进式绘制；导入阶段计时；内存预算；回归门禁。

**不做**：GPUI 原生重写、WASM 引擎转正、整套场景图重设计、多人协作性能。

#### 目标指标

| 指标 | 基线 | 两周出口 | 拉伸 | 口径 |
| --- | ---: | ---: | ---: | --- |
| 平移 P95 | ~1.26 rAF/s | **≥10 FPS** | ≥20 FPS | 64 个 wheel 事件内的 rAF 间隔，P50/P95/max |
| 缩放 P95 | ~0.52 rAF/s | **≥5 FPS** | ≥10 FPS | 同上，缩放序列 |
| 最长停顿 | 4.28s | **≤1s** | ≤500ms | 手势内最大 rAF 间隔 |
| 冷导入 | 17–31s | **≤20s** | ≤12s | 打开文件到首个可交互帧 |
| JS heap | ~368.5MB | **≤500MB** | ≤400MB | 导入后 + 2 次手势 |
| 20k 合成门禁 | 通过 | **不回退** | 不回退 | `npm run test:e2e:fps` |

**北极星（非两周承诺）**：50k 图层平移/缩放 ≥30 FPS。

测量环境必须写进报告：机器、GPU、DPR、窗口尺寸、构建提交、fixture SHA-256。不同 GPU/DPR 的数字不可平均（与 `docs/performance/README.md` 的口径一致）。

#### 验收测试

- **AT1 可复现 fixture**：私有 `.fig` 不入库；仓库只保留 SHA-256、加载脚本、环境说明。任何人拿到原文件都能复跑。
- **AT2 自动基线**：一条命令输出 JSON（P50/P95/max rAF、最长停顿、导入时间、heap、分阶段耗时），并在 CI/硬件机可重放；失败时保留 trace。
- **AT3 回归门禁**：任一项比基线劣化 >10% 或未达绝对门槛即失败；性能数字与提交绑定。
- **AT4 视觉回归**：5 个代表画面在优化前后像素差（通道差 >8）≤0.1%，或 SSIM ≥0.995。
- **AT5 正确性**：现有画布/单测套件全绿；无 OOM；fixture 保存/重开后节点数与画面一致。
- **AT6 合成门禁**：20k 场景的 pan/zoom/drag 仍 ≥30 FPS。
- **AT7 人工 soak**：在 fixture 上连续平移/缩放/拖拽/编辑 5 分钟，无 >1s 停顿、无崩溃。

#### 依赖

- 私有 fixture 与一台 M4 Pro Metal（或同级）硬件；带 GPU 的无头 Chromium；CPU profile / GPU trace 工具。
- 现有画布 FPS 工具链、瓦片/裁剪缓存、位图缓存与像素对照工具。
- QA 的环境记录与基线归档；产品经理对门槛签字；渲染正确性的像素基线。
- 跨团队：画布引擎（裁剪/蒙版语义）、存储/文档（fixture 加载）、QA（环境与断言）。

#### 负责人角色与规模

- **负责人（accountable）**：渲染/性能工程师。
- **协作**：画布引擎工程师、QA、产品经理。
- **规模**：两周出口 **L，约 8–12 人日**（harness 2–3d、profile 2d、缓存复用 3d、蒙版/裁剪 3–4d、回归 2d）；北极星 **XL，4–6 周以上**。
- **信心**：harness 高；两周 10 FPS 门槛中低（取决于蒙版/裁剪的收益）；30 FPS 北极星低。

### 7.2 R2 `.fig` 双向保真与“零静默丢失”

#### 问题

- **语义丢失**：同一份真实文件上，Locked 197、Rotation 1,617 未保留、Auto Layout 1,286、Constraints 13,209、独立圆角/平滑 115/24、关闭裁剪的 Frame 3,145、非居中描边/虚线 604/56、文字装饰/垂直对齐/富文本 run 47/78/116、组件实例 985 被展开、变量集合/变量 4/5 被错误映射、图片裁剪 223、同类型多重阴影 94、原型交互 194、导出设置 1,105、布局网格 8（`docs/audits/figma-import-audit.md`）。
- **静默丢失**：警告没有覆盖上表的每一类。用户保存后才发现“看起来一样，其实不能编辑”。
- **双向**：导入有审计，导出的 loss list 还没有同等深度；`.fig` 写出的字段编号/类型必须与 Figma 兼容。
- **用户影响**：决定 Figma 用户是否敢把文件迁进来。能看不能改，等于迁移失败。

#### 范围

**做**：属性普查与记分板；结构化 loss report；6 类 P0 字段（Auto Layout、Constraints、组件实例关系、Variables、Prototype interactions、Layout grids）；`.voo` 保存/冷重开；`.fig` 导出前 loss list；导入/导出的提示 UI。

**不做**：每一个冷门字段、Figma REST JSON、`.jam`、字体子集化（另属导出质量）。

#### 目标指标

| 指标 | 两周出口 | 六周出口 | 口径 |
| --- | ---: | ---: | --- |
| 静默丢失 | **0** | 0 | 每个丢失类别必须出现在 loss report |
| P0 字段保留率 | 3 类 ≥90% | 6 类 ≥90%，其中实例关系/Auto Layout ≥95% | 按源记录计数，排除实例展开的重复 |
| 保存/冷重开 | 已保留字段 100% 保持 | 100% | 字段级比较 |
| 导出再导入 | 导出类别 ≥90% 保留 | 同上 | `.fig` → `.voo` → `.fig` → `.voo` |
| 节点数 | ±1% | ±1% | 导入前后 |
| 文字内容 | 100% | 100% | 逐字比较 |
| 视觉差 | 5 个画面，Δ>8 的像素 ≤2% | ≤1% | 与 Figma 参考渲染或源合成图比 |
| 导入耗时 | 不比 R1 基线劣化 >10% | 同上 | 同环境 |

> **口径修订建议**：§5 原定“两周 6 类 ≥90%”。按当前证据细化后，在 1 名格式工程师 + 1 名渲染工程师的配置下，两周现实范围是 **普查 + loss report + 3 类**；6 类需要 4–6 周或 3 名工程师并行。若坚持两周 6 类，需要加人；否则建议把两周出口改为 3 类，并在六周出口保留 6 类。

#### 验收测试

- **AT1 属性普查/记分板**：对真实 kit 逐类打印“源记录数 / 保留 / 近似 / 不支持”，像同行的 kit fidelity scoreboard 一样用 Figma 存储的数据做 oracle，运行时不需要 Figma。
- **AT2 loss report 契约**：JSON schema + golden 样例（不含私有内容）；每类状态为 preserved / approximated / unsupported，并带原因与用户提示。
- **AT3 零静默丢失**：任何类别从 preserved 变为其他状态而报告没有条目，测试失败。
- **AT4 往返**：导入 → 存 `.voo` → 冷重开 → 字段级比较；导入 → 导出 `.fig` → 再导入 → 再比较。
- **AT5 UI**：导入后与导出前显示可关闭的摘要（保留/近似/不支持数量 + “这意味着什么”），不阻塞主流程。
- **AT6 既有回归**：Figma 单测（审计记录 17 文件/135 断言）与 `figma-import-fidelity` e2e 全绿。
- **AT7 人工**：打开 fixture，修改一个已保留字段，保存/重开，确认值仍在。
- **AT8 性能护栏**：导入耗时在 R1 预算内。

#### 依赖

- 私有 fixture；`src/canvas/figma/` 读写器；场景模型对缺失语义的支持（Auto Layout、约束、变量、原型、布局网格）；loss report 的 UI 与存储；QA。
- **产品决策**：实例“保留关系”还是“烘焙展开”；哪些字段标 unsupported；导出 loss list 的文案。
- **外部**：Figma 文件格式无公开规范且会演进；同行也仍在修 `.fig` 保存问题（其 README 的 known issue #834），不能把任何单一实现当 oracle。

#### 负责人角色与规模

- **负责人**：格式/导入导出工程师。
- **协作**：渲染工程师、产品经理（loss 政策）、QA。
- **规模**：整体 **XL，约 25–40 人日**（普查 2–3d、loss report 3d、每类保留 2–5d × 6、往返测试 3d、UI 2d）；两周切片 **8–10 人日**。
- **信心**：普查/loss report 高；Locked/Rotation/圆角类高；实例关系与变量类低。

### 7.3 R3 无障碍门禁

#### 问题

- **规范有，验收没有**：`Design.md` 已要求焦点环、减动效、对比度底线、移动断点与触控热区，但当前没有 WCAG 审计、没有读屏验收。
- **证据**：`docs/audits/impeccable-review.md` 通过临时审查才发现“隐藏编辑器仍可聚焦”的 P1（已修复）；这正说明需要门禁而不是一次性审查。
- **用户影响**：键盘用户、低视力用户、读屏用户是专业工具的真实用户群；也是团队采购的常见要求。

#### 范围

5 个关键界面：欢迎、空编辑器、选中 Frame 的编辑器、评论、导出对话框。覆盖键盘顺序、隐藏层不可聚焦、浮层焦点返还、ARIA、对比度、减动效、200% 缩放、axe 自动检查、VoiceOver/NVDA smoke。

**不做**：完整 WCAG 认证、移动读屏、Safari/Firefox 全矩阵、第三方登录/支付页面。

#### 目标指标

| 指标 | 目标 | 口径 |
| --- | ---: | --- |
| axe critical/serious | **0** | 5 个界面 |
| axe moderate | ≤10 且有 issue 记录 | 同上 |
| 键盘主任务 | 100% 可达 | Tab/Shift+Tab/Enter/Esc/方向键 |
| 焦点陷阱 / 隐藏可聚焦 | 0 / 0 | `inert`/`aria-hidden` 内不得有可聚焦后代 |
| 浮层关闭后焦点 | 100% 回到触发元素 | 每个 dialog/menu/popover |
| 读屏流程 | 3 条通过（VoiceOver + NVDA） | 打开/新建、绘制/选中/改属性、发评论 |
| 文本对比度 | 正文 ≥4.5:1，大字 ≥3:1 | 现有 token + 关键界面 |
| 非文本对比度 | ≥3:1 | 焦点环、图标、边界 |
| 减动效 | 无持续动画 | `prefers-reduced-motion: reduce` |
| 200% 缩放 | 无横向滚动、无主操作截断 | 1440×900 等效 |
| 设计 lint | 不回退 | `npm run lint:design` |

#### 验收测试

- **AT1 axe harness**：5 个 fixture，critical/serious 即失败；结果进发布报告。
- **AT2 键盘 e2e**：Tab 顺序快照、隐藏焦点断言（复用 `impeccable-polish` 的方法）、每个浮层 Esc 关闭且焦点返还。
- **AT3 读屏脚本**：VoiceOver（macOS）与 NVDA（Windows）各跑 3 条流程，记录命令、实际朗读、问题；不通过就带 issue 链接。
- **AT4 对比度快照**：token 与关键界面，失败给最小修复建议。
- **AT5 减动效 + 200% 缩放**：e2e 断言。
- **AT6 发布门禁**：无障碍清单进入发布报告；已知失败必须有 issue，不允许“部分通过”。

#### 依赖

- Playwright + axe-core；macOS/Windows 真机（读屏）；设计 token 与 i18n；各组件 owner；QA 时间；设计师对焦点视觉与对比度的确认。
- 现有 `tests/e2e/impeccable-polish.e2e.mjs` 可复用；同行的 “Check designs”（低对比度、未绑定颜色）可作为检查项输入。

#### 负责人角色与规模

- **负责人**：无障碍/前端工程师。
- **协作**：QA、设计师、组件 owner。
- **规模**：**M，约 8–12 人日**（harness 2d、修复 4–6d、读屏脚本 2d、分诊 2d）。完整 WCAG 审计另算 **L，4–6 周**。
- **信心**：axe/键盘 高；读屏流程 中（取决于环境）。

---

## 8. 第二同行基准：DESIGN:OS Studio

### 8.1 方法与边界

- **来源**：`jangtrinh/design-os-studio` 的 GitHub README，`main` 分支，2026-12-09 抓取；954 行 / 104,464 字节；SHA-256 `1487ce410a2d3caaedaba2e1a0f1e35f12c36865ffe535a9ef9f14b3f83e63d7`。
- **只读 README**：本基准没有运行该产品、没有读源码、没有做逐项实测。所有“同行能力”都是其 README 的自述，不是本文件的独立验证。
- **许可证**：PolyForm Shield 1.0.0，source-available，**不是 OSI 意义上的 open source**。我们只借**产品思路与交互模式**，不复制代码、文本或资产；任何代码级参考都需要法务审查，本文件不做。
- **同行也有短板**：其 README 明确没有实时云端多人协作与企业云管理；`.fig` 保存有 known issue #834；Windows/Linux 包未在发布前验证；macOS 应用为 ad-hoc 签名。因此它不是 `.fig` 写入或协作的 oracle。
- **它的定位**：Rust + wgpu 原生画布（tiny-skia CPU 渲染）、直接读写 `.fig`、本地 MCP server、可跑用户自己 CLI 的 Agents 面板、8 语言 Dev Mode codegen、声明式 NodeSpec、无头截图 + SSIM diff、变量/模式、Multi-Edit。

### 8.2 同行优势与“VOO 该借什么”

| ID | 同行优势（README 证据） | 为什么 VOO 要借 | 映射到 | 优先级 | 规模提示 |
| :-- | --- | --- | --- | :-- | :-- |
| B1 | 原生 GPU 画布 + 空闲帧复用（20s 空闲 0.01s CPU）+ 2048 单元空间索引 + 共享几何缓存；336MB / 207,601 节点可打开 | 大文档是 VOO 最大硬伤；架构思路（视口索引、共享网格、不重绘）可直接验证，但**它给的是空闲 CPU 与节点规模，不是平移 FPS**，不能直接比较 | **R1** | **P0** | L |
| B2 | `.fig` 直接读写（容器 v106）、页面懒加载、未打开页面保存不丢、用 Figma 存储数据做保真记分板 | VOO 的 `.fig` 语义丢失是迁移阻塞；记分板方法正是 R2 的 AT1 | **R2** | **P0** | L |
| B3 | 无头截图（GPU/CPU）+ `designos-diff`（SSIM、抗锯齿感知、阈值退出码） | R1/R2/R3 都需要可重复的视觉证据；VOO 有 Playwright 像素测试，但缺统一 CLI 与 SSIM 门禁 | **R1/R2/R3 的验收工具** | **P0** | S–M |
| B4 | Agents 面板：真实 PTY + vt100 终端跑用户自己的 CLI（Claude/Codex/Grok/Antigravity/Gemini/自定义），会话按文件持久，选区 chip、@ 图层/页面/组件/变量/样式，每轮 receipt，**Keep/Revert 一步撤销**，停止单个/全部，审批模式 Ask / Ask when risky / Skip permissions | VOO 已有 Agent 面板、CLI agents 与 undo/redo 同步；缺的是“可审阅、可回滚、可授权”的信任闭环。这是 VOO 的相对优势区，补上 UX 比 Figma 对齐更值 | **新增 R8**（Agent 变更审阅与审批模式） | **P1** | M |
| B5 | MCP 39 个类型化工具：风险等级/注解、`apply_batch` 原子事务 + `dry_run` + `idempotency_key`、`lint`/`lint_fix`、XPath 查询、`get_design_context`（代码 + Dev hints + 截图）、`get_app_state`、评论 CRUD、`error_kind`、`LOOP_SUSPECTED` | VOO 有 MCP server 与大量 Agent 工具；可借的是**工具契约的可靠性/可观测性**，降低 Agent 误操作与重复调用 | **新增 R9**（MCP 工具契约加固） | **P1** | M |
| B6 | Dev Mode：8 语言 codegen（CSS/Tailwind/React/SwiftUI/UIKit/Compose/Android XML/HTML）、CSS box-model、解析后的变量、dev status/annotations/dev links、Code Connect stub | VOO 只有 Inspect + HTML/React/Tailwind 代码导出；原生端 codegen 与 Dev Mode 状态是开发交付缺口 | **#15 开发交付**（扩展矩阵） | **P2** | M |
| B7 | 声明式 NodeSpec JSON：`--apply-spec` 应用、`designos_export_spec` 导出、Auto-Layout 5.0 求解 | VOO 的 Agent 直接调用画布工具；声明式 spec 可 diff、可回放、可测试，适合作为 Agent 与文档之间的稳定契约 | **新增 R10**（NodeSpec 契约，P2）或并入 R2 往返 | **P2** | M |
| B8 | 变量：集合/模式、Frame 按集合固定模式、extended collections（父/覆盖）、DTCG + Figma JSON 导入导出、别名、效果/尺寸/字体/动效绑定 | VOO 变量 v2 已有集合/模式/绑定，但别名/作用域/代码语法/Auto Layout 绑定明确 Deferred；DTCG 是行业标准 | **R5** + **#4 设计系统** | **P1** | M |
| B9 | 库：本地/已启用库、pinned/latest、`update_available`、New/Changed 标签、disabled、扩展集合发布 | VOO 的 R5 正是要做库；这给出最小信息架构与更新语义 | **R5** | **P1** | M |
| B10 | “Check designs”：低对比度、未绑定颜色、脱离样式/实例、硬编码数字匹配变量、逐项 Fix / Fix all、实例内部审计 | 可直接并入 R3 的对比度检查与 R5 的库治理；把“检查”变成“可修复工作流” | **R3 + R5** | **P1** | S–M |
| B11 | Multi-Edit（Q）：跨 Frame/变体按“名称 + 类型”选中匹配层，批量编辑 | VOO 有组件/变体与样式；批量一致性编辑是设计系统日常。需先核对 VOO 是否已有等价入口 | **#3 组件变体 / #4 设计系统** | **P2** | S–M |
| B12 | 统一无头 CLI：`--inspect-json`、`--export-fig`、`--scan-design-system`、`--codegen`、`--apply-spec`、`--screenshot`、`--comments-json`、`--import/export-variables` | VOO 有脚本与 MCP，但缺面向 Agent/CI 的统一文件工作流；也是 R1/R2/R3 自动化的载体 | **R1/R2/R3 工具链** + **#15** | **P1** | M |
| B13 | 插件入口 / 本地插件（README 提到 Plugins rail、插件从 GitHub 下载与 manifest） | VOO 的 R6 正是插件探针；同行先例降低不确定性，但不改变“先 RFC 后平台”的顺序 | **R6** | **P2** | M |
| B14 | 评论经 MCP：list/add/reply/resolve | VOO 有评论模型；让 Agent 读写评论是低成本增强 | **#7 评论** | **P2** | S |

### 8.3 不建议借的

- **原生 Rust/wgpu 技术栈整体重写**：VOO 是 Electron/React/Skia 的多平台产品；借“索引、帧复用、共享几何、LOD”的思路即可，GPUI 原型是独立实验，不应被这次基准绑架。
- **把它的 `.fig` 保存当 oracle**：其 README 自己列出 known issue #834（编号列表格式、实例上的继承/变量绑定 paint 被写成固定值）。
- **它的协作/云模型**：其 README 明确没有实时多人协作与云管理；VOO 的 WebRTC 协作在这一维度反而领先。
- **它的许可证与代码**：PolyForm Shield 非竞争条款；只借模式，不复制实现。
- **它的 8 语言 codegen 全量**：VOO 的代码出口以 Web 为主，SwiftUI/UIKit/Compose/Android XML 是 P2，不是两周目标。
- **它的发布节奏与版本号叙事**：VOO 需要的是可复验的门禁，不是功能条目数量。

### 8.4 对现有两周路线图的影响

1. **不变**：R1、R2、R3 仍是 Top 3。B1/B2/B3 只是加强它们的验收方式。
2. **R1 增加**：把 B3 的“无头截图 + SSIM diff”作为 AT 工具，不单独立项；把 B1 的“空闲不重绘 / 共享几何”作为优化假设，而不是直接照搬架构。
3. **R2 增加**：把 B2 的“保真记分板”写进 AT1；把“未打开页面不丢”加入往返测试。
4. **R3 增加**：把 B10 的对比度/未绑定颜色检查并入 axe 之外的设计检查。
5. **R5 增加**：B8（DTCG/Figma JSON、别名、extended collections）与 B9（库更新状态）。
6. **R6 引用**：B13 作为插件 manifest 的先例，但仍只做 RFC。
7. **新增 P1（下一冲刺候选）**：R8（Agent 变更审阅 + 审批模式）与 R9（MCP 契约加固）。两项都与 VOO 的 Agent 优势协同，且比追赶 Figma 的原型/插件更便宜。
8. **P2 backlog**：R10 NodeSpec、Dev Mode 原生语言、Multi-Edit、MCP 评论。

### 8.5 一句话结论

这个同行最值得 VOO 借的不是功能数量，而是**证明文化**：保真记分板、无头视觉 diff、Agent 变更 receipt 与单步回滚、带风险等级的类型化 MCP 工具。这些相对便宜、可测，且正好补在 R1/R2/R3 的验收和 R8/R9 的信任层上。

---

## 9. 附录

### A. 证据索引（本文件用到的主要锚点）

| 结论 | 证据 |
| --- | --- |
| 13 模块 / 199 能力 / 155 套件 / 12 独立检查 | `scripts/editor-module-catalog.mjs`（本提交） |
| 20k 图层 30 FPS 门禁、36.20 FPS 最低读数 | `docs/quality-progress.md`（2026-12-02 条目） |
| 大 `.fig` 平移 1.26 / 缩放 0.52 rAF/s、停顿 4.28s、导入 17–31s、heap 368.5MB | `docs/audits/figma-import-audit.md` |
| `.fig` 属性丢失：Auto Layout 1,286、Constraints 13,209、Instances 985、Variables 4 集合/5 变量、Prototype 194、Layout grids 8 | 同上 |
| 原型仅 click/whilePress、5 种动作、6 种转场 | `src/canvas/editor/prototype_model.js` |
| 变量集合/模式、别名/作用域/代码语法 Deferred | `src/canvas/editor/scene_variables.js` |
| 样式仅 paint/text/effect | `src/canvas/editor/scene_styles.js` |
| Auto Layout 有 wrap/min-max/space-between，无 grid | `src/canvas/editor/auto-layout-values.js`、`auto-layout-reflow.js` |
| 组件 4 类属性、变体组 | `component_properties.js`、`component_variants.js` |
| 协作 WebRTC、presence、光标、合并、本地撤销 | `src/canvas/collab/` |
| 评论线程、回复、解决、提及 | `src/canvas/comments/comment_model.js` |
| Figma 手感 7 PASS / 2 PARTIAL / 2 FAIL | `docs/audits/figma-feel-matrix.md` |
| 隐藏焦点 P1 已修复 | `docs/audits/impeccable-review.md` |
| 导出格式与保真限制 | `docs/export-quality.md` |
| 页面/区块/相机 | `docs/pages-artboards.md` |
| 面板类型矩阵 | `docs/properties-panel.md` |
| 设计系统与签名系统 | `docs/design-systems.md` |
| 资源库 | `docs/editor-resources.md` |
| Agent/MCP | `docs/agents.md`、`docs/mcp-server.md` |
| beta.8 实机 QA 5,366 通过 / 4 跳过 | `docs/archive/QA-REPORT-beta8.md` |
| qa3 历史保存丢节点 | `docs/audits/qa3-round3.md` |

### B. 状态统计明细

```
已有 (5):      #7 评论, #9 AI, #13 页面/区块, #16 演示, #17 社区与资源
部分 (10):     #1 画布, #2 自动布局, #3 组件变体, #4 设计系统, #6 协作,
               #10 导入导出, #12 无障碍, #14 文件/工作区, #15 开发交付, #19 桌面/移动端
缺失 (2):      #8 插件/Widgets, #18 团队/权限/开放 API
明显更差 (2):  #5 原型, #11 性能（大文档）
合计: 19
三分类口径: 已有 5 / 部分 12 / 缺失 2
```

### C. 维护规则

- 状态只在有**证据**时变化：附日期、提交号、命令或报告路径。
- 新增能力行时，必须同时写“Figma 基线、VOO 现状、状态、证据”。
- 历史审计不继承：引用时保留其日期/硬件/范围。
- 同行基准只依据其 README 的抓取日期与 SHA-256；README 自述不等于实测，不能升级为“已验证”。
- 每季度复核一次；Figma 产品在变，矩阵不是永久结论。
