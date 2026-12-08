# Editor completion verification — 2026-10-27

## Result

The two reported unit failures are resolved. The final full run passed 3508 tests, with 12 existing skips (410 passing files, 3 skipped files). Design lint passed across 1120 files; the production build and four native Rust tests passed. Formatting checks and `git diff --check` passed for this change.

## Correctness and controls

- WebRTC signaling expectations follow the configured hosted URL rather than an obsolete literal.
- Canvas2D fallback tests distinguish ordinary artboard fill/clipping from a free canvas root.
- Figma instance expansion no longer repeatedly copies growing sibling arrays; derived geometry uses the actual array entry without mutating the master.
- Multi-selection stacking runs as one atomic operation, preserving group subtrees, boundaries, locked layers, selection-independent ordering and one undo step.
- The historical panel audit is reconciled in `panel-control-audit.md`. Image crop/replace remain in the bottom contextual toolbar. Live Filter was already merged and is covered by the current suite.
- Folder deletion waits for storage initialization, reports permission/trash failures, handles transaction aborts, and emits the correct scoped change event.
- Community templates support local factories, localized prompts and serialized documents while retaining image assets and surfacing apply failures.
- Media upload round trips, limits, unsupported types and SVG attachment headers have isolated integration coverage.
- ASAR fixture verification waits for archive stream completion instead of racing disk writes under full-suite load.

## Rendering and measured performance

Camera-only changes retain live document identity, avoid redundant resource loads and skip duplicate scene presents. Root ancestry and flat rectangle conversion reuse stable data. The GPU artwork path avoids painting an invisible duplicate Canvas2D stage; sampling explicitly prepares a fresh stage readback. Interaction quality tiers include the surrounding header and restore after gestures. A conservative picture preview caches unchanged plain rectangle runs during single-object edits, with invalidation for unsupported scenes.

Hardware Chromium / CanvasKit workspace measurements, 2000 ms per scenario, on this local machine:

| Nodes | Pan FPS | Zoom FPS | Drag FPS |
| ---: | ---: | ---: | ---: |
| 1000 | 59.51 | 59.51 | 59.00 |
| 5000 | 59.51 | 60.00 | 52.57 |
| 20000 | 59.50 | 59.51 | 40.50 |

All nine scenarios passed the 30 FPS gate. Canvas2D partial/full parity, camera parity at multiple zooms/DPRs, exact same-surface GPU rectangle preview parity (including clipping, fill, resize and hiding), actual editor color sampling and post-gesture UI restoration passed. Camera comparison permits bounded subpixel antialiasing coverage differences but rejects missing artwork, color changes and displaced objects. These synthetic rectangle measurements do not establish an FPS guarantee for every image-heavy, effect-heavy or arbitrary document.

WASM was rebuilt with wasm-bindgen-cli 0.2.100. See `wasm-engine-bench.md`: mutation batches beat the production R-tree in the measured cases, while point/cull queries remain slower. The experimental feature therefore remains off by default.

## Agent integration

The MCP stdio process no longer starts or owns a fallback bridge. Electron retries an occupied bridge port and cancels retries on quit. Ephemeral bridge servers do not overwrite the user's persistent authentication file; the bridge launcher no longer prints the token. After the full test suite, the actual MCP status request still authenticated successfully. Port 4179 was held by Electron; the status reported no connected canvas, so this check does not claim a live document editing session.

The portable connector is built from a whitelist, bundles its declared WebSocket runtime and includes no user configuration. Claude plugin validation passed. DeepSeek Harness SDK profile configuration/schema validation passed against the installed runtime using isolated configuration. No paid model request or authenticated external model session was exercised. The internal editor no longer invents a Harness model route; Harness connects externally over MCP.

## Delivery boundary

Changes are committed in focused batches; concurrent text/agent UI edits in the shared working tree are left with their owners. The local development preview updates through Vite.

Deployment follow-up: the earlier blocker applied to the obsolete `la` target. The user identified the production host as `la2`; release `bb0899b` was subsequently built from a clean committed snapshot and deployed directly over SSH to `/srv/voo-run/current/web/public/editor/`, served at https://voo.run/editor/. The previous release is retained under `/srv/voo-run/editor-backups/bb0899b-20261026T175148Z`. Local SSH deployment does not require GitHub Actions secrets. See `deploy-la.md` for the corrected procedure.


## 2026-12-07 Mac 工作树全模块检查

### 快照与执行范围

以 `82b112f308dee582a374c04dd8c20f0706db2ac7` 为基线，将当时的 2,079 项工作树差异复制到隔离工作树。快照 SHA-256 为 `3ad31b9429e1301e34cdb397f4ea823f7a40e3c4534d0a2c3577df2cbe7f99f8`。在 Apple Silicon macOS 上使用无界面 Chromium、隔离浏览器上下文和回环测试桥接。生产构建、设计 lint、模块目录检查，以及独立目录中的 `cargo check --locked --offline` 通过。[快照文件清单](/private/tmp/voo-editor-audit-20261207/source-snapshot.json) · [构建](/private/tmp/voo-editor-audit-20261207/build.log) · [设计 lint](/private/tmp/voo-editor-audit-20261207/design.log) · [模块目录](/private/tmp/voo-editor-audit-20261207/catalog.log) · [Tauri 源码编译检查](/private/tmp/voo-editor-audit-20261207/tauri-check.log)

全量单测 5,854 通过、2 失败、4 跳过。失败分别受本机默认回环引擎和持久化 Unlimited-SVG 配置影响，隔离二者后相关两组套件 8 项通过。保留全量原始失败，隔离结果覆盖断言的模拟路径。[全量单测输出](/private/tmp/voo-editor-audit-20261207/unit.log) · [隔离复验](/private/tmp/voo-editor-audit-20261207/unit-model-isolation.log)

浏览器主运行从目录读取 135 个核心套件和 12 个附加检查。测试夹具限制 Vite 预扫描入口为编辑器页面，避免同一工作树中的扩展和网站入口影响启动。按项目截图规则，略过仅用于存档的窗口截图，依赖截图字节的断言列为受阻。画布内部像素读取、文档数据和实际导出继续检验。定向复测的入口调整单独记录。[模块与用例矩阵](/private/tmp/voo-editor-audit-20261207/editor-audit-matrix.md) · [主运行记录](/private/tmp/voo-editor-audit-20261207/browser/results.json)

### 功能证据与异常

- **画笔历史**。自动保存开启的 33 项图像工具检查，26 项通过，7 项在笔画的一次撤销像素断言失败。关掉自动保存后，同一套件 33 项通过，`drawing-retouch` 也通过。独立慢速操作以每步 160 ms 拖动。普通画笔、涂抹、模糊、减淡、海绵在自动保存开启时产生多条笔画历史，一次撤销仍留下修改。8 种工具在关闭自动保存时均恢复原像素，开关前后最终绘制结果的哈希一致。保存路径会调用 `flushPaints`，后续修复需用指针按住期间的保存时序验收。[默认工具用例](/private/tmp/voo-editor-audit-20261207/browser/artifacts/image-toolbar-complete/toolbar.json) · [关闭后的工具用例](/private/tmp/voo-editor-audit-20261207/toolbar-autosave-off/artifacts/image-toolbar-complete/toolbar.json) · [开启时的慢速笔画](/private/tmp/voo-editor-audit-20261207/slow-stroke/toolbar-slow-stroke.json) · [关闭时的慢速笔画](/private/tmp/voo-editor-audit-20261207/slow-stroke-autosave-off/toolbar-slow-stroke.json)
- **构建产物和现有入口**。生产构建中通过新建、绘制、撤销重做、ZIP 导出、恢复后图形字段一致和本地分享链接。启动额外报告 4179 端口的本地桥接健康探测失败。更新旧品牌定位和导入类型断言后，标题栏项目导入、导出后重导入及视频播放回归通过。按图层行中部拖动可排序和批量移入 Frame。中键空白区平移、紫色钢笔锚点以及关闭自动保存时的未保存标签确认通过定向复测。[生产构建流程](/private/tmp/voo-editor-audit-20261207/built-critical-with-recovery.log) · [导入复测](/private/tmp/voo-editor-audit-20261207/actual-import/results.json) · [画布与图层复测](/private/tmp/voo-editor-audit-20261207/current-geometry/results.json) · [标签关闭复测](/private/tmp/voo-editor-audit-20261207/current-controls/tab-close-shortcut.log)
- **图像与本地模型**。通过公开素材下载、抠图、物体选择、AI 修复、三种 RealESRGAN 超分推理和离线模型缓存。图像 Agent 清单中的 `upscale_image` 与 `place_model3d` 缺少已登记的正向用例。模型推理的通过覆盖各自记录的执行路径，付费生成端点和已登录外部 Agent 待验。[推理记录](/private/tmp/voo-editor-audit-20261207/network/network.json) · [Agent 工具检查](/private/tmp/voo-editor-audit-20261207/browser/artifacts/image-agent-complete/agent-tools.json)
- **未通过的针对性断言**。390 px、320 px 下有入口可达性、图层开关和缩放控件的失败断言。钢笔中点插入在预期局部 X=100 的用例中得到 101。亮度和对比度组合开关未通过原套件断言。其余面板、资料导入和格式用例的失败与触发位置均可按模块查看。[响应式](/private/tmp/voo-editor-audit-20261207/browser/ui-responsive-editor.log) · [小屏触点](/private/tmp/voo-editor-audit-20261207/browser/mobile-control-targets.log) · [钢笔中点](/private/tmp/voo-editor-audit-20261207/browser/pen-midpoint-insertion.log) · [属性面板](/private/tmp/voo-editor-audit-20261207/browser/inspector-controls.log)
- **安装包**。本机 `/Applications/VOO Create.app` 为 arm64 Tauri 1.0.0-beta.12，严格签名校验返回 `code has no resources but signature indicates they must be present`。当前工作树的 Rust 编译与现有安装包签名分别记录。原生窗口交互、系统文件对话框、真实触控设备和跨平台安装包未验收。未启动 Electron。[本机签名输出](/private/tmp/voo-editor-audit-20261207/tauri-installed-signature.log)

### 独立性能与新提交复测

- Apple M4 Pro、Chrome 159、ANGLE Metal。1,000、5,000、20,000 个矩形的平移、缩放和拖动共九组，平均 56.53–60 FPS，均达到登记的 30 FPS 门槛。局部预览、GPU 预览、相机与取色的内部像素断言通过。这组数据覆盖合成矩形场景。[FPS 明细](/private/tmp/voo-editor-audit-20261207/fps.json)
- `hosted-web-image` 首轮缺少要求的完整 Chromium。改用本机 Chrome 159 无界面进程后通过，覆盖 ChatGPT 和 Gemini 的模拟网页回传、素材剪藏、批量布局与撤销。用例拦截真实网站请求。截图基线和原生桌面类检查仍独立标记。[浏览器扩展日志](/private/tmp/voo-editor-audit-20261207/hosted-extension/hosted-web-image.log)
- 审核期间提交推进到 `8b4fd9f7`。在该干净提交上，生产构建、HTML 与 Unlimited-SVG 的 168 项定向单测，以及 HTML 背景导入、冷重开、Agent 工具的三个 Chromium 套件通过。全量结果归属上述初始快照，真实 SVG 流式生成仍待验。[更新后的定向单测](/private/tmp/voo-editor-audit-20261207/newer-focused-unit.log) · [更新后的浏览器三项](/private/tmp/voo-editor-audit-20261207/newer-focused-browser/results.json)


<a id="mac-editor-basic-retest"></a>

## 2026-12-07 Mac 基础功能复测

### 源码快照与常用操作

复测快照基于 `65df2c36b0d320a00febeb7c9830e7c101941336`，叠加 2,084 项工作树差异，SHA-256 为 `1307396b24873e3d0cc0d6c848fdd295165234c304c955d6749c8e600d4c928d`。在 Mac 隔离目录构建、运行无界面 Chromium。18 套基础浏览器用例首轮 12 套通过、1 套通过功能断言且略过截图存档、5 套失败。31 项草稿、钢笔及画笔压力单测通过。现有工作区和项目文件保持原状。[快照](/private/tmp/voo-editor-basic-retest-20261207/snapshot.json) · [浏览器清单](/private/tmp/voo-editor-basic-retest-20261207/browser/results.json) · [单测](/private/tmp/voo-editor-basic-retest-20261207/basic-unit.log)

- 生产构建完成新建、矩形绘制和选择、撤销重做、ZIP 导出、静默恢复及本地分享链接。在刷新前由 IndexedDB 查到图形，刷新后确认相同 ID 和几何字段，未出现恢复弹窗。可选本地桥接的健康探测报连接拒绝，另行保留在日志。[生产构建流程](/private/tmp/voo-editor-basic-retest-20261207/built-auto-restore.log)
- 通过打开项目、多标签、嵌套项目往返、画布吸附、快捷键、图层锁定与显隐、文字创建及文字框几何等用例。图层排序和批量移入 Frame 的首轮回放从行末启动，改用行中间可拖区域后通过。中键平移以及标题栏项目和 ZIP 导入使用当前操作入口复验通过。[图层与平移](/private/tmp/voo-editor-basic-retest-20261207/current-geometry/results.json) · [标题栏导入](/private/tmp/voo-editor-basic-retest-20261207/current-import/titlebar-file-actions.log)
- 钢笔中点的插入和撤销重做通过坐标复验。路径包围框重新计算后，局部坐标为 (101, 121)，对应画布坐标仍精确为 (200, 200)。原断言基于改动前的局部坐标，已在主表保留。[钢笔画布坐标](/private/tmp/voo-editor-basic-retest-20261207/pen-world/pen-midpoint-insertion.log)
- PNG、JPEG、WebP、SVG、FIG、PSD 和 PDF 导出用例通过。HTML ZIP 能从包内载入 CSS 和图片，WebM 与 MP4 下载文件能解码，属性面板导出的 SVG 包含矢量矩形。[图像格式](/private/tmp/voo-editor-basic-retest-20261207/browser/image-export-formats.log) · [项目与视频](/private/tmp/voo-editor-basic-retest-20261207/browser/editor-project-export.log) · [属性面板 SVG](/private/tmp/voo-editor-basic-retest-20261207/browser/inspector-export-formats.log)

复测期间的后续提交 `03f25d30` 修改了 SVG 导入。单独对该提交运行 86 项 SVG 导入、导出与保真单测，全部通过。[后续提交 SVG 单测](/private/tmp/voo-editor-basic-retest-20261207/svg-unit.log)

### 笔画撤销复现

两套画笔相关浏览器用例仍失败。独立的 160 ms 慢速拖动中，普通画笔、模糊、锐化、减淡和海绵的一次撤销未恢复原哈希。普通画笔新增两条历史记录，锐化新增三条。对照组仅在隔离浏览器内关闭自动保存，8 种工具均能一次撤销并恢复原哈希，真实应用设置保留。[默认设置](/private/tmp/voo-editor-basic-retest-20261207/slow-stroke/toolbar-slow-stroke.json) · [对照组](/private/tmp/voo-editor-basic-retest-20261207/slow-stroke-control/toolbar-slow-stroke.json) · [33 项工具执行明细](/private/tmp/voo-editor-basic-retest-20261207/browser/artifacts/image-toolbar-complete/toolbar.json)

### 本机 Tauri 安装包

`VOO Create 1.0.0-beta.12` 通过 orca-computer-use 在后台启动并创建窗口。本机安装版可执行文件时间为 2026-12-06 21:53，早于 2026-12-07 08:39 移除恢复提示的 `e14b9904`。本轮的源码构建已验证刷新后静默恢复同一个测试图形。辅助功能树显示已有未保存草稿的恢复提示。此次保留用户的草稿及恢复提示，安装包内的编辑、系统文件选择和恢复动作未执行。未启动 Electron。[原生窗口](/private/tmp/voo-editor-basic-retest-20261207/native-windows.json) · [恢复提示](/private/tmp/voo-editor-basic-retest-20261207/native-initial.json)


<a id="codex-voo-create-mcp-retest"></a>

## 2026-12-07 Codex 操作 VOO Create 的 MCP 检查

基线 `3f54f20941c72c1d32c3d7a284f2eb76924fd7f5` 加本机工作树差异，快照 SHA-256 为 `af4b69ae3479ac453aeb5a2860bf784179560662b9b0e83366c28add94f3d45a`。测试使用实际登录的 Codex CLI 0.174.0、隔离画布和无界面 Chromium。原生侧只读取连接状态，未修改用户项目，未启动 Electron。[快照](/private/tmp/voo-editor-codex-mcp-check-20261207/snapshot.json)

### 外部 Codex 与画布工具

- 常用 Codex CLI 配置中未发现 VOO MCP 项。临时注册 `voo` 后，首次严格禁止审批的会话在 `voo_status` 收到工具审批错误。第二次只为本次会话的 VOO 工具配置审批，调用 `voo_status`、`inspect_layer_tree` 和 `build_layout` 均成功。[常用配置读取](/private/tmp/voo-editor-codex-mcp-check-20261207/installed-codex-mcp.json) · [审批失败](/private/tmp/voo-editor-codex-mcp-check-20261207/codex-live-summary.json) · [实际执行](/private/tmp/voo-editor-codex-mcp-check-20261207/codex-live-approved-summary.json)
- 实际 Codex 创建 320×200 的可编辑 Frame、文字「Hello VOO」及三个锚点的原生矢量路径，随后由画布桥接验证整组撤销与重做。MCP 与 Codex 专项单测 62 项和浏览器回归 3 套通过。[执行日志](/private/tmp/voo-editor-codex-mcp-check-20261207/codex-live-approved.log) · [专项单测](/private/tmp/voo-editor-codex-mcp-check-20261207/unit.log) · [浏览器回归](/private/tmp/voo-editor-codex-mcp-check-20261207/browser/results.json)

### 编辑器内的 Codex Agent

使用已登录的 Codex 缩小到单图层编辑。实际 `describe_selection`、`rename_layer` 完成，选中的矩形被改名。原有卡片生成用例在 85 秒预算内没有收到完整回复或工具完成回执，取消后隔离画布仍留有一个 400×300 的「Generated page」容器。该结果覆盖本次生成路径，原因待定位。[改名](/private/tmp/voo-editor-codex-mcp-check-20261207/codex-managed-rename-summary.json) · [生成超时](/private/tmp/voo-editor-codex-mcp-check-20261207/codex-managed-summary.json)

### Mac 原生 Tauri 安装版

`VOO Create 1.0.0-beta.12` 运行时，默认 `127.0.0.1:4179` 拒绝连接。观察到原生 WebKit 发出的来源是 `tauri://localhost`，现有桥接默认允许列表缺少此来源。用只允许该来源的临时本地桥接时，确认原生画布可以注册。测试结束后临时桥接已关闭，常用 Codex 配置保留，原生写操作待验。[原生进程和来源](/private/tmp/voo-editor-codex-mcp-check-20261207/native-isolated-evidence.jsonl)


<a id="tauri-mcp-bridge-repair"></a>

## 2026-12-07 Tauri MCP 桥接与 Codex 生成取消修复

`platform.tauri-mcp-bridge` 让 Tauri 自动启动随包提供的本地 Node 桥接，Codex 可调用包内的 stdio 连接器。桥接默认只绑定回环地址，接受 Tauri WebView 的明确来源，外部 MCP 继续校验令牌。应用退出后，桥接检测到父进程结束并清理。系统仍需能找到 Node.js。当前 Codex 用户配置保留。[打包脚本](/Volumes/TD/Projects/voo_design/scripts/build-tauri-cli-bridge.mjs) · [桥接验证](/private/tmp/voo-mcp-tauri-fix-20261207/packaged-smoke-final.log)

`platform.cancel-generated-preview` 在生成失败或取消时清掉该次预览拥有的图层并恢复尺寸与选区，清理过程不产生撤销记录。明确要求 `build_layout` 等原生工具的请求走现有工具路径。Mac 无界面 Chromium 验证取消后文档、撤销历史与选区一致。真实 Codex 用 `build_layout` 创建了测试卡片，返回了完成回执。[取消回归](/private/tmp/voo-mcp-tauri-fix-20261207/cancel-preview.log) · [真实 Codex 回执](/private/tmp/voo-mcp-tauri-fix-20261207/managed-fixed.json)

候选源码基于 `3f54f20941c72c1d32c3d7a284f2eb76924fd7f5` 加工作树变更，快照 SHA-256 为 `a3a9c3911df2397bbfa4fef849b4bfab202ef06e4c73face7646478763f8795c`。134 项专项单测、模块目录、设计 lint、Mac Rust 编译、生产构建与本地 .app 打包通过。带独立标识符的 Tauri 测试包实际启动后自动启动桥接，并由包内连接器认证并读到原生画布；退出后桥接关闭。原生写操作保留待验，未更换常用安装版。[快照](/private/tmp/voo-mcp-tauri-fix-20261207/candidate-snapshot.json) · [单测](/private/tmp/voo-mcp-tauri-fix-20261207/unit-final.log) · [原生实测](/private/tmp/voo-mcp-tauri-fix-20261207/native-qa.log) · [本地打包](/private/tmp/voo-mcp-tauri-fix-20261207/tauri-package.log)

全量单测 5,858 通过、8 失败、4 跳过，八项失败均在修复前快照定向复现。独立分支的干净构建还缺少基线引用的 `src/canvas/agent/web_image_batch.js`，该文件由现有工作树提供。候选未推送或部署。[门禁对照](/private/tmp/voo-mcp-tauri-fix-20261207/gate-comparison.json) · [独立分支构建](/private/tmp/voo-mcp-tauri-fix-20261207/build.log)


<a id="eight-unit-regressions-repair"></a>

## 2026-12-07 八项既有单测失败复验

基线 `7f2207df998222bcaa2c507fa1a4dc30fa006187` 加工作树差异，改前快照 SHA-256 为 `7579fb620835fc79c7959a78c2722f07fc318c605beca7af714966e4b4c5ef85`。改前专项运行完整复现 8 项失败，候选补丁 SHA-256 为 `9d3be4b88ecf1fb65fcc77f85904586f6acce193c1456685e5eb8b34c6b9de85`。[改前证据](/private/tmp/voo-eight-tests-20261207/before.log) · [快照](/private/tmp/voo-eight-tests-20261207/before-snapshot.json) · [补丁](/private/tmp/voo-eight-tests-20261207/task.diff)

- 5 项 HTML Agent 失败来自测试模块模拟遗漏了生产使用的 `stripInjectedSelectionContext`。改为保留真实导出，仅模拟所需的编排入口，继续验证设计系统传递、变体布局与参考图复用。
- 2 项本地引擎失败来自环境泄漏。图片编辑显式模拟本地模型查询，覆盖缺少模型与本地回退。Unlimited-SVG 转发把真实测试服务的状态限制在临时目录，继续验证未授权拒绝与带令牌转发，现有本机服务保留。
- `images.halftone-zero-coverage` 修正零覆盖率也描出网点的问题，保持纸底 RGB 246。64×64 纯白样本在间距参数 25 时由灰度 219–246 变为均匀 246，同时检查低倍率解析路径与透明像素保留。[像素对照](/private/tmp/voo-eight-tests-20261207/halftone-pixels.json)

51 项专项单测、5,869 项全量单测、模块目录、设计 lint、工作树快照生产构建及 Chromium 图像调整回归通过。全量 0 项失败、4 项跳过。干净提交仍引用未纳入版本控制的 `src/canvas/components/browser_drawer/generated_design_html.js`，独立构建停在解析该文件，未推送或部署。[专项单测](/private/tmp/voo-eight-tests-20261207/target-final.log) · [全量单测](/private/tmp/voo-eight-tests-20261207/full.log) · [浏览器](/private/tmp/voo-eight-tests-20261207/browser/results.json) · [独立构建](/private/tmp/voo-eight-tests-20261207/clean-build.log)


<a id="collab-skip-cleanup"></a>

## 2026-12-07 协作测试占位清理与自由画布修复

移除依赖旧工作流图和 `workflow_store` 的两个跳过文件。自由画布现有只读协作校验继续由 `collab_access`、`collab_session` 等套件执行。

- `platform.collab-asset-scope` 复现共享会话宣告当前文档未引用的图片。宣告和二进制／文本传输均限制到当前画布引用，文件读取完成后再次核对，退场或移除图层会中止后续传输。已覆盖同一资源库混合引用、未引用图片和异步读取期间移除图片。[改前失败](/private/tmp/voo-collab-cleanup-20261207/before.log) · [改后专项](/private/tmp/voo-collab-cleanup-20261207/target-final.log)
- `platform.collab-local-undo` 把已合并的协作者变更纳入现有撤销快照，延续本地画布的图层顺序与历史指针。浏览器复现本地撤销把远程透明度从 0.5 恢复为 1，修复后本地位置 140 → 20 → 140，远端透明度持续为 0.5。单测覆盖远端同字段变更、远端删除与本地重做分支。[改前浏览器](/private/tmp/voo-collab-cleanup-20261207/remote-undo-before.log) · [登记回归](/private/tmp/voo-collab-cleanup-20261207/browser-registered.log)

验证快照基于 `217d8ae03fcf439ca8d0a0c0d0614a525a77afe4`，含当时的本地改动，SHA-256 为 `e975faba79ef00d41e6a3162ca4d92b95806cec53c7effcb7ffcc507b3a492e1`。131 项专项、5,876 项全量单测、无界面 Chromium、模块目录、设计 lint 和快照生产构建通过。全量 0 失败、0 跳过。Mac 原生安装版及跨设备真实连线待验。独立分支仍因基线引用的 `web_image_batch.js` 缺失而无法构建，未推送或部署。[快照](/private/tmp/voo-collab-cleanup-20261207/verified-snapshot.json) · [全量单测](/private/tmp/voo-collab-cleanup-20261207/unit-full.log) · [独立构建](/private/tmp/voo-collab-cleanup-20261207/clean-build.log)
