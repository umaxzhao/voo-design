# FIG 与 PSD 还原差距：换机续做

截至 2026-12-03，建议先修 `gold-preview.fig` 的保存重开差异，再处理 `vector-mask.psd` 的 32 位边缘。前者可以在同一浏览器、同一尺寸下复现，排查时能排除缩略图采样的影响。两项都能沿用现有编辑和保存入口。

**验收基线**为 `ee14c13021f59f12280b7986e72bc2c4502ca1ec`。这版已上线，Linux X11 完整检查 134/134 通过，单测 5,553 项通过、4 项跳过。覆盖的是已登记的场景。以下像素数来自同一批公开文件，不能外推为任意设计文件的还原率。[代码与 PR #128](https://github.com/umaxzhao/voo-design/pull/128) · [线上预览](https://voo.run/editor/)

## 已确认的差距

“超过 2 级”指一个像素中至少一个被比较的 8 位通道相差超过 2。FIG 按 RGBA 比较。PSD 同时检查 alpha，以及叠在黑、白背景上的可见颜色。下表的“冷重开”均指另存为原格式后，在新的浏览器会话中打开。

| 优先级与样本 | 已测现象 | 下一步与验收依据 |
| --- | --- | --- |
| 1 · 复杂 FIG 保存重开 | `gold-preview.fig` 的整页为 1270×760。VOO 保存前后 **9,623 / 965,200** 个像素超过 2 级，11,566 个像素有任意差异。独立模糊组全图 0 差异，178 个文字图层重开后仍有原字形。 | 在同一坐标系分别输出保存前、冷重开后的 PNG。9,623 个中有 **8,305 个在 y≥480**，可先按下半页子树隔离，再查首个出现差异图层的填充、裁剪、变换和写回记录。该区域的具体根因仍待确认。复测时同时记录整页差异数、标题 y=248 和模糊组结果。 |
| 2 · 32 位 PSD 显示与保存 | `vector-mask.psd` 为 100×150。对源合成图，VOO 有 **525** 个可见像素不同，**395** 个超过 2 级，最大差 31。PhotoCraft 0.23.1 同图有 **130** 个超过 2 级，最大差 10。原样另存保留 32 位原始字节；改动后保存会提示并写为 8 位。 | 在蒙版边缘分别对照覆盖率、合成颜色与最终显示。曾试整页线性合成，源图超阈值像素减到 267，但编辑后写 8 位 PSD 再重开新增 397 个超阈值像素。新方案须同时改善源图对照，并守住当前编辑结果冷重开 0 差异。要做高位深编辑，还须核验实际通道低位和大于 1 的浮点值。 |
| 3 · FIG 首次导入 | `gold-preview.fig` 对自带 400×239 缩略图，超阈值像素从 43,213 降至 **17,450 / 95,600**。同图 FigCraft 0.19.0 为 12,706。`circle-text.fig` 对 400×400 缩略图，VOO 为 **16,893 / 160,000**，FigCraft 为 30,501。 | 各自从原文件首次打开，导出同一画板，再使用相同缩放方式与缩略图比较。缩略图误差可能包含采样差异。先找到首个不同子树，再修改渲染。贴纸保留 81 个可编辑区域、12 种填充和曲线文字。 |
| 4 · 8 位 PSD 的轻微色差 | `2layers.psd`（101×55）有 **812 / 5,555** 个像素相差 1 级，超过 2 级的有 0 个。PhotoCraft 同图为 840 个相差 1 级。 | 单独导出背景、前景和合成结果，定位取整发生在哪一步。验收时同时保留“任意差异”和“超过 2 级”两个计数，否则这个问题会被掩盖。 |

### 保持已经验证的编辑能力

- **文字。** `text.psd` 的三行 ArialMT 单色点文字可直接编辑，原样打开、另存 PSD 或 VOO 并冷重开，400×400 画面与源合成图相同。改字后再保存，文字、分数基线和新画面能重开。FIG 曲线样本的原文 14 个字形、改写后 15 个字形，均能以原生 `TEXT_PATH` 保存，4 个锚点保留；两种状态的 800×800 文字图层各自冷重开都是 0 差异。
- **图形。** 两份嵌套实例与独立 Figma PNG 完全相同（268×56 和 300×56）。PSD 改名或改色后，两条图形路径的 7+4 个结点、位图矢量蒙版的 4 个结点、控制柄坐标和联动标志均保留。笔刷改蒙版后写回新的像素覆盖率。
- **图像和文件结构。** 11 份 PSD 中，9 份与源合成图逐像素一致，10 份所有像素都在 2 级内。11 份在 VOO 另存并冷重开后，均与各自保存前逐像素一致。剪贴色相调至 133° 会改变 41 个像素，冷重开仍可编辑。连续另存不会增加自动页面 Frame 文件夹。

### 待单独验证的范围

上述冷重开均由 VOO 执行。下表列出下一轮可沿用现有编辑入口验证的场景。每次只改一个属性，分别保留源稿、VOO 保存前的画面、另存文件和重开结果。

| 编辑对象 | 当前边界 | 下一轮怎样验证 |
| --- | --- | --- |
| 文字 | PSD 混合字样、变形文字或不符合单色覆盖条件的文字可能回退为位图。FIG 缺字体后的重新排版尚未覆盖。 | 选一层有两种字重的 PSD 文字，只改其中一个字，再重开。记录能否继续选字、另一段的字重和基线有无变化。FIG 在缺字体与装好原字体两种环境下分别记录断行和字形位置。 |
| 图像 | 16/32 位 PSD 的原始字节仅在打开原稿的会话里保留。智能对象、复杂调整和 ICC 色彩管理缺少逐项验证。 | 高位深样本分别执行原样另存和改一个像素后另存，读回文件头、低位与浮点通道值。对其他三项各取一份单一特性的原件，比较源合成图，并核对重开后的对象类型或调整参数。 |
| 图形 | 现有样本覆盖了两组嵌套几何和指定蒙版。更复杂的曲线路径、实例与主组件的关联，以及变量模式切换仍待验证。 | 曲线只移动一个锚点，对照保存前后的控制柄及填充。实例只改一个覆盖值，再在 Figma Desktop 核验它与主组件的关联。变量样本切换模式后核对绑定及实际填色。 |

有 Figma Desktop 或 Adobe Photoshop 的机器还应打开 VOO 的输出文件，在相应原生应用中实际改一次文字、路径或蒙版。记录应用版本、图层类型和画面差异，以便和 VOO 自身重开的数据分别查阅。

## 换电脑开始

用 Git LFS 检出交接分支。该分支包含完整编辑器、上方验收基线和本文，适合从新的工作副本继续。以下命令适用于装有 Git LFS、Perl 和 Node.js 的 macOS、Linux 或 WSL。项目 CI 使用 Node.js 22.14。

```sh
run() { perl -e 'alarm shift; exec @ARGV' "$@"; }
run 300 git clone --branch codex/fig-psd-handoff https://github.com/umaxzhao/voo-design.git
cd voo-design
run 300 git lfs pull
run 900 npm ci --no-audit --no-fund
run 600 npx --no-install playwright install chromium
run 30 git merge-base --is-ancestor ee14c13021f59f12280b7986e72bc2c4502ca1ec HEAD
```

Linux 缺少 Chromium 系统库时，按仓库 CI 使用 `playwright install --with-deps chromium`。运行完整 Linux 门禁还需要可用的 X11 环境。开始改代码前先读取 [Design.md](../../Design.md) 和[工程验收约定](../engineering-workflow.md)。

### 样本和复现

公开样本、固定版本、下载命令和像素对照步骤均在[换机复测附录](fig-psd-reproduction.md)。原稿、另存文件和结果 PNG 请使用不同文件名。记录提交号、浏览器版本、画板尺寸、缩放和阈值，即可区分跨机渲染差异与代码回归。

| 查什么 | 从哪里看代码 | 现有回归入口 |
| --- | --- | --- |
| FIG 原稿到图层、字形、矢量区域及保存 | [图层导入](../../src/canvas/figma/figma-scene-nodes.js)、[区域填充](../../src/canvas/figma/figma-vector-regions.js)、[FIG 写出](../../src/canvas/figma/voo-to-fig.js) | [FIG 导入、编辑与保存](../../tests/e2e/figma-import-fidelity.e2e.mjs)、[组模糊与透明度](../../tests/e2e/container-opacity.e2e.mjs) |
| PSD 通道、调整层、蒙版及写回 | [通道与图层导入](../../src/canvas/store/psd_to_voo.js)、[矢量蒙版](../../src/canvas/store/psd-vector-shape.js)、[原始位深保留](../../src/canvas/store/psd-source.js)、[PSD 写出](../../src/canvas/editor/psd_export.js) | [图层透明度与蒙版](../../tests/e2e/image-layer-alpha.e2e.mjs)、[原生格式另存](../../tests/e2e/image-export-formats.e2e.mjs) |

用上面定义的 `run` 从仓库根目录运行。注册回归使用仓库自带样本，公开原稿的像素计数另外复测。

```sh
run 60 npm run check:modules
run 300 npm test -- tests/unit/figma tests/unit/voo_to_fig.test.js tests/unit/psd_to_voo.test.js tests/unit/psd_import_pixels.test.js tests/unit/psd_vector_shape.test.js
run 300 node tests/e2e/figma-import-fidelity.e2e.mjs
run 300 node tests/e2e/container-opacity.e2e.mjs
run 300 node tests/e2e/image-layer-alpha.e2e.mjs
run 300 node tests/e2e/image-export-formats.e2e.mjs
```

提交下一轮修复时，把改善的数据、仍然存在的差异和已测平台写回[项目检查总进度](../quality-progress.md)。此前逐项审查分别见 [FIG](figma-import-audit.md#measured-fig-gaps) 和 [PSD](image-processing-audit.md#measured-psd-gaps)。
