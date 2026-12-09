# GPUI 画布预览（macOS / Windows）

以下命令将当前导入页面生成到一个新目录，再打开原生窗口。macOS 14+ 使用系统 WKWebView，Windows 使用隔离的 Playwright Chromium；两种宿主生成相同的清单、PNG 和精绘协议。

macOS 需要 Rust 和 Xcode（含 Metal 工具链）。Windows 需要 Rust MSVC、Visual Studio C++ Build Tools 和 `npx playwright install chromium`。两端都需要项目 Node 依赖，并从分支根目录运行。

```sh
node scripts/gpui-canvas-export.mjs "/path/to/design.fig" "/path/to/new-preview"
cargo run --locked --release --manifest-path native/gpui-canvas/Cargo.toml -- "/path/to/new-preview/manifest.json"
```

触控板双指滚动或按住鼠标左键拖动画布。捏合或按住 Command / Control 滚轮，以指针为中心缩放。准备完成后，窗口可以离线重复打开同一份清单。重新导入或改变字体后，将新画面导出到另一个目录。

这是独立的只读画布。准备画面时，macOS 的系统 WKWebView 或 Windows 的隔离 Chromium 在独立会话中调用已有导入器，将当前页的矢量、字体、图像和图层效果画为四档分辨率。GPUI 负责窗口、输入、相机及可见瓦片的 GPU 提交，Rust 后台按需解码 PNG。清晰瓦片齐备时整层切换，保留透明图层的合成顺序。新导出目录同时保存原稿的本地副本 `source.fig`，移动或分享这个目录时会带上原稿。超过现有瓦片的采样密度后，交互仍先显示瓦片，停稳约 120 毫秒就请求当前视口的精绘。独立的系统 WebKit 进程读取同稿的矢量、字体与原图，以屏幕物理像素密度绘制。低倍率画面空闲 650 毫秒后会预热这个进程。首次需导入原稿，其后平移和缩放复用同一进程。可见原图采用 256 MiB 预算；无法精绘时继续显示已有缓存。Web 编辑器继续承担图层编辑和撤销。

旧缓存仍可打开。给旧预览指定匹配的原始 `.fig` 路径即可启用精绘，查看器会核对它与缓存清单的 SHA-256。以下命令需从仓库根目录运行，Node 与项目依赖应可用。

```sh
VOO_GPUI_DETAIL_SOURCE="/path/to/original.fig" cargo run --locked --release --manifest-path native/gpui-canvas/Cargo.toml -- "/path/to/old-preview/manifest.json"
```

```sh
cargo test --locked --release --manifest-path native/gpui-canvas/Cargo.toml
```

首次放大、100 ms 后反向平移和连续手势分别对应 `cold`、`reverse`、`gestures` 三种回放。设置一个尚不存在的报告文件即可记录回调时间和目标瓦片就绪数量。回放通过同一相机 API 驱动窗口，报告里的提交时间使用应用时钟。验收时核对报告的 `complete` 字段。

```sh
VOO_GPUI_SCENARIO=reverse VOO_GPUI_REPLAY="/tmp/voo-gpui-reverse.json" \
  cargo run --locked --release --manifest-path native/gpui-canvas/Cargo.toml -- "/path/to/new-preview/manifest.json"
```

[同稿验证与待验范围](../../docs/performance/README.md#2026-12-07-gpui-独立画布预览)

可用 `VOO_GPUI_SCENARIO=detail-pan` 验收首次高倍精绘以及随后的平移。可选 `VOO_GPUI_REPLAY_DETAIL_VIEW=450,1175,8` 指定文档中心与倍率。报告的 `source_detail` 含视口采样坐标和图像摘要，`frames[].source_detail_submitted` 记录该帧是否已提交精绘。
