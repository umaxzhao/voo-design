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
| B3 | 无头截图（GPU/CPU）+ `designos-diff`（SSIM、抗锯齿感知、阈值退出码） | R1/R2/R3 都需要可重复的视觉证据；VOO 有 Playwright 像素测试，但缺统一 CLI 与 SSIM 门禁 | **R8**（可视化证据链；服务于 R1/R2/R3） | **P0** | S–M |
| B4 | Agents 面板：真实 PTY + vt100 终端跑用户自己的 CLI（Claude/Codex/Grok/Antigravity/Gemini/自定义），会话按文件持久，选区 chip、@ 图层/页面/组件/变量/样式，每轮 receipt，**Keep/Revert 一步撤销**，停止单个/全部，审批模式 Ask / Ask when risky / Skip permissions | VOO 已有 Agent 面板、CLI agents 与 undo/redo 同步；缺的是“可审阅、可回滚、可授权”的信任闭环。这是 VOO 的相对优势区，补上 UX 比 Figma 对齐更值 | **新增 R9**（Agent 变更审阅与审批模式） | **P1** | M |
| B5 | MCP 39 个类型化工具：风险等级/注解、`apply_batch` 原子事务 + `dry_run` + `idempotency_key`、`lint`/`lint_fix`、XPath 查询、`get_design_context`（代码 + Dev hints + 截图）、`get_app_state`、评论 CRUD、`error_kind`、`LOOP_SUSPECTED` | VOO 有 MCP server 与大量 Agent 工具；可借的是**工具契约的可靠性/可观测性**，降低 Agent 误操作与重复调用 | **新增 R10**（MCP 工具契约加固） | **P1** | M |
| B6 | Dev Mode：8 语言 codegen（CSS/Tailwind/React/SwiftUI/UIKit/Compose/Android XML/HTML）、CSS box-model、解析后的变量、dev status/annotations/dev links、Code Connect stub | VOO 只有 Inspect + HTML/React/Tailwind 代码导出；原生端 codegen 与 Dev Mode 状态是开发交付缺口 | **#15 开发交付**（扩展矩阵） | **P2** | M |
| B7 | 声明式 NodeSpec JSON：`--apply-spec` 应用、`designos_export_spec` 导出、Auto-Layout 5.0 求解 | VOO 的 Agent 直接调用画布工具；声明式 spec 可 diff、可回放、可测试，适合作为 Agent 与文档之间的稳定契约 | **新增 R11**（NodeSpec 契约，P2）或并入 R2 往返 | **P2** | M |
| B8 | 变量：集合/模式、Frame 按集合固定模式、extended collections（父/覆盖）、DTCG + Figma JSON 导入导出、别名、效果/尺寸/字体/动效绑定 | VOO 变量 v2 已有集合/模式/绑定，但别名/作用域/代码语法/Auto Layout 绑定明确 Deferred；DTCG 是行业标准 | **R5** + **#4 设计系统** | **P1** | M |
| B9 | 库：本地/已启用库、pinned/latest、`update_available`、New/Changed 标签、disabled、扩展集合发布 | VOO 的 R5 正是要做库；这给出最小信息架构与更新语义 | **R5** | **P1** | M |
| B10 | “Check designs”：低对比度、未绑定颜色、脱离样式/实例、硬编码数字匹配变量、逐项 Fix / Fix all、实例内部审计 | 可直接并入 R3 的对比度检查与 R5 的库治理；把“检查”变成“可修复工作流” | **R3 + R5** | **P1** | S–M |
| B11 | Multi-Edit（Q）：跨 Frame/变体按“名称 + 类型”选中匹配层，批量编辑 | VOO 有组件/变体与样式；批量一致性编辑是设计系统日常。需先核对 VOO 是否已有等价入口 | **#3 组件变体 / #4 设计系统** | **P2** | S–M |
| B12 | 统一无头 CLI：`--inspect-json`、`--export-fig`、`--scan-design-system`、`--codegen`、`--apply-spec`、`--screenshot`、`--comments-json`、`--import/export-variables` | VOO 有脚本与 MCP，但缺面向 Agent/CI 的统一文件工作流；也是 R1/R2/R3 自动化的载体 | **R8** + **#15** | **P1** | M |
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
2. **R8 承接 B3**：把“无头截图 + SSIM diff”做成 R1/R2/R3 共用的验收工具，而不是各自重复实现；把 B1 的“空闲不重绘 / 共享几何”作为 R1 的优化假设，而不是直接照搬架构。
3. **R2 增加**：把 B2 的“保真记分板”写进 AT1；把“未打开页面不丢”加入往返测试。
4. **R3 增加**：把 B10 的对比度/未绑定颜色检查并入 axe 之外的设计检查。
5. **R5 增加**：B8（DTCG/Figma JSON、别名、extended collections）与 B9（库更新状态）。
6. **R6 引用**：B13 作为插件 manifest 的先例，但仍只做 RFC。
7. **新增 P1（下一冲刺候选）**：R9（Agent 变更审阅 + 审批模式）与 R10（MCP 契约加固）。两项都与 VOO 的 Agent 优势协同，且比追赶 Figma 的原型/插件更便宜。
8. **P2 backlog**：R11 NodeSpec、Dev Mode 原生语言、Multi-Edit、MCP 评论。

### 8.5 一句话结论

这个同行最值得 VOO 借的不是功能数量，而是**证明文化**：保真记分板、无头视觉 diff、Agent 变更 receipt 与单步回滚、带风险等级的类型化 MCP 工具。这些相对便宜、可测，且正好补在 R1/R2/R3 的验收和 R9 的信任层上。

---

## 9. R8 实施设计：保真记分板 + 无头截图 + SSIM diff

> 定位：这是**验收工具链**，不是产品功能。目标是在不新增任何产品 UI 的前提下，用一条命令回答“这次改动有没有改变画面”，并把证据、阈值、基线和分诊流程固定下来。R8 的“保真记分板”指**视觉保真**（fixture × 状态 × 指标）；`.fig` 的**语义保真**记分板属于 R2（§7.2 AT1），两者不重复。

### 9.1 目标与非目标

**目标**

- 一条命令完成：启动编辑器 → 打开 fixture → 设定确定性状态 → 截图 → 与基线比较 → 输出像素差、SSIM、MAE、差异包围盒 → 非零退出码。
- 复用仓库已有能力：`ui-screenshot-baseline.mjs` 的 PNG 编解码与基线约定、`canvas-pixel-comparison.mjs` 的 YIQ 感知比较、`editor-browser-fixture.mjs` 的 Vite + Playwright 启动。
- 基线、manifest、报告、diff 图全部可追溯；失败可分诊、可复现、可 bisect。

**非目标**

- 不测 GPU FPS/帧时间（R1 负责）。
- 不测 `.fig` 字段保留率（R2 负责）。
- 不测 AI 生成结果（非确定性）。
- 不引入新的渲染路径或产品控件。
- 不做跨平台像素对比：不同平台的字体栅格化不同，基线必须按平台隔离（沿用现有 `ui-baselines/<platform>/` 约定）。

### 9.2 现有可复用件

| 现有资产 | 位置 | 复用方式 |
| --- | --- | --- |
| PNG 解码/编码（仅 zlib） | `tests/e2e/ui-screenshot-baseline.mjs` 的 `decodePng` / `encodePng` | 抽到 `scripts/lib/png.mjs`，原文件改为 re-export，避免重复实现 |
| YIQ 感知像素比较 + 抗锯齿容忍 | `tests/e2e/canvas-pixel-comparison.mjs` 的 `compareRasterPixels` | 作为 `changedRatio` 的唯一像素判定；R8 自己算比例与包围盒 |
| 基线比较与 diff 图 | `tests/e2e/ui-screenshot-baseline.mjs` 的 `compareScreenshot` | 保留；R8 的 CLI 调用同一套语义 |
| 稳定截图方法 | `tests/e2e/ui-audit.e2e.mjs` 的 `stableScreenshot`（禁用动画、隐藏光标、掩膜、两帧一致） | 提取为共享 helper 并参数化 |
| 编辑器浏览器 fixture | `tests/e2e/editor-browser-fixture.mjs` 的 `withEditorBrowser` | 作为 capture 的启动器 |
| 证据目录规范 | `tests/e2e/editor-test-artifacts.mjs` | 报告与 diff 写入 `VOO_BROWSER_EVIDENCE_DIR` 或 `$RUNNER_TEMP` |
| 现有 UI 基线 | `tests/e2e/ui-baselines/<platform>/` | 目录约定与平台隔离原则一致；R8 用独立 `tests/visual-baselines/` |
| 单元测试风格 | `tests/unit/canvas-pixel-comparison.test.js` | 新增 `tests/unit/ssim.test.js` |

### 9.3 文件与职责

| 路径 | 状态 | 职责 |
| --- | --- | --- |
| `scripts/lib/png.mjs` | 新增（抽取） | `decodePng` / `encodePng` / `diffImage`；`tests/e2e/ui-screenshot-baseline.mjs` re-export 保持旧导入可用 |
| `scripts/lib/ssim.mjs` | 新增 | 纯函数：`toLuma`、`boxBlur3`、`ssim`、`meanAbsError`、`diffBoundingBox`、`maskedRatio` |
| `scripts/ssim-diff.mjs` | 新增 | 两张 PNG 的独立 CLI：指标、阈值、diff 图、JSON、退出码 |
| `scripts/visual-proof.mjs` | 新增 | 读取 fixture 描述与 manifest、比较、汇总记分板、写报告、`--update` 基线 |
| `tests/e2e/visual-proof.e2e.mjs` | 新增 | Playwright 捕获；解析参数；调用 `scripts/visual-proof.mjs` 做纯比较 |
| `tests/visual-fixtures/*.json` | 新增 | fixture 描述（见 §9.5） |
| `tests/visual-fixtures/setups.mjs` | 新增 | 具名 setup 注册表（JSON 不能执行任意代码） |
| `tests/visual-baselines/<platform>/` | 新增 | PNG 基线 + `manifest.json` |
| `tests/unit/ssim.test.js` | 新增 | 指标纯函数测试 |
| `package.json` | 修改 | 四个 npm script |
| `.github/workflows/deploy-editor.yml`、`.github/workflows/release.yml` | 修改 | CI 接线（见 §9.9） |
| `scripts/editor-module-catalog.mjs` | 修改 | 先登记为独立检查，稳定后升级为模块套件（见 §9.9） |

### 9.4 CLI 契约

```bash
# 快速组（PR）：3 个 fixture，约 2–4 分钟
npm run visual:verify -- --suite smoke

# 完整组（Release）：6 个 fixture，约 6–10 分钟
npm run visual:verify -- --suite full --report "$RUNNER_TEMP/visual-proof.json"

# 只捕获，不比较（调试用）
npm run visual:capture -- --fixture V3-compositing --keep-artifacts

# 接受基线：必须在干净树、规范平台、带理由
npm run visual:update -- --fixture V2-typography --state fit-100 --reason "text style token changed in #1234"

# 两张 PNG 的独立 diff
npm run visual:diff -- --baseline a.png --actual b.png --out diff.png --json diff.json
```

`package.json`：

```json
{
  "visual:capture": "node tests/e2e/visual-proof.e2e.mjs --capture",
  "visual:verify": "node tests/e2e/visual-proof.e2e.mjs --verify",
  "visual:update": "node tests/e2e/visual-proof.e2e.mjs --update",
  "visual:diff": "node scripts/ssim-diff.mjs"
}
```

| 参数 | 适用 | 默认 | 语义 |
| --- | --- | --- | --- |
| `--suite smoke` 或 `--suite full` | verify | `smoke` | 选择 fixture 组 |
| `--fixture <id>` | 全部 | 无 | 可重复；指定 fixture |
| `--state <id>` | 全部 | 全部状态 | fixture 内的状态 |
| `--report <path>` | verify | `$TMPDIR/visual-proof-<rev>.json` | JSON 报告 |
| `--update` | 仅 update | 否 | 写基线；CI 禁止 |
| `--reason <text>` | update | 无 | **必填**；写入 manifest |
| `--platform <name>` | 全部 | `process.platform` | update 只允许规范平台（`linux-x64`） |
| `--gpu` | capture | 否 | 用 GPU 捕获；只做 CPU↔GPU 对照，不对比基线 |
| `--keep-artifacts` | 全部 | 否 | 保留 actual/diff 到证据目录 |
| `--fail-fast` | verify | 否 | 首个失败即退出 |

**退出码**：

- `0`：全部通过，或基线首次创建（报告为 `created`，**不是** `passed`）。
- `1`：至少一个视觉回归或尺寸不一致。
- `2`：参数错误、环境不匹配、基线缺失且非创建模式、更新被拒绝。

### 9.5 Fixture 文档

| ID | 文档 | 初始状态 | 视口 | 阈值档 | 保护什么 |
| --- | --- | --- | --- | --- | --- |
| `V1-frame-basics` | 新建空文档 | Frame + rect + ellipse，选中 rect | 1440×900 | strict | 几何、选中框、画布底色 |
| `V2-typography` | `docs/examples/form-poster.voo` | fit zoom，无选择 | 1440×900 | text | 字阶、行高、字距、中英混排、字体加载 |
| `V3-compositing` | 由 `setups.mjs` 生成 | 嵌套蒙版 + clip + 容器模糊 + 半透明 | 1440×900 | strict | 蒙版、裁剪、混合、效果栈 |
| `V4-vectors` | 由 `setups.mjs` 生成 | 钢笔路径 + 布尔并/差 + 渐变描边 | 1440×900 | strict | 路径、布尔、描边、渐变 |
| `V5-real-doc` | `docs/examples/pulse-dashboard.voo` | 100%，第 1 个 Frame | 1440×900 | text | 真实图层/图片/文字组合 |
| `V6-ui-chrome` | 新建空文档 + 选中一个 Frame | 图层面板 + Inspector + 评论面板打开 | 1440×900 | chrome | 面板布局、工具条、Inspector 密度 |

fixture 描述 schema（示例）：

```json
{
  "id": "V2-typography",
  "file": "docs/examples/form-poster.voo",
  "setup": "openExample",
  "viewport": { "width": 1440, "height": 900 },
  "dpr": 1,
  "locale": "en",
  "theme": "dark",
  "tier": "text",
  "masks": [],
  "states": [{ "id": "fit-100", "zoom": "fit", "pan": [0, 0], "selection": [] }]
}
```

`setup` 只能取 `setups.mjs` 中已注册的键（例如 `newDocument`、`openExample`、`makeCompositeFixture`、`makeVectorFixture`、`openStyledDocument`），JSON 不执行任意代码。

### 9.6 确定性规则

基线必须在以下条件下生成，否则拒绝写入：

- **渲染器**：无头 Chromium + SwiftShader（软件渲染）作为规范基线；`--gpu` 只用于 CPU↔GPU 对照，阈值放宽到 SSIM ≥0.99，且不写基线。理由是软件渲染跨平台更稳定，而 GPU 驱动差异属于 R1 的测量范围。
- **视口/DPR/主题/语言**：由 fixture 固定；默认 1440×900、DPR 1、dark、en、UTC。
- **网络**：全部阻断（沿用 fixture 的 offline 模式）；不使用 AI 生成；图片来自仓库。
- **动效**：`animations: disabled`；`prefers-reduced-motion: reduce`；隐藏文本光标；鼠标停在窗口边缘。
- **稳定帧**：连续两帧截图字节一致才保存（复用 `stableScreenshot` 的两帧逻辑）。
- **字体**：只允许仓库自带/已声明的字体；manifest 记录 `document.fonts` 的字体清单哈希；若发生 fallback，测试失败而不是默默接受。
- **时间**：评论时间戳等动态文本要么掩膜，要么在 fixture 中固定；禁止 `Date.now()` 直接进入画面。
- **掩膜**：每个掩膜必须在 fixture JSON 中给出 `reason` 与 `issue`，且总面积 ≤5%；manifest 记录掩膜比例。
- **平台隔离**：`tests/visual-baselines/<platform>/`；Linux 基线不得用于 macOS 比较，反之亦然。

### 9.7 基线存储与 manifest

- **目录**：`tests/visual-baselines/<platform>/<fixture-id>/<state-id>.png`。
- **规范平台**：`linux-x64`（CI 的 `ubuntu-24.04`）。`darwin-arm64` 可供本地开发，但不进入门禁。
- **manifest**：每个平台一个 `manifest.json`，按 fixture/state 记录：

```json
{
  "schema": 1,
  "platform": "linux-x64",
  "createdAt": "2026-12-09T00:00:00.000Z",
  "commit": "<sha>",
  "renderer": "chromium-swiftshader",
  "chromium": "<version>",
  "viewport": { "width": 1440, "height": 900 },
  "dpr": 1,
  "fontManifestSha256": "<sha>",
  "fixtures": {
    "V2-typography": {
      "file": "V2-typography/fit-100.png",
      "sha256": "<sha>",
      "width": 1440,
      "height": 900,
      "tier": "text",
      "maskRatio": 0,
      "thresholds": { "maxChangedRatio": 0.001, "minSsim": 0.99, "maxMae": 1.2, "maxBboxRatio": 0.1 }
    }
  }
}
```

- **体积**：总数 ≤10MB。PNG 先优化；`.gitattributes` 目前只把 ONNX 送进 LFS，因此 PNG 默认普通 Git。超过预算再讨论是否引入 LFS（仓库策略变更，不在本设计内）。
- **更新规则**：只在规范平台、干净工作树、带 `--reason` 时允许；更新必须在 PR 中附带 diff 图并由 reviewer 明确确认。

### 9.8 指标与阈值

**指标定义**

- `changedRatio`：`compareRasterPixels` 判为 unmatched 的像素数 / 总像素数。
- `ssim`：转 luma（`Y = 0.299R + 0.587G + 0.114B`，与现有 YIQ 代码一致）→ 3×3 box blur → 8×8 窗口、步长 4 → 标准常数 `C1=(0.01×255)²`、`C2=(0.03×255)²` → 所有有效窗口的均值。掩膜窗口跳过。
- `mae`：所有未掩膜像素的通道平均绝对误差（0–255）。
- `maxChannel`：单通道最大绝对差。
- `bboxRatio`：所有失败像素的包围盒面积 / 图像面积。

**阈值**

| 档 | Fixture | `maxChangedRatio` | `minSsim` | `maxMae` | `maxBboxRatio` |
| --- | --- | ---: | ---: | ---: | ---: |
| strict | V1、V3、V4 | 0.0005 | 0.995 | 0.8 | 0.05 |
| text | V2、V5 | 0.001 | 0.99 | 1.2 | 0.10 |
| chrome | V6 | 0.002 | 0.985 | 1.5 | 0.15 |

**硬失败（与阈值无关）**

- 尺寸不一致；
- alpha 不匹配像素 >0；
- `maskRatio > 0.05`；
- 基线缺失且不是显式 `--update`（报告 `created`，不得显示为通过）；
- manifest 与 fixture 的 viewport/DPR/字体哈希不一致（环境漂移，退出码 2）。

阈值依据：现有 `ui-audit` 的 `MAX_CHANGED_RATIO` 为 0.0005（0.05%），strict 档沿用；text/chrome 放宽是因为跨窗口的文字抗锯齿与面板滚动位置。SSIM 门槛先按经验设定，前两个 sprint 用实际分布校准后再收紧，校准记录写入 manifest 变更日志。

### 9.9 CI 接线

| 工作流 | 何时 | 新增步骤 | 证据 |
| --- | --- | --- | --- |
| `deploy-editor.yml`（PR → main、push main、手动） | 每次 | 在 `npm test` 后：`npx playwright install --with-deps chromium`（带缓存）→ `npm run visual:verify -- --suite smoke` | 失败时上传 report + actual/diff；保留 7 天 |
| `release.yml` 的 `checks` job（tag `v*`、手动 dispatch） | 发布前 | 在 `verify-editor-release` 前：`npm run visual:verify -- --suite full --report "$RUNNER_TEMP/visual-proof.json"` | `if: always()` 上传 `visual-proof-evidence`，保留 14 天 |
| 夜间 | 暂不 | 仓库现无 schedule；稳定性观察两周后再决定，不默认新增 | — |

**模块目录登记**：先把 `visual-proof` 写入 `ADDITIONAL_BROWSER_CHECKS`（`owner: inspector`，`kind: audit`，理由：基线按平台隔离，需两个 sprint 稳定后再升级）。两个 sprint 全绿后移入 `inspector.suites` 或 `canvas.suites`，从 additional 列表删除，让它进入 `verify-editor-release` 的正式门禁。

**时间预算**：smoke ≤4 分钟，full ≤10 分钟；若超出，先减少 fixture 状态，而不是降低阈值。

### 9.10 失败分诊

| 症状 | 最可能原因 | 动作 | 负责人 |
| --- | --- | --- | --- |
| manifest 环境不匹配（platform/chromium/font hash/dpr） | 基线不是同一环境生成 | 不更新；在规范平台重跑；差异记 infra issue | QA/工具 |
| 尺寸不一致 | 布局或视口变化 | 检查 actual；视为产品回归，除非 fixture 本身改了 | 模块 owner |
| `changedRatio` 超阈但 SSIM 高、bbox 小 | 抗锯齿/字体噪声 | 先复核掩膜是否合理（需 issue）；确为噪声才调阈值或加掩膜 | 模块 owner + QA |
| 大面积差异且 SSIM 低 | 真实视觉回归 | 开 bug，附 report/diff；用 `git bisect run npm run visual:verify -- --fixture X` 定位 | 模块 owner |
| 同一提交偶发失败 | flake | 只重跑一次；通过则报告 `flaky` 并开 issue；不得用更新基线掩盖 | QA |
| 有意的视觉变更 | 设计/token 改动 | 同一 PR 内 `--update --reason`，附 diff 图，reviewer 确认 | PR 作者 + reviewer |

**原则**：任何未分类的失败都阻塞发布；`--update` 永远由人执行，CI 不自动更新。

### 9.11 负责人、规模、依赖

- **负责人**：QA/工具工程师。
- **协作**：画布 owner（V1–V5）、Inspector owner（V6）、设计师（阈值与掩膜复核）。
- **规模**：**M，约 4–6 人日**（PNG/SSIM 抽取 1d、CLI 1d、capture fixture 1.5d、基线 0.5d、CI 0.5d、测试与文档 1d）。
- **依赖**：现有 PNG codec/YIQ 比较/浏览器 fixture；CI 的 Playwright；规范平台基线必须在 CI 生成。
- **风险**：跨平台文字抗锯齿（用平台隔离 + 软件渲染缓解）；基线膨胀（体积预算 + 只存关键状态）；flake（一次重试 + 记录）。

### 9.12 Definition of Done

- [ ] `npm run visual:verify -- --suite smoke` 在干净 checkout 通过，并生成报告。
- [ ] 故意改一个颜色，命令以退出码 1 失败，报告含 fixture、指标、bbox、diff 路径。
- [ ] `npm run visual:update` 在脏树被拒绝，在干净树带 `--reason` 成功并更新 manifest。
- [ ] `tests/unit/ssim.test.js` 覆盖：相同图 =1、单像素噪声、整体平移、alpha 差异、掩膜跳过。
- [ ] CI 两个工作流的步骤与 artifact 已接线（见 §9.9）。
- [ ] 基线平台为 `linux-x64`，manifest 记录 commit/renderer/font hash。
- [ ] 失败分诊表与负责人写入文档。

---

## 10. R9 实施设计：Agent 逐轮 Keep/Revert + 审批模式

> 定位：把 Agent 的一次用户回合变成**可审阅、可回滚、可授权**的工作单元。核心不变量是“一轮 = 一个历史项”，这已经在现有代码里成立；本设计只补 UI、数据和权限，不重做历史系统。

### 10.1 目标与非目标

**目标**

- 每个 Agent 回合显示一张 turn card：改了什么、几个图层、Keep / Revert / Restore。
- Revert 在正常路径上**恰好一步**：一次 `undo` 回到回合前，不新增历史项。
- 审批模式 **Ask**（默认）与 **Skip**，作用域为当前会话，重启重置。
- 所有状态对用户可见：等待批准、已应用、已保留、已回退、已拒绝、已取消、已失败、历史已过期。

**非目标**

- 不回退多个回合之前的连锁修改（v1 只保证最近一轮一步回退；更早的回合只读）。
- 不把 turn 元数据写进 `.voo` 文档。
- 不做多人同时审批、服务端审计日志、企业策略。
- 不做 CLI Agent 终端的完整 PTY 改造；审批与 Keep/Revert 先覆盖内置 Agent 回合，CLI Agent 收到的是同样的 turn receipt（阶段 2）。

### 10.2 现有机制（可复用的部分）

| 机制 | 证据 | 对 R9 的意义 |
| --- | --- | --- |
| 一轮 Agent 的所有变更共享一个 history batch，结束时提交一条 `AI: Agent turn` | `src/canvas/agent/canvas_agent.js` 的 `runAgentTurn`（`beginBatch`/`endBatch`、`editor.commit`） | “一轮 = 一个历史项”已经成立；Revert 只需一次 `undo` |
| 历史是整文档快照，`MAX_HISTORY=50`，支持 `undo/redo/jumpTo/getEntries` | `src/canvas/editor/editor_history.js` | 回退天然精确；过期边界明确 |
| 引擎暴露 `undo/redo/jumpToHistory/getHistoryEntries/getCurrentHistoryIndex` | `src/canvas/editor/editor_history_api.js` | 面板可以只调用公开 API，不碰内部数组 |
| 历史随标签页切换保存/恢复 | `src/canvas/use_editor_engine.js` 的 `captureDocumentSession`/`restoreDocumentSession` | 同一次运行内切标签页后仍可回退；应用重启后不可 |
| 会话消息持久化到 localStorage（最多 30 个会话） | `src/canvas/agent/session_history.js` | turn card 可以随会话恢复；历史快照不持久化，重启后 Revert 不可用 |
| 当前没有通用审批模式，只有图片生成前确认 | `canvas_tools.js` 的 `window.confirm`、`agent.confirmBeforeImage` | Ask/Skip 是新增行为；图片确认保持独立 |

### 10.3 术语与不变量

- **Turn**：一次用户发送 → 一个或多个工具调用 → 至多一条历史项。
- **Keep**：用户确认保留。只改 turn 状态，**不改文档**。
- **Revert**：恢复到该回合开始前的文档状态。正常路径一次 `undo`。
- **Restore**：Revert 之后的 `redo`，把该回合重新应用。

不变量：

1. 一个 Turn 最多对应一个历史项；不得出现“每工具一个历史项”。
2. Revert 不得静默丢弃该回合之后的用户编辑。
3. Keep 不产生历史项、不修改文档。
4. turn 元数据只存在会话存储/内存，不写入 `.voo`。
5. 审批模式只影响未来调用，不追溯已执行的调用。

### 10.4 UI 状态机

```
idle
  └─ send ──► running
        ├─ needs approval ──► awaiting-approval
        │      ├─ approve ──► running
        │      └─ deny ─────► running (tool returns error) / denied
        ├─ done ───────────► applied
        │      ├─ Keep ────► kept
        │      └─ Revert ──► reverted ──► Restore ──► applied
        ├─ cancel ─────────► cancelled (如已有变更仍可 Keep/Revert)
        └─ error ──────────► failed (同上)
```

| 状态 | turn card 显示 | 主操作 | 次操作 |
| --- | --- | --- | --- |
| `running` | spinner + 工具列表 + 已改图层数 | Stop | — |
| `awaiting-approval` | 工具名、风险 pill、单行摘要、预计改动数 | Approve / Deny | Approve all in turn · Skip permissions |
| `applied` | “N 个图层已变更”+ 摘要 | **Revert** | Keep · View diff |
| `kept` | 勾选 + “Kept” | View diff | — |
| `reverted` | “Reverted” | **Restore** | View diff |
| `denied` | “Denied: <tool>” | Retry | View details |
| `cancelled` | “Cancelled after N tools” | Keep / Revert（若有部分变更） | View diff |
| `failed` | 错误 + “N tools applied” | Keep / Revert | View details |
| `expired` | “History expired” + 原因 | — | View details |

会话级控件：composer 旁的 `Ask` / `Skip` chip，带 tooltip；切换只影响下一次工具调用。

### 10.5 数据结构与存储

```ts
TurnRecord {
  id: string;                 // turn_<uuid>
  sessionId: string;
  documentId: string | null;
  startedAt: number; endedAt: number | null;
  status: "running" | "awaiting-approval" | "applied" | "kept" | "reverted"
        | "denied" | "cancelled" | "failed" | "expired";
  prompt: string;             // 已脱敏的用户输入（截断 2k）
  model: string | null; botId: string | null;
  toolCalls: Array<{
    id: string; name: string; argsSummary: string; risk: "read"|"additive"|"modify"|"destructive";
    status: "pending"|"approved"|"denied"|"running"|"completed"|"failed"|"cancelled";
    startedAt: number; endedAt: number | null; errorCode: string | null;
    changedNodeIds: string[];
  }>;
  historyEntryId: string | null;   // 匹配 editor.getHistoryEntries() 的 id
  historyIndexBefore: number | null;
  historyIndexAfter: number | null;
  changedNodeIds: string[];
  changeSummary: { created: number; updated: number; deleted: number };
  approval: { mode: "ask" | "skip"; decisions: Array<{ toolCallId: string; decision: "approve"|"deny"; at: number }> };
  revert: { available: boolean; reason: string | null; revertedAt: number | null; redoAvailable: boolean };
  usage: { inputTokens?: number; outputTokens?: number } | null;
}
```

**存储位置**

- 内存：`useAgentTurns()`（面板级）保存当前会话的 turns，供 UI 读取。
- 会话持久化：在现有 `persist({ id, messages, history, createdAt })` 中增加 `turns`，只存 `TurnRecord` 的**可序列化摘要**（不含文档快照、不含完整工具结果、不含图片 data URL），每会话最多 20 条，超出丢弃最旧。
- 历史快照：只在编辑器历史里，`MAX_HISTORY=50`；turn 只存 `historyEntryId` 与索引。
- 文档作用域：`documentId` 必须匹配当前标签页；切到别的文档时 Revert 禁用并显示原因。

**变更归因**：工具执行结果若返回 `changedNodeIds` 则直接用；否则在回合前后比较节点 id 集合与序列化哈希，得到 created/updated/deleted 摘要（只用于展示，不作为回退依据）。

### 10.6 权限模式

| 模式 | 行为 | 默认 |
| --- | --- | --- |
| **Ask** | `read` 与 `additive` 自动执行；`modify` 与 `destructive` 先弹审批；外部/付费工具（`generate_image`、`generate_image_web`、`mcp__*`）始终审批 | 是 |
| **Skip** | 所有 Agent 工具调用不弹审批；仍显示 receipt 与 Keep/Revert | 否 |

边界：

- Ask 模式下“Approve all in turn”只对当前 turn 生效，不改变会话模式。
- “Skip permissions”按钮把会话切到 Skip，并显示持续 chip；新会话/重启恢复 Ask。
- Skip 不绕过已有的 `agent.confirmBeforeImage` 付费图片确认；用户可在设置里单独关闭它。
- Deny 不中止回合：工具返回 `{ error: "userDenied" }` 给模型，模型可改写方案；用户仍可 Stop。
- 审批卡不自动超时；等待时不自动批准。

### 10.7 一步 Revert 算法

```js
async function revertTurn(turn) {
  const entries = editor.getHistoryEntries();
  const index = entries.findIndex((entry) => entry.id === turn.historyEntryId);
  if (index === -1) return setUnavailable(turn, "expired");
  if (editor.getCurrentHistoryIndex() !== index) return setUnavailable(turn, "later-edits");
  await editor.undo();            // 现有快捷键同一条路径
  turn.status = "reverted";
  turn.revert.revertedAt = Date.now();
  turn.revert.redoAvailable = editor.canRedo();
}
```

| 情况 | 行为 |
| --- | --- |
| 该回合是最新历史项 | 一次 `undo`；turn 变 `reverted`；`Restore` 可用 |
| 之后有用户编辑或其他回合 | Revert 禁用，显示“有后续修改”；不提供静默丢弃 |
| 该回合之后又撤销了一部分 | 同上，提示先用 Redo/历史面板回到该点 |
| 已被手动 `undo` | 面板订阅渲染/历史变化后标记为 `reverted`（reason=`external-undo`）；可 `restore`（若 redo 可用） |
| 历史项被 50 条上限淘汰 | `expired`；只显示 diff 摘要 |
| 应用重启/历史未恢复 | `expired`（“历史不可恢复”）；turn card 仍可从会话记录显示 |
| 切到另一文档 | 禁用（`documentId` 不匹配） |
| Revert 后保存 | 文档为 dirty；提示“保存以持久化”，不自动保存 |

**接线点**：`runAgentTurn` 在 `finally` 中完成 `editor.commit()` 后，panel 读取 `getHistoryEntries()` 的最后一条并写入 `historyEntryId`/`historyIndexAfter`（若失败/取消且有变更，也会提交带 `(failed)`/`(cancelled)` 的条目，同样记录）。`historyIndexBefore` 在发送前读取。面板通过 `editor.subscribeRender`（或 commit 回调）在每次渲染时同步当前索引，更新 turn 的 `revert.available`。

### 10.8 无障碍与文案

- 审批卡：`role="alertdialog"`、`aria-modal="true"`、标题为工具名、描述包含风险与改动摘要；初始焦点在 Approve；Tab 限制在卡内；Esc = Deny（需确认一次）。
- turn card：`role="group"`、`aria-label="Turn N: <summary>"`；状态变化用 `aria-live="polite"`；Keep/Revert 是普通按钮，不使用单键快捷键以免与输入冲突。
- i18n key（en/zh 同步）：`agent.turn.applied`、`agent.turn.kept`、`agent.turn.reverted`、`agent.turn.expired`、`agent.turn.laterEdits`、`agent.approval.title`、`agent.approval.approve`、`agent.approval.deny`、`agent.approval.approveAll`、`agent.approval.skip`、`agent.mode.ask`、`agent.mode.skip`。
- 颜色遵循 `Design.md`：风险 pill 用语义色低饱和底，不用实心彩色徽章；焦点环必须可见。

### 10.9 测试计划（证明“一步 Revert”）

| # | 测试 | 文件 | 断言 |
| 1 | 一轮两个变更工具 → 一个历史项 | `tests/unit/agent_turn_record.test.js` | history entries +1，名称为 `AI: Agent turn` |
| 2 | Revert 精确恢复 | `tests/unit/agent_turn_revert.test.js` | 当前索引回到 turn 前；文档深比较等于发送前快照；entries 数量不变 |
| 3 | Revert 只调一次 undo | 同上（spy `editor.undo`） | 调用次数 = 1 |
| 4 | Keep 不改文档 | 同上 | 文档哈希不变；turn.status = kept |
| 5 | Restore 重做 | 同上 | 文档等于 turn 后快照；status = applied |
| 6 | 后续编辑禁止 Revert | 同上 | `available=false`，reason=`later-edits` |
| 7 | 历史过期/重启 | 同上 | reason=`expired`；不崩 |
| 8 | 两轮只回退后一轮 | `tests/e2e/agent-turn-keep-revert.e2e.mjs` | 第 2 轮 Revert 后第 1 轮仍在；再 Revert 第 1 轮回到初始 |
| 9 | Ask 模式 Deny | `tests/unit/agent_approval_mode.test.js` | executor 未被调用；无历史项；模型收到 `userDenied` |
| 10 | Ask 模式 read/additive 自动 | 同上 | 不弹审批；modify/destructive 弹 |
| 11 | Skip 模式 | 同上 | 无审批；receipt 与 Revert 仍在 |
| 12 | 付费图片确认独立 | 同上 | Skip 模式下仍弹 `confirmBeforeImage` |
| 13 | 模式作用域 | 同上 | 同会话保持；新会话/重启恢复 Ask |
| 14 | 会话持久化 | `tests/unit/agent_session_history.test.js` 扩展 | turns 恢复；不存快照；超 20 条淘汰最旧 |
| 15 | 键盘/读屏 | `tests/e2e/agent-approval-a11y.e2e.mjs` | 焦点进入/限制/返还；Esc=Deny；aria-label 存在 |

回归：现有 `agent_variants`、`agent-design-system`、`canvas_agent_build_layout`、`canvas_tools_build_layout`、`qa3_roundtrip` 必须全绿。

### 10.10 负责人、规模、依赖、分期

- **负责人**：Agent/前端工程师。
- **协作**：历史/文档工程师（历史 API 与持久化）、QA（一步回退与审批 e2e）、设计师（卡片与状态）。
- **规模**：**M，约 6–9 人日**。
  - 阶段 1（2–3d）：TurnRecord、turn card、Keep/Revert/Restore（仅最新回合）。
  - 阶段 2（2–3d）：Ask/Skip 审批、Approve all、Deny 语义。
  - 阶段 3（2d）：会话持久化、过期/外部撤销状态、a11y、i18n。
- **依赖**：现有 history batch 行为、`getHistoryEntries`/`getCurrentHistoryIndex`、会话存储、工具风险等级（§11）。
- **风险**：历史索引在并发编辑下的漂移（用订阅同步 + 单测）；工具执行中途取消的部分变更（turn 结束时统一 Keep/Revert）；localStorage 体积（只存摘要）。

---

## 11. MCP 工具契约字段：风险等级、dry_run、idempotency

> 目的：给 Agent 和审批 UI 一份**单一真相源**的工具契约。当前 `electron/mcp_server/tool_catalog.js` 只设置 `readOnlyHint` 和 `destructiveHint: !readOnly`，因此“创建一个矩形”也被标成 destructive，且没有 dry_run/idempotency。这是契约缺口，不是产品功能缺口。

### 11.1 字段总表

| 字段 | 形态 | 取值 | 适用范围 | 消费方 |
| --- | --- | --- | --- | --- |
| `risk` | 工具元数据（JSON Schema 扩展 `x-voo-risk`） | `read` / `additive` / `modify` / `destructive` | 每个工具 | 审批卡、MCP annotations、日志 |
| `readOnlyHint` | MCP annotation | boolean | 每个工具 | MCP 客户端 |
| `destructiveHint` | MCP annotation | boolean | 每个工具 | MCP 客户端 |
| `idempotentHint` | MCP annotation | boolean | 支持幂等的工具 | MCP 客户端 |
| `openWorldHint` | MCP annotation | boolean | 联网/付费/外部工具 | MCP 客户端 |
| `dry_run` | 输入参数 | boolean（默认 false） | 可纯画布预演的写工具 | Agent 模型、MCP 客户端 |
| `idempotency_key` | 输入参数 | string，1–128 字符 | 所有写工具 | Agent 模型、MCP 客户端 |
| `error_kind` | 工具结果/错误内容 | `retryable` / `fatal` / `needs_person` | 所有工具失败 | Agent 模型、重试逻辑 |
| `replayed` | 工具结果元数据 | boolean | 幂等重放 | Agent 模型、UI |

标准 MCP annotations 只是提示，客户端可以忽略；`x-voo-risk`、`dry_run`、`idempotency_key`、`error_kind` 是 VOO 的契约扩展，`x-voo-contract: 1` 标记版本。

### 11.2 风险等级：判定与审批策略

| 等级 | 判定 | 例子 | Ask 模式 |
| --- | --- | --- | --- |
| `read` | 不改变文档/文件/外部状态 | `describe_selection`、`inspect_layer_tree`、`find_layers`、`list_*`、`get_*`、`capture_canvas`、`lint_design`、`inspect_layout`、`find_empty_space` | 自动 |
| `additive` | 只新增，不覆盖/删除 | `create_shape`、`create_frame`、`place_image`、`duplicate_layer`、`fork_frame`、新增评论、新建变量/样式 | 自动（大批量可提示） |
| `modify` | 修改已有对象 | `mutate_layer_*`、`mutate_auto_layout`、`batch_mutate_layers`、重命名、分组/取消分组、排序、绑定变量/样式、resolve 评论 | 审批 |
| `destructive` | 删除或覆盖不可逆内容 | `delete_layers`、删除变量/样式/组件、清除覆盖、覆盖已有导出文件、保存覆盖 | 审批 + 二次确认 |
| 外部/付费（`openWorldHint`） | 联网、付费、第三方 MCP | `generate_image`、`generate_image_web`、`mcp__*` | 始终审批（图片确认独立） |

`tool_catalog.js` 的 `annotations(name)` 改为从契约读取：`destructiveHint = risk === "destructive"`，不再把所有写工具标成 destructive。

两个现有不一致必须在本设计中修正：`generate_image` / `generate_image_web` 当前被 `EXCLUDED_TOOLS` 排除在 MCP catalog 之外，只存在于应用内 Agent，但审批 UI 与风险契约仍应覆盖它们；`export_layers` 当前列在 `READ_ONLY_TOOLS` 中，却会写文件，应归为 `additive`（若允许覆盖已有文件则 `destructive`）。

### 11.3 `dry_run`

**适用工具**（第一批，可纯画布预演）：`batch_mutate_layers`、`mutate_layer_layout`、`mutate_layer_style`、`mutate_layer_text`、`mutate_auto_layout`、`build_layout`、`delete_layers`、`group_layers`、`ungroup_layers`、组件/变量/样式的 apply 类工具。

**不适用**：`generate_image`、`generate_image_web`（网络/付费/非确定）、保存/导出/写文件、外部 `mcp__*`（副作用不在 VOO 控制内）。

**语义**：

- `dry_run: true` 时执行同一验证与规划路径，但**不提交**、不写入历史、不触发持久化、不写文件。
- 返回 `{ dryRun: true, planned: [...], wouldChange: { created, updated, deleted }, warnings: [...] }`。
- 实现：在工具包装层 `captureDocumentSession()` → 执行 → 收集结果 → `restoreDocumentSession(session)`；确保 `restore` 不产生历史项，并禁止对带外部副作用的工具开启。
- `dry_run` 与 `idempotency_key` 同时出现时，dry run 结果**不进入**幂等缓存。

### 11.4 `idempotency_key`

**适用**：所有写工具（`additive`/`modify`/`destructive`，含外部/付费），读工具忽略。

**规则**：

1. 第一次调用：执行，结果与 `{tool, argsHash, result}` 缓存。
2. 同 key + 同 tool + 同 args：返回缓存结果，附 `replayed: true`，不再次执行。
3. 同 key + 不同 args：返回 `error_kind: "fatal"`，消息 `idempotencyKeyReuse`，不执行。
4. 同 key 在超时/断线后重试：返回缓存，避免重复创建。
5. 生成类工具（`generate_image` 等）重放时返回第一次的产物引用，不重新生成、不再次计费。
6. 缓存位置：`canvas_relay.js` 按 `documentId` 的内存 Map（上限 200 条，文档切换清空）；stdio 进程只做参数校验。跨进程重启的持久化是后续项，首版明确不支持。
7. 不提供 key 时行为不变；不强制模型生成 key。

### 11.5 `error_kind`

| 值 | 何时 | Agent 应该 |
| --- | --- | --- |
| `retryable` | 网络/超时/临时断开/队列忙 | 可重试（带同一 `idempotency_key`） |
| `fatal` | 参数错误、未知工具、`idempotencyKeyReuse`、用户拒绝 | 不重试；改写或停止 |
| `needs_person` | 权限、审批、未登录、付费确认 | 请求用户处理 |

MCP 错误仍走 JSON-RPC error 或 `isError: true` 的 content；VOO 在文本 content 中加 `{error, error_kind}` JSON，保持向后兼容。

### 11.6 代码落点

| 路径 | 改动 |
| --- | --- |
| `src/canvas/agent/canvas-tool-contracts.js` | 新增：`TOOL_CONTRACTS`（按工具名：risk、dryRun、idempotent、openWorld）+ `decorateToolSchema()` + `contractFor(name)` |
| `src/canvas/agent/canvas_tools.js` | 组装 `CANVAS_TOOL_SCHEMAS` 时统一 `decorateToolSchema`，让内置 Agent 与 MCP 共用同一 schema |
| `electron/mcp_server/tool_catalog.js` | annotations 改为读契约；不再 `destructiveHint: !readOnly` |
| `electron/mcp_server/stdio_server.js` | `tools/call`：校验 `dry_run`/`idempotency_key`；错误映射 `error_kind`；重放标记 |
| `electron/mcp_server/canvas_relay.js` | 按文档的幂等缓存；文档切换清空 |
| `src/canvas/components/agent-panel/*` | 审批卡显示 risk pill、dry-run 预览、Approve/Deny（R9） |
| `docs/mcp-server.md` | 契约文档与示例 |

### 11.7 兼容性

- 所有新输入字段都是**可选**的；旧客户端不传时行为完全不变。
- annotations 只是提示；改进 `destructiveHint` 的准确性不会破坏协议。
- 不重命名现有工具、不删除字段；`x-voo-contract: 1` 随契约演进递增。
- 幂等缓存首版不跨进程持久化，文档必须写明这一限制，不能让调用方误以为重启后仍可重放。

### 11.8 测试

| 测试 | 文件 | 断言 |
| --- | --- | --- |
| 每个工具都有 risk | `tests/unit/mcp_tool_contract.test.js` | `buildMcpTools()` 全覆盖；无 `undefined` |
| annotations 与 risk 一致 | 同上 | destructive 仅用于 destructive；readOnly 仅用于 read |
| `dry_run` 不改文档 | 同上 + `tests/e2e/mcp_gateway.e2e.mjs` | 节点数/历史索引不变；返回 `dryRun: true` |
| 幂等重放 | 同上 | 同 key 两次 → 只创建一次；第二次 `replayed: true` |
| key 复用错误 | 同上 | 同 key 不同 args → `idempotencyKeyReuse` |
| 生成类重放 | 单测 mock 生成器 | 第二次不调用生成器、不重复计费 |
| `error_kind` 映射 | 单测 | timeout→retryable；denied→fatal；approval→needs_person |
| schema 快照 | 单测 | 防止无意改坏工具参数 |

---

## 12. 附录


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
