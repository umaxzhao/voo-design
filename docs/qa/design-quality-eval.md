# Voo Bot / Agent 设计生成质量评估

日期：2026-12-11 · 环境：`https://voo.run/editor/` · Chrome 159（复制 profile，只读原目录）
· VOO Create 1.0.0-beta.16 · Apple M4 Pro / 24 GB 统一内存

## 摘要

- **必测的 3 个模型（Gemini、ChatGPT、本地小模型）在本次环境里全部不可用**：15 个
  「提示词 × 模型」单元没有一个产出设计稿。必测矩阵平均分按「无输出记 1 分」计为
  **1.0 / 5**。
- 唯一能真正跑完并打分的是 2 个补充模型（VOO Cloud 的 DeepSeek V4.1 Flash 与
  Qwen4 Max），可用输出平均 **4.08 / 5**；其中最好 4.83，最差 3.33。
- **最差的环节不是模型的版式能力，而是模型接入/落地层**：Gemini 的工具 schema 被
  Google API 拒绝，GPT 模型分别撞上 `reasoning_effort` 参数不兼容与 `modelNotPriced`，
  本地 35B 模型在 24 GB 内存上无法在 120 s 内启动。详见「归因」。
- 中文文字正确性是唯一的满分维度（5.0）：所有成功输出的中文文案都正确、可编辑，
  没有出现豆腐块或乱码。

## 评估设置

### 5 个固定提示词

| ID | 场景 | 画布 | 提示词 |
|----|------|------|--------|
| p1 | 极简咖啡海报 | 1080×1350 | 极简咖啡海报：1080×1350 竖版海报，米白背景，中央一杯手冲咖啡插画，顶部小字「VOO COFFEE」，主标题「晨间咖啡」，副标题「手冲 · 浅烘 · 每日新鲜」，底部「营业时间 08:00–18:00」与地址「上海市静安区愚园路 88 号」。风格极简、大量留白。 |
| p2 | 茶饮店手机首页 | 393×852 | 茶饮店手机首页：393×852 手机界面，品牌名「山茶集」。顶部展示店名与积分「1,280 积分」，中部主推「茉莉冷萃」大图卡片，标注价格「¥18」，按钮「立即点单」；下方横向分类标签「纯茶」「奶茶」「果茶」「季节限定」；底部 Tab 栏「首页」「点单」「会员」「我的」。整体清新绿色系，圆角卡片，信息层级清晰。 |
| p3 | 财经数据卡片 | 1200×800 | 财经数据卡片：标题「今日市场概览」，三个指标——「上证指数 3,842.16 +0.82%」「深证成指 12,673.40 −0.35%」「创业板指 2,598.71 +1.24%」，一张 7 日走势折线图，底部小字「数据更新于 14:30 · 仅供参考」。深色卡片背景，专业克制，红绿涨跌色区分清楚，数字使用等宽字体。 |
| p4 | 儿童绘本封面 | 1080×1350 | 儿童绘本封面：竖版封面，书名「小熊的月亮船」，作者「文/图：林小满」，画面是一只小熊坐在月亮形状的小船上，漂在星空湖面，柔和蜡笔质感，暖黄色与深蓝色搭配；底部出版社小字「星星出版社」。童趣、温暖、留白充足。 |
| p5 | 深色模式聊天界面 | 393×852 | 深色模式聊天界面：393×852 手机界面，顶部联系人「设计小组」，聊天消息气泡——左侧对方「新的海报方案已经发群里了」，右侧自己「收到，我今晚改一版」，左侧对方「配色再暖一点会更好」；底部输入框「发消息…」与发送按钮。深灰背景，圆角气泡，清晰层级，中文排版舒适。 |

### 3 个模型与实际映射

| 任务要求 | 实际测试的模型 | 说明 |
|----------|----------------|------|
| Gemini | `gemini-4-neon`（4 Neon）、`gemini-3.1-pro-preview`（3.1 Pro）、`gemini-2.5-flash`（302.AI） | 均无输出 |
| ChatGPT | `gpt-6-luna`（GPT-6 Luna）、`gpt-6.2-sol`（GPT-6.2 Sol） | 均无输出 |
| 本地小模型 | `qwen4-35b-a3b-iq4xs`（Qwen 4 35B A3B，本地引擎） | 无输出（内存不足） |
| （补充） | DeepSeek V4.1 Flash、Qwen4 Max | 唯一产出的两组 |

### 评分表（1–5）

| 维度 | 1 | 3 | 5 |
|------|---|---|---|
| 布局结构 | 元素错位/裁剪/重叠，阅读顺序断裂 | 基本对齐但有明显构图问题 | 网格、留白、层级、对齐都成立 |
| 字体层级 | 无层级或字号失衡 | 有主次但节奏一般 | 标题/副标题/正文/标签层级清晰且成体系 |
| 配色 | 冲突或不可读 | 协调但平淡 | 有明确色彩角色，对比度与气质匹配提示词 |
| 中文文字正确性 | 乱码/豆腐块/错字/严重错位 | 文案基本正确但有遗漏或换行问题 | 所有指定中文完整、正确、可读 |
| 与提示词相关性 | 几乎不相关 | 主体相关但缺关键元素 | 场景、元素、文案、画幅全部命中 |
| 可编辑性 | 整张栅格图 | 有原生元素但结构扁平/难改 | 原生文本+矢量，分组合理，样式可改 |

无输出（生成前失败）的单元按评分惯例记 **1 分**，并在矩阵中标注「阻断」。

## 结果矩阵

`B` = 阻断（无设计稿）。原因码见下表。

| 提示词 | Gemini | ChatGPT | 本地小模型 |
|--------|--------|---------|------------|
| p1 咖啡海报 | B · G-TOOL | B · C-RE / C-PRICE | B · L-MEM |
| p2 茶饮首页 | B · G-TOOL | B · C-RE / C-PRICE | B · L-MEM |
| p3 财经卡片 | B · G-TOOL | B · C-RE / C-PRICE | B · L-MEM |
| p4 绘本封面 | B · G-TOOL | B · C-RE / C-PRICE | B · L-MEM |
| p5 聊天界面 | B · G-TOOL | B · C-RE / C-PRICE | B · L-MEM |

| 原因码 | 含义 | 证据 |
|--------|------|------|
| G-TOOL | Gemini function-calling schema 被拒：`Invalid value ... any_of[1].enum[8]`、`Unknown name "type" ... Proto field is not repeating` | `failures/summary.md` |
| C-RE | `gpt-6-luna` 不支持带 `reasoning_effort` 的 function tools | 同上 |
| C-PRICE | `gpt-6.2-sol` 返回 `403 modelNotPriced` | 同上 |
| L-MEM | 本地 35B 权重 31 GB / 内存 24 GB，llama-server 启动超时（120 s）→ `504 localEngine.runtimeTimeout` | 同上，`failures/local-qwen-timeout.png` |

p2–p5 的必测单元没有逐个重跑：这些失败发生在生成开始之前，与提示词无关（p1 已复现，
且同一模型的不同提示词不会改变工具 schema / 定价 / 内存）。这是覆盖缺口，不是通过。

## 评分表（可评分的输出）

| 提示词 | 模型 | 布局 | 字体层级 | 配色 | 中文 | 相关性 | 可编辑性 | 平均 |
|--------|------|------|----------|------|------|--------|----------|------|
| p1 咖啡海报 | DeepSeek V4.1 Flash | 5 | 5 | 5 | 5 | 4 | 5 | **4.83** |
| p1 咖啡海报 | Qwen4 Max | 2 | 3 | 4 | 5 | 3 | 3 | **3.33** |

汇总：

- 可用输出平均分：**4.08 / 5**
- 维度平均：布局 3.5 · 字体层级 4.0 · 配色 4.5 · 中文 5.0 · 相关性 3.5 · 可编辑性 4.0
- 必测矩阵平均（阻断记 1）：**1.0 / 5**
- 最差的可评分组合：**p1 × Qwen4 Max（3.33）**
- 最差的必测组合：**Gemini × 任意提示词（硬失败，0 输出）**

## 示例与工件

| 内容 | 路径 |
|------|------|
| DeepSeek 咖啡海报（4.83） | [`design-quality-eval/coffee-deepseek/canvas.png`](design-quality-eval/coffee-deepseek/canvas.png) · 图层树 [`layer-tree.txt`](design-quality-eval/coffee-deepseek/layer-tree.txt) · 文档 [`document.json`](design-quality-eval/coffee-deepseek/document.json) |
| Qwen4 Max 咖啡海报（3.33） | [`design-quality-eval/coffee-qwen4max/canvas.png`](design-quality-eval/coffee-qwen4max/canvas.png) · 图层树 [`layer-tree.txt`](design-quality-eval/coffee-qwen4max/layer-tree.txt) · 文档 [`document.json`](design-quality-eval/coffee-qwen4max/document.json) |
| 失败证据 | [`failures/summary.md`](design-quality-eval/failures/summary.md) · [`local-qwen-timeout.png`](design-quality-eval/failures/local-qwen-timeout.png) |
| 机器可读分数 | [`scores.json`](design-quality-eval/scores.json) |

说明：编辑器未暴露 v2 `.voo` 信封的打包函数，因此保存的是 `serialise()` 的原生场景 JSON
（`document.json`）+ 画布 PNG + 图层树；三者足以复现与复核评分。未提交任何模型权重。

## 归因

### 1. 最差的必测组合：Gemini × 任意提示词（0 输出）

**归因：落地/接入（不是模型能力）。** 请求在到达 Gemini 的生成能力之前就被拒绝：VOO 生成的
工具声明里有 `any_of`、`enum`、非重复的 `type` 字段，Gemini 的 function-calling schema
不接受。同一 schema 在 DeepSeek/Qwen4 Max 上工作正常，说明问题在 Gemini 适配层。
302.AI 的 Gemini 2.5 Flash 是另一个佐证：模型选好后编辑器 120 s 内没有就绪，重试一次相同。

### 2. ChatGPT × 任意提示词（0 输出）

**归因：落地/接入（不是模型能力）。** GPT-6 Luna 的错误明确指向 API 参数组合
（`reasoning_effort` 与 function tools 不能同时用于 `/v1/chat/completions`）；GPT-6.2 Sol
则是服务端未定价（`modelNotPriced`）。两者都不是版式或中文能力问题。

### 3. 本地小模型 × 任意提示词（0 输出）

**归因：环境/硬件（不是模型能力）。** 本地引擎在 24 GB 内存的机器上要加载 31 GB 的
Qwen 4 35B A3B（IQ4_XS），llama-server 的启动上限是 120 s，最终返回
`localEngine.runtimeTimeout`。即使加载成功，Chrome 与系统本身也要占用内存，风险更高。

### 4. 可评分输出中最差：p1 × Qwen4 Max（3.33）

**归因：模型能力（空间布局规划），不是样式丢失。** 证据：

- 图层全部原生：14 个节点、5 个文本层、0 张位图；中文文案全部正确（中文维度 5 分）。
- 颜色与字体正常：米白底、棕色插画、大标题层级都在。
- 失败点是构图：咖啡杯插画被裁在画布左上角，页面中央却是一个巨大的空圆环（只有一条短线），
  信息重心失衡；图层深度只有 2，几乎是平铺结构。

同一个提示词下 DeepSeek V4.1 Flash 得到 4.83（28 节点、8 个文本层、5 层分组、无越界），
说明提示词与 skill 上下文足以产出好结果，Qwen4 Max 的差距主要来自模型自身的布局规划与
结构组织能力，而不是提示词。

## 改进建议

1. **给模型接入加“上线前冒烟”与 schema 归一化。** 在把模型放进选择器之前，用固定短提示词
   跑一次「必须产生 ≥1 个图层」的预检；同时把工具 schema 归一化为各上游都接受的子集
   （Gemini：去掉/改写 `any_of`、`enum`、重复 `type`；OpenAI：`reasoning_effort` 设为
   `none` 或改走 `/v1/responses`），并修正 `gpt-6.2-sol` 的定价。当前 3 个必测模型全灭，
   这是最高优先级的修复。
2. **让本地模型在 24 GB 机器上真正可用。** 默认提供更小的本地 LLM（4B/8B 级别），把
   llama-server 的 120 s 启动上限提高（或异步加载 + 进度提示），并在选择器里直接显示
   「需要内存 / 本机内存」。31 GB 的 35B 模型不应是 24 GB 机器的默认选项。
3. **在提交画布前加自动质量护栏。** 对生成文档跑布局 lint（越界、裁剪、空容器、文本重叠、
   字号阶梯过多）并触发一次 critique 修复；Qwen4 Max 的「杯子被裁 + 大空圆」这类问题可以在
   提交前被拦截。中文排版再加一条 CJK 断行/字距检查。

其他（非阻塞）：VOO Cloud 的单次生成成本较高（约 442 → 14 credits，2 次成功生成），
建议评估时使用仓库自带的 `scripts/design-bench`（Codex CLI 本地桥）以避免云端额度瓶颈。

## 局限

- 必测矩阵 15 个单元 **0 个产出**，因此无法对 Gemini/ChatGPT/本地模型的版式能力下结论；
  本报告能下结论的是「接入与可用性」。
- 只有 2 份可评分输出，且都来自同一个提示词（p1）；不能代表 5 个提示词的整体质量。
- 每个组合只跑一次，没有方差估计；评分为单人按统一量表判定。
- 失败是确定性的（schema/定价/内存），p2–p5 未逐个复跑，报告中已明确标注。
- 复制 profile 仅用于登录态，位于仓库外的临时目录；未记录任何凭据，未修改原 Chrome 目录。

## 复现

1. 用 `channel: chrome` 的 Playwright 持久化上下文指向 Chrome profile 的**副本**（不要用原目录）。
2. 打开 `https://voo.run/editor/`，在首页关闭 design-style chip，选择画幅预设，选择模型，
   输入提示词并提交。
3. 等编辑器出现 `window.__vooEditor`；生成完成后导出：
   - 图层树：`window.__vooEditor.getDocument()`
   - 场景：`window.__vooEditor.serialise()`
   - 截图：`await window.__vooEditor.exportPngCanvas()` → PNG
4. 按上表 6 个维度打分；无输出记 1 分并在矩阵中标为阻断。
