# macOS GPUI 画布预览

在安装了 Rust、Xcode（含 Metal 工具链）和项目 Node 依赖的 Mac 上（macOS 14 或更高版本），从分支根目录运行。以下命令将当前导入页面生成到一个新目录，再打开原生窗口。

```sh
node scripts/gpui-canvas-export.mjs "/path/to/design.fig" "/path/to/new-preview"
cargo run --locked --release --manifest-path native/gpui-canvas/Cargo.toml -- "/path/to/new-preview/manifest.json"
```

触控板双指滚动或按住鼠标左键拖动画布。捏合或按住 Command / Control 滚轮，以指针为中心缩放。准备完成后，窗口可以离线重复打开同一份清单。文档或字体发生变化时，需要重新导出到新目录。

这是独立的只读画布。准备画面时，系统 WKWebView 在独立会话中调用已有导入器，将当前页的矢量、字体、图像和图层效果画为四档分辨率。GPUI 负责窗口、输入、相机及可见瓦片的 GPU 提交，Rust 后台按需解码 PNG。清晰瓦片齐备时整层切换，保留透明图层的合成顺序。最高一档为每个文档单位 2.08 个像素，更高倍率会放大已生成的纹理。Web 编辑器继续承担图层编辑和撤销。

```sh
cargo test --locked --release --manifest-path native/gpui-canvas/Cargo.toml
```

首次放大、100 ms 后反向平移和连续手势分别对应 `cold`、`reverse`、`gestures` 三种回放。设置一个尚不存在的报告文件即可记录回调时间和目标瓦片就绪数量。回放通过同一相机 API 驱动窗口，报告里的提交时间使用应用时钟。验收时核对报告的 `complete` 字段。

```sh
VOO_GPUI_SCENARIO=reverse VOO_GPUI_REPLAY="/tmp/voo-gpui-reverse.json" \
  cargo run --locked --release --manifest-path native/gpui-canvas/Cargo.toml -- "/path/to/new-preview/manifest.json"
```

[同稿验证与待验范围](../../docs/performance/README.md#2026-12-07-gpui-独立画布预览)
