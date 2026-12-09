# Performance evidence map

## 2026-12-09 GPUI Windows 无头基线

环境：Windows 11 专业版，AMD Ryzen Threadripper 3970X（32 核），95.9 GB 内存，rustc/cargo 1.100.1；通过 SSH 在**会话 0**运行 release 构建。文档由新增的 `--bench nodes:N` 在进程内生成：1600×1200，每 5 个节点 1 个文本层，其余为矩形、椭圆和路径，全部落在画布内；scale 1、repeat 3、取中位数（光栅另给最小值），单次运行。原始命令：`voo-gpui-editor.exe --bench nodes:5000 1 3`。

| 阶段 (ms) | 5,000 节点（1,000 文本） | 10,000 节点（2,000 文本） |
| --- | ---: | ---: |
| 构建文档 | 4.77 | 9.78 |
| reflow | 0.03 | 0.06 |
| 实例展开缓存，冷 / 热 | 12.9 / 3.3 | 32.0 / 7.4 |
| 字体库加载（TextMeasurer） | 29.6 | 31.5 |
| 文本 shaping，冷 / 热 | 160.1 / 156.4 | 361.8 / 358.7 |
| SVG 生成 | 159.7 | 363.1 |
| usvg 字体库复用 | 0.17 | 0.20 |
| usvg 树解析 | 2,606.5 | 5,502.8 |
| CPU 光栅化，中位 | 103.3 | 209.6 |
| PNG 编码 | 8.2 | 8.0 |
| 峰值工作集（25 ms 轮询） | 50.7 MB | 80.4 MB |

- **明确热点：usvg 的文本转路径。** 同样 5,000 个节点但全为矩形时（`--bench rects:5000 1 1`），release 下树解析仅 12.8 ms；含 1,000 个文本层时为 2,606 ms，10,000 节点为 5,503 ms。指定的字体族几乎无影响（Arial 只降约 8%）。这是 `--export-png` 既有导出路径的瓶颈，本批未改文本渲染。
- **已修：字体库重复扫描。** `document_to_png` 原先新建 `TextMeasurer`（扫描系统字体），又对 usvg 字体库调用 `load_system_fonts()`。现在复用同一个 `fontdb::Database`，usvg 一侧从约 25 ms 降到 0.17 ms；冷启动首次扫描的节省未单独测量。
- **缓存：** `RevisionCache` 热命中 3.3 / 7.4 ms，冷路径 12.9 / 32.0 ms。shaping 的字形缓存只缓存字体面查找，热/冷几乎相同（156 vs 160 ms），因为每个文本仍要重新 shaping。
- **帧时间未测。** SSH 会话是 session 0；直接启动 GUI 在创建 DirectX 渲染器时失败，错误 `0x887A0022`（DXGI_ERROR_NOT_CURRENTLY_AVAILABLE）。机器上存在会话 1 的控制台桌面（用户 umaxz），但从会话 0 注入进程需要该用户凭据/令牌，本批没有。因此没有 GPUI 帧时间或 GPU 光栅数据；上表光栅是 resvg/tiny-skia CPU 路径。
- 内存为 25 ms 轮询的工作集，不是精确峰值，只覆盖无头 CLI。Windows 回归：`cargo test` 170 项单测 + 9 项 CLI 集成测试通过（修复了依赖只读目录的跨平台测试）。

### 文本轮廓优化（同一 5,000 / 10,000 文档）

PNG 导出不再让 usvg 重新排版文本：`document_to_png` 先用 rustybuzz 排版，把每个字形轮廓按（字体面, 字形）缓存一次，再以 `<defs><path>` + `<use transform>` 输出，usvg 只解析路径。字体缺失时与 usvg 一样回退到 Serif。SVG 导出仍保留真实文本元素。

| 阶段 (ms) | 5,000 优化前 | 5,000 优化后 | 10,000 优化前 | 10,000 优化后 |
| --- | ---: | ---: | ---: | ---: |
| SVG 生成 | 159.7 | 326.2 | 363.1 | 636.4 |
| usvg 树解析 | 2,606.5 | 82.7 | 5,502.8 | 182.4 |
| CPU 光栅化 | 103.3 | 106.9 | 209.6 | 215.7 |
| 文本 shaping（独立测量） | 156.4 | 159.0 | 358.7 | 298.3 |
| 峰值工作集 | 50.7 MB | 52.4 MB | 80.4 MB | 88.5 MB |
| 导出合计（SVG+树+光栅+编码） | 2,878 | 524（5.5×） | 6,084 | 1,042（5.8×） |

文本轮廓与 usvg 文本元素的像素对照：合成文本在 420×160 画布上通过阈值；`form-poster` 示例的 1,080,000 个已绘制像素中，914 个（0.085%）通道差 > 8（对齐 Serif 回退前为 46,906，即 4.34%）。内存增加 1.7 / 8.1 MB 来自字形缓存与 `<use>` 结构。以上全部是 CPU 数据；GPU 帧时间仍因无交互桌面而未验证，不能当作流畅度。Windows 回归：176 项单测 + 9 项 CLI 集成测试通过。

### 序列化微优化（第二轮）

拆分后：10,000 个纯矩形节点的 SVG 生成只有 13.8 ms，树解析 24.1 ms，CPU 光栅 77.0 ms；同一数量的混合文档 SVG 生成 619 ms，差额几乎全是文本（shaping 约 300 ms + 字形标记）。本轮把 `<use>` 直接写入缓冲区、合并字形缓存、每个文本运行只格式化一次 scale，并用整数定点格式化代替通用浮点格式化。

| repeat 5，中位 (ms) | 5,000 | 10,000 |
| --- | ---: | ---: |
| SVG 生成 | 314.4 | 619.4 |
| usvg 树解析 | 83.3 | 176.6 |
| CPU 光栅化 | 106.4 | 214.2 |
| PNG 编码 | 8.1 | 8.0 |
| **端到端合计** | **512.2** | **1,018.2** |

与上一轮相比 SVG 生成仅降约 2–4%，端到端约 2%，属于小幅改善而非跳变。真实样例像素差仍为 914/1,080,000（0.085%）。

**直接 tiny-skia 场景绘制的评估**：光栅化只占端到端约 21%，即使完全去掉 SVG 字符串与 usvg 树（796 ms），也要重写蒙版、裁剪、混合模式、渐变与特效的绘制语义，并必然改变像素结果，与 0.085% 的约束冲突。作为独立项目评估，本批不实施。剩余文本成本主要是 shaping，除非缓存跨导出的 shaped run（单次导出无收益）或并行化，否则没有更大收益。

### 真实 GPUI 窗口帧数据

环境：Windows 11 专业版，AMD Ryzen Threadripper 3970X，95.9 GB，rustc 1.100.1。机器**没有实体 GPU**，显示适配器为虚拟设备（Todesk Virtual Display Adapter 等），因此帧数据来自软件渲染路径，不能外推到有 GPU 的桌面。SSH 在 session 0：直接启动 GUI 在创建 DirectX 渲染器时失败（`0x887A0022`，DXGI_ERROR_NOT_CURRENTLY_AVAILABLE），错误已保留。改用 Sysinternals PsExec64 `-i 1 -s` 在已登录的控制台桌面（session 1）启动独立 release 进程，结果写入 `C:\tmp`。

方法：新增 `--bench-window <input.voo|nodes:N> <out.json> [frames]`。真实 GPUI 窗口 1400×900，连续请求动画帧，180 帧平均分三段：静止、平移、缩放。每帧记录的是**绘制回调间隔**，不是 GPU 实际呈现时间。首帧从应用启动（含窗口创建）计时；内存在 session 0 侧每 50 ms 轮询工作集。两次独立运行的中位数相差约 5% 以内。

| 中位 / P95 (ms) | 5,000 节点 | 10,000 节点 |
| --- | ---: | ---: |
| 首帧（启动→首次绘制） | 486.1 | 510.2 |
| 静止 | 35.0 / 55.4 | 72.1 / 77.7 |
| 平移 | 33.3 / 50.6 | 69.8 / 77.1 |
| 缩放 | 40.6 / 42.0 | 84.2 / 87.8 |
| 峰值工作集 | 134.5 MB | 189.8 MB |

这些是真实 GPUI 窗口上的绘制回调数据，但仍不是 GPU 帧呈现或输入延迟；无 GPU 的虚拟机也不能代表桌面硬件流畅度。

### 窗口绘制拆分与优化实验

在 `--bench-window nodes:10000`（180 帧，约 179 个已绘制帧）上按节点类型计时。每个数值是每绘制帧平均：

| 每帧 (ms) | 10,000 节点 |
| --- | ---: |
| 文本绘制 | 20.7 |
| 图形（矩形/椭圆） | 25.6 |
| 路径 | 8.8 |
| 整轮节点循环（含边界与裁剪查找） | 55.4 |
| 帧间隔中位，平移 / 缩放 | 69.1 / 83.0 |

**ShapeCache 实验（已回退）**：把主文本行的 `shape_line` 接回缓存，并把上限提到文本数的两倍。缓存命中从 0 升到 227,954（命）/ 86,240（未命中），但文本绘制总时长 3,634→3,714 ms、平移 69.1→68.1 ms、缩放 83.0→83.9 ms，没有改善（噪声内）。瓶颈是 GPUI 图元光栅化而不是 shaping，所以把字形轮廓缓存复用到窗口绘制也不会解决它。

**直接场景绘制的上界**：设置 `VOO_NATIVE_RASTER=1` 复用现有一张缓存位图，同一 10k 文档平移/缩放中位都是 33.2 ms（约 30 FPS，疑似帧率上限），首帧 504 ms。但该位图按固定倍率生成，缩放时只是拉伸；缓存键不含 zoom，因此会持续模糊。在加入停稳后重绘之前，这不能算可接受的手感结果。

### 位图预览 + 分块高清重绘

缓存键包含 revision、资源、DPR、页面和 zoom。可见视口按 512×512 **设备像素**分块，每块独立渲染，内存上限 `MAX_TILES = 96`（约 96 MiB）；平移复用已有块，缩放时先拉伸旧块，150 ms 防抖后在后台按当前 DPR×zoom 重绘缺失块并装入。每个后台任务带相机代数，旧任务完成时若相机已变则丢弃，不会覆盖新画面。

同一 10k 文档，Windows 交互桌面，240 帧，中位：

| 中位 (ms) | 矢量绘制 | 分块预览 |
| --- | ---: | ---: |
| 首帧 | 516.5 | 564.3 |
| 静止 | 74.3 | 45.1 |
| 平移 | 72.0 | 33.3 |
| 缩放 | 36.7 | 33.9（P95 78.9 → 56.0）|
| 停稳后 | 33.8 | 33.6 |
| 峰值工作集 | 288.7 MB | 223.0 MB |

拉伸倍数在缩放中最大 5.89×，最终为 **1.00×**：最后一次后台重绘在 f210 以 3.62 px/单位（= DPR×zoom）渲染 6 个块，共 1,111 ms，装入了可见区域的全部块。因此文字和边缘按实际设备像素绘制，不再被整视口 16.7 MP 预算压缩（此前整视口方案结束时为 1.23×）。首帧是单次数据，564 与 517 ms 不能当作回退结论。内存随视口块数与 DPR 增长（每块 1 MiB，上限 96 块），进程工作集在多次运行中为 191–289 MB，单次差异不可靠。虚拟机显示为 100% 缩放，DPR=2 的清晰度未实测，只验证了 DPR=1。以上仍是绘制回调间隔，不是 GPU 呈现或输入延迟。

### 分块预览的剩余边界

已验证（PR #158，`c159225f`，Windows 交互桌面，240 帧）：最终拉伸倍数 **1.00×**（f201 以 3.62 px/单位渲染 6 个块，1,058 ms）；平移中位约 **33 ms**（多次运行 33–56 ms）；缩放 **P95 约 56 ms**；内存上限 96 块（约 96 MiB），进程工作集多次运行在 191–289 MB。

未验证或仍受限：
- 这些是**绘制回调间隔**，不是 GPU 实际呈现时间或输入延迟。
- 虚拟机无实体 GPU；**DPR=2（200% 显示缩放）未实测**，只在 DPR=1 验证。
- 块按 512² 固定尺寸渲染，只覆盖可见区域，不预取屏外内容；快速平移时边缘块可能晚到。
- 单次运行的首帧（约 520 ms）和内存差异不作回退或改进结论。
- 渲染优化到此停止，不再扩大范围。

## 2026-12-07 GPUI 高倍率视口清晰度

在 `8906d06c` 上复现了 `Next Wechat MiniApp.fig` 的高倍率模糊。原稿 SHA-256 为 `b9fd28dd1631312712b99c0fe80b6b3f99c2cdfb116d92d36aca157e11d0101f`，第 1 页共 4,854 个节点。旧缓存最高密度为 2.08 像素/文档单位。修订保留移动期间的预览，停稳后再向独立的 WebKit 原稿会话请求当前物理视口。普通裁剪链和蒙版使用相同的物理像素网格；带空间滤镜的裁剪链沿用原合成器。可见图片优先从原始 Blob 解码，原图失败时仅该图片回退到显示缓存。

以下为 macOS 上的离屏像素对照，误差像素指合成到画布背景后任一颜色通道与独立 WebKit 原稿参考相差超过 8。旧图由已发布的 2.08 档瓦片线性放大得出。六个视口共 1,001,728 像素，候选的 RGBA 与参考逐字节一致。[完整对照与字体、图片样本](/tmp/voo-gpui-detail-1207/sharpness/quality.json)

| 原稿区域 | 物理像素/文档单位 | 旧缓存误差像素 | 停稳后误差像素 |
| --- | ---: | ---: | ---: |
| Vector 3435 | 8.32 | 9,677 | 0 |
| image 6345867 | 8.32 | 24,360 | 0 |
| Polygon 6 | 16.64 | 48,071 | 0 |
| 照片局部 | 64 | 163,424 | 0 |

预编译的本地组件使用同稿从低倍率立即跳至 800%，1436 × 956、1× 的回放中首次高清提交耗时约 4.71 秒，包含原稿冷导入。随后的平移在移动当帧放弃旧高清画面，约 0.40 秒后提交新视口。低倍率静止 650 毫秒后会预热导入。六个独立图像样区在同一渲染会话中首次服务请求为 3.71 秒，之后五次为 76–528 毫秒，这组计时只包括离屏供图。[原生回放](/tmp/voo-gpui-detail-1207/deploy-pan.json) · [供图耗时](/tmp/voo-gpui-detail-1207/sharpness/service-timing.json)

对最终静态构建另行读取 Metal 绘制目标。在 832% 下，矢量、照片、透明边缘及半透明边缘共 5,491,264 个物理像素与源绘制合成到画布底色后的结果逐字节相同，包括 15,296 个纹理接缝像素。外框保持 `#b2ffd6`。一次旧候选冷导入等待超时，最终实现从实时文档状态选择已就绪的正确页面引擎，之后四个新会话都完成。另跑连续缩放、平移，绘制回调间隔 P95 分别为 17.7、17.7 毫秒。[Metal 读回](/tmp/voo-gpui-detail-1207/metal-final/summary.json) · [移动回放](/tmp/voo-gpui-detail-1207/stage-gestures.json)

原生可执行文件 SHA-256 为 `396fbc188c40707a7e962a5febab725913b14ecf6893376e030c673e3cd3371e`。未附原稿的旧缓存仍可运行；原稿须与清单 SHA-256 匹配。可见原图解码预算为 256 MiB，单视口最多 16,777,216 像素且每边最多 8,192 像素，更大的物理视口回退瓦片。实机采样为 1×，其他屏幕、实体手势端到端延迟与特殊空间效果另行验证。[使用与回放](../../native/gpui-canvas/README.md) · [裁剪蒙版专项读回](/tmp/voo-gpui-detail-1207/clip-actual.json)

## 2026-12-07 GPUI 独立画布预览

主线基准 `5ae7ce8b` 上移植了实验提交 `5c097157`，补齐原稿裁剪边界的计算和 5 项回归。重新导出的第 1 页含 4,854 个节点，内容范围为 3,295 × 3,018。清单和 70 张 PNG 均与原分支验收输入逐字节相同。重新构建的原生二进制 SHA-256 为 `18379af419596fc119fa88a4e6143e6bc83e7499b70ac44e6abe2106ec9b4a5e`。冷启动放大、反向平移和连续手势的回放都完成，结束时可见高清瓦片分别为 6/6、6/6、12/12。7 项原生单测及 43 项画布专项单测通过。下表性能数据来自先前实验分支的三轮对照。[原稿复导](/tmp/voo-gpui-merge-1207/scene-compare.json) · [三组回放](/tmp/voo-gpui-merge-1207/replay-summary.json) · [原生单测](/tmp/voo-gpui-merge-1207/cargo-test.log) · [画布单测](/tmp/voo-gpui-merge-1207/canvas-unit.log)

独立分支 `codex/gpui-canvas-performance` 从 `493f45184e7daab2c7130d68b7720c095830cd67` 创建，覆盖 `canvas.gpui-camera-preview`。独立窗口使用 GPUI 0.2.2、Rust 和 Metal。沿用编辑器的 Figma 导入和图层合成，在一份缓存中保存当前页的四档分辨率。输入、缩放、平移、可见瓦片查询、解码与 GPU 提交均在原生端执行。原稿、导出图片、构建产物均不进入 Git。[构建、启动与回放](../../native/gpui-canvas/README.md)

在同一台 Apple Silicon Mac 上，以 `Next Wechat MiniApp.fig`（65,213,311 字节，SHA-256 `b9fd28dd1631312712b99c0fe80b6b3f99c2cdfb116d92d36aca157e11d0101f`）验证。第 1 页有 4,854 个节点，内容范围 3,295 × 3,018 文档单位。缩放从 7% 跳到 104%，视窗中心对应文档坐标 (1450, 1250)，有效区域为 1436 × 956、1×。反向试验在跳转时先平移 −128 点，在 100 ms 之后遇到的第一帧再平移 +128 点。两种窗口各自用三个新会话测每种场景，连续缩放、拖动另测。

| 三次独立运行的中位数 | 桌面 WKWebView | Rust + GPUI |
| --- | ---: | ---: |
| 首次放大后 3 秒内最长绘制回调间隔 | 209 ms | 19.0 ms |
| 放大后反向平移，3 秒内最长绘制回调间隔 | 228 ms | 18.0 ms |
| 从放大开始至实际执行原定 100 ms 的反向操作 | 166 ms | 100.8 ms |

GPUI 首次放大后，未插桩运行中六块可见高清瓦片全部提交的中位数为 69.2 ms。单独的 Metal 诊断构建用帧序号关联 `CAMetalDrawable.presentedTime`，首次新视图实际呈现中位为 40.5 ms，完整高清画面为 90.5 ms。反向平移后高清画面实际呈现为 40.6 ms。连续 64 次缩放、64 次平移的 GPUI 绘制回调间隔 P95 分别为 17.7 和 17.7 ms。未插桩进程的峰值常驻内存，首次放大约 127 MiB，连续跨倍率与长距离平移约 296 MiB。128 MiB 约束的是已解码瓦片缓存，进程还使用 GPU 图集、框架、临时解码等资源。

GPUI 的计时从低倍画面已准备好开始。WebView 从已导入原稿、资源准备好的低倍画面开始。WebView 测量的是帧回调和清晰绘制的可观察状态；GPUI 的绘制提交、Metal 实际呈现分别测量，物理触控板输入时刻尚未采集。预览只能读取已有画面的各级缓存，编辑、撤销、换字体或更换图片后，需要重新导出。[原桌面画布六轮回放](/tmp/voo-gpui-branch-1207/webkit/report.json) · [原生绘制回调](/tmp/voo-gpui-branch-1207/metrics-wk/control-summary.json) · [Metal 帧呈现回执](/tmp/voo-gpui-branch-1207/metrics-wk/metal-summary.json)

单次完整准备耗时 15.151 秒，包含辅助程序编译、独立 WebKit 数据仓、原稿导入、全页合成、写盘与资源清理。缓存共 70 张 PNG，合计 14,651,618 字节。四档密度分别为 0.13、0.52、1.04 和 2.08；最高一档为 6,864 × 6,448 像素。缓存的使用时间与首次准备成本分别计量。[完整导出计时](/tmp/voo-gpui-branch-1207/export-checks/export-wk-delivery.log)

在冷跳和反向回访的两次独立诊断帧，从 Metal 渲染目标读取原始像素，与导出瓦片重组对比。1,372,816 个画布像素逐字节一致，含 13,360 个瓦片边缘像素，外框为 `#b2ffd6`。对实时 WKWebView 视口，两个场景均有 3,481 个像素发生变化（0.254%），其中 77 个最大通道差超过 8，最高 25。逐点对照显示这些差异已存在于整页和单独视口的绘制中。更高倍率取样、原生矢量编辑、实体手势输入到屏幕的端到端延迟仍待验证。[两帧像素、实测二进制及报告](/tmp/voo-gpui-branch-1207/metrics-wk/verified.json)

验收目标二进制 SHA-256 为 `297faa428973bc975b43db5ac529cd8691d0dbc13e85a10452d50b02e0ec33e7`，同稿 WK 导出清单 SHA-256 为 `444125a5ebe37a1514bb296bfe3dc693757c01fc83427ebf30692c77f397df37`。7 项原生单测覆盖相机、瓦片可见范围、采样档位及透明边缘。171 项既有画布专项单测通过。正式导出在成功、错误与中断时各自释放本次 WebKit 数据仓，在完整纹理与清单写好后才发布目录。[原生单测](/tmp/voo-gpui-branch-1207/checks/cargo-test.log) · [画布回归](/tmp/voo-gpui-branch-1207/checks/web-units.log) · [导出宿主验证](/tmp/voo-gpui-branch-1207/checks/host-final.json) · [失败与中断](/tmp/voo-gpui-branch-1207/export-checks/wk-error-paths.json)

在分支根目录重新运行正常导出入口，70 张 PNG 与清单一共 71 个文件均与验收输入逐字节相同。四档整页的 233,051,676 个 RGBA 字节，切片重组前后均一致。在窗口内独立回放真实事件处理入口，验证双指滚动平移、指针锚定缩放、左键拖动及释放、AppKit 捏合。该测试只向自身进程派发合成事件。[分支复导](/tmp/voo-gpui-branch-1207/checks/re-export.json) · [整图重组](/tmp/voo-gpui-branch-1207/export-checks/wk-reassembly.json) · [最终输入回归](/tmp/voo-gpui-branch-1207/checks/input-final/result.json)

着手对照时，Chrome 准备的图片在同一视口的 1,372,816 像素中，与 WKWebView 色差超过 8 的有 48,002 个。GPU 渲染目标和这些源图逐字节相同。随后用系统 WKWebView 准备图片，直接重画整页和当前视口，将同一项误差降至 77 个像素。另有 11 个字体名称由原导入器标记，其判据是编辑器的字体目录，不能推算本机实际替换了多少字体。[初版与原桌面对照](/tmp/voo-gpui-branch-1207/metrics/pixels-cold-comparison.json) · [同后端的整页与视口](/tmp/voo-gpui-branch-1207/webkit/same-engine-atlas.json)

These documents measure different things. Keep their raw results separate;
merging numbers into one before/after table would mix backends and environments.

| Document | Scope | How to use it |
| --- | --- | --- |
| [Generated canvas benchmark](../canvas-perf-benchmark.md) and [JSON](../canvas-perf-results.json) | Node document/index/mutation CPU timings | Generated together by `tests/unit/canvas_perf_harness.js`; paths stay fixed |
| [Local drag](canvas-fps-local-drag.md) | Historical 2026-10-23 Canvas2D / SwiftShader drag profiling | Explains local repaint changes; not the present hardware GPU FPS gate |
| [Camera tiles](canvas-fps-tiles.md) | Historical 2026-10-23 Canvas2D camera tile experiments | Explains raster/cache evidence and limitations |
| [WASM architecture](wasm-engine.md) | Implementation, data contracts and feature flag | Design reference, not a benchmark result |
| [WASM benchmark](wasm-engine-bench.md) | Node/native linear vs production R-tree vs WASM timings | Mutation and query costs; not end-to-end presented frames |
| [Editor verification](../audits/editor-completion-verification.md#rendering-and-measured-performance) | 2026-10-27 hardware Chromium/CanvasKit pan, zoom, drag | Latest recorded full nine-scenario browser gate; read its scene/coverage limits |

Reproduce current browser measurements with `npm run test:e2e:fps`. The default
30 FPS gate covers synthetic rectangle scenes; specify hardware/software mode
and node counts explicitly when comparing runs. Do not compare a profiled run
with an unprofiled run, a drag-only run with a full sequence, or CPU microseconds
with displayed FPS. WASM remains experimental and off by default because
measured mutation gains do not establish a browser-wide gain.

## 2026-12-07 原稿大范围缩放与平移

基线为生产构建 `1b346e3cf79a3612016089de6e2abc3a8ca1117f`。通过本地文件入口打开 Next Wechat MiniApp.fig，SHA-256 为 `b9fd28dd1631312712b99c0fe80b6b3f99c2cdfb116d92d36aca157e11d0101f`，共 4,854 个节点。Mac 上的无头 Chrome 158.0.8127.108 打开 1440 × 1000 窗口。每个手势发送 64 个 wheel 事件，记录 66 个相邻 rAF 间隔。三次往返均从 104% 开始。短拖单程 384 CSS 像素，长拖单程 4,096 CSS 像素，缩放到 18.46% 再返回。读回画质另起一轮测量。这里只验证浏览器事件入口、缓存工作量和帧回调，物理显示、真实触控板及桌面壳待验。[一倍像素密度](/tmp/voo-next-wechat-comparison/camera-headroom-1207/dpr-1.json) · [两倍像素密度](/tmp/voo-next-wechat-comparison/camera-headroom-1207/dpr-2.json)

模拟两倍像素密度时，三轮短拖均无图层重绘。长拖每轮有 50 次预览重绘，P95 均为 33.3 ms。缩放每轮有 6 次预览重绘，P95 均为 50 ms。隔离实验在页面内预先生成一张 2,048 × 1,863 像素的整稿预览，在相机缓存需要重建时用它采样，保留既有精绘。额外位图为 14.55 MiB，创建调用在计时实验中用时 192.9 ms，在独立画质实验中用时 60 ms，均在手势前。GPU 提交和显存未单独测量。[实验脚本](/tmp/voo-next-wechat-comparison/camera-headroom-1207/experiment.mjs)

| 同页交错回放，模拟两倍像素密度 | 现有版本三轮 P95 | 复用整稿预览三轮 P95 |
| --- | --- | --- |
| 104% → 18.46% → 104% | 100.1、50.0、66.7 ms | 33.4、16.8、16.7 ms |
| 4,096 CSS 像素平移后返回 | 16.8、33.4、16.8 ms | 16.8、16.8、16.8 ms |

额外一次缩放后，停稳画面的 5,491,264 个像素与整幅精绘逐字节相同。交互中，在预览和精绘至少一方可见的像素中，预乘 RGBA 任一通道偏差大于 8 级的像素占比，在 18.46% 处从 7.11% 升至 9.33%，回到 104% 时从 3.61% 升至 10.53%。后续优先验证保留原倍率的高清块、只渐进补绘新暴露区域，以及跨块蒙版和背景模糊。整稿预览仅用于本次静态文档实验，编辑时失效、超大稿内存、冷启动、实体输入与呈现尚待验证。[交错回放和精绘比对](/tmp/voo-next-wechat-comparison/camera-headroom-1207/experiment-dpr-2.json) · [交互预览像素对照](/tmp/voo-next-wechat-comparison/camera-headroom-1207/quality-dpr-2.json)

## 2026-12-06 矢量密集文档排查

前台安装包为 macOS arm64 VOO Create `1.0.0-beta.12`（`run.voo.design.tauri`）。可执行文件 SHA-256 为 `88121aa9129ca21f0b3c6d949ec0d0435294221dbe868e76f274b20a5c655bd6`。以 10 ms 间隔采样 6 秒，Tauri 主线程 538 个样本中有 537 个落在读取 AppKit 事件的分支，同期启动的 WebContent 主线程 516 个样本中有 488 个在等消息。没有固定的平移、缩放或拖动动作，无法从这次采样判断当前文件的瓶颈。该安装包的源码提交和运行时画布后端未确认。

源码独立测量针对 `3f9d7b26b330542825f2d83bd5e1b3e0ae1186d3`，使用 macOS arm64、Node `24.22.3`、生产 R-tree 和 `documentsToScene`。网格中每条路径有 16 个贝塞尔锚点。每组预热 80 次、测量 240 次，在 20 个相机偏移之间循环。

| 路径总数 | 转换输出元素数 | 场景转换 P50 | 场景转换 P95 |
| --- | --- | --- | --- |
| 1,000 | 2–4 | 0.029 ms | 0.049 ms |
| 20,000 | 2–4 | 0.447 ms | 0.617 ms |
| 20,000 | 930–961 | 1.656 ms | 2.371 ms |
| 20,000 | 19,800–20,000 | 31.665 ms | 58.430 ms |

混合节点路径在索引查询之后仍扫描原节点数组以恢复绘制顺序，非矩形节点也绕过矩形场景元素缓存。Canvas2D 的钢笔轮廓缓存使用绝对坐标。在用计数替身替换 `Path2D` 的独立检查中，预热后 120 次重复请求重建 0 次，120 次仅平移位置重建 120 次。该检查测量重建次数。场景转换表只覆盖 Node 中的 Skia 适配层 CPU 时间。两组结果均未测量设备显示帧率。原始采样、基准脚本和 JSONL 在本机 `/tmp/voo-vector-profile-20261206/`。

Rust + GPUI 可先用同一复杂文档做独立画布对照。GPUI 负责窗口和输入，Rust 维护绘制顺序、空间索引和局部坐标的路径缓存。相机移动复用几何，拖动时只变更目标对象的变换和受影响的合成区域。优先用真实文件分别采集平移、缩放、悬停和拖动的 P95 帧间隔、输入到呈现延迟及内存，再比较现有画布和 GPUI 原型。对照需覆盖填充规则、描边、渐变、蒙版、混合模式和命中结果。现有浏览器 FPS 场景主要覆盖矩形以及带图片、分组和阴影的矩形场景，尚未覆盖密集贝塞尔路径。

### 矢量场景优化对照

以 `458947d06ed7f82060e000082f372dabfa7786c6` 为基线。平铺矢量场景按可见候选及原图层顺序生成画面，复用未修改的元素。现有 Rust/WASM 开关启用时，可为符合条件的矢量页提供已按绘制顺序排序的候选。组、蒙版及其他需要完整上下文的情形继续使用原有绘制流程。Canvas2D 对常见纯色实线钢笔轮廓使用局部坐标，虚线、渐变、箭头、外描边和宽度轮廓继续使用原有路径。

以下是同机 Node 进程中的场景转换 P95。每组 20,000 条、每条 16 锚点，预热 40 次，测量 120 次。三个后端的输出元素数量校验和相同。Rust/WASM 依旧默认关闭。

| 可见元素 | 原 R-tree | 优化后 R-tree | 优化后 Rust/WASM |
| --- | ---: | ---: | ---: |
| 2–4 | 0.798 ms | 0.010 ms | 0.003 ms |
| 930–961 | 2.650 ms | 0.190 ms | 0.185 ms |
| 19,800–20,000 | 45.149 ms | 4.466 ms | 5.175 ms |

纯色钢笔节点连续平移 120 次，轮廓重建从 120 次降到 0 次。Chromium 用 7 种样式、3 种视图变换和 3 个位置对照 Canvas2D 字节，63 组全部一致。另一次 Chromium 绘制 1,500 条钢笔路径并回读像素，单段 P95 约 25 ms，平移前后未测出整体绘制时间的明显改善。原始对照见本机 `/tmp/voo-vector-profile-20261206/` 中的 `compare-baseline.log`、`compare-candidate.log`、`pen-pixels.log` 和 `pen-draw-time.log`。桌面当前文件的交互呈现帧率及高密度场景长期内存占用仍待测。

### macOS Rust + GPUI 原型

独立原型使用 GPUI `0.2.2` 和 Metal 绘制合成网格。每条路径 16 个锚点，提前生成路径几何，每帧只提交可见路径。每组预热 40 帧、测量 120 帧。CPU 计时包含裁剪检查、克隆路径及 GPUI 绘制提交。绘制回调间隔包含平台调度，实际呈现及输入延迟仍需另外采样。

| 可见路径 | 绘制 CPU P95 | 绘制回调间隔 P95 |
| ---: | ---: | ---: |
| 45 | 0.190 ms | 17.580 ms |
| 510 | 1.843 ms | 17.668 ms |
| 20,000 | 47.393 ms | 128.835 ms |

20,000 条路径逐对象提交时，绘制阶段仍超过 60 Hz 的单帧预算。原型使用合成纯色路径，真实文件中的渐变、蒙版、混合和编辑交互仍未迁移或验收。记录见本机 `/tmp/voo-vector-profile-20261206/` 中的 `gpui-100.log`、`gpui-30.log` 与 `gpui-4.log`。

独立的定时刷新对照把 20,000 次逐路径提交合成 100 次提交。每组预热 10 帧、测量 30 帧。成功的逐路径样本 CPU P95 为 43.824 ms，两个合批样本分别为 19.242 ms 和 11.120 ms。对应的合批绘制回调 P95 为 70.625 ms 和 66.509 ms。一轮逐路径启动在 17 秒内未完成，原型也未做合批像素对照。原始日志为 `gpui-abba-*.log`。

### Skia 路径缓存容量对照

直接调用 vendored `SkiaScenePainter.cachedPath`，用计数替身记录 CanvasKit 路径解析和释放次数。固定顺序连续访问两轮。8,192 个不同路径在第二轮重解析 0 次，8,193 个在第二轮重解析并释放 8,193 次，20,000 个重解析并释放 20,000 次。缓存上限为 8,192 项。该实验只验证固定绘制顺序跨过容量上限时会反复淘汰，未测真实文件的路径唯一数、缓存命中率或解析耗时。后续比较实际路径解析次数、耗时与缓存字节数，再决定分块复用及淘汰策略。

### Next Wechat MiniApp 原稿复测

本机读取 FigCraft `0.19.0` 窗口的当前缩放为 104%，VOO Create Local LLM Preview `1.0.0-beta.12` 的选中页签为 `Next Wechat MiniApp (VOO).fig`，缩放为 6%。隔离 Chromium 使用桌面原稿 `Next Wechat MiniApp.fig`，SHA-256 为 `b9fd28dd1631312712b99c0fe80b6b3f99c2cdfb116d92d36aca157e11d0101f`。原始 FIG 有 4,513 条记录和 101 项内嵌图片。VOO 导入场景有 4,854 个对象、2,211 条路径、126,394 个路径锚点、21 个带透明度的组、10 个背景模糊节点和 120 个蒙版或裁剪引用。实际场景命中 Canvas2D 回退，现有矢量及分块快路径均未覆盖。

| Chromium 操作 | 基线 `458947d0` P95 帧间隔 | 候选 `ea194769` P95 帧间隔 |
| --- | ---: | ---: |
| 6% 平移 | 16.7 ms | 16.8 ms |
| 104% 平移 | 16.8 ms | 16.7 ms |
| 6% 小幅缩放 | 16.7 ms | 16.8 ms |
| 6% 拖动预览 | 183.4 ms | 183.3 ms |
| 104% 拖动预览 | 183.3 ms | 200.0 ms |

拖动由编辑器预览入口触发，每个场景至少采样 1.5 秒，拖动仅有 10–11 个帧间隔样本。另一次候选 6% 拖动为 216.6 ms。调用栈中的 `drawImage` 主要来自透明组隔离、背景模糊和画面副本。透明组目前创建与视口等大的临时画布，再整块合成回主画布。证据支持先验证缩小中间画布和复用未变化的合成区域，并在相同像素条件下复测。原始日志与调用栈位于本机 `/tmp/voo-next-wechat-comparison/`。FigCraft 的真实输入到显示延迟、VOO 桌面 WKWebView 的匹配采样，以及两个当前打开文档的字节一致性仍未验证。[FigCraft 0.19.0 渲染架构](https://github.com/storytold/figcraft/blob/v0.19.0/docs/architecture.md#rendering)

在隔离副本中分别禁用背景模糊、把透明组临时设为不透明，单独改变任一项都没有让短样本恢复流畅。两项同时禁用仍出现超过 250 ms 的帧间隔。该诊断会改变绘制结果，且每组只有 9–11 个帧间隔，因此仅用于排除由单个效果解释全部耗时的假设。原稿和已打开文档保持原样。

## Editor download boundaries

Run `npm run analyze:editor` on a clean checkout to record the exact revision,
minified chunk membership and static entry dependency closure. The report goes
to the system temporary directory by default; an explicit output path is also
accepted. `build.write` is disabled, so analysis does not replace `dist/`. Keep
the JSON with local release artifacts rather than adding a dated file here.

A clean reconstruction of `1b262b0` measured 3,026,856 bytes of static entry JS
(891,759 bytes summed gzip). The maintenance change defers the initial editor,
separates the inspector and loads export builders only when used. Compare the
new report against that baseline; a renamed/smaller feature chunk alone is not
proof of a smaller initial download. Runtime-requested welcome/localization
chunks, CSS, fonts and WASM are outside this static-closure metric. The browser
`editor-loading` suite separately checks actual first-welcome requests and
that opening/returning to the editor preserves artwork and undo history.

The `5004f42` static-entry baseline is 1,232,507 bytes (356,535 summed gzip).
The next boundary change separates agent settings/model menus from tool
executors, draft lookup from serialization, and welcome metadata from design
contract validation. File parsers and generation contracts load on use. The
browser gate also rejects first-welcome requests for canvas tools, scene
variables/Auto Layout/snapping and the full font index. These runtime checks
matter because a dynamically loaded welcome chunk is outside the static-entry
metric. Re-run the analyzer for exact bytes at the release being considered.

Extracting gestures and shared camera hooks reduces the editor container from
5,037 to 4,343 lines and removes its two dependency-rule suppressions; it does
not by itself reduce the loaded editor chunk. The navigation gate exercises
real pointer pan/drag/cancellation, zoom, history and welcome round trips.
Other oversized editor modules still need behavior-preserving maintenance.
The following batch removes the remaining explicit Hook dependency suppressions.

The next structural extraction reduces `image_editor.jsx` from 4,343 to 3,967
lines by moving mobile panels, media import, feedback and image actions into
focused Hooks. These remain static imports; the extraction is a maintenance
improvement, not evidence of a smaller editor download. `editor-refactor` mounts
the real Hooks in React with recorded engine interfaces to check focus targeting,
touch events, independent feedback timers and unmount cleanup. The full editor
release suites separately cover actual engine and document behavior.

PropTypes diagnostics now fail unit tests and browser release checks. Sparse
multi-selection transform defaults and real inspector edit/undo are covered;
`hook-lifecycle` also exercises full-page callback routing and read-only Inspect
colour previews. SSR-only markup tests do not establish lifecycle behavior.

The following extraction moves frame properties/resizing, component source
resolution and property-library actions into focused modules. `editor-context`
uses real engines to check constraint reflow, commit/undo and live/snapshot
resolution order; the extraction keeps those APIs synchronous.

Optional surfaces have a separate download boundary. A `lazy()` declaration
alone does not defer a closed dialog when it is always mounted. Surfaces now
mount on first use and retain their instance after closing so Find query state
survives. The context menu loads on demand as well. `editor-optional-loading`
blocks cold module requests and checks Escape/outside cancellation, canvas
pixels, keyboard actions and reopening state. Re-run the bundle analyzer on
the release commit; the clean `baaed91` editor chunk baseline is 1,093,665
bytes (324,155 gzip). Its static import closure totals 2,513,663 bytes, including
shared entry chunks and excluding optional runtime imports. Neither figure is
an FPS measurement or a complete first-open network total.

Stroke parity uses the existing authoritative Canvas2D fallback for additional
paint lists and image/text strokes that the Skia scene format cannot carry.
This prioritizes correct pixels; it does not establish a hardware-GPU speedup.
Merged Boolean strokes now share local contours between Canvas2D and SVG.
The `boolean-stroke-export` gate checks four operations, three stroke positions,
paint alpha, nested holes, operand transforms and distant world coordinates
against explicit expected pixels. Curved operands retain the existing polygon
kernel's approximately 0.25 document-pixel tessellation tolerance; this is not
an unlimited-precision Bezier operation or a new GPU performance measurement.

The `svg-frame-clipping` gate checks transformed, rounded ancestor Frame clips
in the full PNG compositor and decoded SVG, including clipping-mask chains and
Frame selection exports. Ordinary folders preserve ancestry metadata, and
independently exported children remain standalone. Actual inspector toggles,
resize/move, screenshots and undo/redo exercise the visible stage as well.
Nested Frame clips use Canvas2D compatibility while the flat Skia adapter has
no representation for them. Boolean path operands and operand transforms unsupported
by the native painter use the same compatibility route. This does not certify general SVG layer effects.
The following `container-opacity` gate isolates a Frame/Group subtree before
applying alpha, including overlapping children, nested containers, clipping
chains and PNG-only adjustment backdrops. SVG adjustment effects remain outside
the supported export scope. Native blend modes composite the completed layer
once against its backdrop. PSD-only blend math is supported in PNG; SVG rejects
these unsupported modes explicitly instead of silently exporting normal blend.
Only non-unit-alpha containers become atomic layers;
their existing internal paint order is retained. An interleaved malformed
subtree uses its first member's paint slot, while ordinary opaque containers
retain the established flat order. The visible stage, one-step history and
project readback have separate browser assertions.

`boolean-resize` checks the shared synchronous mutation path through numerical
edits, real pointer handles, agent calls, constraints and project readback.
Stored operands and active child layers resize together; explicitly updated
batch children are not scaled twice. Regular resize retains scalar stroke and
radius values. An operand whose anisotropic transform exceeds the persisted
shear range is baked to an editable path so save/reopen preserves its geometry;
undo restores the original shape and hierarchy. This is correctness work, not
evidence of a faster Boolean kernel.

The following session extraction reduces `image_editor.jsx` from 3,687 to
3,330 lines. The new `editor-session` gate mounts real React Hooks with two
engines to check eviction snapshots, deferred selection, component-source return
contexts, the live-page cap and remote-listener cleanup. These are static imports;
the structural reduction alone is not evidence of a smaller initial download.

The next structural batch reduces the editor container to 3,135 lines and the
Page component from 1,330 to 168. Page activation, eviction, independent Skia
canvas refs, imports and title controls retain their interfaces in focused
modules. `editor-page-composition` covers real mount/unmount pixels, deduplicated
external images, title double-click rename and notice controls. Auto Layout's
public exports remain synchronous after normalization and reflow are separated.

Comments have a genuine optional download boundary: an empty, closed canvas
keeps the launcher while its thread views and controller load on demand. Saved
comments load their pins automatically. `comments-loading` blocks and fails real
module requests, checks cancellation and retry without replacing the canvas,
and verifies post/reply undo. `comments-lifecycle` checks initial unread pins,
camera geometry, draft/reply/filter retention, stale callbacks and unmount
cleanup. Escape registration remains eager so a cold feature cannot clear the
canvas selection while it is being dismissed. Compare clean release bundle
reports and network assertions; file splitting alone does not reduce download.

Layer-panel extraction separates tree rows, interaction/state controllers,
popovers and the public prop contract, reducing the public component from 2,252
to 184 lines and the shortcut Hook from 1,399 to 119. `editor-layers-composition` exercises
the real panel and document interactions; keeping these components as static
imports is a maintenance change, not a download or FPS improvement.
`editor-shortcut-lifecycle` separately checks ordered keyboard routing, current
callbacks, focus ownership and history bursts across engine changes. Blur,
disable and layout cleanup finish the originating history entry before passive
engine snapshots so a held arrow cannot lose its undo record. The new
shortcut modules keep the same synchronous engine APIs.

Auto Enhance and Smart Crop load their planners only on an explicit action.
The outpaint direction helper imports the small shared subject-bounds routine,
so it does not accidentally retain the entire crop solver. `image-action-loading`
blocks real requests, checks local loading/error recovery and duplicate-click
history, and rejects results after document/engine/crop changes. Selecting a
different image alone retains the click-time enhancement target. Public planner
exports remain synchronous, and applying a successful edit still belongs to the
engine's existing history operation. Compare clean bundle reports for the net
result, including shared static imports; the size of a newly named chunk alone
does not establish a smaller editor download.

The browser fixture binds its actual HTTP listener before configuring Vite
middleware and its private MCP origin. It never releases a reservation and then
polls an unbound port. `editor-fixture-startup` checks concurrent port ownership,
Origin rejection, isolated real-browser documents and listener cleanup. These
startup checks do not replace any editor behavior or pixel assertion.
Release verification keeps build, lint, unit tests and the startup-isolation
gate sequential, then runs the remaining browser suites with at most three
isolated processes. It preserves every command, complete per-suite logs and
ordered results, stops scheduling after failure and waits for in-flight cleanup.
Only an unchanged clean commit can produce a report marked complete.

The next maintenance batch separates optional raster action implementations
from the always-mounted Hook. Matting, selection repair, repaint, outpaint and
image processing load at the action boundary; the Hook itself stays synchronous.
`raster-loading` checks actual network requests, click-time targets, cancellation,
single stroke consumption and bitmap/undo behavior. A physical ONNX model run
is not part of that loading-contract test.

Generated-output actions must also reach the application's real persistence
sink. A successful CPU/provider result alone is insufficient: a separate
candidate must load its new bitmap, leave the source intact and survive project
save/reopen. Candidate creation belongs to the existing page workflow; it does
not add a second generation menu or replace the source image silently.
The default free-canvas root must expose those actions too: the
`root-contextual-toolbar` gate starts with the actual New action and checks
one selection bar, pointer access, object/camera anchoring and empty-selection
cleanup. The final raster UI check keeps that root and a real containing Frame;
an artificially bounded document is insufficient coverage for this entry point.
`frame-child-pointer` additionally exercises multiple real children inside a
Frame. A successful click on an unparented image does not establish that Frame
children can be selected and moved independently of Group promotion.
Moving an explicitly selected ordinary Group retains its complete move unit;
drag auto-parenting processes the unit's roots rather than detaching each child.
The same pointer gate covers overlapping Frame hierarchies, Group movement
between Frames, independent child drops and one-step hierarchy undo.
Agent geometry mutations compute one document transaction: Boolean translation
and scaling retain operand geometry, Frames use the inspector's constraint
path, and Group and external clipping followers move before the final history commit.
Moving a locked unit is rejected before any resize, without changing the document
or history; a pure Frame resize retains the inspector's locked-child pin policy. `boolean-resize`
checks complete pre/post node snapshots and one-step undo/redo through real MCP,
including unchanged width/rotation fields accompanying a move.
The real-touch portion of `editor-refactor` additionally checks pinch takeover
of an active drag. Internal pointer completion retains the pinch's own state
while ordinary cancellation still clears it; the engine's existing completion
policy records the pre-pinch drag once, which remains undoable.

Destructive Boolean and stroke expansion have a synchronous public mutation
contract. Their geometric implementation is split into focused modules while
remaining synchronously available; moving it behind a Promise would change
existing callers and history semantics. Do not report a lazy-loading benefit
for that structural change. The `destructive-boolean` browser suite checks
actual content pixels, stable layer IDs, result selection and source history.

`hook-lifecycle` checks React engine activation, overlay commits, page readiness,
draft/locale behavior, actual image loading and the independent CanvasKit canvas.
The source-comment policy test prevents reintroducing explicit dependency-rule
suppressions; it does not pretend the undeclared react-hooks plugin is installed.

## Snapping coverage

The legacy `tests/unit/snapping_e2e.test.js` filename denotes unit tests. Its grid,
pixel and option coverage is now mandatory and split into files under 400 lines.
The previous runtime probe incorrectly skipped five implemented isometric cases
because its point was outside the acquisition tolerance. Removing that gate
also removes pass-without-assertion fallbacks. Nearest isometric vertices are
checked against independent lattice enumeration, including adjacent staggered
rows and negative coordinates. `editor-snapping` separately uses real pointer
gestures, document pixel exports and undo/redo at different zoom levels.

## GPU spatial-filter correctness

`tests/e2e/gl-spatial-parity.e2e.mjs` replaces the three Node-only placeholder
skips with real WebGL2 shader execution and readback. Its 54 parameter pairs
cover high-pass, clarity and motion blur with opaque/mixed-alpha images, small
and large radii, preview scaling, live stacks and positive/negative angles.
Raw and visible RGBA retain the original per-channel tolerance of 3; the local
ANGLE SwiftShader run measured a maximum difference of 1 and verifies resource
release. CPU/GPU direction precision and radius bounds are now shared. This is
correctness evidence for that software renderer, not a physical-GPU FPS result
or a guarantee for every driver.

## Next performance work — 2026-11-01

This is an audit/backlog, not another optimization release. Source reviewed:
`df5bdb88932395a98c9445fb8513ede708252002`; the identified hot-path files
are unchanged from `cf9e00d`. `native_studio` is excluded. Existing passes
remain bound to their original revisions; no new browser FPS or Electron
acceptance is claimed here.

Evidence is separated deliberately:

- Historical browser production profile on the unchanged `test.fig`: a 975ms
  zoom window includes about 75ms in the layer controller, 145ms in layer-pass
  drawing, 103ms in React work and 44ms in GC. Inclusive stacks overlap and
  must not be added. Idle/program samples are not assigned to those functions.
  The recorded pan waits have median 171.5ms; six zoom waits have median 82.5ms,
  with a 248ms first event. These include automation/two rAFs, not GPU FPS.
- Current-source Node probes use the previously decoded private file snapshot:
  five pages have 17,499 / 11,051 / 5,478 / 6,024 / 16,370 nodes, 56,422 total.
  They do not reload original images or establish browser frame-time savings.
- Private scripts, raw samples and CPU stack summary are stored under the
  visualization artifact `performance-follow-up/`, not committed design data.

| Order | Area / capability | Evidence and next action |
| --- | --- | --- |
| P0 | Layer model: `layers.nesting`, `canvas.performance` | `useEditorLayersController` calls `buildEditorLayerTree` on every render. The tree builds multiple whole-document maps; `buildVisibleTreeItems` separately builds row descriptors. DOM virtualization already exists, but does not avoid this model work. Cache immutable topology, then visible/search rows by their real dependencies; keep selection/hover/opacity controls separate. |
| P0 | Durable save: `documents.autosave` | `createEditorDraftSaver.save` serializes an entire page for its signature; `hasChangedDocument` serializes it again after completion. The 17,499-node page produces 43,344,368 JSON bytes; current Node serialize+stringify median is 195ms (five samples, max 337ms). Use acknowledged document/region/pixel revisions and shared serialized snapshots, retaining flush, error and close guarantees. No browser autosave trace has yet attributed a stall to this path. |
| P0 | History asset pins: `documents.undo-redo` | History already shares immutable document references; do not replace it blindly. `refreshBitmapCachePins` scans every historical node array on each `setDoc`, even with only 154 unique image IDs. Actual-node synthetic contexts measure about 5ms for one entry versus 163ms for 50. Cache asset sets by immutable node arrays and update reference counts as entries change/drop. This is a Node stress case, not recorded user history. |
| P1 | Precise drawing: `canvas.zoom-preview`, `compositing.artwork-parity` | The spatial index is non-enumerable. `layerPassDocument` spreads the document and loses it; `renderEngineLayerPass` does not explicitly supply it to `draw`. A real-node probe confirms original index present/pass index absent. Reuse the existing index safely before considering Frame/tile caches and cancellable refinement. |
| P1 | Import: `documents.import-export`, `vectors.native-fig-properties` | Ordinary file opening supplies no `onChunk`, while the worker always emits every node chunk; COMPLETE later sends the whole mapped scene. These are separate structured clones, though aliases inside a single COMPLETE message share identity and must not be double-counted. Negotiate chunk delivery only for a real consumer. Then prioritize first-page mapping/visible assets and bounded batched persistence. Keep full import, CRC verification, cancellation, errors and export completeness. |
| P2 | Bitmap/texture pressure: `images`, `compositing` | A 256MiB decoded bitmap budget, LRU and mipmaps already exist. Pinned current/history keys can intentionally prevent eviction, and the budget is per cache; it is not a whole-application memory cap. Separate durable/history asset retention from reclaimable decoded/GPU copies and measure a shared budget. The historical main JS heap is about 365MiB, excluding worker/bitmap/GPU memory; this is not a leak finding. |

### Node probe details and limits

One-page layer model rebuild: median 29.8ms across nine warmed samples.
The all-five-root stress context builds 56,423 items in 43.0ms; a no-match
search takes 189.1ms. The historical browser did not record all panel props,
so this all-page context is not claimed as its exact UI state. Search can
revisit descendants through multiple ancestor checks; memoize subtree matches
per query/locale and retain the existing collapsed/clip/instance semantics.

Two hypothetical 1440x1000 world-space viewports at 100% return exactly the
same candidate sets with the linear and indexed queries (4,977 / 5,094 IDs,
including non-cullable nodes). Linear medians are 7.89 / 7.47ms; indexed
medians 0.206 / 0.221ms. Index construction costs 75ms, so reuse/incremental
updates matter. This is query-only, not a measured total-painter speedup,
and two equal sets do not certify every mask/effect/clip arrangement.

The historical import becomes interactive in about 12s and records a 1.29s
long task. Kiwi decoding already runs in a worker; the audit does not assign
that task to a particular phase. Instrument message receipt, asset persistence,
scene publication, first paint and sidebar build before promising a loading
speedup. Image extraction currently awaits each asset's persistence ACK; any
pipeline must keep byte bounds and backpressure rather than launch unbounded
work. Current node mapping builds each full page before emitting its chunks.

### Next acceptance sequence

1. Implement layer topology/search memoization and subscriber-aware import
   chunks first; they remove identified repeated work with limited surface area.
2. Isolate durable revision/serialization and history asset-set caching changes;
   verify last-edit close, delayed/failed saves, redo branches and bitmap recovery.
3. Exercise precise painting/index reuse at overview, 25%, 100%, 200% and DPR2,
   including rapid reversals, long pans, negative coordinates, masks and effects.
4. Keep actual input-to-present traces separate from script waits, Node probes,
   retained memory and cold load. Repeat warm/cold and reverse-order controls;
   preserve exact pixels, selection and one-step history before declaring gains.

At the audited revision, all rows above were **unimplemented / browser performance unverified**.
The source-bound implementation below supersedes only its explicitly listed work.
No Figma parity, 60FPS, total-memory reduction or installer certification follows
from these CPU probes. Extend the maintained audit with measured changes rather
than turning these hypotheses into passed acceptance rows.

## Layer models and subscribed import — implementation

Scope: `layers.model-cache`, `vectors.import-subscriptions`. The first batch
removes repeated layer-model work and unconsumed worker chunks; autosave,
history pin scanning, precise-pass index reuse and global bitmap budgets remain
separate pending work. No controls, dependencies or file format are added.

- Immutable node arrays share topology through a WeakMap. Each mounted panel
  retains one tree model. Selection and live page metadata are refreshed
  independently; cache keys include node identity, page structure, disclosure,
  query, labels and deferred translation values. Default/fallback page semantics
  remain unchanged. Stable external-master resolvers bypass cached instance
  searches so master updates cannot leave stale search results.
- Search evaluates labels once and propagates positive matches toward ancestors,
  covering child and clipping edges without path-dependent cycle misses. Inactive
  pages retain their legacy detached/cyclic recovery; unmatched nodes skip the
  needless ancestor sweep. This is not a flattened or truncated layer tree.
- The client negotiates `emitChunks` from the actual `onChunk` function. Without
  a consumer the worker omits node chunk messages but retains progress, page
  headers, asset ACK/backpressure and COMPLETE. Direct legacy worker callers
  without the option keep streaming. Complete-message aliases are not counted
  as duplicate clones. ZIP validation and complete scene mapping remain intact.
- Red evidence: unchanged node arrays create new topology; a 120-deep matching
  search repeatedly reads names; unsubscribed worker imports still emit chunks.
  `/tmp/voo-layer-import-red.log` retains five failures and two legacy passes.
- Initial real-panel regression exposes selection-only page metadata as an
  invalid cache dependency (two rebuilds). The cache now separates selected IDs
  and ignores ineffective root disclosure while refreshing live page descriptors.
  Original failure and diagnostic logs remain retained; the zero-rebuild
  assertion is not weakened. Actual selection, scrolling, reorder/undo, rename,
  search and variable-height rows pass in the updated browser case.
- The real Figma picker case verifies ordinary imports emit zero node chunks;
  a subscribed client still receives all ordered chunks and the complete scene.
  Existing crop/cover/rotation/overflow/mask pixels, variables, constraints,
  undo/redo and cold portable reopening retain their original assertions.

Fixed `ac9f18e635286848c08a0271cb25bca21e03ee94` completes a fresh
105/105 release steps: 101 core browser suites, 4,752 unit passes/four skips,
build/design/module checks; eleven additional checks remain not-run.
`voo-layer-import-release.json` binds every result to that clean revision.

Same-file production control `84130c8` versus `ac9f18e`, M4 Pro/Chromium 156,
1440x1000/DPR1: eight real layer-label clicks have median waits 113.5→56.5ms.
The panel renders 16 times in each run; the new tree builds zero times during
those selections. Twelve pan moves measure 157→150ms and six Ctrl-wheel
steps 84→66ms. Interactive loading is 10.133→9.657s; do not call this a large
cold-load gain. Initial one-minute host loads are 7.76/7.26. These are shared
host/automation plus two-rAF waits, not GPU FPS or universal speedups.

Unconsumed node messages fall from 72 (56,422 nodes) to zero. Both results
retain 56,422 mapped layers and 478 assets/247,642,346 transferred asset bytes.
The original file hash remains `ddf80a00291c5c79ebc30c9b71c7c4180a74ca80311a170ed16f2aeed006b2c2`.
Stable isolated 1000x800/zoom .024 artwork has zero pixel/channel differences;
real selection/camera operations retain document identity and no page errors.

Node probes retain equal row/item signatures for empty/matching/missing
queries. Missing search is 199→51ms and a warm selection-model hit about .012ms.
The uncached empty rebuild sample is 54→71ms, so no generic first-build gain
is claimed; raw samples remain retained. These CPU probes are not UI latency.

The fixed candidate is deployed and production-generated native Figma pixels,
mask/variable/constraint/history checks, both worker subscription modes, actual
selection with zero model builds, and zoom/exact-readback/undo pass. Eight
entry/critical assets match the verified build. The initial direct-main push
was rejected after deployment had started. PR #82 then passed required build,
merged as `b550177`, and was redeployed with identical verified application
sources; initial/final publication receipts preserve that ordering.
Private `layer-import-optimization/` retains gate, benchmark, production and
GitHub evidence. `native_studio`, signed installers, physical input, all fonts/
pages/effects and Figma parity remain outside this acceptance.

## History asset retention

The implementation caches history image/mask sets and updates
reference counts as scenes enter or leave. See [acceptance and measurements](history-asset-retention.md).
Autosave scheduling, precise-pass index reuse and global bitmap budgets remain pending.

The [layout/effect improvements](layout-sharing.md) retain unchanged nodes and stop settled passes; [dirty checkpoints](dirty-checkpoints.md) target remaining full-page edit serialization.
