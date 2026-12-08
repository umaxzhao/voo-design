# Panel Control Audit Report (WB-02)

## Right properties panel 2026-12-06

在干净源码 `bcd9b678b6ae252ab9aedd3b3b903a768a95a550` 的隔离 macOS
Chromium 中复验。范围是挂在画布右侧的 Design 属性面板。桌面基准为
1440 × 1000，另测 1024、900、768、390、320 px 视口和中英文状态。
`matrix.json` 盘点 39 个工具状态、15 个选区状态，含每个状态显示的区块、
控件名、尺寸和可用性。另用真实鼠标、键盘、画布手势和属性读回验证目标
对象、历史或像素。工具状态用引擎设定的场景属于盘点，不能代替用户入口测试。

| 优先级 | 问题与证据 | 建议 |
| --- | --- | --- |
| 高 | 在选中的图片上切矩形工具，再在右栏输入圆角 31、描边 7。原图片被改圆角和描边，新矩形采用描边 7，但圆角仍为 0。空选区时设矩形圆角 27，新矩形仍为 0。多边形设 8 边，新建为 6 边。星形内外半径比设 72%，新建对象实际为 38.2%。 | 先明确属性针对当前选区还是下一次绘制。限制针对已有对象的写入范围，并用实际新建的几何验证工具默认值。 |
| 高 | 让「设计」页签获得焦点后按右方向键。焦点未离开该页签，当前矩形 X 从 60 变成 61，历史从 3 变成 4。进入「原型」后选中不支持原型的根图层，设计内容出现，但两个页签的 `aria-selected` 都为 false。 | 属性页签处理左右键和焦点，切换到不支持的对象时同步回设计页，避免修改文档。 |
| 中 | 新文档选中普通矩形，属性面板找不到「添加属性」及变量管理入口。接入变量管理器的测试在该入口处超时，即便先明确切回选择工具也一致。源码计算了变量、样式和槽位的添加项，但未挂载通用添加菜单。 | 从一个共用入口恢复按当前对象可用的变量、样式和槽位入口，并统一已有独立加号的归属。 |
| 中 | 同时选择矩形和文字，按矩形→文字的顺序会出现排版区，修改字号只写文字。反选顺序后，同一批图层没有字号入口。中文多选 X 和不透明度的空值提示仍为 `Mixed`、`Mixed %`。 | 混选展示跟随对象集合，可编辑的子集需标明范围。把混合值提示纳入中英文翻译。 |
| 中 | 填充色输入 `bad-color` 后失焦，输入框仍显示 `bad-color`，图层实际保持 `#ba2727`。 | 无效值失焦时恢复当前色值，或保留输入并明确显示错误。 |
| 低 | 排版图标规范检查测得首个实际图标 13 px，用例要求 16 px。Frame 默认出现 7 个区块，288 px 面板宽、706 px 高。抓手只有「无工具选项」提示。 | 统一排版控件的规格。保留高频位置、尺寸和外观，收起尚未配置的低频项。抓手状态可沿用最近一次属性视图。 |

| 面板范围 | 已取得的功能证据与待覆盖范围 |
| --- | --- |
| 空画布、选择、Frame、组、单选与混选 | 盘点背景、页面颜色、约束、对齐、几何和图层外观。图片、矩形及 Frame 的几何字段与图片翻转/旋转共 23 项通过。约束六个针脚的实际点击、键盘和撤销通过。Auto Layout 的拉伸通过右栏像素和一次撤销/重做复测。背景色和全部深层组、混选对齐组合尚未逐一执行。 |
| 形状、画框、文字及钢笔 | 六类新建形状、三类钢笔及画框入口已盘点。iPhone 16 Pro 预设生成 393 × 852 Frame；箭头尺寸 36 和文字默认字号 40 均随实际新建生效。钢笔粗细和两种曲线参数通过状态读回。桌面独立回放通过字号、行高、字距、字体、字重、格式、对齐、文本框宽度及高级排版。矩形圆角、多边形边数、星形比例见上表。 |
| 画笔、橡皮擦、修复、选区、吸管及裁切 | 默认画笔及六种修饰模式、橡皮擦、四种修复模式、裁切、吸管及各选区模式已盘点。真实右栏输入验证大小、强度、曝光、流量、硬度、羽化、磁性套索宽度和容差，含两类钢笔等共 19 项有存储状态读回。选区、变形、平移和裁切的 14 个浏览器用例通过。全家族笔画测试有六个修饰模式在单次撤销后像素不同。AI 部分仅包括模型提示和取消语义，真实推理与手写笔未重跑。 |
| 填充、渐变、描边、效果、蒙版、调整 | 实际右栏验证四种填充入口、图像解码和替换、叠加填充独立值、纹理、切换选区后的异步保护；独立用例对描边宽度和对齐、阴影添加、蒙版和调整像素有代表性断言。渐变角度 135→42 写入工具状态。色彩调整、图层样式、滤镜共 77 项像素用例通过，其中包含引擎入口。描边独立套件的截图像素断言受本机截图方式限制，没计为通过。 |
| 导出、样式、变量、原型和代码 | 导出 12 组预览和 PNG 尺寸一致，独立挂载的属性区块验证 PNG/JPEG/WebP 下载。旧「未配置时隐藏整个导出区」断言失败，当前会预先展示 Export 标题和加号，属布局差异。变量和样式的添加入口另有缺失。原型和代码本轮只扫页签及切换，连线、复制和外部代码结果待验。 |
| 窄屏与可访问性 | 桌面和 768 px 状态记录面板宽度及可见区块。390/320 px 下默认桌面属性栏隐藏，现有响应式回归在旧面板入口停止。手机编辑面板、实机触控、屏幕阅读器、原生宿主未验收。 |

原始资料在 `/private/tmp/voo-right-properties/`。重点对照
`matrix.json`、`interaction-probes.json`、`tool-behavior.json`、
`tool-followup.json`、`fill-replay.log`、`geometry-replay.log`、
`typography-functional.log`、`stretch-layout.log` 和各套件的退出状态。
专项单测为 92 通过、1 失败；失败是右栏图像操作入口的历史断言，保留原日志。
测试宿主没有项目指定的 X11 截图工具，本轮用 DOM、状态、尺寸及导出像素取证。
源树保持干净。本轮仅更新审查记录，应用源码和线上预览没有变更。

## Docked panel dividers

On source base `b730806f`, the new `editor-layers-composition` assertion measured 0px at both edges of the layer tree. After the change, a selected shape has two 1px layer boundaries and five 1px boundaries between six inspector groups. The same Layers panel has zero manual design-check buttons in both dock positions. Browser evidence is in `/private/tmp/voo-panel-dividers/{red,green,local-ui}.log`. The preview receipt in that directory records the exact deployed commit and bundle. The owning capabilities are `layers.panel-group-dividers` and `inspector.section-dividers`.

A separate, locally built Apple Silicon app carried an older renderer under the same Beta 12 version. Its packaged UI showed the retired action on both sides. Rebuilding its own source reproduced all 205 renderer assets and the HTML entry. In a fresh profile the corrected local package restored the same batch image import, pixel samples and dismissible file error. Its two layer borders and all five section borders measured 1px in both positions. The installed baseline had archive SHA-256 `19c877e8881edc8b7349875e2b6ef723490e2d78e5bb3e3b28c894760ea12c72`. The corrected archive hash and measured styles can be read from the packaged UI receipt in `/private/tmp/voo-panel-dividers/desktop/installed-final-launch.json`. Windows, Intel Mac, Linux and physical touch have no new native verification for these changes.

The final separator color measured rgba(255,255,255,0.06). In `inspector-controls`, dragging on the number changes X from 100 to 120, opacity from 1 to 0.8, and ellipse radius ratio from 0 to 0.2. One undo restores each value. `inspector.numeric-scrub` also has focused draft, cancellation and single-commit coverage. The native input adapters preserve per-field limits and route a released drag through the field’s existing edit callback. In `editor-resources`, a broken VOO followed by a valid PNG reports the file that failed, keeps a space in the valid asset name, and focuses the first matching card on ArrowDown. This is covered by `workspace.asset-batch-import`. See `numbers-first.log`, `numbers-green.log`, `resources-end.log` and `resources-compiled-end.log` under the same evidence directory.

### Numeric drag on Linux Chromium

With selected digits in an existing number field, Chromium X11 began a native text drag and canceled pointer capture on the first move. A 30 px horizontal drag left the value at 0. The shared numeric drag handler now keeps an active pointer gesture until release or cancellation. The regression expects a preview of 20, one commit on release and a restored value on Escape. It also checks that idle inputs permit native drag events. See `/tmp/voo-x11-inspector-observed.log` and the registered `inspector-controls` suite for `inspector.numeric-scrub`.

## Manual design check removal

The Layers panel no longer mounts the manual check, issue list or canvas markers. The retired capability was `inspector.design-issue-review`. The independent Agent lint tool keeps its existing tests. On baseline `758561e8`, the new absence assertion found one button. The `editor-layers-composition` browser suite verifies zero on document open and after switching back from Assets, followed by layer interactions. Local evidence is in `/private/tmp/voo-remove-layer-check/red.log` and `green-final.log`. The clean gate records its exact Git revision and execution status in `/private/tmp/voo-remove-layer-check/release.json`. Physical touch and native desktop interaction are outside this panel check.

## Settings connectivity 2026-12-06

截图和首轮审查以 `6d5d46a4f5cfef4045b7ceda836f7752a1cf095e` 为基线。干净快照构建在 `editor_contextual_taskbar.jsx:23` 缺少 `detectHostedWebImageBridge` 导出时停止。浏览器改用该提交叠加原工作区 `src/` 改动的隔离构建，入口 `index-Bp2y_vpC.js`，源码差异 SHA-256 为 `53b605e78f7dd042743be7c4e292d5003fa4eea09b915d4ead7ee2051ca10ddd`，未跟踪的 `thesvg_icon.jsx` SHA-256 为 `aa23314641db1cd8334c88ab3b252d1066c2f4a2a20a567e94c5b350e5431895`。分支更新后用 `e67dad5e6e3c5a4c39cef2521d57acc7d65a7d83` 叠加当时的 `src/` 改动复验。复验入口 `index-DpFRnQVZ.js`，源码差异 SHA-256 为 `dca61c46f4949c4877b50c83942b6a8076a6428686478e56443817b3b7cc38f0`。审查没有修改原工作区应用源码。

| 步骤 | 已验证 | 发现与待验收 |
| --- | --- | --- |
| 1. 主页、编辑器进入常规偏好 | 主页按钮、编辑器齿轮、`Ctrl+,` 均可打开；键盘可切顶级分类，Esc 返回入口焦点；中英文即时切换、标尺立即显示或隐藏、访客名重载仍在。编辑草稿开关在切页后保留，工作区改目录／重扫／显示文件夹有适配器测试。 | **产品规则冲突**。点击「浅色界面」后根节点 `data-theme` 从 `dark` 改为 `light`。实际崩溃恢复、原生选择目录和真实账号登录、注册、OAuth、退出待验。 |
| 2. AI Bot | 切换默认 Bot，修改风格备注和开关，切页返回后保留；步数 `999` 失焦后收敛到 `128`；下拉菜单 Esc 只关闭当前菜单。 | Bot 快捷入口及设置对真实生成请求、付费确认和提示词的影响待端到端验收。 |
| 3. 模型 | 鼠标可切本地／云端。自定义供应商拒绝非法 URL、允许合法 URL，切页后保留。模拟 `/v1/models` 返回 `200` 时显示已连接。 | **连接误报**。重测时 `/v1/models` 实际收到模拟 `401`，界面仍显示已连接。`provider_generic_factory.js:138` 的通用探测在请求成功和失败时都返回 `connected: true`。「配置供应商」点击前后面板 `scrollTop` 都为 0，目标在下方。焦点在本地模型时按右方向键，云端的 `aria-selected` 仍是 `false`。真实云端凭证、默认模型路由、CLI 登录、模型下载和推理待验。`local-service` 与 `agent-model-catalog` 都在旧主页模型入口等待设置抽屉时超时。 |
| 4. 远程服务器 | 缺配对码有提示，模拟 `401` 显示错误，模拟 `200` 新增并保留服务器。后端回环套件通过真实 HTTP/WS 连接，使用模拟引擎和隧道进程。 | 未填配对码且只有地址时「连接」仍可点，提交后才提示。实际跨设备 LAN、Tailscale、Cloudflare 与原生宿主启停待验。 |
| 5. MCP 与 Skills | 浏览器自定义 MCP 校验无效 JSON，可添加并跨子页保留。测试夹具可调用真实本地 stdio 和本地 HTTP/SSE MCP。自定义 Skill 可以导入和移除。 | **自定义 Skill 无法停用**。导入 `audit.md`、点击自定义条目开关，`aria-checked` 仍是 `true` 并抛出 `TypeError`。子页重挂后仍开启。`agent_skills_settings.jsx:293` 传入 `onCheckedChange`，通用 `Switch` 在 `ui/switch.jsx:24` 调用 `onChange`。第三方 MCP 登录和实际 Agent 工具调用待验。 |
| 6. 设计系统 | 搜索及空状态、复制、重命名、保存、关闭分类再查找均可用。有文档时「用于当前文档」写入 `gd-anthropic` 并显示使用中，主页给出需打开文档的提示。 | **未保存编辑可以静默丢失**。保存 `# Saved audit brief`，再输入 `# Unsaved audit brief`，切到常规偏好后返回，只剩已保存文字。设置切页会卸载编辑面板。所有预设、跨文档重开和 Agent 应用组合待验。 |
| 7. 快捷键与窄屏 | 搜索 `Union`、空结果、清除及双语搜索更新均通过；320px 对话框在视口内。 | 320px 英文导航中，Remote Server、MCP & Skills、Design Systems 可用标签宽度均为 59px，完整文字分别需 83、73、91px。屏幕阅读器、实机触控、原生键盘路径待验。 |

**相关入口。** 主页生成类型目前显示为输入框上方的八个选项。`welcome-model-menu` 和 `pending-integration` 仍断言选项仅在高级设置内，分别在 8 对 0、1 对 0 处停止。`ui-home-settings` 的行为断言在主页文件复制阶段等待 `AuditHomeCopy.voo` 超时，未进入设置步骤。另跑独立真实设置流程覆盖上表。`settings-i18n` 和 `locale-lifecycle` 通过。

**单测执行。** 干净基线专项 53 文件，394 通过、5 失败、4 跳过。失败为 Unlimited-SVG 回环代理返回 `500`、Agent 视频供应商持久化用了测试自造的 ID、设计系统卡片封面尺寸断言、旧六分类顺序断言，以及旧供应商标签断言。远程服务 7 项、Agent/MCP 11 项、Workspace Electron IPC 21 项通过。较新复验快照的 55 文件专项加入品牌图标及中文空格检查，397 通过、10 失败、4 跳过。多出的失败涉及 DeepSeek 标识、DeepSeek 中文文案和 3 个工作区平台徽标文本。原始结果见 `clean-units.log` 和 `latest-units.log`。

**独立的 macOS Native Studio。** 同提交整合模式编译通过。按 `Settings`、`Draft-Autosave`、`Native-ViewAids`、`Theme` 筛选的测试分别通过 3、1、5、12 项，覆盖尺寸、入口命中、草稿保存、视图辅助和主题行为。源码的设置分类为常规、AI 助手、设计系统、AI 供应商和快捷键。设计系统标签绘制空状态，供应商列表固定显示未配置并提供重新运行引导的入口，远程服务器与 MCP／Skills 没有相应分类。常规页源码仍有浅色切换。原生抽屉五页的 GUI 实测和截图待验，项目要求 X11 窗口截图，AppKit 窗口无法用该方式获得。Electron 或打包版本的原生交互也须单独验收。

**证据。** 外部目录 `/private/tmp/voo-settings-audit.kPngAu/` 中的 `latest-results/headless-results.json` 记录复验的浏览器状态值、响应状态和异常堆栈。`latest/settings-audit.mjs` 可重跑复现，`source-digests.txt`、`latest-digests.txt` 及构建日志记录源码和构建。`01-general.png` 至 `08-narrow-320.png` 为 Linux X11 Chrome 的设置窗口，使用 `xdotool` 定位窗口并以 `import -window` 截取。另附 320 × 730 的 `08-narrow-320-viewport.png`。本次为审查，应用版本没有变更。

### 设置修复验收

修复提交 `bdc6455f6dec5791b2c8ca261405211136f247b6` 归属 `inspector.settings-navigation`、`inspector.design-system-drafts` 和 `platform.settings-connectivity`。模型页使用共享标签导航，配置按钮把焦点带到云端标签。接口拒绝或返回无效内容都会显示错误。自定义 Skill 开关保存状态。设计系统以卡片为单位保留草稿，切卡片、切分类、关闭再打开可找回，保存后清除该草稿。配对表单要求有效地址及配对凭证，完整分享链接可直接提供凭证。Web 和独立 macOS 原生设置移除浅色入口，历史浅色偏好启动时回到深色。

修复证据位于 `/private/tmp/voo-settings-fix.2rHCcj/`。浏览器 `browser-release.log` 验证上述交互，`i18n-final.log` 验证中英文，`x11-check.log` 记录 320px 七个分类溢出均为 0，配套截图为 `settings-320-fixed.png` 和 `settings-provider-focus.png`。`units-accepted.log` 的 43 项设置单测通过，`native-settings-release.log` 的 4 项原生设置测试通过，包含历史浅色偏好启动实测。全量发布门禁 `release.json` 在单测步骤失败，5,724 通过、45 失败、4 跳过。`baseline-release-failures.log` 在基线 `c1f05bad` 复现同名 45 项失败。真实账号、模型推理、跨设备和安装包交互待验。设置草稿保留在当前应用会话。

### 移动端设置图标导航

`inspector.settings-navigation` 在小于 768px 时显示七个横排图标，以无障碍名称和内容标题表达分类，关闭按钮移到标题区。提交 `444d484fe5194c64ca3f6f59d7fdeff12662dc19`。Chromium 模拟触控在 320px 和 390px 逐一打开七页，验证目标不重叠，768px 仍显示标签。Linux X11 在 320px 的实测点击区为 40 × 48px。实机和屏幕阅读器待验。

`/private/tmp/voo-settings-fix.2rHCcj/` 保存原始复现 `mobile-repro.log` 与 `mobile-touch-repro.log`、通过的浏览器回归 `mobile-browser.log`、14 项专项单测 `mobile-unit-final.log`、窗口截图 `settings-mobile-icons-320.png` 和点击区域测量 `mobile-visual-final.log`。完整门禁 `mobile-release.json` 的目录、构建、设计 lint 三步通过，单测 5,724 通过、45 失败、4 跳过。45 项失败与 `baseline-release-failures.log` 的基线同名失败一致。预览没有更新。

### Remote server recheck 2026-12-06

`platform.native-collaboration` 和模型转发为部分验证。源码基线 `fe978840b2e0da4cefce774ba4fca59972dd4180`。活动的 `/Applications/VOO Design.app` 进程是 Tauri Beta 12。Tauri 桌面桥可初始化本地引擎，但没有 `remoteServer` 宿主接口，设置会显示 Web 客户端提示。另查工作区存档的 Electron Beta 12 包，其 preload 也没有远程宿主命令。使用当前源码构建并隔离运行的 Electron 则有该接口。

从 Electron 设置启动 LAN，共享链接在 Chromium 自动配对，另一个独立浏览器会话从不同本地 Origin 手动配对。错误码被拒绝，正确码加入，未配对请求收到 401。配对后设置里的本地模型页实际请求宿主目录并返回 200，宿主有 22 个模型条目，其中 8 个已安装。宿主和客户端 WebSocket 已连接，停止共享后测试端口关闭。默认 4188 端口被测试占用时 IPC 返回 `remoteServer.startFailed` 与 `EADDRINUSE`，共享面板没有错误反馈。宿主下线后客户端仍显示「所有模型在该服务器运行」，因为标签只跟踪已选 ID。

证据目录 `/private/tmp/voo-remote-recheck.W9mPaH/` 包含 `runtime-availability.json`、`runtime-results.json`、`runtime-details.json`、`port-conflict.json` 和 7 项通过的 `remote-units.log`。授权与实际 HTTP/WS 及目录请求已验收为本机回环。真实跨设备 LAN、Tailscale、Cloudflare、已认证推理、Tauri 宿主待验。[Orca 的宿主访问链接和客户端连接流程](https://orca.dev/docs/remote-servers)。

### Settings choice style 2026-12-06

`inspector.settings-choice-style` 以 `98cf06766a2925ad91a8a5c3a9d75fb77ff0b245` 为基线，复验提交 `36fd8b3e5826eb6749c057b47f372f23b39521c3`。设置切换默认使用 `#171717`，选中使用 `#262626`，统一悬停及键盘焦点样式。设计预览照常展示各自配色。浏览器回归覆盖主分类、语言、Bot、模型、下载源、供应商与协议、MCP 和 Skills、设计系统筛选与远程方式，并保留手机图标导航的点按和桌面标签检查。

证据目录 `/private/tmp/voo-settings-style.PiffSV` 内的 `style-repro.log`、`style-browser-final.log`、`style-units-final.log` 和 `style-visual.log` 记录复现、颜色计算、36 项专项单测和 Linux X11 截图。全量门禁 `style-release.json` 在单测阶段阻断，5,724 通过、57 失败、4 跳过，`baseline-style-failures.log` 复现全部同名失败。预览未部署，实机触控与屏幕阅读器待验。

## Welcome settings entry — 2026-10-31

- Capability: `workspace.settings-entry`; ownership: workspace; regression: `ui-home-settings`.
- Follow-up: reduce the bottom gap from 24px to 12px; the existing browser scenario asserts the exact gap at 320/390/768/1440px. Final revision/results: `/private/tmp/voo-settings-lower-release.json`; no new capability or platform claim.
- Change: remove the welcome sidebar version/status row and relocate its single global Settings entry from the title bar to the bottom-left. Reuse the existing drawer state, event and shortcut handlers; editor-mode settings retain their existing position.
- Assertions: no version row or welcome title-bar Settings; at 320/390/768/1440px the entry remains in the bottom-left with a minimum 48px target. Existing drawer checks cover open/close, Escape, focus restore and bilingual settings.
- Reproduction: `/private/tmp/voo-settings-before.log` records the old version row failing the new absence assertion. The dirty workspace's subsequent suite stopped at unrelated Generation type changes; it is not release evidence.
- Targeted verification: 17 related unit assertions and the complete `ui-home-settings` browser scenario pass, including 320/390/768/1440px screenshots and settings focus restoration.
- Release blocker: 10 existing failures in Agent schema/documentation and first-run provider/i18n checks also fail on parent baseline `e2d3517` (`/private/tmp/voo-settings-baseline.log`). No push or deployment is claimed. Exact clean revision and final execution results: `/private/tmp/voo-settings-release.json`; initial gate: `/private/tmp/voo-settings-release-initial.json`.
- Coverage remains partial: physical touch, signed Electron installers and other operating systems are unverified. The change does not mutate document state, history or persistence.

**Specification:** `WB-02` (Workbench / Design Editor Panel Control Audit)  
**Date:** 2026-10-24  
**Scope:** Left Panel, Right Panel, Top Toolbar/Subbar, Bottom Bar/Contextual Taskbar  
> **Historical (2026-10-24).** Files named here such as `editor_tool_subbar.jsx`, `raster_context_toolbar.jsx` and `src/locales/*.json` have since been removed or replaced; translations now live in `src/shared/i18n/`. Re-audit before relying on line numbers.

**Audit Standard:** Control selector/line, handler, engine/store method, definition verification, status.

---

## Verification update — 2026-10-27

The tables below are the historical 2026-10-24 audit, not the current open-bug count.

- Selection PNG download now extracts `result.dataUrl`; the obsolete duplicate right-panel export control is removed.
- The header's `activateMaskAction` distinguishes add from edit.
- Forward/backward actions now use atomic `engine.reorderNodes`, preserving click-independent stack order, stack boundaries, group subtrees, locked layers and one document commit. `tests/unit/batch-layer-reorder.test.js` covers these behaviors.
- The unimplemented 3D add control is rendered only when its callback exists.
- `image_editor.jsx` supplies both color-variable and style actions.
- Image crop/replace remain in the bottom contextual toolbar; the old raster context toolbar is removed.
- Live Filter functionality was already merged; its ongoing Effects-section consolidation is separate concurrent work and must not be overwritten.

## 1. Audit Summary & Counts

| Zone | Files | Controls Audited | Works | Dead | Unwired | Hardcoded Text |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Left Panel** | `page_switcher.jsx`, `editor_layers.jsx` | 24 | 24 | 0 | 0 | 0 |
| **Top Toolbar** | `editor_toolbar.jsx`, `editor_tool_subbar.jsx` | 18 | 17 | 0 | 1 | 0 |
| **Bottom Bar** | `editor_toolbar.jsx` (Zoom), `editor_contextual_taskbar.jsx` | 32 | 30 | 2 | 0 | 0 |
| **Right Panel** | `src/canvas/components/editor_properties/*` | 40 | 21 | 2 | 2 | 15 |
| **Total** | **18 files** | **114** | **92** | **4** | **3** | **15** |

- **Works (92):** Handler properly bound, target engine/store method verified to exist.
- **Dead (4):** P0 controls where handler crashes, fails silently, or produces corrupt output.
- **Unwired (3):** UI component defined but host parent does not pass callbacks/actions.
- **Hardcoded Text (15):** Functional or visible control lacking i18n localization keys (`t(...)`).

---

## 2. Left Panel Audit

### 2.1 Page Switcher (`src/canvas/components/page_switcher.jsx`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Page Name Input (Inline Rename) | `page_switcher.jsx:77` | `onBlur`, `onKeyDown` | `onRenamePage(id, name)` -> `design_store.renamePage` | Yes | works |
| Focus Page Button | `page_switcher.jsx:98` | `onClick` | `onFocusPage(page.id)` -> `engine.switchPage` | Yes | works |
| Duplicate Page Button | `page_switcher.jsx:119` | `onClick` | `onDuplicatePage(page.id)` -> `design_store.duplicatePage` | Yes | works |
| Delete Page Button | `page_switcher.jsx:131` | `onClick` | `onDeletePage(page.id)` -> `design_store.deletePage` | Yes | works |
| Canvas Preset Dropdown | `page_switcher.jsx:153` | `onChange` | `setCanvasPreset` / `setDimensions` | Yes | works |
| Add Page Button (`+`) | `page_switcher.jsx:194` | `onClick` | `onAddPage()` -> `design_store.createPage` | Yes | works |

### 2.2 Layers Panel (`src/canvas/components/editor_layers.jsx`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Search Toggle Button | `editor_layers.jsx:324` | `onClick` | `setSearchOpen(prev => !prev)` | Local | works |
| Search Filter Input | `editor_layers.jsx:336` | `onChange` | `setSearchQuery(e.target.value)` | Local | works |
| Primary Axis Swap Button | `editor_layers.jsx:350` | `onClick` | `engine.togglePrimaryAxis()` | Yes | works |
| Global Opacity Scrub / Field | `editor_layers.jsx:368` | `onChange` | `engine.setNodeOpacity(id, val)` | Yes | works |
| Blend Mode Select | `editor_layers.jsx:384` | `onChange` | `engine.setNodeBlendMode(id, mode)` | Yes | works |
| Group Expansion Chevron | `editor_layers.jsx:713` | `onClick` | `toggleCollapse(node.id)` | Local | works |
| Visibility Eye Toggle | `editor_layers.jsx:728` | `onClick` | `engine.setNodeVisibility(id, bool)` | Yes | works |
| Layer Thumbnail / Select Row | `editor_layers.jsx:748` | `onClick` | `engine.selectNode(id)` / `selectMany` | Yes | works |
| Mask Thumbnail / Edit Mask | `editor_layers.jsx:764` | `onClick` | `engine.beginMaskEdit(id)` | Yes | works |
| Inline Layer Rename | `editor_layers.jsx:784` | `onBlur`, `onKeyDown` | `engine.updateNode(id, { name })` | Yes | works |
| Lock Toggle & Granular Flyout | `editor_layers.jsx:812` | `onClick` | `engine.updateNode(id, { locked })` | Yes | works |
| Context Menu: Duplicate | `editor_layers.jsx:1899` | `onClick` | `onDuplicateLayer(idx)` -> `engine.duplicateSelected` | Yes | works |
| Context Menu: Bring to Front | `editor_layers.jsx:1910` | `onClick` | `onLayerToFront(idx)` -> `engine.moveToFront` | Yes | works |
| Context Menu: Send to Back | `editor_layers.jsx:1921` | `onClick` | `onLayerToBack(idx)` -> `engine.moveToBack` | Yes | works |
| Context Menu: Rasterize Layer | `editor_layers.jsx:1936` | `onClick` | `onRasterize(idx)` -> `engine.rasterizeNode` | Yes | works |
| Context Menu: Convert to Path | `editor_layers.jsx:1948` | `onClick` | `engine.convertSelectedToPath(id)` | Yes | works |
| Bottom Bar: Group Selection | `editor_layers.jsx:1652` | `onClick` | `engine.groupSelection()` | Yes | works |
| Bottom Bar: Merge / Combine | `editor_layers.jsx:1679` | `onClick` | `onCombineSelected("union")` -> `engine.combineSelected` | Yes | works |
| Bottom Bar: Add Mask | `editor_layers.jsx:1705` | `onClick` | `engine.addMaskToSelected()` | Yes | works |
| Bottom Bar: Adjustment Layer Picker | `editor_layers.jsx:1728` | `onClick` | `engine.addAdjustmentLayer(kind)` | Yes | works |
| Bottom Bar: New Layer Button | `editor_layers.jsx:1754` | `onClick` | `engine.createEmptyLayer()` | Yes | works |
| Bottom Bar: Trash / Delete | `editor_layers.jsx:1777` | `onClick` | `engine.deleteSelected()` | Yes | works |

---

## 3. Top Toolbar Audit

### 3.1 Primary Toolbar (`src/canvas/components/editor_toolbar.jsx`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Primary Tool Group (Select..Shapes) | `editor_toolbar.jsx:190-340`| `onClick` | `setActiveTool(tool)` -> `engine.setTool` | Yes | works |
| Beta 3D Object Menu Trigger | `editor_toolbar.jsx:102, 355`| `onAddObject3d` | `onAddObject3d` (prop not passed from host) | No | unwired |
| Top Action: Undo | `editor_toolbar.jsx:410` | `onClick` | `engine.undo()` | Yes | works |
| Top Action: Redo | `editor_toolbar.jsx:422` | `onClick` | `engine.redo()` | Yes | works |
| Top Action: Grid Toggle | `editor_toolbar.jsx:434` | `onClick` | `engine.toggleGrid()` | Yes | works |
| Top Action: History Drawer Toggle | `editor_toolbar.jsx:450` | `onClick` | `toggleHistory()` | Local | works |
| Top Action: Multi-Axis Toggle | `editor_toolbar.jsx:465` | `onClick` | `engine.togglePrimaryAxis()` | Yes | works |
| Top Action: Add Page | `editor_toolbar.jsx:480` | `onClick` | `onAddPage()` -> `design_store.createPage` | Yes | works |
| Top Action: Export Toggle | `editor_toolbar.jsx:495` | `onClick` | `onToggleExport()` | Local | works |
| Top Action: Apply / Commit | `editor_toolbar.jsx:512` | `onClick` | `onApply()` -> `host.applySnapshot` | Yes | works |
| Top Action: Close Editor | `editor_toolbar.jsx:530` | `onClick` | `onClose()` | Host | works |

### 3.2 Tool Subbar (`src/canvas/components/editor_tool_subbar.jsx`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Marquee Sub-options (Rect/Ellipse) | `editor_tool_subbar.jsx:65` | `onClick` | `engine.setToolOptions({ marqueeType })` | Yes | works |
| Brush Size & Hardness Scrubs | `editor_tool_subbar.jsx:110`| `onChange` | `engine.setBrushOptions({ size, hardness })`| Yes | works |
| Healing Mode Selector | `editor_tool_subbar.jsx:160`| `onChange` | `engine.setHealingOptions({ mode })` | Yes | works |
| Pen Path Mode / Curvature Toggle | `editor_tool_subbar.jsx:210`| `onClick` | `engine.setPenOptions({ mode })` | Yes | works |
| Shape Geometry Controls | `editor_tool_subbar.jsx:260`| `onChange` | `engine.setShapeOptions(options)` | Yes | works |
| Feather / Anti-alias Checkbox | `editor_tool_subbar.jsx:295`| `onChange` | `engine.setToolOptions({ feather, aa })` | Yes | works |

---

## 4. Bottom Bar Audit

### 4.1 Zoom & Canvas Cluster (`editor_toolbar.jsx` -> `EditorZoom`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Add Canvas Size Preset | `editor_toolbar.jsx:625` | `onClick` | `onAddCanvas(preset)` -> `engine.addCanvas` | Yes | works |
| Zoom Undo Button | `editor_toolbar.jsx:638` | `onClick` | `onUndo()` -> `engine.undo` | Yes | works |
| Zoom Redo Button | `editor_toolbar.jsx:648` | `onClick` | `onRedo()` -> `engine.redo` | Yes | works |
| Zoom Out Button (`-`) | `editor_toolbar.jsx:660` | `onClick` | `onZoomOut()` -> `viewportTools.zoomOut` | Yes | works |
| Zoom In Button (`+`) | `editor_toolbar.jsx:672` | `onClick` | `onZoomIn()` -> `viewportTools.zoomIn` | Yes | works |
| Zoom Fit Button (`100% / Fit`) | `editor_toolbar.jsx:690` | `onClick` | `onZoomFit()` -> `viewportTools.zoomToFit` | Yes | works |
| Grid Display Toggle | `editor_toolbar.jsx:710` | `onClick` | `onToggleGrid()` -> `engine.toggleGrid` | Yes | works |
| Snap to Grid Checkbox | `editor_toolbar.jsx:725` | `onChange` | `onToggleSnap()` -> `engine.setSnapToGrid` | Yes | works |
| Grid Size Presets (8/16/32/64) | `editor_toolbar.jsx:748` | `onClick` | `onSetGridSize(sz)` -> `engine.setGridSize` | Yes | works |

### 4.2 Contextual Taskbar (`src/canvas/components/editor_contextual_taskbar.jsx`)

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Transform Apply Button | `editor_contextual_taskbar.jsx:68` | `onClick` | `engine.commitTransform()` | Yes | works |
| Transform Cancel Button | `editor_contextual_taskbar.jsx:76` | `onClick` | `engine.cancelTransform()` | Yes | works |
| Selection Invert Button | `editor_contextual_taskbar.jsx:87` | `onClick` | `engine.invertSelection()` | Yes | works |
| Selection Deselect Button | `editor_contextual_taskbar.jsx:95` | `onClick` | `engine.clearSelection()` | Yes | works |
| Pen Finish Path | `editor_contextual_taskbar.jsx:106` | `onClick` | `engine.finishPenPath()` | Yes | works |
| Pen Delete Anchor Point | `editor_contextual_taskbar.jsx:114` | `onClick` | `engine.deleteSelectedAnchor()` | Yes | works |
| Text Font Family Dropdown | `editor_contextual_taskbar.jsx:128` | `onChange` | `engine.updateSelectedNode({ fontFamily })` | Yes | works |
| Text Font Size Scrub | `editor_contextual_taskbar.jsx:138` | `onChange` | `engine.updateSelectedNode({ fontSize })` | Yes | works |
| Text Bold Toggle | `editor_contextual_taskbar.jsx:148` | `onClick` | `engine.updateSelectedNode({ fontWeight })` | Yes | works |
| Text Align (Left/Center/Right) | `editor_contextual_taskbar.jsx:158` | `onClick` | `engine.updateSelectedNode({ textAlign })` | Yes | works |
| Image Crop Trigger | `editor_contextual_taskbar.jsx:175` | `onClick` | `engine.enterCropMode()` | Yes | works |
| Image Replace Button | `editor_contextual_taskbar.jsx:183` | `onClick` | `engine.replaceImage()` | Yes | works |
| Image Matting AI Trigger | `editor_contextual_taskbar.jsx:191` | `onClick` | `engine.runMatting()` | Yes | works |
| Shape Fill Color Swatch | `editor_contextual_taskbar.jsx:215` | `onChange` | `engine.updateSelectedNode({ fill })` | Yes | works |
| Shape Stroke Color Swatch | `editor_contextual_taskbar.jsx:225` | `onChange` | `engine.updateSelectedNode({ stroke })` | Yes | works |
| Shape Flip Horizontal/Vertical | `editor_contextual_taskbar.jsx:236` | `onClick` | `engine.flipSelectedNode(axis)` | Yes | works |
| AutoLayout Mode Toggle | `editor_contextual_taskbar.jsx:248` | `onClick` | `engine.toggleAutoLayout()` | Yes | works |
| Group / Ungroup Buttons | `editor_contextual_taskbar.jsx:258` | `onClick` | `engine.groupSelected / ungroupSelected` | Yes | works |
| Multi-align & Distribute | `editor_contextual_taskbar.jsx:263` | `onClick` | `engine.layoutSelection(alignNodes, mode)` | Yes | works |
| **Bring Forward Action** | `editor_contextual_taskbar.jsx:268` | `onClick` | `ids.forEach(id => engine?.reorderNode?.(id, 1))` | Broken | **dead (P0)** |
| **Send Backward Action** | `editor_contextual_taskbar.jsx:269` | `onClick` | `ids.forEach(id => engine?.reorderNode?.(id, -1))` | Broken | **dead (P0)** |
| Duplicate Selection | `editor_contextual_taskbar.jsx:271` | `onClick` | `engine.duplicateSelected()` | Yes | works |
| Lock / Unlock Selection | `editor_contextual_taskbar.jsx:274` | `onClick` | `ids.forEach(id => engine?.toggleLockNode(id))` | Yes | works |

---

## 5. Right Properties Panel Audit (`editor_properties/*`)

### 5.1 Panel Shell, Header & Context Toolbar

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **Header Mask Toggle Button** | `properties_panel_header.jsx:106` | `onClick` | `maskActions?.onAddMask?.()` (ignores `hasMask`) | Broken | **dead (P0)** |
| Header Motion Panel Trigger | `properties_panel_header.jsx:132` | `onClick` | `onToggleMotion()` | Local | works |
| Header Swap Panel Side | `properties_panel_header.jsx:150` | `onClick` | `onSwapSide()` | Host | works |
| Mask Toolbar Brush Mode | `properties_panel_mask_toolbar.jsx:35` | `onClick` | `engine.setMaskBrushMode(mode)` | Yes | works |
| Mask Toolbar Feather Slider | `properties_panel_mask_toolbar.jsx:68` | `onChange` | `engine.setMaskBrushFeather(val)` | Yes | works |
| Mask Toolbar Invert Button | `properties_panel_mask_toolbar.jsx:82` | `onClick` | `engine.invertMask()` | Yes | works |
| Raster Context Tool Settings | `raster_context_toolbar.jsx:13` | `<summary>` | Collapsible disclosure | Local | hardcoded text |
| Raster Context Image Type Label | `raster_context_toolbar.jsx:14` | `<span>` | Displays '图像' | Text | hardcoded text |
| Raster Context Crop Button | `raster_context_toolbar.jsx:15` | `onClick` | `engine.setTool('crop')` (label '裁切') | Yes | hardcoded text |
| Raster Context Replace Button | `raster_context_toolbar.jsx:17` | `onClick` | `engine.replaceNodeBitmap` (label '替换图像') | Yes | hardcoded text |
| Raster Context Adjustments | `raster_context_toolbar.jsx:26` | `<summary>` | Collapsible disclosure (label '调整') | Local | hardcoded text |
| Raster Context Fit/Fill Select | `raster_context_toolbar.jsx:35` | `onChange` | `editAndCommit({ width, height })` | Yes | hardcoded text |

### 5.2 Core Geometry, Constraints & Layout

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Anchor Point 9-Grid | `transform_section.jsx:65` | `onClick` | `engine.setTransformAnchor(anchor)` | Yes | works |
| Transform X, Y, W, H Inputs | `transform_dimension_bar.jsx:30` | `onChange` | `editAndCommit({ x, y, width, height })` | Yes | works |
| Aspect Ratio Lock Toggle | `transform_dimension_bar.jsx:95` | `onClick` | `editAndCommit({ lockRatio: !prev })` | Yes | works |
| Rotation & Skew Scrubs | `transform_section.jsx:110` | `onChange` | `editAndCommit({ rotation, skew })` | Yes | works |
| Flip H / Flip V Buttons | `transform_section.jsx:140` | `onClick` | `engine.flipSelectedNode(axis)` | Yes | works |
| Opacity Slider & Blend Select | `transform_section.jsx:170` | `onChange` | `editAndCommit({ opacity, blendMode })` | Yes | works |
| Corner Radius Controls | `transform_radius_controls.jsx:45` | `onChange` | `editAndCommit({ cornerRadius })` | Yes | works |
| Constraints Pin Diagram & Selects | `constraints_section.jsx:50-110` | `onClick/Change` | `editAndCommit({ constraints })` | Yes | works |
| Auto Layout Flow & Alignment | `auto_layout_section.jsx:55-85` | `onClick` | `editAndCommit({ autoLayout })` | Yes | works |
| Auto Layout Padding & Gap Scrubs | `auto_layout_section.jsx:95-145` | `onChange` | `editAndCommit({ autoLayout })` | Yes | works |
| Auto Layout Child Sizing Dropdowns | `auto_layout_child_section.jsx:40` | `onChange` | `editAndCommit({ layoutSizing })` | Yes | works |
| Align 6 Buttons & Distribute | `align_section.jsx:40-100` | `onClick` | `engine.layoutSelection(...)` | Yes | works |
| Boolean Combine (Union..Exclude) | `combine_section.jsx:45-80` | `onClick` | `engine.combineSelected(op)` | Yes | works |
| Warp Perspective, Bend & Presets | `warp_section.jsx:55-155` | `onChange/Click` | `engine.setWarpParameters(...)` | Yes | works |
| Puppet Pin Depth & Rotation | `puppet_pin_section.jsx:48-125` | `onChange/Click` | `engine.setPinProperties(...)` | Yes | works |

### 5.3 Type-Specific, Media, Styling & Variables

| Control / Element | File:Line | Handler | Engine / Store Method | Exists? | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| Arc Angles & Inner Radius | `type_specific_sections.jsx:14` | `onChange` | `editAndCommit({ arcStart.. })` | Yes | hardcoded text |
| Frame Clip Content Checkbox | `type_specific_sections.jsx:15` | `onChange` | `editAndCommit({ clipContent })` | Yes | hardcoded text |
| Layout Grid Size Input | `type_specific_sections.jsx:16` | `onChange` | `editAndCommit({ layoutGrid })` | Yes | hardcoded text |
| Component Master Indicator | `type_specific_sections.jsx:17` | `<span>` | Shows '主组件' | Text | hardcoded text |
| **Type-Specific Export PNG Button** | `type_specific_sections.jsx:19` | `onClick` | `engine.exportSelectionPng` (obj href crash) | Broken | **dead (P0)** |
| Variant Property & Value Selects | `variants_section.jsx:45-60` | `onChange` | `engine.setVariantProperty(...)` | Yes | works |
| Add Variant Button | `variants_section.jsx:85` | `onClick` | `engine.addVariant()` | Yes | works |
| Video Trim / Volume / Speed | `media_section.jsx:45-95` | `onChange` | `engine.updateVideoProperties(...)` | Yes | works |
| Audio Trim / Volume / Mute | `media_section.jsx:110-150` | `onChange` | `engine.updateAudioProperties(...)` | Yes | works |
| 3D Rotation / Material / Exposure | `media_section.jsx:170-240` | `onChange` | `engine.update3DProperties(...)` | Yes | works |
| Adjustment Layer Presets & Sliders | `affinity_adjustment_section.jsx:201`| `onChange` | `engine.applyAdjustmentPreset(...)` | Yes | hardcoded text |
| Color Variables Section Root | `properties_panel_sections.jsx:247` | host prop | `colorVariableActions` (dormant if omitted) | Host | unwired |
| Reusable Style Section Root | `properties_panel_sections.jsx:260` | host prop | `styleActions` (dormant if omitted) | Host | unwired |

---

## 6. P0 Dead Controls List

Visible interactive controls that do nothing, throw errors, or produce corrupt outputs:

### P0-1: Broken Selection PNG Download
- **Location:** `src/canvas/components/editor_properties/type_specific_sections.jsx:19-22`
- **Control:** "导出 PNG" button in right panel.
- **Root Cause:** Handler executes `const url = engine?.exportSelectionPng?.([object.id])`. `engine.exportSelectionPng()` returns an Object `{ dataUrl, width, height, bounds }`, NOT a string URL. Line 22 sets `anchor.href = url`, turning the link into `blob:http://.../[object%20Object]`. The browser fails to download or generates a corrupted file. Furthermore, fallback method `engine.exportNodePng` does not exist on the engine instance.
- **Fix:** Extract `const dataUrl = typeof url === 'string' ? url : url?.dataUrl; if (!dataUrl) return; anchor.href = dataUrl;`.

### P0-2: Mask Header Button Always Creates Mask, Cannot Edit Existing Mask
- **Location:** `src/canvas/components/editor_properties/properties_panel_header.jsx:106-112`
- **Control:** Mask button in properties header (`IconMask`).
- **Root Cause:** When `hasMask` is true, the button tooltip displays `t("editor.mask.edit")`. However, the click handler checks `if (maskActions?.onAddMask) { maskActions.onAddMask(); } else { maskActions?.onEditToggle?.(); }`. Because `onAddMask` is always supplied by `ImageEditor`, the button always re-invokes `onAddMask()` instead of toggling mask edit mode (`onEditToggle`).
- **Fix:** Update condition to `if (hasMask) { maskActions?.onEditToggle?.(); } else { maskActions?.onAddMask?.(); }`.

### P0-3 & P0-4: Contextual Taskbar Layer Reordering Swaps Multi-Selection Incorrectly
- **Location:** `src/canvas/components/editor_contextual_taskbar.jsx:268-269`
- **Controls:** Bring Forward (`IconArrowUp`) and Send Backward (`IconArrowUp.rotate-180`).
- **Root Cause:** Handlers run `() => ids.forEach((id) => engine?.reorderNode?.(id, 1))` and `ids.forEach((id) => engine?.reorderNode?.(id, -1))`.
  1. For multi-selection, looping through `ids` invokes multiple document commits instead of a single atomic transaction.
  2. Reordering adjacent selected nodes one-by-one causes them to swap against each other rather than shifting past the unselected bounding layers.
- **Fix:** Wire to batch layer reordering `engine.reorderNodes?.(ids, 1)` or sort by stack index before moving non-overlapping units.

---

## 7. Remediation & Fix Plan

Grouped into focused pull request batches of at most 5 files per batch:

### Batch 1: Right Panel P0 Bugs & Raster Context Localization (3 files)
- **Files:**
  1. `src/canvas/components/editor_properties/type_specific_sections.jsx` (Fix P0-1 PNG export dataUrl resolution & localize button labels)
  2. `src/canvas/components/editor_properties/properties_panel_header.jsx` (Fix P0-2 mask edit toggle branch)
  3. `src/canvas/components/editor_properties/raster_context_toolbar.jsx` (Extract hardcoded text: "工具设置", "图像", "裁切", "替换图像", "调整", "适合/填满" into `useI18n`)
- **Objective:** Eliminate P0 download crash, fix mask edit mode switching, and clean up raster toolbar i18n keys.

### Batch 2: Contextual Taskbar Multi-Reorder & Host Prop Wiring (3 files)
- **Files:**
  1. `src/canvas/components/editor_contextual_taskbar.jsx` (Fix P0-3/P0-4 atomic batch reorder for forward/backward)
  2. `src/canvas/components/editor_toolbar.jsx` (Safely guard or wire `onAddObject3d` when `EDITOR_BETA_ENABLED`)
  3. `src/canvas/components/image_editor.jsx` (Pass `colorVariableActions` and `styleActions` to properties panel shell)
- **Objective:** Resolve taskbar multi-layer reordering bug and wire dormant props from host container.

### Batch 3: Properties Panel i18n & Affinity Adjustment Polish (4 files)
- **Files:**
  1. `src/canvas/components/editor_properties/affinity_adjustment_section.jsx` (Localize header labels, bypass title, and reset tooltips)
  2. `src/canvas/components/editor_properties/colour_fill_section.jsx` (Localize fill blend modes, mask labels, and aria attributes)
  3. `src/canvas/components/editor_properties/colour_stroke_section.jsx` (Ensure all stroke alignment tooltips use i18n keys)
  4. `src/locales/zh-CN.json` / `src/locales/en-US.json` (Register corresponding localized dictionary keys)
- **Objective:** Complete 100% i18n coverage across all properties panel controls per Spec `WB-02` criterion 3.

## Welcome import and image references — 2026-10-31

- Capability: `workspace.import-references`; suites: `welcome-import-references`, related `browser-drawer`, `pending-integration` and `ui-home-settings`.
- Both desktop import cards and the compact welcome menu use the browser panel command. Screenshot selection appends a reference, preserves the brief and focuses the composer; it never creates a document or starts generation by itself.
- Welcome and editor Agent composers share picker/clipboard attachment processing. Image-only submit uses localized recreation guidance. Images are passed as model visual references and remain outside canvas artwork; retries retain the request's references.
- Regression: `welcome-import-references` uses a real Chromium clipboard image and text paste, verifies preview/removal and deferred creation, and intercepts the editor Agent HTTP request to assert a PNG data URL. No external model is called. `prompt-attachments.test.js` covers concurrent limits, duplicate clipboard representations, failed files, reset/unmount and ordinary text paste.
- Precise release revision and execution: `/private/tmp/voo-welcome-import-release.json`; targeted browser log: `/private/tmp/voo-welcome-reference-clean.log`. Existing baseline failures remain separate; inspect receipts before claiming release success.
- Remaining contexts: physical OS screenshot clipboard variants, signed Electron installers, other operating systems and live model quality. Document undo/save are unaffected by attaching references; generated result history remains owned by the existing Agent operation.

## Layers panel width — 2026-10-31

- Capability: `layers.panel-width`; core browser suite: `layers-panel-width`; related suites: `editor-layers-composition` and `ui-responsive-editor`.
- A narrow separator on the layers panel edge adjusts its width without changing the canvas document, selection or undo history. The edge switches inward when panels swap sides. The shared width operation clamps to 200–560px and the actual space before the opposite inspector/history panel.
- Pointer release and keyboard adjustments persist one local chrome preference. Escape, pointer cancellation, capture loss and blur roll back an active drag; double-click restores 256px. Narrow/mobile layouts retain their existing automatic widths and hide the separator; desktop width is restored when space returns.
- Keyboard ownership: an additional selected-layer scenario initially moved the artwork by 1px; the separator now uses the existing floating-surface shortcut boundary, and the selected-layer scenario is retained in the browser suite. Initial evidence: `/private/tmp/voo-layer-width-selected.log`.
- Reproduction: `/private/tmp/voo-layer-width-before.log` fails because the old panel has no edge handle. Browser assertions cover actual mouse drag, expanded long-name area, fixed opposite edge, left/right docking, Arrow/Home keyboard changes, limits, Escape, reset, refresh/new-document persistence, viewport transitions and serialized document invariance.
- Evidence: `/private/tmp/voo-layer-width-clean.log`, `/private/tmp/voo-layers-width-release.json` (exact revision and executed steps), `/private/tmp/voo-layers-width-long-name.png`. Earlier dirty-workspace execution is not clean release evidence.
- Remaining contexts: physical touch/stylus resizing, signed Electron builds, other operating systems, every inspector/history combination and large-tree performance. These are unverified; chrome preferences do not require artwork undo or export parity.

## Unified fill editor

Capability: `inspector.unified-fill`, related to image placement and SVG rendering.
One swatch opens Solid / Gradient / Image / Texture in the same editor. The old
fill-only type menu, separate image file input and inline image-fit row are removed;
media choices are exposed only for fill rows; this audit does not certify every pre-existing effect-colour context.

Baseline `64e6ddd`: `unified-fill-picker.test.jsx` reproduced four failures: missing
media tabs, an empty image editor, undefined image-fit control, and hidden/empty
paint stacks reviving legacy fills. Real-browser checks additionally reproduced
nested portal clicks closing the parent, native image restoration hiding its row,
and native picture type/undo state not following its underlying asset.

| Context | Assertions / evidence | Status |
| --- | --- | --- |
| Actual inspector in Chromium | Mode drafts, mesh opening, real image decode/retry, shared alpha, centred fit, independent paints, hidden rows, removing/undo, selection-switch cancellation | Passed on `cb4d1c9`; 89/89 final release steps |
| Bitmap resource ownership | Type round trips preserve the original asset, image replacement calls the existing bitmap operation, subsequent bitmap editing remains visible; undo/redo restore resources | Passed on `cb4d1c9` in `unified-fill-native-cases.mjs` |
| Visible/export result | Real image and texture pixels; texture size/colour; decoded PNG/SVG selection pixel parity. Image sizing uses the authoritative SVG raster fallback; texture silhouettes keep native SVG patterns | Passed on `cb4d1c9` |
| Responsive / input | Keyboard tabs, nested menu Escape, 320/390/768/1440px, English/Chinese, light/dark, emulated touch | Passed on `cb4d1c9`; final screenshots in `/private/tmp/voo-unified-fill-inspector-final/` |
| Remaining | Physical devices, every image codec and large-image memory limit, cross-document cancellation with cloned IDs, exhaustive multi-image bitmap replacement and cold native-app restart | Not certified by these checks |

Tests: `fill-paint-values.test.js`, `unified-fill-picker.test.jsx`, and the registered
`ui-inspector-interaction.e2e.mjs` with its two unified-fill helper modules. Source
modules remain below 400 lines; picker state is held by one reducer and assets use
the editor's shared bitmap replacement operation. Exact final revision and online
evidence are maintained in [quality-progress.md](../quality-progress.md).

Final public execution: `cb4d1c9fbfdba8e87282a0af500fa0f1e8120d79` completed all 89 release steps, including
85 browser suites, 4567 unit passes and 4 skips on clean unchanged source.
Final report: `/private/tmp/voo-unified-fill-release-final.json`. Production index/fill resources match the build;
actual inspector switches, upload, texture pixels, undo/redo and Escape pass in a
private production browser. Evidence: `/private/tmp/voo-unified-fill-deployment-proof.json`
and `/private/tmp/voo-unified-fill-production-result.log`. The older recovered
execution is retained separately and is not attributed to this final commit.

## Opt-in layer export

Capability: `inspector.export-opt-in`; the document's `exportPresets` is the
single source of truth. Absent, invalid and explicitly empty lists must not
synthesize a PNG row or reveal an export section. The existing bottom Add menu
enables export and creates its first preset. Removing the last row hides the
entire section and restores the Add-menu entry. Explicit saved configurations remain.

Baseline `1dd3dac`: six regression assertions failed because normalization always
created a default preset. Retained log: `/private/tmp/voo-export-opt-in-baseline.log`.

| Context | Assertions | Status |
| --- | --- | --- |
| Actual inspector | Rectangle, Frame, text and image start without the entire export section; bottom Add-menu enable, remove and reselection follow each layer | Passed on `da86f56` |
| History | Undo/redo adding and removing the last preset immediately restores/hides the real controls | Passed on `da86f56` |
| Active export | Explicit add retains PNG 2x dimensions and JPEG/WebP file signatures/quality | Passed on `da86f56` |
| Normalization | Missing, empty and invalid presets remain empty; existing settings retain formats/scales/suffixes | Passed on `da86f56` |
| Remaining | Native OS download UI, physical touch devices and cold native-project reopen | Not certified by this change |

Registered coverage: `export_presets.test.js`, `right_panel_phase1.test.jsx`,
`ui-inspector-interaction.e2e.mjs` and `inspector-controls.e2e.mjs`.

Final execution: `da86f56a14a4080265fb46b834b5df363056660c` completed all 89 release steps, including 85
browser suites, 4574 unit passes and 4 skips on clean unchanged source.
Evidence: `/private/tmp/voo-export-opt-in-release-verified.json`. Public resources match the build; the real production
inspector hides the entire unconfigured section, enables it through Add, downloads
a 160x100 PNG and hides it after removal; undo/redo pass without page errors.
Production evidence: `/private/tmp/voo-export-opt-in-production-result.log` and
`/private/tmp/voo-export-opt-in-deployment-proof.json`. Earlier incomplete/failed
attempts are retained separately and are not attributed to the final revision.

## Typography clarity

Capabilities: `inspector.typography-clarity`, `text.typography`, `text.box-sizing`.
Reference: [Figma type properties](https://help.figma.com/hc/en-us/articles/360039956634-Explore-text-properties).
The existing VOO visual identity remains; the refinement adds visible metric
captions, consistent units and Lucide icons rather than new unimplemented type
features. Common settings share one implementation for editing and creation.
Text-box sizing is visible, while all less frequent options have one disclosure.

| Context | Registered assertions | Status |
| --- | --- | --- |
| Labels/icons | Explicit visible captions; 16px icons and actual 1.5px stroke after scaling | Passed on `9cd70af` |
| Real text | Size/line-height/tracking alter actual bounds; cancel and one-step undo/redo; weight/decoration/alignment | Passed on `9cd70af` |
| Advanced | Box width wraps actual text; direction/case/paragraph/baseline/path offset retain writes and undo | Passed on `9cd70af` |
| Shared creation | Same basic controls, actual pointer creates text with selected size/weight/spacing; one-step undo/redo | Passed on `9cd70af` |
| Font/multi | Existing font picker applies a real family; mixed numeric fields update both layers and undo each original value | Passed on `9cd70af` |
| Layout | 320/390/768/1440px, both themes and languages; numeric space and readable captions; 48px narrow controls | Passed on `9cd70af` |
| Window menu events | Reproduced non-Node Window target crash in `image-file-clipboard`; guard preserves inner scrolling and dismisses safely on resize/scroll | Passed on `9cd70af` |
| Remaining | Physical IME/touch/stylus, every installed font and variable-font axis, OS-level scaling | Not certified |

Evidence: `text_section_compact.test.jsx`, `tools_text_pen_shape.test.jsx`,
`paragraph_spacing.test.jsx`, `text_case.test.jsx`; registered
`ui-inspector-interaction.e2e.mjs` calls `typography-inspector-cases.mjs`.
Before screenshots: `/private/tmp/voo-typography-before.png`; targeted after
matrix: `/private/tmp/voo-typography-only/`. The two baseline regressions are in
`/private/tmp/voo-typography-baseline.log`. Mechanical typography scan returned
no findings; it does not certify every contrast or accessibility context.

Final execution `9cd70afd10df836c269b5597b5558a114e463640`: all 90 release steps, including 86 browser suites,
4587 unit passes and 4 skips on clean unchanged source. Report:
`/private/tmp/voo-typography-release-recovered.json`. All 16 viewport/theme/locale contexts have retained screenshots.
This is a same-source recovery after a private startup-cache teardown assertion,
not a single first-pass invocation: the original failure remains in
`/private/tmp/voo-typography-release-complete.json`; startup was rechecked serially
and remaining browser suites completed at reduced concurrency.
A later integrated revision `e28b5110896851246e12ffbfc0571284851f1265` preserves incoming Agent refinements and separately passes a new build, design/module validation, full unit run and the inspector/Agent-context/Agent-suggestions browser suites. It does not inherit the earlier revision's full 90-check execution. Public resources match this integrated build; the actual Chinese production panel
passes captions, 16px/1.5px SVG metrics, size geometry, weight, text wrapping,
paragraph updates and undo without page errors. Production evidence:
`/private/tmp/voo-typography-production-result.log` and
`/private/tmp/voo-typography-deployment-proof.json`. Earlier failed execution
remains separate and is not attributed to the final revision.

## Inspector control hierarchy

Capability: `inspector.control-hierarchy`. Styling opts in only inside
`editor-properties-panel`; shared field/dropdown markers have no effect in
Layers, the welcome page, Agent or toolbar. Large panel radii remain unchanged.

| Context | Assertions | Status |
| --- | --- | --- |
| Numeric fields | 6px field radius, 32px desktop row, explicit label/value/unit roles; actual typed commit/cancel and undo | Passed on `7e6a77a` |
| Dropdown | Distinct outlined surface, real keyboard open/Escape and focus retention | Passed on `7e6a77a` |
| Switch/command | Grouped Frame layout modes and lighter rotate command keep actual operations and one-step undo | Passed on `7e6a77a` |
| Responsive | 320/390/768/1440px, light/dark, English/Chinese; 48px narrow inputs, no anchor/field overlap | Passed on `7e6a77a` |
| Existing editing | Typography creation/editing, mixed selection, fill/stroke and scrub interactions | Passed on `7e6a77a` |
| Remaining | Physical touch/IME/stylus, all advanced portaled dialogs, private workspace as a whole | Not certified |

Baseline `/private/tmp/voo-inspector-controls-before.log` fails the old 12px
capsule against the new geometry requirement. Targeted checks and screenshots:
`/private/tmp/voo-inspector-controls-after-v2.log` and
`/private/tmp/voo-inspector-control-evidence/`. Registered helper
`tests/e2e/inspector-control-cases.mjs` runs inside the existing UI inspector suite.
Clean fixed revision `7e6a77a3d0836b7eecceeefddf3be3f94afb11c0`: all 91 steps, 87 browser suites, 4637 unit passes/4 skips. Report `/private/tmp/voo-inspector-controls-release-integrated.json`. Earlier Figma cold-reopen sampling ran before the imported document was ready (empty nodes and open guard on); the fixture now waits for the actual scene while retaining exact pixel assertions. This does not claim an application import fix. Browser concurrency alone was reduced to 2. Production revision `7e6a77a3d0836b7eecceeefddf3be3f94afb11c0` separately matches the build and passes actual Chinese Frame/typography controls and undo; evidence `/private/tmp/voo-inspector-controls-production-result.log` and `/private/tmp/voo-inspector-controls-deployment-proof.json`. Distinct integrated revisions do not inherit a historical complete run.

## Inspector large-radius follow-up

Existing capability `inspector.control-hierarchy`: the user chose the original
12px large control radius. Fields, dropdowns, segmented tracks/options and
commands share one scoped CSS variable. Outer panels, dimensions, typography,
fill/outline distinctions and existing commands remain unchanged.

Baseline `/private/tmp/voo-inspector-radius-before.log` reproduces 6px versus
12px. The existing inspector control browser helper verifies every control
category, actual commit/cancel, dropdown keyboard/focus, rotation/layout undo,
and 16 viewport/theme/locale contexts. Final revision `b965942e22bcfb408015acdba58f49d8d7c3cd8c`: all 91 release checks including 87 browser suites, 4637 unit passes/4 skips. Evidence `/private/tmp/voo-inspector-radius-release.json`. Production resources match the build; actual Chinese Frame and text controls, keyboard and undo pass without errors (`/private/tmp/voo-inspector-radius-production-result.log`). Physical devices and all advanced dialogs remain unverified.

<a id="claude-checklist-closeout"></a>
## Claude checklist closeout — 2026-11-01

The input report describes committed `78155ee` plus another, uncommitted main
workspace. This audit starts at clean `c85224c`; the local private tree is not
replaced by the clean public checkout. Execution and functional coverage remain
separate. No native, paid or physical-device context inherits a browser pass.

| Issue | Current finding and acceptance |
| --- | --- |
| A1 | Reproduced 19×2px target. Six separate midpoint clicks, unchanged other axis, one undo and keyboard now pass in `constraint-hit-targets`. |
| A2 | Actual 28px quickbar and 32px tabs reproduced. `mobile-control-targets` requires 48px ordinary navigation/tool/tab targets at 320/390/768 with mouse and touch contexts. Precision artwork controls are separate; no universal touch certification. |
| A3 | Current preset uses translated provider key. Both locales exist; first-run tests expect all configured providers, including DeepSeek API and Harness. No provider was silently removed. |
| A4 | `resize_document` already appears in the Canvas tools table; schema/document parity tests pass. |
| B1 | Prior test explicitly required the overlapping mobile drawer. Replaced with separate vertical geometry and usable heights; opening Browser still closes Agent, and reverse switching remains valid. |
| B2 | Single-column phone cards, visible independent corner actions, no hidden interception and scroll padding above fixed Settings. Real card midpoint and More, plus keyboard opening, are covered in `ui-home-settings`. |
| B3 | Committed composer keeps advanced controls behind its existing settings entry. The private redesign now also uses one advanced entry for eight types/style/system/candidates/size, retains automatic sizing and attachment IDs, and passes scoped real UI and unit checks. Its original dialogs are archived; unrelated drafts remain untouched. |
| B4 | Unit URL compatibility alone missed a deployed 404. Deployed a scoped legacy redirect and rollback-safe nginx provisioning; actual public redirects preserve the room and browser fragment, and no longer leak the private 8444 listener. The destination was intercepted before any room join. |
| B5 | Both named suites exist in current clean source. Module registration explicitly rejects missing files and duplicate ownership. In the private tree, only the two truly absent entries were removed; two other standalone suites were explicitly left unreviewed, never marked passed. |
| B6 | Existing comments slot/navigation and welcome inertness remain; run their current core regressions rather than reverting them. |
| C | All ten named scripts become self-starting; paths are temporary OS paths. No assertions are discarded to hide failures. See gate records below. |

Restored standalone suites: `agent_cancel_polish`, `agent_tools`,
`agent_pencil_tools`, `command_palette`, `design_tokens`, `multi_document_tabs`,
`qa3_roundtrip`, `roundtrip`, `html2nodes`, `ed04_pixel_consistency`.
Agent cancellation uses a deterministic provider stub, not a live endpoint.
File roundtrips compare every persisted field, canonicalizing only JSON-omitted
undefined values and absent/null `clipTo` references. Non-null masks and all
paint values still compare. GL retains its original max-channel-delta ≤3.
HTML retains its original <1% pixel mismatch gate.

The HTML pixel gate revealed an additional real defect: the letter-spacing
capability probe could leave 8px spacing active because restoring an empty
native getter is ignored. Native Canvas save/restore now protects the probe;
`text-spacing-probe.test.js` reproduces that browser contract. Typography pixel
mismatch falls from 2.617% to 0; the four other HTML fixtures remain under 1%.

Evidence while developing (not fixed-revision release certification):
`/private/tmp/voo-claude-constraints-before.log`,
`/private/tmp/voo-claude-mobile-before.log`,
`/private/tmp/voo-claude-checklist-baseline-unit.log`,
`/private/tmp/voo-claude-targeted-results.log`,
`/private/tmp/voo-claude-fifth-results.log`,
`/private/tmp/voo-claude-html-restored-probe.log`,
`/private/tmp/voo-claude-qa3-verified.log`.
Earlier failed development runs stay failed; only the final clean revision's
complete gate can certify integrated execution. The private generic `ui-audit`
and its screenshot baseline collection have not been adopted here: missing
baselines, skipped states and untested devices cannot count as passes.

Final acceptance on unchanged clean source `db4a184b9bd712dbff87982ecd75a4b6a88ac826`: all 103 registered
commands have a passing result, including 99 browser suites, 4717 unit passes
and 4 skips. Build and design lint (1432 files) pass. This is a same-revision
recovery, not one successful full-script invocation: startup/registration
failures remain in `voo-claude-checklist-release-complete.json` and the first
recovery receipt; `voo-claude-checklist-release-recovered-final.json` links the
immutable source-report hashes and passing results. The existing 1% HTML and
GL channel-delta thresholds were not relaxed. The earlier unrelated-height,
hidden-action and rotating-icon geometry failures remain in their original
reports. Loading layout now measures untransformed offsets while still checking
rotation, spacing and reduced motion. HTML uses the shared isolated-cache server.

Production is deployed through SSH la2. Index and 12 selected resources match
the build byte-for-byte; 83 actually loaded JS/CSS paths match SHA-256. Real
constraint midpoint/undo, phone Browser/editor separation, a 48px duplicate
action/undo, file-card midpoint and default advanced disclosure pass with no
page errors. The actual legacy redirect preserves the room and dummy fragment
without joining a room. Evidence: `/private/tmp/voo-claude-production-proof.json`
and `voo-claude-deployment-proof.json`. Nginx backup:
`/etc/nginx/voo-editor-sharing-backup-lJVyNn`; prior app backup:
`/srv/voo-run/editor-backups/db4a184b9bd712dbff87982ecd75a4b6a88ac826-20261101T014747Z`.
Initial production-probe assumptions (Escape-cleared selection and absent
versus explicit default constraints) were corrected in the probe, with original
logs retained; the application source did not change.

Private-workspace acceptance is deliberately partial: 120 related unit checks,
design lint (1427 files), ten restored suites after explicit startup retries,
and actual constraint/mobile/composer scenarios pass. Receipt:
`/private/tmp/voo-claude-primary-proof.json`. The 38 original draft snapshots
are hash-verified in
`/Volumes/TD/Projects/voo_design/.local-drafts/claude-checklist-2026-11-01.tar`.
This does not certify the entire dirty workspace or the private generic UI
audit/baseline collection. Native packages, physical devices, WebKit/IME, paid
services, live multi-peer networking and hardware performance remain unverified.


## Inspector SVG and full export entry

`inspector.selection-vector-export` restores SVG in the configured layer Export dropdown. SVG uses the shared selection exporter, retains the preset suffix, and omits raster scale and quality controls. More formats opens the existing export panel already set to the selected layers when a selection is available. This action does not change any preset. Presets are still opt-in. On macOS Tauri the shared media writer uses the native path picker and byte writer, including cancellation.

The parent `d519ad9f` was reproduced with only PNG, JPEG, and WebP. Chromium clicked the existing inspector dropdown, downloaded `Export rectangle-vector.svg`, verified a red vector rectangle in the file, and verified opening More formats retains the preset. Unit checks cover SVG preset normalization and Tauri save/cancel. Evidence: `/private/tmp/voo-inspector-export-baseline.log`, `/private/tmp/voo-inspector-export-browser.log`, and `/private/tmp/voo-inspector-export-units.log`. Native picker interaction, mobile layout and every layer/effect combination require separate evidence.

The existing inspector-controls suite stopped at the same brightness/contrast assertion on both baseline and candidate. The focused export regression also verifies the exact 80 × 60 PNG dimensions and the original @1x filename. The signed local bundle was replaced while the previous session remained open. Install evidence: `/private/tmp/voo-inspector-install.log`.


## Split parameter sliders and numeric inputs

`inspector.parameter-sliders` replaces the combined meter/field with a native range input at left and a compact editable numeric field at right. Existing slider-enabled controls share the component. Coverage includes adjustment, stroke tool, mask, brush, gradient, layer effects, opacity and timeline controls, plus the mobile opacity row. Coordinates and unbounded dimension fields remain numeric. Dragging previews changes; releasing commits once. Keyboard adjustments, numeric entry, and cancellation use the same value.

Parent `7ebbb92b` reproduced the missing separate slider on desktop opacity. Desktop Chromium verified the 141 px track and 47 px number input, live previews, keyboard changes, undo/redo, cancellation and timeline seek/playback in `/private/tmp/voo-parameter-sliders-browser.log`. The mobile opacity workflow passed at 390 px before moving its label above the track. The final layout was measured in a Chromium component fixture at 106 px for the track and 47 px for the input in `/private/tmp/voo-parameter-mobile-layout-final.log`. The full editor replay of that last layout did not finish opening its fixture. Native WebKit interactions, physical touch and effect-specific combinations remain unverified. Clean product revision `302aff88` passed the build and design checks. Unit verification reported the same 82 failures as the previous gate. Preview was held. The install record is `/private/tmp/voo-parameter-native-install.log`, and the gate report is `/private/tmp/voo-parameter-sliders-release.json`.


## First-visit guide and Pen overlay colors

`platform.onboarding-once` records the automatic guide display separately from workspace completion. A browser refresh before completing the guide does not reopen it. Existing completed configurations remain quiet even without a selected directory, and the existing manual guide event still opens it. Chromium acceptance is in `tests/e2e/onboarding-once.e2e.mjs` and `/private/tmp/voo-onboarding-once-browser.log`.

`vectors.pen-overlay-color` uses the existing purple accent for placed pen segments, the cursor preview and the curve while editing. Tool chrome is separate from the saved stroke; normal layer rendering and exports retain the configured stroke. The rendering unit tests and Chromium Canvas pixel comparison cover the white-to-purple regression. See `/private/tmp/voo-onboarding-pen-units.log` and `/private/tmp/voo-onboarding-pen-baseline.log`. Native input devices and all zoom levels remain unverified. The release report records the source revision in `/private/tmp/voo-onboarding-pen-release.json`.


<a id="onboarding-default-local-mode"></a>

## 2026-12-07 首次引导默认本地模式

`platform.onboarding-default-mode` 覆盖自动工作区引导与备用首次设置入口。没有已选模式时，两个入口都选中「本地模式」。已有选择在刷新后恢复，工作区引导优先读取会话草稿。进入引导时只展示默认选中状态，完成设置时走现有写入流程。

候选基线为 `e14b9904a41fbd60a325ce39106b74ee244dd09f`，[候选补丁](/private/tmp/voo-onboarding-local-mode-20261207/candidate.diff) SHA-256 为 `cc477e9879ac413360e5090e0b51b90da1d81ef142a861348f9f1c52b6ce11e2`。Mac 无界面 Chromium 在改前复现本地模式未选中，改后两个引导入口都通过，并验证明确选定的智能体模式和轻量模式跨刷新保留。66 项专项单测、模块目录检查、设计 lint 与构建通过。原生桌面未验收。[改前](/private/tmp/voo-onboarding-local-mode-20261207/browser-before.log) · [改后](/private/tmp/voo-onboarding-local-mode-20261207/browser-after.log) · [专项单测](/private/tmp/voo-onboarding-local-mode-20261207/target-unit-final.log)

全量单测 5,826 通过、3 失败、4 跳过。三项失败在基线定向复验中逐项重现，涉及本机图像服务探测、Unlimited-SVG 转发和仍指向已移除自动保存开关的设置测试。发布门禁停在单测，未推送或部署。[全量单测](/private/tmp/voo-onboarding-local-mode-20261207/unit-final.log) · [失败对照](/private/tmp/voo-onboarding-local-mode-20261207/failure-comparison.json)


<a id="version-history-opt-in"></a>

## 2026-12-07 版本历史开关

`documents.version-history-preference` 在「设置 → 常规 → 画布」加入默认关闭的「版本历史」。开启后可在历史面板保存命名版本并恢复。关闭时已有版本保留，操作历史与自动保存沿用原有逻辑。沿用项目打开流程修复了命名版本恢复时传入空文件的问题。

Mac 无界面 Chromium 验证默认关闭、设置启停、关闭后保留已存版本、命名版本恢复到原图形位置、刷新保留设置和操作历史入口。13 项相关单测、生产构建、设计 lint、模块目录检查通过。原生桌面待验。基线 `56b355cf6f779e5f7c45baa268a1b19503d7f95a`，候选文件清单 SHA-256 为 `c0f26b15888a18da5cdaca92d1035cd2197b72773b70554f64927daa24ef8172`。[候选清单](/private/tmp/voo-version-history-setting-20261207/candidate.json) · [浏览器回归](/private/tmp/voo-version-history-setting-20261207/browser-registered.log) · [相关单测](/private/tmp/voo-version-history-setting-20261207/target-unit.log)

候选全量单测 5,823 通过、8 失败、4 跳过，8 项失败在基线定向复验逐项重现。发布门禁未通过。[全量单测](/private/tmp/voo-version-history-setting-20261207/unit-final.log) · [基线失败对照](/private/tmp/voo-version-history-setting-20261207/comparison.json)
