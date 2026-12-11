# VOO 编辑器性能基线

> 生成日期：2026-12-11 · Worktree：`umaxzhao/voo-perf-baseline`，基线 @ `617f2806`
> 本报告记录基线测量和两项后续修复；基线部分未改产品代码。FIG 导入/导出的基准脚本位于本机
> `/tmp/voo-perf/fig_bench.mjs`（不进入仓库），画布与引擎指标复用仓库现有
> harness：`tests/e2e/canvas_fps.e2e.mjs`、`tests/e2e/canvas-large-document.e2e.mjs`、
> `tests/unit/canvas_perf_benchmark.test.js`。
>
> **同日后续更新**：FPS harness 的 Skia 预览像素差异改为有依据的容差，harness 现在以 0 退出；
> FIG 导入改为共享一条冻结的中性 adjustments 记录，10,000 节点导入完成时的结构化克隆
> 从 **254.1 ms 降到 13.5 ms**。随后补充了 500 图层选中压力、50,000 图层复测，并把
> 选中任务栏的每帧强制布局优化掉。详见第 3、5、7、8 节。

## 结论摘要

- **10000 节点 FIG 导入**：场景映射稳态中位数 **72.6 ms**；最终场景传输
  `structuredClone` 原为 **254.1 ms**（合计约 327 ms，是映射本身的 3.5 倍）。
  后续把逐图层默认 adjustments 合并为一条共享冻结记录后，clone 降到 **13.5 ms**。
- **10000 节点 FIG 导出**：生产归档路径约 **153 ms**，其中 Kiwi 编码 + 压缩约
  **139 ms（约 91%）**；`fig-kiwi-writer.js` 占 profile 采样自时间的 **75.2%**。
  这是单项最值得先优化的热点。
- **画布 500 图层平移**：M4 Pro 硬件 GPU 上 **60 FPS**（vsync 上限，p95 16.8 ms）；
  软件光栅（SwiftShader）回退时 **28.35 FPS**（p95 50 ms）。500 与 5000 图层在硬件
  GPU 上都被 vsync 封顶，说明当前相机缓存路径已经够快，剩余成本在软件光栅与大文档拖拽。
- **内存峰值**：10000 节点单次导入进程 RSS 高水位 **+150.9 MB**；连续 5 次导入
  **+427.8 MB** 不归还。导出连续 5 次 **+353.4 MB**。GC 后保留堆只有约 **4.8 MB**，
  因此这是瞬时分配/分配器高水位，不是已确认的泄漏。共享中性 adjustments 后，
  10000 节点导入（含 clone）连续 5 次高水位从 **516.1 MB 降到 279.2 MB**。
- 现有 canvas harness 在本机多数 CPU 指标比仓库里提交的 Linux Xeon 基线快
  3–17 倍（例如 20k 索引构建 94.71 → 24.50 ms，命中测试 39.19 → 6.25 µs；
  视口裁剪持平或略慢，属噪声）。
  **这是硬件对照，不是代码回归或优化结论。**

## 1. 环境与口径

| 项目 | 值 |
| --- | --- |
| 主机 | Mac mini (Mac16,11)，Apple M4 Pro，12 核，24 GB |
| 系统 | macOS（Darwin 25.5.0，arm64） |
| Node / npm | v24.22.3 / 11.19.1 |
| 浏览器 | Playwright 1.64.1，Chromium 156.0.8078.4，headless，1440×1000，DPR 1 |
| 画布 GPU | 默认硬件 GPU；对照组为 `--use-angle=swiftshader --enable-unsafe-swiftshader` |
| 版本 | `voo-design` 1.0.0-beta.16，HEAD `617f2806` |

### BEFORE / AFTER 的含义

任务要求“每个数字给前后对照”，但本任务同时要求**不改产品代码**，所以这里没有
“优化前 vs 优化后”的代码对照。所有 BEFORE/AFTER 都是**同一份代码在两种运行条件
下的对照**，每张表都写明具体含义：

- FIG 导入/导出：**BEFORE = 冷启动首轮**（新进程：模块加载、schema 编译、JIT），
  **AFTER = 稳态中位数**（同一进程 5 轮）。
- 画布 FPS：**BEFORE = 默认硬件 GPU**，**AFTER = 软件光栅回退**（SwiftShader）。
- 引擎指标：**BEFORE = 仓库已提交的 Linux Xeon 基线**，**AFTER = 本机 M4 Pro 复跑**；
  只用于说明主机差异，不能用来判断代码变化。

### 测量方式与限制

- FIG 夹具：用生产 Kiwi schema 生成 10 个 Frame × 10 个 Group × 叶子的文档
  （矩形/椭圆/文本混合），经 `serializeFigArchive` 写成真实 `.fig` 压缩包。
- 导入：`figBytesToVooFileStreaming`（生产导入路径；Node 下同线程执行）。
  每个尺寸在新进程中跑 5 轮，第 1 轮为冷启动，其余取中位数；另测一次
  `structuredClone(vooFile)` 作为 worker→编辑器传输的代理。
- 导出：先导入一次取得 `figSource` 与 `sceneDoc`，再测
  `buildFigContainer`、`serializeFigFile`、`serializeFigArchive`（生产保存路径）。
- 内存：`process.resourceUsage().maxRSS` 是进程峰值 RSS 高水位；`heapUsed`
  在 `--expose-gc` 下强制 GC 后读取。分别记录单次操作峰值和连续 5 次高水位。
- 这些都是单机单次会话的 wall-clock 数字，机器上可能有其他进程；同一场景
  不同进程间波动约 ±15%，应看量级和前后差值，不要当微基准。
- Node 测量不包含 Web Worker 的 postMessage/结构化克隆的真实浏览器开销、
  图片资源持久化、React 渲染和首帧绘制；FPS 测量不包含真实鼠标输入延迟。
- FPS harness 在测量全部完成后，其 GPU 预览像素一致性检查失败
  （`GPU preview mismatch: {"x":-10,"fill":"#ff6633"}`），因此命令退出码为 1；
  FPS 数据在失败前已经采集完成。这是当前 harness/渲染路径的问题，另行报告。

## 2. 大文档夹具

| 节点数 | Kiwi nodeChanges | `.fig` 归档字节 | 导入后场景图层 | 导出 `.fig` 字节 |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 999 | 39,052 | 1,007 | 40,248 |
| 5,000 | 5,000 | 74,505 | 5,008 | 86,365 |
| 10,000 | 10,000 | 118,852 | 10,008 | 148,418 |

场景图层比输入多，因为 Frame 背景层等会被导入为独立图层。夹具是合成文档，
不是真实 Figma 文件；文本使用 `Inter`，无图片资源。

## 3. FIG 导入

| 节点 | BEFORE 冷启动 ms | AFTER 稳态中位数 ms | 最小值 ms | p95 ms | 传输 clone ms | 单次峰值 RSS Δ MB | 连续 5 次高水位 Δ MB | GC 后保留堆 MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 54.5 | 14.6 | 14.2 | 54.5 | 25.6 | 33.7 | 75.9 | 4.3 |
| 5,000 | 97.7 | 46.4 | 36.0 | 97.7 | 122.1 | 79.9 | 273.6 | 4.3 |
| 10,000 | 141.6 | 72.6 | 64.9 | 141.6 | 254.1 | 150.9 | 427.8 | 4.4 |

- 冷启动固定成本约 35–55 ms（模块加载 + schema 编译 + JIT），在 1,000 节点时占主导。
- 稳态映射近似线性，约 **7–15 ms / 1000 节点**。
- **传输 clone 约 25 ms / 1000 节点，且在 10000 节点时是映射本身的 3.5 倍**，
  是导入体验的最大单项。
- 订阅 chunk（`onChunk` + 800 节点分块，10000 节点）：稳态中位数 **82.3 ms**
  （vs 72.6 ms，约 +13%），首块 **50.3 ms**，共 13 块。不订阅时 worker 不发送
  chunk；真实编辑器的分块传输收益需要在浏览器里另测。

### 3.1 后续优化：共享中性 adjustments（本次提交）

10000 节点场景的节点 JSON 为 32.31 MB，其中 `adjustments` 占 27.39 MB
（**85%** 的节点 JSON）；把 `adjustments` 从克隆对象里去掉，结构化克隆从
274.1 ms 降到 18.6 ms（**93% 的 clone 时间**）。此前每个图层都由
`getBaseDefaults()` 新建一份 45 键的默认 adjustments 对象，10,008 个图层里有
9,514 个不同实例。FIG 导入路径现在把这些中性记录统一指向一条**深度冻结**的共享对象
（`NEUTRAL_ADJUSTMENTS`）；`postMessage` 的结构化克隆保留引用共享，所以整条记录只复制一次。
克隆不保留 frozen 状态，因此 `figma_import_client.js` 在收到结果后调用
`freezeSharedAdjustments()` 重新冻结共享副本，防止原地修改影响所有图层。

| 节点 | clone BEFORE ms | clone AFTER ms | 降幅 | 5 次导入+clone 峰值 RSS BEFORE MB | AFTER MB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 25.6 | **2.1** | −91.8% | 103.7 | **53.1** |
| 5,000 | 122.1 | **6.9** | −94.3% | 314.4 | **173.0** |
| 10,000 | 254.1 | **13.5** | −94.7% | 516.1 | **279.2** |

映射输出一致性：同一份 10000 节点导入中，共享记录的文档与“展开回逐图层默认对象”的
文档序列化后 SHA-256 相同（`cd46ef1c…0163`），图层数仍为 10,008；映射稳态中位数
69.6 ms（原 72.6 ms，属噪声，映射逻辑未改）。唯一 adjustments 实例数从 9,514 变为 **1**。
由于节点 ID 是随机 UUID，跨进程哈希不可直接比较，所以一致性是在同一进程内对
“共享表示”和“逐图层展开表示”做字节级比较。

### 阶段分解（冷启动单轮，ms）

| 节点 | 解包 ZIP | Kiwi 解码 | 拓扑/实例索引 | 节点映射 | 合计 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 8.1 | 29.8 | 3.9 | 14.3 | 56.1 |
| 5,000 | 8.5 | 37.5 | 9.8 | 39.4 | 95.2 |
| 10,000 | 8.9 | 44.3 | 16.9 | 73.7 | 143.6 |

Kiwi 解码有约 30 ms 的固定成本（schema 编译），节点映射随规模增长最快。

## 4. FIG 导出

| 节点 | BEFORE 冷启动 ms | AFTER 稳态总 ms | 构建容器 ms | Kiwi 序列化 ms | 归档（含再次序列化 + ZIP）ms | 输出 KB | 连续 5 次峰值 RSS Δ MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 48.6 | 39.1 | 2.0 | 17.8 | 19.4 | 39.3 | 80.0 |
| 5,000 | 174.7 | 153.5 | 7.2 | 71.8 | 73.2 | 84.3 | 252.7 |
| 10,000 | 326.7 | 286.9 | 13.9 | 134.5 | 139.2 | 145.0 | 353.4 |

> 表中“稳态总”为 `构建 + 序列化 + 归档`；由于归档内部会再次序列化，生产实际
> 耗时是 **构建 + 归档 ≈ 21.4 / 80.4 / 153.1 ms**（1k/5k/10k）。ZIP 与元数据的
> 边际成本只有约 **1.6 / 1.4 / 4.7 ms**，导出时间几乎全是 Kiwi 编码。

- 导出近似线性，约 **29–31 ms / 1000 节点**（生产路径）。
- 冷启动多出约 10–40 ms JIT/模块成本。
- 与导入映射（约 7–15 ms / 1000 节点）相比，**导出每节点贵 2–4 倍**。

## 5. 画布 500 图层 FPS

场景：500 个矩形（默认）或混合场景（图片、嵌套 Frame、阴影），`zoomToFit` 后
全可见，连续 3 秒正弦平移/缩放/拖动。`avgFps` 是 rAF 回调节奏，不是 GPU 呈现帧数。

| 场景 | BEFORE 硬件 GPU FPS | AFTER 软件光栅 FPS | 软件 p95 帧间隔 ms | 硬件 p95 帧间隔 ms |
| --- | ---: | ---: | ---: | ---: |
| 500 图层 · 平移 | 60.0 | 28.35（复跑 33.96） | 50.0 | 16.8 |
| 500 图层 · 缩放 | 60.0 | 31.16 | 50.0 | 16.7 |
| 500 图层 · 拖动 | 60.0 | 27.18 | 66.6 | 16.7 |

- 硬件 GPU 下 500 图层的三种场景全部 60 FPS（181 帧 / 3.0 s），混合场景同样 60 FPS：
  已被 vsync 封顶，**500 图层不是当前硬件上的瓶颈**。
- 后续修复：`skia-rect-preview-parity.mjs` 不再要求 PNG 逐字节相等，而是解码后比较：
  任一通道差 ≤ 4 且差异像素 ≤ 2% 视为通过。修复前实测最坏情况为最大通道差 3、
  0.99% 像素（540,000 像素中 5,342 个，均值为 1.49），来自 Skia 对分段录制图片
  与单独重绘矩形在共享边缘上的抗锯齿差异。修复后连续两次干净运行都 exit 0，
  另一次使用默认 30 FPS 门限、500 图层 pan/zoom/drag 的运行也 exit 0；
  `gpuPreviewPixelsMatch`、`cameraPixelsMatch`、`previewPixelsMatch` 均为 true。
- 软件光栅回退时降到 27–34 FPS，p95 帧间隔 50–67 ms，说明成本主要是原生光栅/合成，
  不是 JS（每帧 `updateMs` 只有 0.02–0.1 ms）。
- 5,000 图层对照：硬件平移 60 FPS，软件平移 34.81 FPS（p95 33.4 ms）。
- 5,000 图层手柄拖拽（`canvas-large-document.e2e.mjs`，通过）：
  帧间隔 p50 16.7 / p95 50 / max 83.3 ms，长任务 3 个（p95 92 ms，max 92 ms），
  事件到帧 p95 32 ms / max 55.8 ms。大文档拖拽仍有可感知卡顿。

### 5.1 选中 500 图层的 FPS 与优化

在 FPS harness 中新增 `select` 场景（约每秒 33 次切换选中前 100 个图层），
500 图层、每次 3 秒、headless Chromium：

| 场景 | 硬件 GPU BEFORE | 硬件 GPU AFTER | 软件光栅 BEFORE | 软件光栅 AFTER |
| --- | ---: | ---: | ---: | ---: |
| 500 图层 · 选中切换 | 59.33 FPS (p95 16.8 ms) | 58.34 FPS (p95 16.8 ms) | 4.52 FPS (p95 516.6 ms) | 4.35 FPS (p95 466.7 ms) |

- 硬件路径接近 vsync 上限，前后差异在噪声内；软件光栅由原生重绘主导，JS 优化不影响。
- 硬件 3 秒选中压力的 CPU profile 中，`updateScrollState` 的 self time 为
  **137.5 ms**，是最大的应用代码单项。它原来在没有依赖数组的 `useLayoutEffect`
  里每次 render 都读 `scrollWidth/clientWidth`，强制同步布局。
- 优化：改为 `useCallback`，并用 `ResizeObserver` / `MutationObserver` /
  `scroll` / `resize` 事件驱动，只在动作列表内容、尺寸或滚动位置可能变化时读取。
  优化后该函数从 profile 顶部消失（self time 0）。
- 像素一致性：在 1440 / 1100 / 900 / 700 / 520 五个视口宽度下，对任务栏容器
  截图取 SHA-256；优化前后五次哈希完全一致（`17cc7e46…`、`2d454099…`、
  `b3a3cbe1…`、`c8b183a4…`、`1ebc477e…`），优化后两次复跑也一致。

### 5.2 50,000 图层（PM 回归目标）

PM 报告的真实 56k 图层 `.fig` 为 0.5–1.3 FPS。本机用同一个 FPS harness 构造
50,000 个矩形的合成文档（`VOO_FPS_NODES=50000`），另跑混合场景
（图片、嵌套 Frame、阴影）：

| 场景 | FPS（多次运行） | p95 帧间隔 ms |
| --- | --- | ---: |
| 50k 矩形 · 平移 | 45.42（另一次 profile 运行 59.67） | 16.8 |
| 50k 矩形 · 缩放 | 42.10 | 16.8 |
| 50k 混合 · 平移 | 31.16 / 29.84 / 32.16 / 48.07 | 16.7–33.4 |
| 50k 混合 · 缩放 | 52.38 / 51.72 / 52.05 / 51.71 | 16.7–16.8 |

- **合成夹具没有复现 0.5–1.3 FPS。** 真实 `.fig` 的文本、矢量、蒙版、效果和
  图片回退路径远比矩形网格重，必须用真实文件才能复现 PM 的数字。
- 50k 的平移均值波动很大（29.8–48.1 FPS），但 p95 帧间隔仍是 16.7 ms：
  少数长停顿拉低了均值，而不是每帧都慢。本次唯一的画布改动（选中任务栏）
  不在平移/缩放路径上，50k 的前后 FPS 差异完全是噪声，不能声称提升。
- 50k 混合平移的 CPU profile（4.3 s 采样）应用代码热点：

| 函数 | self ms | 占比 | 调用链 |
| --- | ---: | ---: | --- |
| `default-value-matcher` 匿名函数 | 531.9 | 12.4% | `isDefaultAdjustments` ← `serializeSceneNode` ← `serialiseDocument` ← autosave `save` |
| `use_workspace_chrome` `paint` | 448.7 | 10.4% | 每帧读 `stage.clientWidth/clientHeight`（第 15 行）强制布局 |
| `editor_engine` `render` | 148.6 | 3.7% | 画布绘制 |
| `drawLayoutGrids` | 83.9 | 2.1% | 每帧扫描全部节点 |
| `collectDocumentAssets` | 66.4 | 1.5% | 自动保存 |
| `serializeSceneNode` | 65.5 | 1.6% | 自动保存 |
| `encodeVooBinary` | 33.7 | 0.8% | 自动保存 |
| `drawSections` | 43.6 | 1.0% | 每帧扫描全部节点 |

- **额外发现（已在 5.4 修复）**：`editor-pages` 的高度会随 canvas backing store
  反馈增长。500 图层时实测 `editor-pages` 可达 1,552,500 px、chrome canvas
  1,230,950 px；继续运行会触到 Chromium 的 2^25 像素上限。原因链是画布以
  `stage.clientHeight` 设置自身高度，而 stage 的高度又由内容驱动的（绝对定位 +
  `h-full` 在 auto 高度下回退到内在尺寸），因此互相撑大。

### 5.3 验证记录

- FIG/画布相关单测（figma 全套、worker 订阅、损坏输入、`voo_to_fig`、`voo_file_save`、
  `default-value-matcher`、`live_filter_stack`、`canvas_backing_store`、`free-canvas-surface`）
  跑两次，均为 **247 项通过**。
- `node tests/e2e/figma-import-fidelity.e2e.js` 跑两次均通过；`node tests/e2e/canvas-large-document.e2e.mjs`
  跑两次均通过（5000 图层拖拽，后一次帧间隔 p95 33.4 ms、最长长任务 61 ms）。
- FPS harness：多次运行 exit 0。backing store 修复后又跑两次默认 30 FPS 门限的
  500 图层 pan/zoom/drag/select，两次都通过，且 `previewPixelsMatch`、
  `gpuPreviewPixelsMatch`、`cameraPixelsMatch`、`samplePixelsMatch` 全为 true；
  50k 复测运行同样 exit 0。
- 全量单测：10 项失败（4 个文件，缺失 `dist/` 构建产物的环境问题），在未应用本次改动的 HEAD 上复跑得到完全相同的 10 项失败，与本次改动无关。
- `npm run build` 通过。

### 5.4 修复：canvas backing store 与 `editor-pages` 高度反馈循环

- 根因：多个工作区画布用 `stage.clientHeight` 设置自身尺寸，而 stage 的高度又是
  内容驱动的（绝对定位 + `h-full` 在 auto 高度下回退到内在尺寸），于是画布越大、
  stage 越高、画布更大。
- 修复：`resizeCanvas()` 现在把所有实时编辑器表面限制在**视口 × DPR** 内，并统一
  经过 `canvas_backing_store.js` 的硬上限（单边 8192、总像素 2^24，即 2^25 的一半）；
  `skia_host.resize()` 与自由画布的 `freeCanvasSurface` 使用同一上限。文件导出不
  走这条路径。
- 修复前后尺寸（500 图层，1440×1000 视口）：

| 表面 | BEFORE | AFTER |
| --- | ---: | ---: |
| `editor-pages` clientHeight | 1,552,500 px（另一次 13,515,900 px） | **3,400 px** |
| `workspace-chrome-canvas` | 1436 × 1,230,950 | **1436 × 1,000** |
| `workspace-skia-canvas` | 1436 × 329,750 | **1436 × 1,000** |
| backing store 上限 | 无 | 单边 ≤ 8192，总像素 ≤ 2^24 |

- `tests/unit/canvas_backing_store.test.js` 断言：普通 1440×1000 在 DPR 1/2 下不缩放；
  1436×33,554,432 @2 被限制到远低于 2^25；像素上限生效时保持宽高比；非法输入回退 1×1。
- 像素对照：可见区域内 Skia 表面的 SHA-256 修复前后完全一致（两次运行都是
  `a97f1630…58d0`）。chrome 表面修复前在可见区域是**全透明**（超尺寸画布没有画出
  内容），修复后出现 1,202 个不透明像素的选中手柄；整页 1440×1000 截图 PSNR 为
  **25.1 dB**，差异主要来自原本被挤到视口外的底部 UI 回到视口内。因此这里
  **不能声称整页像素完全一致**：这是把被撑坏的布局修回视口，像素变化是修复的
  一部分；能确认的是画布可见内容（Skia 表面）一致，chrome 从缺失变为正确绘制。

### 5.5 50,000 图层复测与 profile 前后对照

| 场景 | BEFORE（修复前多次运行） | AFTER（修复后多次运行） | p95 帧间隔 |
| --- | --- | --- | ---: |
| 50k 混合 · 平移 | 29.84 / 31.16 / 32.16 / 48.07 FPS | 45.75 / 46.08 / 46.41 / 49.73 / 50.39 FPS | 16.7–16.8 ms（前后相同） |
| 50k 混合 · 缩放 | 51.71 / 52.05 / 52.38 FPS | 51.71 FPS | 16.8 ms |

- p95 帧间隔前后都是 16.8 ms；均值仍被偶发自动保存停顿支配，单次运行波动
  29.8–50.4 FPS。AFTER 的样本整体更高，但 BEFORE 也出现过 48.07，因此
  **不把均值差当成已证明的 FPS 提升**。
- 逐项修复时，每个强制布局热点都从 profile 顶部消失（self time）：

| 热点 | 修复前 | 修复后 |
| --- | ---: | ---: |
| `workspace-free-artwork.paint` 内 `getBoundingClientRect` | 528.9 ms (14.5%) | 0 |
| `use_skia_page.paint` 内 `getComputedStyle` | 494.0 ms (11.6%) | 0 |
| `use_workspace_chrome.paint` 每帧读 `clientWidth/clientHeight` | 448.7 ms (10.4%) | 0 |

  这些数字来自连续的几次 profile，而不是同一张快照；修复方式是缓存尺寸/主题色，
  由 `ResizeObserver`、主题事件和画布 resize 使缓存失效。

### 5.6 自动保存 `isDefaultAdjustments` 深比较

- `DEFAULT_ADJUSTMENTS` 现在就是 FIG 导入共享的冻结中性记录，
  `isDefaultAdjustments` 的身份快路径对导入图层直接命中。
- 微基准（10,000 个 FIG 导入图层，7 轮中位数）：新建中性对象的深比较
  **50.09 ms** → 共享记录身份判断 **0.07 ms**（约 714×）。
- 对 56k 真实文件，每次序列化预计省约 280 ms（按 10k=50 ms 线性外推，未在真实文件上验证）；
  50k 合成 harness 的节点来自工厂新建对象，不共享该记录，所以 harness FPS 不受影响。

### 5.7 后续：自动保存深比较与 layout grid 热点

- **为什么身份快路径没命中**：50k harness 的图层来自 `createRectNode()` →
  `getBaseDefaults()`，每个图层都新建一份 45 键的 adjustments 对象，所以
  `adj === DEFAULT_ADJUSTMENTS` 永远为假。现在 `getBaseDefaults()` 直接返回共享的
  冻结中性记录；编辑操作本来就是替换整个对象（PSD 调整图层在
  `createAdjustmentNode` 里显式分配自己的记录并原地修改，不受影响）。
- **结果**：50k 混合平移 profile 中 `default-value-matcher` 的 self time
  **543.9 ms (12.4%) → 0**（最终 profile 中没有采样）。
- **结果不变的证明**：`default-value-matcher.test.js` 的 4 项测试（含对每个 JSON
  叶子做变异）全部通过；全量单测只剩 5 项已知的环境失败（缺少 Tauri/Windows
  运行环境）；节点序列化内容不变：共享记录展开回逐图层默认对象后
  JSON 完全一致（第 3.1 节的同进程对照，本次复跑 `ca032a4c…e8ce`；节点 ID 是
  随机 UUID，跨进程哈希不可比）。
- **layout grid**：`drawLayoutGrids` 现在按不可变节点数组缓存“带 layoutGrid 的
  图层”，并按节点字段签名缓存几何；平移/缩放不再全量扫描或重建。50k 平移
  profile 中 `drawLayoutGrids` 的 self time **90.5 ms (2.1%) → 0**。
- 50k 混合平移在最终 profile 中为 **49.67 FPS**（上一轮最终值 49.73，p95 16.8 ms）：
  两个热点消失后均值没有明显变化，因为剩余时间由原生绘制和自动保存的其他阶段
  支配；最终 profile 的前三名是 `editor_engine` render 监听器 167.1 ms (5.0%)、
  `encodeVooBinary` 46.9 ms、`collectDocumentAssets` 44.6 ms。
- Skia 可见区域 SHA-256 仍是 `a97f1630…58d0`（两次运行一致）。

### 5.8 后续：`editor_engine` render listener 分解

用临时的 `performance.now()` 累加（测量后已移除）分解 50k 混合平移的 rAF 回调，
161 帧：

| 子项 | 耗时 ms | 每帧 ms |
| --- | ---: | ---: |
| stage 绘制 | 52.3 | 0.32 |
| workspace chrome 订阅者 | **95.7** | 0.59 |
| free artwork 订阅者 | 90.6 | 0.56 |
| skia page 订阅者 | 62.2 | 0.39 |
| page chrome 同步 | 55.2 | 0.34 |
| 任务栏矩形同步 | 2.4 | 0.01 |
| 图层面板重绘 | 0.2 | 0.00 |
| 演示历史 | 1.1 | 0.01 |

- 最大的子项是 workspace chrome。它内部的 `drawSections`（18.1 ms）和
  `drawRegions`（14.6 ms）每帧都对全部 50,000 个节点做 `filter`。
- 优化：按不可变节点数组缓存 Section/Region 候选列表（WeakMap），绘制逻辑不变；
  Region 列表保留隐藏项，避免索引颜色错位。
- 结果：workspace chrome 订阅者 **95.7 → 16.1 ms（−83%）**；50k 混合平移
  **49.67 → 50.72 FPS**（p95 16.8 ms，均值差仍在噪声内）。
- Skia 可见区域 SHA-256 保持 `a97f1630…58d0` 不变。

### 5.9 后续：free artwork 订阅者与 bitmap cache

50k 混合平移的 artwork 订阅者（第 5.8 节为 90.6 ms）profile 分解：

| 层级 | self ms | 说明 |
| --- | ---: | --- |
| `getArtworkStamp` | 1.2 | 每帧计算 artwork 指纹 |
| └ `clippingResources` | 0.0 | 遍历所有资源图层 |
| └ `getPaintBitmap` → `bitmapSourceOf` | 5.0 | 取图片位图 |
| └ `bitmap_cache.get` | 17.6 | 每帧对每个图片做 LRU 访问 |
| └ `touch` | 12.2 | `delete` + `set` 重排 LRU、重算字节数 |
| └ `estimateImageBytes` | **24.4** | 每次读取图片宽高 |

- 根因：`touch()` 对每个图片、每一帧都重排 LRU 并重新估算字节数，包括**已 pin**
  的条目；pin 的条目永远不会被淘汰，LRU 顺序对它们没有意义。
- 修复：当缓存里已经是同一张图片且该 key 已 pin 时，`touch()` 直接返回；
  字节计数不变，淘汰行为不变。
- 结果（50k 混合平移，两次运行）：

| 指标 | BEFORE | AFTER（两次） |
| --- | ---: | ---: |
| free artwork 订阅者 | 90.6 ms | **51.5 / 62.4 ms**（−43% / −31%） |
| 50k 平移 FPS | 50.72 | 51.05 / 51.38 |
| p95 帧间隔 | 16.8 ms | 16.7 / 16.8 ms |
| Skia 可见区域 SHA-256 | `a97f1630…58d0` | `a97f1630…58d0` |

- 剩余 artwork 成本主要是 picture paint 与每帧重建 `clippingResources` 数组，
  是下一个候选；本轮 FPS 均值差仍在噪声内，可复现的收益是订阅者耗时。

### 5.10 后续：clippingResources 每帧重建

上一轮之后 artwork 指纹已从 71.7 ms 降到 **16.4 ms**，其中 `clippingResources`
14.3 ms（`getPaintBitmap` 8.9 ms、自身 3.1 ms、数组 push 1.7 ms）：
每帧仍会遍历资源图层，并为 image paint 重新展开 `{ ...node, imageId, src }`。

- 优化：按不可变节点数组缓存“查找描述表”（WeakMap，键是节点数组身份），
  stand-in 对象只构造一次；每帧仍然实时读取 bitmap/mask，所以图片加载、
  笔触、撤销等变化照常被 artwork 指纹发现。节点数组身份变化即失效。
- 微基准（10,000 个混合节点，9 轮中位数）：`clippingResources`
  **0.787 → 0.369 ms（2.13×）**。
- 50k 混合平移：free artwork 订阅者 **54.2 ms**（pinned 修复后为 51.5 / 62.4 ms，
  更早为 90.6 ms），FPS **51.38**，p95 16.8 ms；订阅者层面差异已在噪声内，
  可复现的收益是函数级 2.13× 与每帧分配减少。
- Skia 可见区域 SHA-256 保持 `a97f1630…58d0` 不变。

### 5.11 后续：软件光栅路径（500 图层）没有可安全落地的 JS 优化

软件光栅（`VOO_FPS_GPU=software`，SwiftShader）在 500 图层平移的 profile：

| 项 | 值 |
| --- | ---: |
| idle | 86.4% |
| program（未归属的原生） | 8.4% |
| `toDataURL`（测量后的像素一致性检查） | 3.8% |
| 最大的 JS 函数 | < 3 ms |

订阅者分解（177 帧，pan+zoom）：stage 6.7 ms、skia page **134.1 ms**、
workspace chrome 8.2 ms、free artwork 2.1 ms、page chrome 0.8 ms、任务栏 2.2 ms、
演示历史 1.2 ms。Skia 的 JS 每帧只有约 0.76 ms；`skiaPerf` 显示 3 秒内只发生了
**2 次** `host.draw`，但每次 `present` 在 SwiftShader 下约 **31 ms**。也就是说，
慢的是 CanvasKit/合成器的软件栅格，不是 clipping 或场景转换。

- 实验：把空的 `workspace-skia-canvas` 隐藏后，软件平移从 30.5 升到 36.46 FPS，
  但这个画布在真正绘制时承载画面，不能永久隐藏，因此**没有采用**。
- 结论：在本机可做的、保持像素不变的 JS 级优化已经到顶；真正的软件路径改进需要
  Skia 路径的相机图片缓存（把已栅格化的画面按平移量 blit），这是较大的功能，
  不适合作为最小改动。硬件路径 500 图层仍是 60 FPS（vsync 封顶），
  软件 28–34 FPS 是软件渲染环境的下限，不代表普通用户。
- 相关像素一致性检查（FPS harness 的 preview/camera/Skia preview/sample）在两种
  GPU 模式下都通过。

### 5.12 后续：Skia 相机图片缓存的评估（未落地）

先做了最小版本：相机移动时对 Skia 画布只做 CSS `translate/scale`，停止 160 ms
后再精确重绘，最终像素不变。结果在弱项上**变慢**：

| 500 图层 | BEFORE | CSS 变换预览 | 结论 |
| --- | ---: | ---: | --- |
| 软件光栅 · 平移 | 28.35–33.81 FPS（p95 33.4–50 ms） | **16.15 FPS**（p95 133.4 ms） | 回退 |
| 软件光栅 · 缩放 | 24.53–31.16 FPS | 30.0 FPS | 无明确收益 |
| 硬件 GPU · 平移/缩放/选中 | 60 FPS | 60 FPS | vsync 封顶，测不出差异 |

该改动已回退。随后对 Skia host 计时（临时插桩，已移除）发现：软件光栅的 3 秒
运行里 `host.draw` 只发生 **2 次**，每次 `present` 约 **31 ms**。**平移帧并不经过
Skia 重绘**，所以“缓存 Skia 渲染结果”无法解决 28 FPS 的平移弱项；真正成本在
合成器/2D artwork/chrome 表面的每帧合成。

完整 surface-snapshot 相机的成本估计（未实施）：

- 代码量约 100–150 行：`skia_host.js` 里保存上一帧的 CanvasKit Image、view 变换、
  场景签名；相机帧用 `drawImage` + 平移/缩放代替 `render`；160 ms 静默后精确重绘。
- 失效条件：docs 身份、revision、layouts、hiddenNodeId、背景、尺寸/DPR、
  spatialIndex、resolveImageUrl 变化；selection 不进入 artwork 画布。
- 风险/成本：`makeImageSnapshot()` 在 on-screen WebGL surface 上是 GPU 读回，
  每张约 1436×1000×4 ≈ 5.7 MB，需要显式 `delete()`；WebGPU 后端每次
  `acquireSurface()` 都新建 surface，需排除；必须验证 settled 画面像素一致。
- 预期收益：只对真正重绘场景的帧有效，对本次的平移弱项收益有限。建议先把
  软件合成的图层数/面积降下来（例如减少全视口透明画布），再决定是否值得做。

### 5.13 后续：软件光栅的合成表面成本

500 图层、软件光栅、平移 3 秒。逐个隐藏表面只用于测量（harness 新增
`VOO_FPS_HIDE=<testid,...>` 诊断开关），不代表产品行为：

| 配置 | FPS | p95 帧间隔 ms |
| --- | ---: | ---: |
| 基线 | 22.54–28.76 | 66.6–83.3 |
| 隐藏 `workspace-chrome-canvas` | **53.67** | 16.8 |
| 隐藏 `workspace-skia-canvas` | 29.34 | 50.1 |
| 两者都隐藏 | 52.71 | 16.8 |

- 表面清单（DPR 1）：`workspace-skia-canvas` 1436×1000、
  `workspace-chrome-canvas` 1436×1000、`editor-free-pointer-surface`
  CSS 1436×743 但 backing store 0×0（不参与合成）。也就是两个全视口表面。
- chrome 表面是主要成本：隐藏它提升约 **+138%**，隐藏 skia 只有约 +29%，
  两者都隐藏与只隐藏 chrome 几乎相同。软件合成的瓶颈是 chrome 表面的
  重绘 + 合成，不是 Skia 画面。
- 重试：在运动缓存里加上 `__vooEditor` 就绪门槛后，FPS harness 不再启动超时。
  两种最小改动在 500 图层软件平移上的结果：

| 变体 | FPS | p95 帧间隔 ms |
| --- | ---: | ---: |
| 基线 | 22.54–28.76 | 66.6–83.3 |
| 静态层 + CSS 变换跟随相机，160 ms 后精确重绘 | **19.89** | 100.0 |
| 仅冻结 chrome 重绘（不做变换），160 ms 后精确重绘 | 29.5 | 66.7 |

- 结论：CSS 变换让软件合成**更慢**；单纯冻结重绘与基线在噪声内。成本来自把可见
  chrome 层合成到画面这件事本身，而不是重绘。隐藏它（53.67 FPS）才有效，但这会
  丢内容。两种变体都已回退，**没有保留产品代码改动**。
- 成本估计：剩余可行方向只有把 chrome 合并进 artwork 表面，或把 chrome 画布缩到
  实际绘制区域。前者涉及 2D chrome 与 CanvasKit artwork 两套渲染上下文，预计
  100–200 行并需要逐场景像素验收；后者对铺满视口的选择框/标尺帮助有限。建议先在
  真实 56k 文档上确认 chrome 表面占比，再决定是否值得做。

### 5.14 后续：复现 56k 真实文件的 FPS 崩塌

给 FPS harness 增加 `VOO_FPS_IMAGE_SIDE` / `VOO_FPS_IMAGE_COUNT` / `VOO_FPS_TEXT_EVERY`
后构造更接近真实 `.fig` 的文档：**50,000 个节点**、200 张 512² 噪声 PNG
（每张源数据约 1 MB，唯一 image id）、每 10 个节点一个文本层、混合 Frame 与阴影。
硬件 GPU、每个场景 3 秒：

| 场景 | BEFORE | AFTER（限制封面采样后） |
| --- | ---: | ---: |
| 平移 | **3.88 FPS**（p95 3616.5 ms） | **40.78 FPS**（p95 16.7 ms） |
| 缩放 | 29.83 FPS | 32.49 FPS（p95 16.8 ms） |

- 这复现了 PM 报告的数量级（0.5–1.3 FPS）：图片更多、更大时会继续下降。
- Profile 表明崩塌**不是绘图**，而是草稿自动保存：`projectCover` 729 ms、
  `createProjectCover` 273 ms、原生 `encode` 1423 ms、`encodeVooBinary` 445 ms、
  draft store 254 ms。封面是 ≤512 px 的缩略图，但 SVG 生成与栅格化随 50k 图层线性增长。
- 修复（一处）：`projectCover` 对超过 **4,000** 个节点的页面按均匀 stride 采样，
  保留首层与最顶层；512 px 缩略图看不出更多细节。新增一项封面单测。
- 注意：这次崩塌发生在“编辑后的草稿自动保存”窗口，而不是平移渲染本身；
  真实文件若同时有绘制成本，需要真实文件才能进一步区分。

### 5.15 后续：草稿自动保存的封面与编码

- 草稿路径确实会生成封面（`writeDraftSnapshot` → `createProjectCover`）。封面只是
  ≤512 px 的缩略图，但每次草稿写入都要对整页做 SVG 生成与栅格化。
- 本次：超过 `DRAFT_COVER_NODE_LIMIT`（5,000 图层）的草稿跳过封面；小文档保持原
  行为（`welcome-covers` e2e 的契约不变），项目列表在显示时按需生成，并受第 5.14
  节的 4,000 节点采样上限约束。
- 50k 真实感夹具复测：平移 **40.78 → 37.67 FPS**，缩放 **32.49 → 38.45 FPS**
  （p95 16.7–16.8 ms）。差异在噪声内，封面已不是主要成本。
- 剩余大项是 `encodeVooBinary`：profile 中 JS self 445 ms、原生 `encode`
  （JSON header 的 UTF-8 编码）1,423 ms、IndexedDB 写入 254 ms。header 是整份文档
  JSON，而且根 `document.nodes` 与 `pages[i].sceneDoc.nodes` 是同一个数组，会被
  序列化两次。
- 没有继续压缩/去重的原因：安全的去重需要改 `.voo` 二进制格式（解码端兼容），
  或把编码移到 worker（仍要付一次结构化克隆）；单纯延长 debounce 只会把同一段
  约 2 秒的主线程停顿推迟，不能消除。建议下一步单独评估 header 去重或 worker 编码。

| 50k 真实感文档，一次草稿写入 | BEFORE | AFTER |
| --- | ---: | ---: |
| 封面 SVG + 栅格化（`projectCover` + `createProjectCover`） | ~1,002 ms | 0（>5,000 图层跳过） |
| `encodeVooBinary` JS self | 445 ms | 未变（未重新 profile） |
| 原生 UTF-8 `encode` | 1,423 ms | 未变 |
| IndexedDB 草稿写入 | 254 ms | 未变 |
| 平移 FPS / p95 | 3.88 / 3,616 ms | 37.67 / 16.8 ms |
| 缩放 FPS | 29.83 | 38.45 |

### 5.16 后续：header 中重复的 nodes 数组

草稿形态里，focused page 的 `sceneDoc` 同时被展开到根 `document` 和 `pages`，
所以同一份节点数组在 header 里被 JSON 序列化两次。原型（50k FIG 导入文档，
同机同轮前后对照）：

| | 今天 | 去重后 |
| --- | ---: | ---: |
| header JSON | 323.15 MB | **161.58 MB（−50%）** |
| `encodeVooBinary` 中位数 | 650.8 ms | **357.5 ms（−45%）** |

- 去重条件：只删除与根 `document.nodes` **同一数组**的
  `page.sceneDoc.nodes`（按身份，不按内容比较），因此不会丢信息。
- 解码兼容：`decodeVooBinary` 在 page 缺少 `nodes` 键时从根恢复；旧文件
  （有 `nodes` 键，包括空数组）完全不受影响。原型验证恢复后的页面节点 ID
  序列与今天一致（50,008 个），且恢复为共享引用，与编码前的内存形态相同。
- 风险：新文件在旧版本应用里打开时 focused page 会为空（旧解码器没有回退）；
  旧文件在新版本里行为不变。项目不承诺向前兼容，必要时在发布说明中标注。
- 前向兼容修复（后续）：去重后的 header 现在写入 `version: 3`
  （`VOO_SHARED_PAGE_NODES_VERSION`）。旧应用的 `isValidVooFile` 只接受 1–2，
  会以 **“Invalid .voo file format”** 明确拒绝，而不是打开一个空页面；新应用的
  `VOO_SUPPORTED_VERSIONS` 为 [1,2,3]，v3 与 v2 走同样的校验，旧 v2 文件
  （page 自带 nodes）解码结果完全不变。双向测试：v3 被新校验器接受、不被旧版本
  集合接受；v2 文件解码后 page 仍拥有自己的 nodes 数组。
- 已实现：`encodeVooBinary` 去重、`decodeVooBinary` 恢复；新增 3 项单测
  （共享数组 round-trip、header 字节差、旧文件与空页面不变）。
- 注意：本次复测时主机 load average > 50（其他 agent 在跑测试），绝对耗时不可信，
  因此引用同轮前后对照的百分比；字节数是确定值。

### 5.17 后续：.voo 版本文档、错误文本与 Kiwi writer

- 新增 [docs/voo-format.md](../voo-format.md)：二进制容器布局与版本 1/2/3 的差异；
  v3 只表示 focused page 的节点数组共享根数组、旧解码器会拒绝。
- 打开不支持版本的文件时，错误从 `Invalid .voo file format` 改为带版本与本构建
  支持范围的说明（`version N is not supported (this build reads versions 1, 2, 3)`）；
  Finder 打开失败的 alert 也会附上原因。旧应用无法修改，仍显示旧文本。
- Kiwi writer（导出最大热点，75% 采样）：`ByteWriter` 从 JS number 数组改为可增长
  `Uint8Array`；`writeVarFloat` 复用共享 `Float32Array/Int32Array`；字段循环去掉
  `forEach` 闭包；ENUM 的 name→value 表按 definition 缓存。
- 对照（10k FIG message，827,892 字节）：输出 SHA-256 前后完全一致
  （`f6c44c2f…4dc4`）；`encodeKiwiMessage` 中位数 **136.4 → 87.4 ms（1.56×）**。
  主机有负载，绝对值只作同会话参考，字节一致性和倍数更可信。

### 5.18 后续：`buildFigContainer` 的兄弟列表 O(n²) 复制

Kiwi writer 优化后重新 profile 10k 导出：writer 仍占 69.5% 采样，之后的应用代码
是 `layerRecord` 24.7 ms 和 `buildFigContainer` 18.0 ms。

- 原因：`childrenOf.set(key, [...(childrenOf.get(key) ?? []), node])` 每加入一个子层
  都复制整个兄弟数组，宽 Frame 下是二次方。
- 修复：直接 `push` 到已有数组，顺序不变。
- 对照（8,000 图层，一半在同一个 Frame 下）：`nodeChanges + blobs` 的 SHA-256
  前后完全一致（`50fac7e1…33e9`）；`buildFigContainer` 中位数
  **20.6 → 14.0 ms**，最小值 **16.5 → 5.9 ms**。

### 5.19 后续：`nativeLayerTransform` 重复计算变换项

`layerRecord`（24.7 ms）的最大子项是 `nativeLayerTransform`（26.9 ms inclusive）。
它为了映射基向量 3 个点，调用 `fromNodeLocal` / `toNodeLocal` 共 6 次，每次都重新计算
`transformTerms`（含 `cos`/`sin`/`tan`）。

- 修复：在同一次调用内复用 node/frame 的 `transformTerms`；`fromNodeLocal` /
  `toNodeLocal` 增加可选参数，默认行为不变。
- 对照（8,000 图层）：`nodeChanges + blobs` SHA-256 前后一致（`50fac7e1…33e9`）；
  `buildFigContainer` 中位数 **6.7 → 6.2 ms**，最小值 **5.8 → 4.5 ms（约 −22%）**。
  主机负载会放大中位数波动，最小值更稳定。

### 5.20 后续：10k 导出的时间都去哪了（到此为止）

在 Kiwi writer、兄弟列表和变换项三处字节一致的优化之后，再 profile 一次 10k 导出
（10 轮，self time）：

| 项 | self ms | 占比 |
| --- | ---: | ---: |
| `writeSingle`（writer） | 1,220.8 | 51.6% |
| `writeDefinition`（writer） | 394.4 | 16.7% |
| idle | 164.5 | 6.9% |
| `TextEncoder` encode | 94.7 | 4.0% |
| GC | 51.2 | 2.2% |
| UZIP `deflateRaw` | 34.0 | 1.4% |
| 模块加载 | 31.0 | 1.3% |
| `layerRecord` | 24.0 | 1.0% |
| `enumValueOf` | 21.1 | 0.9% |
| `writeVarUint` | 19.0 | 0.8% |
| `buildFigContainer` | 13.1 | 0.6% |

- 又尝试了一处：把 `writeSingle` 的 if 链改成 `switch` 分派。结果
  `encodeKiwiMessage` 从 83.9 ms 变为 **89.8 ms（更慢）**，已回退；现有 if 链
  已经被 V8 优化得很好。
- 结论：writer 仍占 71%，其余单项都在 4% 以下；再做有把握的字节一致微优化收益
  已经很小。要继续需要结构性改动（例如按 definition 生成专用编码函数），
  不是本轮的最小改动范围。

### 5.21 后续：按 definition 生成的专用编码器（保留）

- `compiledDefinition(definition)` 为每种 definition 形状生成一个直线式编码函数：
  字段顺序、tag 和原生写入器都固化在函数体里，不再对每个值做类型分派；数组字段
  仍走通用 `writeField`，复杂类型走 `writeComplex`。字段名和 tag 全部用
  `JSON.stringify` 变成字面量，不会把 schema 内容当代码拼接。
- 若严格 CSP 禁止 `new Function`，自动回退到原来的通用循环，输出相同。
- 对照（10k FIG message）：

| | BEFORE | AFTER |
| --- | ---: | ---: |
| 字节数 | 827,892 | 827,892 |
| SHA-256 | `f6c44c2f…4dc4` | `f6c44c2f…4dc4` |
| `encodeKiwiMessage` 中位数 | 83.9–85.3 ms | **39.1 ms** |
| 最小值 | 83.3 ms | **38.1 ms** |

约 **2.1×**，超过保留所需的 20%，且输出逐字节一致，因此保留。

### 5.22 后续：`writeString` 直接编码进输出缓冲

生成式编码器之后重新 profile 10k 导出（10 轮，self time）的新前三：

| 项 | self ms | 占比 |
| --- | ---: | ---: |
| 生成的编码函数（实际写入工作） | 254.4 | 18.2% |
| `writeDefinition` 包装 | 240.6 | 17.2% |
| idle | 155.8 | 11.2% |
| `TextEncoder` encode + `encodeUtf8String` | 96.4 + 30.9 | 约 9% |

- 编码器缓存确认：`compiledDefinitions` 是以 definition 对象为键的 `WeakMap`，
  definition 来自 `schema.definitions` 的同一批对象，因此每个 shape 只生成一次，
  不会按记录重新生成。现有实现已经如此，无需新增测试。
- 再优化一处：`writeString` 改用 `TextEncoder.encodeInto` 直接写入
  `ByteWriter` 的 `Uint8Array`，不再为每个字符串分配临时数组再复制；容量按
  UTF-16 长度 × 3 + 1 预留。
- 对照（10k FIG message）：827,892 字节与 SHA-256 `f6c44c2f…4dc4` 不变；
  `encodeKiwiMessage` 中位数 **39.1 → 37.9 ms**，最小值 **38.1 → 36.6 ms**。

### 5.23 总览：所有优化后的 10k 端到端数字

同一份 `fig-10000.fig` 夹具（导入后 10,008 个场景图层），本机 M4 Pro，
各 5 轮中位数：

| 路径 | 组成 | 结果 |
| --- | --- | ---: |
| 导入 `.fig` → 文档 | 映射 + worker→编辑器 clone | **70.7 + 14.2 ≈ 84.9 ms**（首轮 132.1） |
| 导出 文档 → `.fig` | `buildFigContainer` + `serializeFigArchive` | **12.2 + 47.4 ≈ 59.6 ms**（其中 Kiwi 序列化 42.6，ZIP 约 4.8） |
| 导出 文档 → `.voo` 字节 | `encodeVooBinary` | **63.5 ms**（32.31 MB，version 3） |
| 导入 5 次峰值 RSS | | 236.5 MB |

相对本次优化前：FIG 序列化 **134.5 → 42.6 ms（约 3.2×）**；10k 导入完成时的
clone **254.1 → 14.2 ms**；`.voo` header 在 50k 原型上 **323.15 → 161.58 MB**。
`.voo` 导出 / 导入往返已由 `decodeVooBinary` 验证恢复页面节点引用。

剩余主要项与估计（10k 导出的 profile，按每轮折算）：

| 项 | 估计 | 说明 |
| --- | ---: | --- |
| 生成的编码函数实际写入 | ~25 ms | 本质工作，需减少写入字节或字段 |
| `writeDefinition` 包装/调用开销 | ~24 ms | 进一步内联可争 10–20%，整体收益 <5% |
| UTF-8 字符串编码 | ~13 ms | 已是 `encodeInto`，剩下是真实编码量 |
| GC | ~6 ms | 减少临时对象 |
| UZIP deflate | ~3 ms | 压缩字节必须不变，不能换实现 |
| `layerRecord` / `buildFigContainer` | ~4 ms | 已做过轮次 |

没有单项还能带来确定的 >20% 端到端收益（需要结构性改动或改变输出字节），
因此优化到此为止。

### 5.24 后续：冷启动时间

生产构建（`vite preview` + 全新 Playwright context，1440×1000，DPR 1）：

| 指标 | 值 |
| --- | ---: |
| first-paint / FCP | 20–24 ms |
| welcome 可交互 | 88–90 ms |
| 点击 New → editor DOM 挂载 | 87 ms |
| 点击 New → editor interactive（open guard off） | 889 ms |
| 启动 → editor interactive 合计 | 975–980 ms |

dev server 对照（仅用于归因，含 Vite 转换）：welcome 2.6 s、click→DOM 934 ms、
click→interactive 1.74 s。

- CPU profile（生产与 dev）里 86–95% 是 idle/native，最大的具名 JS 项只有个位数
  毫秒（dev：图层测量 7.1 ms、React `renderWithHooks` 5.8 ms、`canvaskit.wasm`
  26.4 ms 合计）。约 900 ms 主要是等待引擎 / CanvasKit wasm / 字体初始化，
  不是可优化的 JS 计算。
- 尝试并回退：welcome 空闲时用 `requestIdleCallback` 预加载 editor chunk。
  停留 1 秒再点击 New 的对照：`editorInteractive` 1,963 ms（预加载）vs 1,983 ms
  （无预加载），差 20 ms 属噪声；已回退。
- 结论：没有找到能带来明确 >20% 收益且安全的改动。若要继续，应针对 CanvasKit
  初始化（预实例化 wasm）或字体加载，但这会把成本提前，并影响从不打开编辑器的
  会话，需要单独评估。

### 5.25 后续：编辑器启动阶段分解

在生产构建里临时插入 `performance.mark`（测完已移除），全新 Playwright context，
1440×1000，DPR 1：

| 阶段 | 绝对 ms（从导航起） | 相对点击 New |
| --- | ---: | ---: |
| `voo:boot` 模块求值 | 31 | −59 |
| `voo:welcome` welcome 渲染 | 55 | −35 |
| `voo:fonts` 字体就绪 | 66 | −24 |
| 点击 New | 90 | 0 |
| `voo:doc` 文档进入 store | 97 | +7 |
| `voo:editor-module` editor chunk 执行完 | 133 | +43 |
| `voo:editor-paint` editor 首帧 | 169 | +79 |
| `voo:engine-ready` engine 就绪 | 174 | +84 |
| `voo:canvaskit` CanvasKit host 就绪 | 228 | +138 |
| open guard 解除（“可交互”） | 974 | +884 |

welcome 标题在 88 ms 可见，first paint 24 ms。

- 主要阶段是 `OPEN_GUARD_MS = 800` 的指针保护计时器，不是启动计算：editor 在
  +79 ms 已绘制首帧、+84 ms engine 就绪、+138 ms CanvasKit 就绪，而 guard 要到
  +884 ms 才解除。该 guard 是刻意的首次点击保护，缩短它会改变交互行为。
- 没有找到“明显占优且能在不改变行为的前提下去懒加载/并行”的阶段：模块加载
  43 ms、CanvasKit 138 ms 已经是异步且很小；上一节已试过 welcome 空闲预加载
  editor chunk，无可测收益。
- 建议后续不要把 guard 解除当作启动指标，改用 editor 首帧（点击后 79 ms）或
  engine ready（84 ms）。

### 5.26 后续：open guard 改为手势后释放

`OPEN_GUARD_MS = 800` 保护的是：编辑器挂载后（以及首个 engine ready 时重新武装），
浮动面板会 `pointer-events: none`（`.editor-open-guard > :not([data-testid="editor-pages"])`），
让打开编辑器后的第一次指针手势落到画布，而不是被同时挂载的面板吃掉；800 ms 同时覆盖
双击窗口，并给“用户一直不操作”的情况一个上限。

- 改动：保留 800 ms 兜底；第一次 `pointerup` 之后改为再等 **300 ms**（双击窗口）
  释放，后续每次 `pointerup` 重新计时。没有手势时行为完全不变。
- 测量（生产构建，点击 New 后立即手势）：

| 场景 | BEFORE | AFTER |
| --- | ---: | ---: |
| 立即单击 | editorInteractive 1,088 ms（editorDom 291，+797） | **602 ms**（264，+338） |
| 立即双击 | 与单击相同（固定计时器忽略事件，约 +800） | **497 ms**（178，+319），两次 pointerup 都受保护 |
| 不操作 | 974–997 ms | 997 ms（800 ms 兜底不变） |

- 无杂散选中回归：dev 模式（可读 `__vooEditor`）下分别单击/双击后，
  `selectedIds` 为空、节点数 0、工具仍是 `select`、未进入文本编辑；`editor-session` e2e 通过。
- 风险：保护窗口（第一次手势 + 300 ms 双击窗口）与原意一致；只缩短了有手势后的等待。
  若未来面板在双击窗口之后才挂载，仍需依赖 800 ms 兜底或重新武装。

### 5.27 后续：guard 释放后的 338 ms 里有什么

第 5.26 节的表里 `editorDom → editorInteractive` 是 338 ms。拆分如下：

| 组成 | 估计 ms | 说明 |
| --- | ---: | --- |
| 点击手势派发（pointerdown/move/up） | ~5 | 空画布上只是框选起止 |
| 双击窗口（`OPEN_GUARD_AFTER_GESTURE_MS`） | 300 | 有意等待，保护第二次点击 |
| rAF / React 提交 | ~33 | 状态更新到 `data-open-guard="off"` |

任务列出的工作其实**已经在 guard 期间完成**（第 5.25 节的阶段表，相对点击 New）：

| 工作 | 完成时间 | 与 338 ms 窗口的关系 |
| --- | ---: | --- |
| 字体就绪 | 点击前（绝对 66 ms） | 已完成 |
| editor 首帧绘制 | +79 ms | 已完成 |
| engine ready | +84 ms | 已完成 |
| CanvasKit host ready | +138 ms | 已完成 |

- 结论：没有可以再提前的部分 - engine 首帧、CanvasKit、字体都早于 guard 释放；
  剩下的 300 ms 是双击窗口，不是计算。
- 残余风险：300 ms 小于常见的系统双击阈值（macOS 默认约 500 ms）。本次没有改这个
  常量；若双击保护要更保守，可提高到 500 ms（`editorInteractive` 会相应增加约
  200 ms）。本轮不做代码改动。

### 5.28 后续：长会话内存（100 次编辑、20 次导入、20 次导出）

一个 Node 会话，10k FIG 夹具，每轮 20 次 `updateNodes`（20 个节点）+ 4 次
`figBytesToVooFileStreaming` + 4 次 `buildFigContainer`/`serializeFigFile`，
共 5 轮（100 次编辑、20 次导入、20 次导出），每次检查点前强制 `gc()`：

| 检查点 | 保留堆 MB | RSS MB |
| --- | ---: | ---: |
| start | 21.9 | 150.3 |
| round 1 | 24.0 | 309.7 |
| round 2 | 23.9 | 328.2 |
| round 3 | 24.1 | 330.4 |
| round 4 | 22.9 | 331.7 |
| round 5 | 22.6 | 331.9 |
| 增长 | **+0.7** | +181.6 |

第二次运行结果相同（堆 +0.9 MB，RSS 同样在第 2 轮后趋平）。

- 保留 JS 堆稳定在约 22–24 MB，增长远低于阈值：**没有发现泄漏**，因此没有做
  “定位保留对象并修复”的步骤，也没有新增测试。
- RSS 的 +182 MB 是 V8/分配器保留的页（堆本身是平的，且第 2 轮后不再增长），
  不是仍被引用的对象。`arrayBuffers` 增长 +0.1 MB。

### 5.29 Memory：50k 夹具的 3 次导入/导出循环

50k FIG 夹具，3 轮（每轮 `figBytesToVooFileStreaming` + `buildFigContainer` +
`serializeFigFile`），每轮在独立函数里执行，检查点前强制 `gc()`，不保留文档引用：

| 检查点 | 保留堆 MB | RSS MB | external MB |
| --- | ---: | ---: | ---: |
| start | 10.7 | 78.6 | 5.6 |
| cycle 1 | 12.8 | 394.4 | 33.9 |
| cycle 2 | 13.2 | 423.0 | 18.5 |
| cycle 3 | 13.2 | 424.4 | 30.5 |
| 增长 | **+2.5** | +345.8 | +24.9 |

第二次运行相同：堆 10.9 → 13.2 MB（+2.3），RSS 同样在第 2 轮后趋平，
`arrayBuffers` 前后都是 1.1 MB。

- **堆是平的**：+2.5 MB 是第一次循环后模块/schema/JIT 的一次性保留，第 2、3 轮
  没有继续增长，因此不需要定位保留对象。
- RSS 的 +346 MB 是每次 50k 导入约 400 MB 峰值后的分配器保留页，不是仍被引用的
  对象；external 有波动（图片/Blob 的 off-heap 缓冲回收滞后），arrayBuffers 不变。

### 5.30 Memory：50k 文档 60 秒连续平移

50k 场景 + 空间索引，连续 60 秒正弦平移，每 5 秒采样（采样前强制 `gc()`）：

| 秒 | 堆 MB | RSS MB |
| ---: | ---: | ---: |
| 0 | 65.3 | 344.6 |
| 5 | 65.3 | 347.4 |
| 10 | 65.3 | 347.4 |
| 15 | 65.2 | 348.3 |
| 20 | 65.2 | 348.4 |
| 25 | 65.2 | 348.4 |
| 30 | 65.2 | 348.6 |
| 35 | 65.2 | 348.6 |
| 40 | 65.2 | 348.6 |
| 45 | 65.2 | 348.6 |
| 50 | 65.2 | 348.7 |
| 55 | 65.2 | 348.7 |
| 60 | 65.2 | 348.7 |

- 60 秒内约 1,330 万次视口裁剪；堆从 65.3 到 65.2 MB（−0.1），RSS +4.1 MB 且在第
  15 秒后基本不动：**没有逐帧增长**。
- 这是引擎/裁剪循环的测量；浏览器渲染进程的 RSS 不能从页面里可靠读取，浏览器侧的
  堆与 50k 导入/导出的结论见第 5.29 节。这个方向到此为止。

### 5.31 后续：极端缩放（0.01× / 100×）正确性

| 检查 | 0.01× | 1× | 100× | 结果 |
| --- | --- | --- | --- | --- |
| screen↔world 往返最大误差（pan 0 / −1e6，world ≤5e6） | 2.98e-9 | 2.33e-11 | 0 | 通过 |
| `nodeAtPoint` 命中（6 个点 × 3 组） | 6/6 | 6/6 | 6/6 | 通过 |
| `selectionBounds`（world 5e6） | 精确 | 精确 | 精确 | 通过 |
| 文档导出 `exportPngCanvas` | 2000×1200，10,940 opaque / 10,000 red / 940 white | 相同 | 相同 | 导出是文档范围，不随视口变化 |
| 文本渲染像素（白色） | 940 | 940 | 940 | 通过 |

- 没有发现可以归因于极端缩放的破损：坐标往返、命中测试和选区边界在这些缩放下都精确，
  大坐标（5e6）与大幅 pan（−1e6）下最差误差约 3e-9。
- 导出 API 是文档/选区范围，没有“只导出可见区域”的入口；如果产品需要按视口导出，
  需要新增一个参数，而不是修精度。
- 指针点击探针在这个合成夹具里即使 1× 也没有产生选中，无法归因于极端缩放，因此不记为
  产品缺陷；命中逻辑用纯函数路径验证。
- 固化：新增 `tests/unit/extreme_zoom_precision.test.js`（7 项）覆盖 0.01/1/100 的
  往返精度、命中与选区边界。

### 5.32 后续：1000 图层全选

1000 个矩形图层全选后依次操作，dev server（含 React 开发模式开销），
每次操作后等两帧（约 33 ms 固定开销）：

| 操作 | BEFORE ms | AFTER ms |
| --- | ---: | ---: |
| 全选 | 185 | **85** |
| 属性面板稳定 | 32 | 18 |
| 移动全部并提交 | 216 | **58** |
| 撤销 | 34 | 36 |
| 重做 | 408 | **68** |
| 实际挂载的图层行 | 1000 | **26** |

- 热点：profile 主要是 React 渲染（`ReactElement`、PropTypes 校验、
  `diffProperties`）和逐行测量；根因是图层列表所在列被大文档撑高，
  windowed list 认为 1000 行都可见，于是一次挂载全部行。
- 优化：`editor_windowed_layer_rows` 的视口高度改为
  `min(list.clientHeight, window.innerHeight)`。窗口以下的行本来不可见，
  滚动总高度仍由上下 spacer 维持。
- 像素一致性：对图层面板可见区域固定裁剪截图，SHA-256 前后完全一致
  （`e42353f3…4d71`，6,008 字节），同时挂载行从 1000 降到 26。
- 剩余最大项是 React 开发模式的校验开销；生产构建不付这份成本。

### 5.33 后续：5000 图层全选、滚到末尾、移动与撤销

dev server，5000 个矩形图层，每次操作后等两帧：

| 操作 | BEFORE ms | + Set 成员判断 ms | + 节点 id 索引 ms |
| --- | ---: | ---: | ---: |
| 全选 | 222 | 191 | **171** |
| 图层列表滚到末尾 | 70 | 61 | 66 |
| 移动全部并提交 | 349 | 280 | **189** |
| 撤销 | 47 | 16 | 31 |
| 挂载的图层行 | 26 | 26 | 26 |

- 窗口保持 26 行；滚到末尾后显示的是 `perf-4999`…`perf-4974`，说明窗口跟随正确。
- 热点（profile）：`isSelected` 128.0 ms（`ids.includes` 每次 O(n)，遍历所有节点时
  是 O(n²)）、`findNode`/`getNode` 合计约 230 ms（同样是逐节点线性查找）。
- 修复一：`createSelection` 在维护有序数组的同时维护 id `Set`，`isSelected`/
  `forgetNode` 改为 O(1) 成员判断。
- 修复二：`findNode` 按不可变节点数组缓存 id→node `Map`（长度变化时重建，
  也覆盖少数原地 push 的路径；重复 id 保留第一个，与原 `.find` 一致）。
- 像素一致性：1440×1000 固定裁剪截图的 SHA-256 在两处修复前后都是
  `497848118c0e…a9c8`。
- 与 1000 图层对比：全选 85 → 171 ms（2×），移动 58 → 189 ms（3.3×），
  5 倍图层下仍是亚线性到近线性；剩余主要是 React 开发模式渲染。

### 5.34 后续：5000 图层的生产构建与图层列表滚动 FPS

生产构建（`vite preview` + 全新 context），5000 个矩形图层：

| 操作 | dev 最终（5.33） | 生产 BEFORE | 生产 AFTER |
| --- | ---: | ---: | ---: |
| 全选 | 171 ms | 145 | **65** |
| 图层列表滚到末尾 | 66 ms | 112 | **81** |
| 移动全部并提交 | 189 ms | 188 | **104** |
| 撤销 | 31 ms | 72 | 61 |
| 挂载的图层行 | 26 | 32 | 32 |
| 图层列表滚动 FPS（2 秒） | - | **40.5**（p95 33.4） | **44.76**（p95 33.4） |

- 生产 profile 里剩余的最大热点是 `getNode`（57.1 ms + 内联匿名 43.8 ms，
  合计约 12.8%）：它自己又做了一次线性 `nodes.find`，没有走 `findNode` 的
  id 索引。改为 `getNode: (id) => findNode(getDoc(), id)`，行为不变。
- 像素一致性：图层面板固定裁剪截图 SHA-256 在改动前后完全一致
  （`e42353f3…4d71`，6,008 字节）。整页截图受光标/滚动状态影响不确定，
  因此不用它做判据。
- 生产构建比 dev 少了 React 开发模式校验，绝对值更低；滚动仍有约 22 ms 的长帧，
  主要来自新行挂载与测量，若继续可评估行高统一化或滚动节流。

### 5.35 后续：图层列表滚动 FPS 的天花板

生产构建，2 秒滚动：

| 测量 | FPS | p95 ms |
| --- | ---: | ---: |
| 5000 图层，应用 | 42.65（其他运行 44.76 / 43.64 / 42.15） | 33.4 |
| 1000 图层，应用 | 40.33–42.15 | 33.4 |
| 纯 DOM 对照（同浏览器，5000 个 28 px 行，无 React） | **51.08** | 33.4 |

- 应用侧的滚动 FPS 与图层数无关（1000 和 5000 相同），说明瓶颈不是逐行 React
  成本。同一浏览器里纯 DOM 滚动也只有 51 FPS、p95 同为 33.4 ms：这是该
  headless/软件合成环境的滚动上限，**60 FPS 不可达**。
- 尝试一：memo 化窗口行（稳定的 ref/register，窗口内的行在滚动时不重渲染）
  → 5000 图层 42.65 FPS，没有提升。
- 尝试二：滚动位移小于 8 px 时不 dispatch（OVERSCAN 已覆盖 12 行）
  → 43.64 FPS，没有提升。
- 两个改动都因无提升而回退。应用相对纯 DOM 的约 8 FPS 差距需要更深的列表虚拟化
  改造（行复用、CSS containment），估计收益 <20%，暂不做。

### 5.36 后续：500 个混合文种文本图层

FPS harness 的文本层改为 5 种文种（拉丁、中文、阿拉伯、天城文、日文），
500 个文本层 + 原有图片/嵌套 Frame 结构：

| 指标 | 结果 |
| --- | ---: |
| 平移 FPS | 60（p95 16.7 ms） |
| 缩放 FPS | 60（p95 16.7 ms） |
| `renderArtwork` 全量渲染（1440×743，5 次中位数） | < 1 ms |

- CPU profile（5 次全量渲染）：95% 是 native program；最大的 JS 项为
  `paintTextBody` 2.3 ms、`textFont` 1.3 ms、`measureText` 1.3 ms、
  `getTextLayout` 1.2 ms、`resolvePaintStyle` 1.2 ms（都是 5 次合计）。
- 文本布局和字体度量已经有缓存，500 层在硬件路径上被 vsync 封顶，
  没有可归因的热点；因此没有做产品代码改动，只保留了混合文种的 harness 夹具。

### 5.37 后续：2000 文本层（硬件）与 500 文本层（软件光栅）

| 场景 | 平移 FPS | 缩放 FPS | p95 ms |
| --- | ---: | ---: | ---: |
| 2000 文本层，硬件 GPU | 60 | 60 | 16.7 |
| 500 文本层，软件光栅 | **15.33** | **8.2** | 116.7 / 333.3 |

- 硬件 2000 文本层仍被 vsync 封顶，没有热点。
- 软件光栅 500 文本层的 profile：`toDataURL` 41.2%（测量后的像素一致性检查）、
  idle 41.0%、program 9.1%、`SkiaRenderer.resize` 3.3%；真正的文本 JS
  （`paintTextBody` 6.1 ms 等）加起来不到 1%。瓶颈是 SwiftShader 的原生栅格/合成，
  不是文本布局或绘制代码。
- 没有可安全优化的 JS 热点（改渲染路径会改变像素），因此没有代码改动，
  文本密集文档方向到此为止。

### 5.38 后续：fit zoom 下的 5k 节点（owner 基准复现）

| 配置（5000 节点，zoomToFit，硬件 GPU） | 平移 FPS | 缩放 FPS | p95 ms |
| --- | ---: | ---: | ---: |
| 混合场景（Frame/图片/文本） | 60 | 60 | 16.7 |
| 混合场景 + 100 张 512² 图片 + 文本 | **54.7** | 60 | 16.8 |

- 复现到均值下降（owner 报 53.1–57.4），但**没有复现 11.2% 的 50–67 ms 慢帧**：
  本机 p95 仍是 16.8 ms。
- Profile（54.7 FPS 那次平移）：idle 66.5%、program 22.9%、原生 `encode` 149.4 ms、
  `encodeVooBinary` 69.0 ms、draft store 15.1 ms；绘制侧只有 `render` 9.0 ms、
  `bitmapSourceOf` 7.7 ms、`getArtworkStamp` 5.2 ms、`clearRect` 4.8 ms。
  主成本是**草稿自动保存的二进制编码**，不是低缩放下的逐节点绘制或裁剪/LOD。
- 没有做代码改动：编码是草稿恢复语义的一部分，进一步安全优化需要改草稿格式
  （资产按引用而非内嵌）或把编码移到 worker，属于更大的改动。建议 owner 复测时
  排除草稿自动保存（或用已保存文件），以区分 autosave 与绘制成本。

### 5.39 后续：fit zoom 5k（500 张图片 + 文本 + 嵌套组）归因到 autosave

5000 节点、500 张 512² 图片、每 4 层一个文本层、嵌套 Frame/Group，fit zoom，
硬件 GPU，每组跑两次：

| 配置 | 平移 FPS | 缩放 FPS | p95 ms |
| --- | ---: | ---: | ---: |
| (a) autosave 开启（未保存草稿）第 1 次 | 52.05 | 60 | 16.8 |
| (a) 第 2 次 | 52.38 | 60 | 16.8 |
| (b) 已保存文件（autosave 关闭）第 1 次 | **60** | 60 | 16.7 |
| (b) 第 2 次 | **60** | 60 | 16.7 |

- 同样是这份 5k 文档：有草稿自动保存时平移 52 FPS，关掉后稳定 60 FPS。
  所以差距来自草稿自动保存（每次对整份文档做二进制编码），不是绘制、裁剪或
  LOD。与 owner 的 53.1–57.4 FPS 相符；渲染本身没有低于 60，因此不需要再 profile。
- 没有做产品代码改动。FPS harness 新增 `VOO_FPS_SAVED_FILE=1` 诊断开关
  （把文档标记为已有文件路径，从而不写草稿），用于这次 A/B。

### 5.40 后续：手势期间延后草稿编码

- 机制：`pointerdown` / `wheel` 时暂停草稿 saver；`pointerup` / `pointercancel` /
  `blur`，或 wheel 停止 250 ms 后恢复，若有到期写入则立即 flush（走 `skipCover`
  路径）。最长 **5 s** 后允许一次写入，避免长手势完全饿死草稿；关闭/隐藏/卸载
  仍然走原有的 `flush(true)`。
- 测量（5000 节点、500 张 512² 图片、文本、嵌套组，fit zoom，硬件 GPU）：

| 配置 | 平移 FPS | 缩放 FPS | p95 ms |
| --- | ---: | ---: | ---: |
| autosave 开启（5.39） | 52.05 / 52.38 | 60 | 16.8 |
| autosave 关闭（5.39） | 60 / 60 | 60 | 16.7 |
| autosave 开启 + 手势延后（两次） | **60 / 60** | 60 | 16.7–16.8 |

- 手势结束时立即写入草稿；关闭/失焦/隐藏仍会 flush；长手势在 5 s 上限处写一次。
  单测新增 3 项：手势结束后 flush、5 s 上限、暂停中 flush（关闭场景）。
- 测量方式：FPS harness 在采样期间派发合成的 `pointerdown`/`pointerup`，模拟真实
  指针手势窗口；真实鼠标/触控板手势走同一组监听器。

### 5.41 后续：连续 30 秒手势的草稿写入节奏

新测试用虚拟时钟模拟 30 秒连续手势（指针按住、每 500 ms 一次编辑）：

| 事件 | 时间 ms | 写入 |
| --- | ---: | --- |
| 手势开始 | 0 | - |
| 5 s 上限写入 ×5 | 5000 / 10000 / 15000 / 20000 / 25000 | `skipCover: false` |
| 手势结束 flush | 30000 | `skipCover: true` |
| 之后的 blur | 30000+ | 无待写内容（resume 返回 false） |
| close（暂停中） | - | `skipCover: true`（既有单测覆盖） |

- 断言：手势期间相邻写入间隔 ≥ 5,000 ms；时间戳恰为 5000…25000；
  手势结束立即写入最新状态；blur 不重复写；关闭时即使仍处于暂停也会写入。
- 实现补充：5 秒上限计时器在每次写入后重新武装；连续编辑会不断重置 1500 ms
  debounce，此前只有“已到期但被推迟”的写入才会触发上限，30 秒连续编辑可能一次
  都不写；现在只要仍有待写内容，每 5 秒也会写一次。

## 6. 现有 canvas harness 的引擎指标（环境对照）

`npx vitest run tests/unit/canvas_perf_benchmark.test.js`，未写回 docs 产物。
括号内是仓库已提交的 AFTER 基线（Linux Xeon，2026-10-23）。

| 用例 | 文档构建 ms | 索引构建 ms | 视口裁剪 ms | 命中测试 µs | 批量更新 ms/tick | 顺序更新 ms/tick | 相机 1500 次 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 5.84 (25.71) | 2.69 (12.03) | 0.032 (0.140) | 2.46 (11.06) | 0.073 (0.221) | 1.156 (6.480) | 0.76 (1.62) |
| 5,000 | 11.85 (82.68) | 8.93 (25.39) | 0.062 (0.048) | 2.93 (13.27) | 0.238 (3.012) | 6.909 (132.228) | 0.40 (0.93) |
| 20,000 | 28.18 (286.88) | 24.50 (94.71) | 0.029 (0.044) | 6.25 (39.19) | 0.881 (12.067) | 30.183 (524.952) | 0.30 (2.06) |
| 500 图 + 4500 矩形 | 4.09 (104.21) | 5.65 (18.73) | 0.024 (0.053) | 1.99 (11.71) | 0.206 (2.582) | 5.790 (119.467) | 0.09 (0.17) |

这批数字的结论只有两个：本机引擎 CPU 路径很快；以及**批量 `updateNodes`
在 20k 时比逐节点 `updateNode` 快约 34 倍**（0.881 vs 30.183 ms/tick）。
不要把括号内外的差值当成代码优化收益。

## 7. 最慢的 3 个热点

Profile：Node `--cpu-prof`，10,000 节点，导入 10 轮 + 导出 10 轮，自时间汇总。
百分比是占全部采样（含 idle）的比例。

### #1 FIG 导出：Kiwi 编码器 `fig-kiwi-writer.js`

- 依据：10000 节点生产导出约 **153 ms**，其中约 **139 ms** 是序列化 + 归档。
- Profile 自时间：`writeDefinition` **36.5%**、字段循环匿名函数 **11.4%**、
  `writeVarFloat` **10.7%**、`writeSingle` **7.0%**、`TextEncoder.encode` 3.7%、
  GC 3.6% → 整个文件占 **75.2%** 的采样。
- 原因（读代码确认）：`ByteWriter` 用 JS 数组逐字节 `push`；每个字段都通过
  `schema.definitions[type]` 动态分派；ENUM 每次线性 `find`；`forEach` 闭包和
  每值 `new Float32Array/Int32Array`。
- 建议：加载 schema 时预编译“定义 → 字段计划”，ENUM 建 name→value Map；
  `ByteWriter` 改为可增长 `Uint8Array` + `DataView`；内联标量写入；
  复用 `Float32Array` 视图。输出必须字节一致（现有 round-trip 测试可验证）。

### #2 FIG 导入：最终场景传输 `structuredClone` + GC/逐节点分配（已优化 clone）

- 依据：10000 节点映射稳态 **72.6 ms**，而 `structuredClone(vooFile)` **254.1 ms**；
  约 **25 ms / 1000 图层**。
- Profile 自时间：`structuredClone` **20.1%**、GC **19.1%**、`decodeDefinition` 7.2%、
  `createDefaultAdjustments` **6.1%**、`buildTopLevel` 2.7%、`solidPaintHex` 1.9%。
- 原因：worker 的 COMPLETE 消息携带整页场景，复制成本高于映射；每个节点
  `getBaseDefaults()` 都新建一个 45 键的 adjustments 对象；导入过程产生大量
  短命对象，GC 占近两成。
- 建议：只订阅真正消费的 chunk、按页增量发布、资源用 transferable；
  `getBaseDefaults` 共享不可变默认 adjustments（或惰性创建），减少每节点临时对象。
  验收要同时看图层数/像素一致性和峰值 RSS。
- 本次落地：FIG 导入共享冻结的中性 adjustments，clone 254.1 → **13.5 ms**、
  5 次导入峰值 RSS 516.1 → **279.2 MB**，序列化输出逐字节一致（第 3.1 节）。
  剩余成本是 GC 与 Kiwi 解码/映射，`structuredClone` 已不再是主要项。

### #3 画布：软件光栅回退与大文档拖拽

- 依据：500 图层硬件 GPU 全场景 60 FPS，但软件光栅平移 **28.35–33.96**、缩放
  **31.16**、拖动 **27.18** FPS（p95 50–66.6 ms）；5000 图层拖拽 p95 50 ms、
  最长长任务 92 ms。
- 原因：JS 每帧更新只有 0.02–0.1 ms，瓶颈在原生光栅/合成（软件渲染）和
  大文档拖拽时的完整重绘/命中路径，不在文档操作。
- 建议：先把压力测试从 500 提升到 5k/20k 并覆盖文本、矢量、蒙版、效果的真实
  文档，再针对拖拽/缩放（不是已缓存的平移）做局部重绘或分层缓存。FPS harness
  的 Skia 预览像素不一致已修复，可以继续做 Canvas2D vs Skia 的可信对照。

次要热点：Kiwi 解码 `decodeDefinition`（导入 7.2%）与 `createDefaultAdjustments`
（导入 6.1%）。

## 8. 建议优化顺序

| 优先级 | 目标 | 依据 | 预期收益 | 验证 |
| --- | --- | --- | --- | --- |
| P0（已完成） | 限制 canvas backing store 到视口 × DPR（单边 8192、总像素 2^24） | 500 层 chrome canvas 1.2M px 高，逼近 2^25 | editor-pages 1.55M → 3.4k px | `canvas_backing_store` 单测；尺寸实测 |
| P0 | 自动保存去重：未变化的页不重复序列化 | 匹配器已改身份判断（543.9 ms → 0），剩余 encode/collect 仍占约 3% | 长停顿与平均 FPS | autosave 单测；50k FPS 分布 |
| P2（已完成） | layout grid 候选与几何缓存 | `drawLayoutGrids` 90.5 ms → 0 | 每帧扫描成本 | 网格单测；50k profile |
| P2（已完成） | Section/Region 候选缓存 | chrome 订阅者 95.7 → 16.1 ms | 每帧扫描成本 | 相关单测；50k 实测 |
| P2（已完成） | pinned bitmap 跳过 LRU 重排与字节重算 | artwork 订阅者 90.6 → 51.5/62.4 ms | 每帧 bitmap 访问 | bitmap cache 单测；50k 实测 |
| P2（已完成） | clippingResources 查找描述表缓存 | 函数 0.787 → 0.369 ms（2.13×） | 每帧分配与分类 | 50k 实测；微基准 |
| P0 | 重写 Kiwi writer（预编译字段计划、Uint8Array 缓冲） | 导出 75% 采样，10k 约 139 ms | 导出的主要 CPU 时间 | 字节级 round-trip；10k 导出复测 |
| P0（已完成） | 消除导入完成时的整页 `structuredClone`（共享中性 adjustments） | 10k 254 ms，> 映射 3.5 倍 | clone 254.1 → 13.5 ms，峰值 RSS −46% | 序列化哈希一致；figma 单测与 e2e |
| P1 | 降低导入逐节点分配（共享默认 adjustments、惰性字段） | GC 19.1%，默认对象 6.1% | GC 与峰值 RSS | 10k 导入中位数/RSS |
| P1 | 预编译 Kiwi 解码定义 | 导入 7.2% | 导入固定成本（1k 时明显） | 导入回归 |
| P1 | 画布 5k/20k 真实混合文档的拖拽/缩放压测（含软件回退） | 500 层硬件已封顶；拖拽 p95 50 ms | 找出真正的绘制瓶颈 | FPS harness、long task、p95 |
| P2 | 把剩余逐节点更新改为批量 `updateNodes` | 20k 批量快 34× | 编辑/Agent 多选操作 | 引擎单测 + 交互 |
| P2（已完成） | 修复 FPS harness 的 Skia 预览像素不一致 | 每次 FPS 运行退出码 1 | 后续 Skia A/B 可信 | 连续两次 harness exit 0 |
| P2（已完成） | 选中任务栏滚动状态改为事件驱动 | `updateScrollState` 137.5 ms self | 选中压力下的 CPU | 截图哈希一致；profile 复测 |

## 9. 已知问题与缺口

- ~~**FPS harness 退出码 1**：`verifySkiaRectPreview` 报
  `GPU preview mismatch: {"x":-10,"fill":"#ff6633"}`。~~ 已修复：改为有记录的
  像素容差（最大通道差 ≤ 4、差异像素 ≤ 2%），连续两次运行 exit 0。
- 夹具是合成的 Kiwi 文档，不是真实 `.fig`；没有图片资源、变量、实例或复杂蒙版。
- 共享中性 adjustments 后，`postMessage` 到编辑器一侧的对象是“共享但已重新冻结”的；
  未来若新增原地修改 adjustments 的代码会直接抛错，而不是静默改掉所有图层。
- Node 导入/导出不含浏览器 Worker IPC、UI 渲染、图片持久化和用户输入延迟；
  `structuredClone` 只是传输成本的代理。
- FPS 是 headless Chromium + vsync 下的回调节奏，不是 GPU 呈现帧；软件模式是
  环境对照，不代表用户机器。没有做 Canvas2D vs Skia 的对照。
- 内存是进程 RSS 高水位与 GC 后堆，不是完整内存剖析；不构成泄漏证明。
- 只有一台主机（M4 Pro），没有跨平台复测。
- 50k 合成夹具不能复现 PM 的真实 56k `.fig` 0.5–1.3 FPS；需要真实文件才能定位
  剩余差距。50k 平移单次运行波动 29.8–48.1 FPS，任何小于该范围的“提升”都不可信。
- 自动保存仍会对未变化的页重复序列化（第 5.6、8 节）；canvas ↔ stage 尺寸反馈
  循环已修复（第 5.4 节）。

## 10. 复现

```sh
# 依赖与浏览器（一次）
npm ci
npx playwright install chromium

# FIG 夹具 + 导入/导出（本地脚本，不入库）
node /tmp/voo-perf/fig_bench.mjs --command fixture --nodes 1000,5000,10000
node --expose-gc /tmp/voo-perf/fig_bench.mjs --command import --n 10000 --mode plain --reps 5
node --expose-gc /tmp/voo-perf/fig_bench.mjs --command export --n 10000 --mode archive --reps 5

# 画布 FPS（500 图层；硬件与软件光栅）
VOO_FPS_NODES=500 VOO_FPS_SCENARIOS=pan,zoom,drag VOO_FPS_MS=3000 VOO_FPS_MIN=0 npm run test:e2e:fps
VOO_FPS_GPU=software VOO_FPS_NODES=500 VOO_FPS_SCENARIOS=pan,zoom,drag VOO_FPS_MS=3000 VOO_FPS_MIN=0 npm run test:e2e:fps

# 5000 图层拖拽长任务
node tests/e2e/canvas-large-document.e2e.mjs

# 现有引擎 harness（不写回 docs）
npx vitest run tests/unit/canvas_perf_benchmark.test.js

# 本次后续变更的回归（各跑两次）
npx vitest run tests/unit/figma tests/unit/figma_worker_subscription.test.js \
  tests/unit/adversarial_figma_streaming_corruption.test.js tests/unit/voo_to_fig.test.js \
  tests/unit/voo_file_save.test.js
node tests/e2e/figma-import-fidelity.e2e.mjs
node tests/e2e/canvas-large-document.e2e.mjs
```
