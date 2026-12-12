# Design editor interaction audit

### 2026-12-13 · 官网社区发现页

代码提交 `570a5385a9b0e4a716fe54013ed59d65575a5932`。在官网新增 `/discover/`，直接呈现应用社区同源数据：首 Tab 为 300 个设计风格，第二 Tab 为 351 个 UI 灵感和 API 当前返回的 24 个作品，CSS 瀑布流完整铺开；支持搜索、分类和中英切换。Chromium fixture 验证 Tab 顺序、完整展示、筛选、双语、封面缺失时的调色板预览和 390px 两列无溢出。设置 Skill 清单添加官方 [Motion Design Skill](https://github.com/LottieFiles/motion-design-skill) 可安装条目，并使用 LottieFiles 品牌图标；社区 Skill 卡改用 Skill 自身图标，未提供时使用通用图标而非作者头像。Skill 来源单测 200 项及社区 Skill UI 回归通过，模块登记无未映射路径、设计 lint 通过。官网本地部署后现场浏览器验证 300/375 张卡片；GitHub push 因本机无 gh CLI/写凭据失败，远端仍为 `90e02bf1`。API 分页外内容、真实登录态社区内容、Safari/真机及 Tauri 尚未覆盖。

### 2026-12-13 · Mixed inspiration feed

Base 9915b0a9, view 3fc001e357afeb080ebcbe5f268024b9b5ece865, gallery 976f88acf2628a0c1bae626a12058e1b9312c214. Previously two separate lists. Windows Chromium now verifies a single feed, alternating API and UI cards, no empty previews, saved UI filtering, pagination, dedicated 351-item UI collection and prompt handoff. Onyx Chapters search and dialog filled 1305 characters. Output/VOO-Create/Studio-Board evidence includes mixed-before.log, mixed-ui.log, mix-browser2.log, mix-final.log (214 tests), mix-lint.log and mix-build.log. First E2E assertion matched phone frames by background color and was replaced with an image check. Other browsers and Tauri not tested.

### 2026-12-13 · Community inspiration and prompt handoff

Base 9422ccf5. View 708490b06167348475ef9414a3b73e037ebca404, dashboard 00409693b32c5d40937fba2a762faf61e30dfc8c. The default feed omitted UI examples and showed nine empty built-in previews. Prompt selections opened documents. Regression evidence in Output/VOO-Create/Studio-Board (restore-before2.log, restore2-final.log, restore-e2e.log, restored-ui3.log, restore-text.log). Windows Chromium verified 351 UI examples in both views, 94 bold graphic matches, 24 API images decoded and 24 prompt values matched after textarea newline normalization, including a dialog selection. One style and a local multiline prompt also reached home. 214 tests passed across 28 files, module registration valid, design lint and Vite build passed. No cloud inference, generation, Tauri or cross-browser validation.

### 2026-12-13 · Community UI collection and brand preview

Windows Web, base 8891adeb, gallery 09335fdd, community view 4588096a, image prompt b5e5b16f. Local evidence in Studio-Board flow-final.log (179 tests in 24 files), carousel-check.log. UI Design opens 351 examples and Bold & Graphic filters 94. The Apple preview is 856px wide at a 1680px viewport. The use action is visible in the header. Vision provider tests use a stub, with no live submission. Mobile touch, other engines, full brand detail coverage and desktop remain unverified.

### 2026-12-12 · Community, instance descendants and model controls

Windows Web on c9eb3e4f with gallery a7aa950a, 3D controls 632f04ff and instance interactions 8c22d4e0. Local Studio-Board evidence in gallery-final.log (153 tests, 21 files), gallery-confirm.log (300 decoded WebPs across eight brand categories, six inspiration filters over 351 unique entries), model-before.log and model-after.log (rotation input widths 0/0/1 to 44/45/45 CSS pixels), drill.log (double-click, edit one of two navigation instances, reset). Earlier failures are retained in gallery-before.log and md-final.log. The contextual taskbar test now targets the existing quick action group and checks all four available image actions with its fixture.

Text, fill and visibility overrides are local to the selected instance. Structural changes require explicit master editing. Full Figma parity, arbitrary nested swaps, offline high-resolution brand detail images, other browsers and desktop clients have not been verified.

### 2026-12-12 · Instance alignment, selection and inspector

Windows Web on e8b101ff with instance content e79a0a7d, overrides 4f32f76f and selection 4f30299d. Before fixes, 3 alignment, 2 heading and 4 selection/override regressions failed. After fixes, 95 tests across 14 files passed, including mixed selections. In VYRA-Live, six label centers differed from their box centers by at most 0.003 CSS px horizontally. Navigation showed three 28px rows without overflow, five transparent headings, a purple selection and a successful edit/reset. Local evidence under Studio-Board in buttons-qa.log, voo-buttons.webm and purple-final.log. Not tested on desktop, with other browser engines or every locale.

### 2026-12-12 · Component labels and frame preview

Windows Web, base 18ce7bad, tested blobs bda4b29c (runner), 9e6ea6e9 (frame labels), f4c104b8 (serialization). The isolated VYRA-Live single-page import resolved all 12 instances from 6 embedded masters. Checked the purple filled collection icon and the hollow instance markup. In preview, switched to Deep Current, scrolled to 1100 and exited with Escape. Evidence in local Studio-Board logs qa-live.log, qa-single.log and live-final.log (45 assertions by test case across 9 files). Regression inputs include a missing source page and a non-square GLB.

Only frames carrying self-contained previewHtml run the sandboxed snapshot. Native edits do not regenerate it. Absent masters with no embedded copy, desktop clients and other browser engines remain unverified.

## Frame preview with component pages

On `bd682ee8`, the HTML fallback lost the page resolver during PNG export and threw EXPORT_COMPONENT_SOURCE_MISSING. Both regression cases failed before the fix. The runner now forwards the resolver through both entry points and contains rendering errors locally. Failed thumbnails no longer prevent the first snapshot write.

Runner blob `cc1d57fa0370a6c92a7edc585542c2fbfafc5830` passed the targeted suite. Local Output/VOO-Create/Studio-Board evidence includes preview-before.log, preview-final.log, qa-preview4.log and voo-preview.webm. Toolbar preview rendered the VYRA image, scrolled and returned to the editor. The error boundary rendered a white mark under a separate forced exception. Live scripting, prototype inspector navigation, recovery of dirty snapshots and desktop clients were not verified.

## GLB on a page with instances

On baseline `9f9f1578`, the mixed compositor skipped the GLB layer even though the model runtime produced 47,806 nontransparent pixels. `documents.glb-mixed-instances` routes model frames through the existing engine paint pass in stacking order. The regression in `tests/unit/model3d_insertion.test.js` failed on the baseline and passed with segmenter blob `28e02fc76c5ddd6582d24d838a1ba9a0d7c22d44`.

Windows Chromium evidence in the local Output/VOO-Create/Studio-Board directory includes glb-before.log, glb-after.log, glb-e2e-retry.log and voo-fixed.webm. Open VYRA-Studio.voo, select AXIS 01.glb and drag the orbit handle. The lens and temples change orientation while the component instances stay visible. The PBR suite checks materials separately. Desktop hosts, native mesh3d, undo and export parity remain unverified.

## Frame transform cursors

`selection.transforms` covers the rotation band outside each corner and the resize handle on it. Baseline `ebaa2e23` showed the upper-right arc turned 270° on a horizontal 220 × 72 Frame. The regression is retained in `tests/e2e/frame-cursor-checks.mjs` and the failing trace in `/private/tmp/voo-transform-cursors/baseline.log`.

A second reproduction in the built editor used New → Frame and hit the workspace background 14 px outside the upper-right handle on both axes. The free-canvas hit surface extended just 8 px beyond artwork. Selecting now adds the circular corner targets to that surface, including at negative world coordinates. Deselecting releases them. See `/private/tmp/voo-transform-cursors/{built-2.log,free-before.log,free-after.log}` for the reproduced miss and the four-corner regression.

The rotation arrow uses the upper-right bend shown in Figma’s [transform controls](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-alignment-rotation-position-and-dimensions). The other corners turn this bend by 90°, 180° and 270°. Both arrows use a 24 CSS px viewport, matching stroke weights and a centered hotspot. Actual pointer moves exercise the four corners of wide and tall Frames at 0°, 42° and −33°. The check reads the active cursor and measures its painted diameter at 50% alpha. A Shift-drag also checks that the cursor follows the displayed 60° rotation before release.

At 0°, 42° and −33° the respective rotation / resize diameters were 20.00 / 19.85, 19.92 / 19.24 and 19.72 / 19.65 CSS px. The per-corner measurements are in `/private/tmp/voo-transform-cursors/measured.log`. The release verifier records its exact revision and execution results in `/private/tmp/voo-transform-cursors/release.json`. The cursor measurement covers Chromium at device scale 1. Native pointer magnification, physical pen/touch and other browser engines remain unverified.

## Rotated Frame annotations

The `selection.frame-title-selection` and `compositing.selection-size-label` checks cover the outer Frame title and the dimensions of a selected Frame. The title sits at the transformed top-left corner. The chip follows the midpoint of the lower edge and keeps its gap in screen pixels. The renderer can place it on the opposite edge near the viewport boundary.

With baseline `2cbf5ce9`, the title was 90.35 CSS px away from its expected position at 42° (`/private/tmp/voo-frame-rotation/title-before.log`), and four chip rotation assertions failed (`/private/tmp/voo-frame-chip/before.log`). Chromium exercised clicking the title at 42°, −33°, 90° and 0°. In a separate live inspector drag, the title tracked 21°, 42° and −20° while the pointer was held. Linux X11 screen probes verified the chip at 42°/1× and −42°/0.5×. See `/private/tmp/voo-frame-rotation/{scrub.log,frame-x11-checked.log,release.json}` for the probes and the exact clean gate revision. Physical touch and packaged desktop hosts are unverified for this change.

## Pointer, Frame and workspace regressions · 2026-12-02

| Capability | Reproduction and regression |
| --- | --- |
| `selection.hit-testing` | A selected object followed by an empty-space click reached an undefined coordinate conversion. The move-gesture regression exercises rotated bounds, blank space and hidden or locked ancestry. The existing `qa3_roundtrip` browser flow also reproduced the exception. |
| `selection.shortcuts` | Pressing Alt over a sibling after moving the pointer reported the distances to the parent. The `frame-child-pointer` fixture measures the 68 px sibling gap. The cross-frame fixture checks key release, pointer exit and window blur. |
| `compositing.selection-size-label` | Ordinary selection hover and image painting displayed a width/height badge. The container selection tests distinguish them from active resize handles and shape creation. |
| Frame fit | Double-clicking a Frame handle could clip an off-grid child's right edge after rounding, and a former handle location of a hidden Frame could still resize it. The canvas double-click fixture checks pixel color at (221,84), hidden ancestry, selection and history. |
| `workspace.cold-start-new` | Clearing the workspace backdrop caused the top-level app to reference an undefined default. The title-bar fixture changes the backdrop, clears it, checks the neutral editor surface and continues drawing in the same document. |
| `documents.video-import` | The file picker and drop surface discarded supported video files. The video import fixture decodes a 96×64 WebM, exercises mixed image/video drop, undo and redo, inspects exported pixels and embedded HTML, and reopens the media from a portable project. A real Chromium video element verifies the minimum 1/16× rate survives source loading. Ownership tests cover delayed decode after a document switch. |
| SVG export and import | Saving three SVG fixtures back to SVG moved their gradient centers and damaged text or mask rendering. The round-trip suite now compares the rendered pixels of the reimported SVG. The definitions test checks the gradient transform, nested rectangular mask geometry and escaped font and text. |
| Settled camera rendering | A 67% zoom exposed a text mismatch when the cache rasterized on a canvas detached from the document. The camera test exercises inherited RTL direction, mixed text, a repeated cache hit and independent full repaints. The FPS report identifies Chromium's active driver. |

The pointer cases use Chromium mouse and keyboard input. Physical pen, OS shortcut interception and other GPU drivers remain separate contexts.

## Borderless application chrome · 2026-11-02

- Capability: `inspector.borderless-chrome`; latest explicit design decision supersedes the previous permission for panel/menu hairlines. Keep the existing large radii, neutral surfaces and editing behavior.
- Source review covers application title/shell, all inspector/property/tool sections, layer/resource lists, toolbar/quickbar, menus, pickers, workbench, settings, onboarding, Browser/Agent/support UI and light/mobile CSS. Remove decorative borders/dividers, default/hover rings, inset selection outlines and prompt/window gradient perimeters at their declarations rather than hiding everything behind a global reset.
- Functional boundaries are separate: real artwork and Frame strokes, canvas selection/crop/outpaint handles, gradient/SV handles, paint previews, hierarchy guides and progress shapes remain explicit local geometry. JSX `data-ui-guide` markers document these cases; an entire dialog/menu/panel cannot opt out. Codegen/imported artwork is excluded from application-style enforcement.
- Invariants: selection still has a distinct filled state; numeric focus changes its fill; black thumbnail fills remain black on a contrasting well. Blend and gradient changes reach the real engine and undo once; a 6px blue object stroke retains actual `#0000ff` sampled pixels. No document-format or persistence change.
- Browser matrix: `borderless-ui.e2e.mjs` scans visible HTML borders and perimeter shadows, including decorative `aria-hidden` elements. It covers 128 states: six selection types × four widths × two themes × two locales; 15 tool modes; numeric keyboard focus; blend/fill/mesh/effect/font/Auto Layout menus; four welcome states and all five settings categories. Source lint complements these states; it does not prove every reachable parameter combination.
- Failure chain preserved: `/private/tmp/voo-borderless-before/` records 25 visible chrome findings. `/private/tmp/voo-borderless-matrix.log` is a test-fixture font-button-name error. `/private/tmp/voo-borderless-matrix-fixed/` captures actual inherited `divide` borders in Settings; both Settings and workbench list declarations were repaired. `/private/tmp/voo-borderless-units.log` includes restricted-sandbox port/watch failures and obsolete outline assertions; `/private/tmp/voo-borderless-units-unrestricted.log` passes after environment/expectation correction.
- Target evidence: `/private/tmp/voo-borderless-final-target/` plus `.log`, `/private/tmp/voo-borderless-static-diff.json` (163 changed JS files, no introduced unused-variable/unreachable errors), new-file/changed shared-style formatting and design lint. Impeccable's 160-target scan reports one existing Inter `@font-face` warning, intentionally retained because it is a bundled document font, not a UI font change. Do not label that generic scan zero-findings.
- Clean execution: source `34892c37a3aa823bd3f8b53cbd3c79b363294735` passed **122/122** complete steps, including all 118 core browser suites and the 128-state borderless matrix, 4980 units passed / 4 historical skips, 609 test files passed / 3 skipped, 1481-file design lint and build. Evidence: `/private/tmp/voo-borderless-release-final.{json,log}`. CI `41390603361` separately passed actual Linux native-window checks. Ten standalone checks do not inherit the local complete gate. Subsequent receipt edits change documentation only.
- Hosted execution: deploy the same build to `la2` with rollback `/srv/voo-run/editor-backups/34892c37-20261102T050159Z`. Canonical HTML and 75 actually loaded JS/CSS assets match the verified build byte-for-byte. A real pointer-created rectangle retains blue stroke pixels; menu navigation does not move/delete it, changing blend undoes once, and actual editor/Settings/workbench scans find no decorative borders or rings. Root/prompt gradient perimeters are absent, keyboard feedback remains and page errors are zero. Receipt/screenshot: `/private/tmp/voo-borderless-production.{json,png,log}`.
- Limits: actual desktop installers, physical touch/IME, other browser engines, authenticated collaboration/provider states and every advanced option combination are not certified by this matrix. No paid image generation or desktop Release is performed.
- The first clean candidate `046d13084493cb233160d5f673ca4bb54ab6a71a` stopped at 87/122 steps: `inspector-controls` searched for a section by its removed `.border-t` style. Replace only that selector with a shared semantic section marker; retain the original spacing assertion and actual operations. The full inspector suite then passed (`/private/tmp/voo-borderless-inspector-semantic.log`). Foreground/background slots also use a check badge and scale instead of a selection ring, with actual pressed-state switching covered by the borderless matrix. Preserve `/private/tmp/voo-borderless-release.{json,log}` as incomplete, not a release pass; rerun the complete clean gate into `voo-borderless-release-final`.
- Follow-up real clicks caught a slot hit-test defect: the selected foreground badge/expanded pseudo-hit area intercepted the background button. Remove that overlapping pseudo-area, make the badge pointer-transparent and space the overlapping color circles so both centers work; retain exact colors and add pressed-state feedback. Failure screenshot: `/private/tmp/voo-borderless-semantic-stable/failure.png`. Two matrix reads also raced React's switch from object to background headers; screenshots show the normal background panel with zero page errors. Wait two actual animation frames after selection publication before querying its controls. `/private/tmp/voo-borderless-final-rerender/result.json` records all 128 checks passing after these corrections; original failed runs remain preserved.

## Inspector dropdown surfaces · 2026-11-02

- Capability: `inspector.control-hierarchy`, `inspector.menu-focus`, `selection.shortcuts`.
- Reproduction: the common inspector skin forced a 1px border on every select and font-family trigger. The browser failed its zero-border assertion, and opening a blend menu with ArrowDown also nudged the selected rectangle from Y=100 to Y=101. Two keyboard-target unit cases failed before the common ownership fix.
- Repair: remove only the inspector trigger border, retain the existing 12px corners and filled surfaces, and classify custom listboxes/triggers as non-text controls before global capture shortcuts run. Ctrl/Meta history remains available; the Layers navigation listbox stays outside this custom-choice rule.
- Actual browser checks: four selected types (shape, Frame, text, image), English/Chinese, light/dark and 1440/390px; inspect all rendered dropdown/font triggers, hover and pointer-open, keyboard open/Escape/focus, selected-node equality and Delete/Backspace isolation. Floating menu borders remain 1px; keyboard focus remains visible. Existing inspector suite separately covers 320/390/768/1440px, field commit/cancel/history, typography and unified fills.
- Evidence: `/private/tmp/voo-inspector-borders-reproduction/` plus `.log`, `/private/tmp/voo-dropdown-shortcuts-before.log`, `/private/tmp/voo-inspector-borders-fixed/` plus `.log`. An earlier baseline numeric Escape read failed before the new reproduction reached its target; retain `/private/tmp/voo-inspector-borders-before.log` without claiming it proved a border defect.
- Execution: clean source `e863e7f7969d09f7938e84b8028081b30be56141` passed all 121 release steps: 117 core browser suites, 4967 units passed / 4 historical skips, 608 test files passed / 3 skipped, 1481 design-checked files and build. Final Delete/Backspace assertions passed in that clean run. Raw receipt: `/private/tmp/voo-inspector-borders-release.{json,log}`. The four changed formatted source/test files passed Prettier; changed JS also passed unused-variable/unreachable checks. Impeccable's changed-CSS detector reported no findings.
- Production: deployed the same build to `la2`, preserving `/srv/voo-run/editor-backups/e863e7f7-20261102T033917Z`. Canonical HTML and 75 actually loaded JS/CSS assets were byte-identical to the verified build. The real hosted editor passed pointer drawing, borderless triggers, retained menu edge and keyboard focus, no artwork movement/deletion from menu keys, blend-mode mutation and one-step undo, with zero page errors. Receipt and screenshot: `/private/tmp/voo-inspector-borders-production.{json,png,log}`. CI run `41382933157` separately passed native Linux window checks. Follow-up receipt edits change documentation only.
- Limits: these representative states do not certify every dropdown option, native screen reader, physical touch/IME, other browser engines or signed desktop builds. No desktop publication in this task.

审查日期：2026-10-26。审查对象：当前本地设计编辑器，不是静态截图。

## 方法与边界

使用 `design:design-critique` 检查操作与面板的一致性，使用 `webapp-testing`
的“观察 → 操作 → 验证”流程执行页面测试，使用 `engineering:code-review`
追踪渲染、历史和持久化路径。浏览器操作使用当前环境要求的 CUA 接口。

结论分为“页面复现”“代码确认”“回归测试”。代码确认不等于已经完成所有浏览器、
格式和异常条件的实测。本次覆盖桌面 1280×720 和窄屏 390×844；未执行真实手机触屏、
软键盘、长时间压力测试、所有媒体格式及断网/存储满额测试。

审查期间共享工作区有并行的面板与智能体配置改动。本轮保留这些改动，提交只包含
本轮的图片绘制、多 Frame 恢复、回归测试和本报告。

## 本轮已修复

| ID | 问题与证据 | 修复与验收 |
| --- | --- | --- |
| F01 | 页面复现：导入 WebP 后图层缩略图正常，画布只有选框；控制台 `Workspace Skia draw failed / Failed to fetch`。图片缓存中的已解码资源与 GPU 再次获取 URL 是两条路径。 | 图片使用已有 Canvas2D 合成器直接绘制已解码资源，避免再次获取临时 URL。实测导入后可见，Frame 底色正常。 |
| F02 | 代码确认：图片填充、多重填充、蒙版、调整层等会让 `requiresCanvas2dMediaFallback` 拒绝 GPU 绘制，但自由画布没有挂载对应的 2D 内容层。一个不支持的文档还可能中断整个工作区绘制。 | GPU 保留 Frame，本 Frame 的兼容内容由独立 2D 层绘制；测试覆盖图片、多重填充、蒙版和视频的路由及 Frame 底色保留。尚未逐种格式做像素对照。 |
| F03 | 代码确认：兼容内容必须订阅引擎绘制事件，否则 React 未更新时会再次出现“选框移动、内容不动”，资源解码完成也可能不刷新。 | 内容层每次从实时文档获取节点；测试覆盖实时移动、节点撤销删除、订阅释放。页面验证图片拖动、撤销、尺寸输入、隐藏与显示。 |
| F04 | 页面复现：项目有两个 Frame，重开后仅显示一个，页码仍为 2/2。加载路径把 `editingNodeIds` 设为仅包含当前页。 | 恢复所有保存的 Frame，当前焦点独立保留；页面检查两个 Frame 均存在，测试检查页序与焦点。 |
| F19 | 页面复现：新建文字时输入框能显示，按 Escape 结束编辑后文字消失。代码确认 GPU font manager 在未注册字体时返回空段落，当前 host 没有字体注册调用。 | 文字与图片一样使用现有浏览器字体合成路径，避免编辑测量与最终画面使用两套字体。加入文字路由回归；GPU 字体加载与排版一致性仍需独立完善。 |

主要实现：`workspace-artwork-routing.js`、`editor_artwork_fallback.jsx`、
`use_skia_page.js`、`editor_page.jsx`、`design_store.js`。

## 待修复：数据可靠性优先

### F05 · P0 · 自动保存没有覆盖所有项目

- 证据：页面测试导入并移动图片后，刷新重开测试项目，图片未恢复。
- 代码确认：`use_draft_autosave.js` 对存在 `filePath` 的项目取消调度；
  `writeDraftSnapshot` 同样跳过；`findDraftEntry` 只匹配无路径且同名的最近条目。
- 影响：不能把“自动保存”作为所有项目共同的可靠承诺。
- 修复方向：区分“写入工作区文件”和“恢复草稿”，所有项目变更都进入可等待的持久化队列；
  用稳定项目 ID 匹配恢复记录。不能只延长等待时间或删除脏标记。
- 验收：新项目、浏览器工作区、本地授权目录、已有路径项目均在修改后重开恢复一致。

### F06 · P0 · 关闭前没有可靠刷新最后一笔修改

- 代码确认：草稿调度延迟 1500ms，卸载清理只 `cancel()`；标签关闭直接进入
  `closeDocument`，没有等待这条调度队列完成。
- 影响：即使其他自动保存条件满足，修改后立即关闭仍有丢失窗口。
- 修复方向：事务与项目绑定；关闭、切换和退出先 flush，失败保留项目并给出重试。
- 验收：输入最后一个字符后立即关闭、重新打开，最后一笔仍在；写入失败时不丢弃内存状态。

### F07 · P1 · Frame 位置、整体背景与对象历史没有统一

- 代码确认：`setEditorArtboardLayout`、`moveEditorArtboard` 直接更新 store，
  没有生成引擎历史；位置修改不统一设置 `isDirty`。
- 自动草稿 revision 只包含 `engineVersion` 与工作区颜色，独立的 Frame 位移未纳入。
- 影响：移动 Frame 后撤销、待保存状态和重开结果可能不一致；整体背景也没有统一历史。
- 修复方向：项目层事务覆盖 Frame 位置、页面结构和工作区颜色，一段拖动生成一条记录。
- 验收：拖动 → 撤销 → 重做 → 等待自动保存 → 重开，位置和颜色完全一致。

### F08 · P1 · 同名项目仍可能混淆恢复身份

- 代码确认：`findDraftEntry`、`openPathless` 都使用名称关联无路径条目。
- 影响：不同目录、模板副本中的同名项目不能可靠区分。
- 修复方向：持久化项目 ID、工作区文件 ID、草稿 ID 显式关联，名称仅供展示。
- 验收：两个同名项目各自修改后，重开均恢复自己的内容。

## 待修复：右侧面板必须与实际能力一致

### F09 · P1 · 顶层 Frame 的 Auto Layout 只改属性、不参与排版

- 代码确认：面板修改文档级 `autoLayout`；`reflowAutoLayout` 只遍历
  `doc.nodes` 中具有 `autoLayout` 的 group，文档本身没有参与。
- 影响：横向、纵向、间距等控件可以改变状态，但顶层 Frame 子对象可能不重新排版。
- 修复方向：顶层与嵌套 Frame 复用同一个排版入口，排版结果进入历史和保存。
- 验收：相同内容分别放入顶层/嵌套 Frame，设置相同布局得到相同相对位置。

### F10 · P1 · 顶层 Frame 的变换和外观属性不完整

- 代码确认：面板翻转写 `flipH/flipV`，文档 Frame 读取 `flipX/flipY`。
- Frame 代理没有统一提供 `shear`，Frame 场景描述不消费 `shear` 与 `blendMode`。
- Frame 旋转/透明度的背景绘制、子对象绘制与 DOM 交互框走不同路径，缺少统一的父变换。
- 影响：部分控件有值或按钮响应，但画面、子对象和命中范围可能不一致。
- 修复方向：统一 Frame 文档/节点适配器；未完整支持的属性不能作为正常可用控件展示。
- 验收：包含不对称图形和图片的 Frame，逐项修改旋转、斜切、翻转、透明度、混合模式，
  内容、选框、点击位置、撤销和导出一致。

### F11 · P1 · 取消裁剪没有贯通所有绘制层

- 代码确认：自由画布的 Frame stage 固定 `overflow-hidden`；Canvas2D 根页面也直接裁剪。
- 本轮兼容画布尺寸仍按 Frame stage 分配，不能据此宣称已支持所有溢出内容。
- 修复方向：区分 Frame 边界、内容边界、事件边界，兼容层也按内容范围绘制。
- 验收：图片跨出 Frame 四边，切换裁剪、拖动、缩放、重开，显示和命中一致。

### F12 · P1 · 预览与栅格导出还没有共用完整 Frame 描述

- 代码确认：Skia Frame 使用 `frameSceneFills`；Canvas2D 页面底色仍直接读取
  `backgroundColor`，没有完整消费 Frame 多重填充、隐藏填充、渐变、透明度与圆角状态。
- 影响：面板里设置的外观不能保证 PNG 等导出所见即所得。
- 修复方向：预览、兼容层、导出共用 Frame paint/clip/transform 描述。
- 验收：透明、隐藏填充、渐变、多重填充、圆角、描边逐项做预览/导出像素对照。

### F13 · P2 · 一次性动作仍有重复和无效入口

- 页面与代码确认：普通形状的翻转出现在快捷栏和右侧变换区；图片还有快捷操作与右侧图像工具。
- 审查期间的共享面板改动给顶层 Frame 显示了对齐行，但 `layoutSelection` 操作的是
  引擎已选节点，顶层 Frame 代理不等同于这些节点。需做能力检查，不能仅检查函数存在。
- 修复方向：一次性动作集中到快捷栏；右侧保留属性；显示规则使用统一的选择上下文与能力表。
- 验收：空白、顶层 Frame、嵌套 Frame、图片、文字、单选、多选、锁定状态逐一检查入口。

### F14 · P2 · 保存反馈与导出名称仍有歧义

- 页面确认：标签仍提示“未保存更改（Ctrl+S / ⌘S 保存）”，与用户要求的自动保存交互冲突。
- 代码确认：草稿保存结果没有对应统一的保存中/成功/失败状态。
- 顶部“导出”为项目 ZIP；右侧“导出”为图层图片格式，名称没有说明产物。
- 修复方向：保存状态绑定已持久化 revision，失败显示重试；区分项目快照与图片/矢量导出。

## 待修复：移动端与错误恢复

### F15 · P1 · 390px 下属性输入被挤压

- 页面复现：两个面板各约 175px 宽，右侧 W 输入框实际只有约 17.47px，当前值 300 显示不完整。
- 面板间约 12px 间距和圆角已保留，这部分符合既定要求。
- 修复方向：保留面板外形；窄面板内变换行改为纵向/两行布局，设置字段最小可读宽度，
  必要时单面板展开，不能让输入框无限收缩。
- 验收：390、540、768px 下 X/Y/W/H、比例锁、颜色、布局均可完整读取与编辑。

### F16 · P2 · 多个触控目标小于项目约定

- 代码确认：移动端顶栏最小 44px，快捷栏常规按钮约 28px；当前规则要求 48px 点击区域。
- 修复方向：视觉图标尺寸与点击热区分开，窄屏增加热区但不增加所有图标尺寸。
- 验收：真实触屏检查滚动、点击、长按、拖动互不抢占。

### F17 · P1 · 渲染失败反馈只在控制台

- 后续修复：GPU 加载中、初始化失败、绘制/尺寸更新异常、上下文丢失时，普通 Frame
  现已使用包含底色和所有对象的 Canvas2D 备用绘制，并隐藏失效的 GPU 表面。
  独立测试标签页阻断 CanvasKit 加载后，已验证两个 Frame、矩形拖动及工作区换色仍正常。
  以下可见的失败原因与重试交互尚待完善，因此此项不是全部完成。
- 页面复现：图片加载失败时只有日志和空白选框，没有可理解的失败状态。
- 代码确认：工作区 Skia 初始化/绘制失败主要 `console.warn`，没有完整的可见错误与重试路径。
- 修复方向：区分资源失败、解码中、渲染器不可用，保留已有画面并提供重试。
- 验收：无 WebGL、坏图片、失效 URL、网络失败分别显示可恢复状态，不把空白当成成功。

### F18 · P1 · 线上版本与验收版本没有可靠同步

- 前几轮 GitHub 构建成功，但部署 job 被跳过；直接 SSH 连接被服务器关闭。
- 用户线上界面因此仍可能保留已在本地修复的八点选框、拖动和图标问题。
- 修复方向：恢复部署配置与服务器连接，页面展示可核对的构建版本，发布后执行同一组冒烟验收。
- 验收：线上版本号匹配提交，图片导入与拖动、四角选框、多 Frame 重开均通过。

## 固定回归矩阵

| 流程 | 本轮验证 | 后续必须补齐 |
| --- | --- | --- |
| 导入真实图片 | WebP 文件导入、缩略图、画布内容 | PNG/JPEG/SVG、超大图片、坏文件 |
| 选择与拖动 | 图片直接选中、四角框、内容随动、拖动撤销 | 交叠、旋转、锁定、跨 Frame、触屏 |
| 文字 | 创建、输入、退出编辑；已发现退出后消失并补齐兼容绘制 | 中英文混排、字体加载、换行、富文本、导出对照 |
| 属性修改 | 图片 W 与比例联动，隐藏/显示 | Frame 父变换、混合、蒙版、所有填充种类 |
| 多 Frame | 重开后数量、页序、焦点保留 | 嵌套、虚拟化、重命名、删除重做 |
| 保存与恢复 | 已发现重开丢失本轮图片的失败流程 | 所有存储驱动、最后一笔 flush、失败重试 |
| 输出 | 已检查预览/导出路径差异 | PNG/JPEG/WebP/SVG 逐项像素或结构对照 |
| 响应式 | 1280×720、390×844，面板边距与字段宽度 | 540/768px、真实触屏、软键盘、横竖屏 |
| 错误恢复 | 记录图片 fetch 失败与空白表现 | 无 GPU、离线、额度满、权限撤销、资源重试 |

## 修复顺序与完成标准

先完成 F05–F08 的项目事务与保存可靠性，再统一 F09–F12 的 Frame 数据与绘制描述，
然后收敛 F13–F17 的面板入口、窄屏和失败反馈。F18 必须在对外宣称线上生效前解决。

本轮新增可执行回归覆盖绘制路由、实时兼容层更新、Frame 底色与多 Frame 恢复。
报告中的待修复项没有因为已列出建议就标记为完成；它们应按上述验收场景逐项关闭，
而不是继续等待用户截图发现。

额外环境观察：并行修改与热更新期间，界面曾显示 `editor.props.*` 等原始翻译键。
此现象尚未在冷启动生产构建中复测，暂不归因为稳定产品缺陷，也未计入上述问题数量。


## Fixed midpoint insertion — 2026-10-31

Capability: `vectors.midpoint-insertion`. Hover and pointer insertion share one
fixed t=0.5 target per adjacent anchor pair, including the closing edge.
Subdivision preserves the original cubic geometry; existing handles and anchors
keep pointer priority. Selection-mode artboard dragging yields to active path
editing. Insertion and any following drag commit once on release; cancelling
restores the pre-insertion points.

Evidence: `tests/unit/pen-midpoint-insertion.test.js` first reproduced five
failures on the former moving-target implementation. Its eight assertions cover
arbitrary-position rejection, fixed straight/curved targets, rotation/nonuniform
scale at 0.5/1/3 zoom, exact curve samples, closure, overlap and cancellation.
`tests/e2e/pen-midpoint-insertion.e2e.mjs` uses real Chromium mouse events to
verify preview coordinates, rejected off-midpoint clicks, insertion, selected
new anchor, and one-step undo/redo. The preview assertion reads the rendered
chrome target; it is not a pixel comparison. Retained artboard/anchor tests cover
existing gestures. The clean release report at `/tmp/voo-midpoint-release.json`
records the exact verified revision and execution status; only `complete: true`
with that revision is release evidence.

Scope remains partial: physical pen/touch input, signed Electron packages,
self-overlapping multi-contour imports, cold project reopen and render/export
pixel comparisons are not certified by this targeted scenario. Bend/cut tools
retain their own segment projections; this change restricts anchor insertion.

## Browser drawer visibility — 2026-10-31

Capability: `platform.browser-drawer`. The local browser feature from `ae4c11e`
and `e35b167` is integrated without their unrelated collaboration bootstrap.
The drawer now portals above the editor, follows the measured title-bar bottom,
and clamps its width to the viewport. The active toggle uses the VOO mint fill
and a black, plain window icon. Navigation controls wrap instead of overflowing.
The original large drawer is split into its view, controller and overlay hook;
visible controls/status labels support both languages and failed script calls
surface their errors. Escape closes the drawer, or cancels active picking first.

`tests/e2e/browser-drawer.e2e.mjs` reproduced the toolbar being covered before
the fix. It checks foreground hit testing, computed active colors, 1440/390px
bounds, Escape, close and reopen. Existing import and title-bar unit checks are
retained, with the browser button explicitly included in action assertions.
An isolated Electron smoke run at `/tmp/voo-browser-native-check.mjs` uses the
real webview and address bar, loads a controlled blank guest, checks reachable
chrome and close/reopen, and captures `/tmp/voo-browser-native-preview.png`.
The release loading regression caught the eager HTML parser pulling fonts and
scene variables into the welcome screen; conversion now loads only on import.
`editor-loading.e2e.mjs` retains that regression.
The clean release report `/tmp/voo-browser-release.json` records the exact source
revision and gate results; native evidence is a development-runtime check, not
certification of signed installers or every external website.

Remaining contexts: third-party iframe embedding policies, authenticated sites,
all DOM extraction/remote-navigation combinations, touch resizing, Windows/Linux
native webview composition, and signed packaging are not certified here.

## Modifier-drag path bending — 2026-10-31

Capability: `vectors.modifier-bend`. While editing a pen path in Select or Pen,
holding Cmd (macOS) or Ctrl (other platforms) and dragging a segment edge uses
the existing Bend operation. It reshapes the segment handles without inserting
an anchor; ordinary clicks and anchor drags retain their existing behavior.

Evidence: `tests/e2e/pen-midpoint-insertion.e2e.mjs` uses Chromium pointer and
keyboard events to verify Ctrl-drag changes the curve handles, preserves anchor
count, and undoes/redoes as one document operation. The same suite retains
midpoint insertion checks. This does not certify OS-level Cmd interception,
physical stylus/touch input or pixel/export parity.

## Error recovery visual integration — 2026-11-02

- Capability: `platform.error-recovery`; application-level React boundary only.
- Preserve existing localized recovery wording and error capture. Use the canonical VOO mark and shared buttons, neutral page surface, and one details entry. Copy diagnostics lives inside the collapsed details area. Explicit copy-button naming keeps its live feedback accessible.
- Entry/state assertions: a real child render exception reaches the actual boundary; two default actions; details toggle and sanitized clipboard report; actual reload navigation resets disclosure. Chinese and English are exercised.
- Visible/context assertions: 1440px, 768px and 390px layouts; long diagnostics do not cause horizontal page overflow; mobile actions are at least 48px high; keyboard focus is visible; light surface follows the theme. No document edits or history operations occur.
- Evidence: `tests/e2e/app-error-recovery.e2e.mjs`, mounted through `app-error-recovery-harness.jsx`. Targeted execution passed; screenshots `/private/tmp/voo-error-recovery-{desktop,390-details,light}.png`, log `/private/tmp/voo-error-recovery-browser-settled.log`. Clean revision `a7abc5b60cbd82e848d08aece1fc4b85af9aec62` passed all 106 release steps, including 4851 unit assertions (4 skipped) and 102 registered browser suites; `/private/tmp/voo-error-recovery-release-verified.json`. Eleven additional checks remain not-run. The subsequent receipt changes documentation only.
- Baseline reproduction: `/private/tmp/voo-error-recovery-baseline.log` fails the default-action assertion (3 versus 2). Earlier sandbox-limited and incomplete attempts remain recorded separately; `/private/tmp/voo-error-recovery-release-final.json` retains the unsettled theme-color failure and cancelled in-flight image suite. Waiting for the shared button color transition preserves the exact color assertion.
- Coverage remains partial: browser Chromium only; native crash/restart, actual draft recovery, clipboard denial, screen-reader hardware and other browsers are not certified. This change does not diagnose or fix the exception that originally triggered the user's screenshot.

- Current-main integration evidence: clean source `c1a30ae771527efc12765f75d01f3e32f2f4a4db` independently passed 119/119 steps, 4902 unit assertions (4 skipped) and 115 core browser suites with browser concurrency 1; nine standalone checks remain not-run. `/private/tmp/voo-error-recovery-integration-serial.json` and its `.log` retain the complete execution. The earlier parallel integration failure in `canvas-zoom-preview` is preserved in `/private/tmp/voo-error-recovery-integration-release.json`; its unchanged standalone assertions passed in `/private/tmp/voo-error-recovery-zoom-retry.log`. No zoom implementation or assertion was changed. Post-gate receipts change documentation only.

## Empty canvas initialization — 2026-11-02

Capability: `documents.empty-canvas`; shared store initialization, native page
promotion and workspace chrome. Baseline `f8f5b14b` automatically promoted empty
bounded pages into a Frame. The pre-open default page was also bounded, and the
workspace chrome drew an unrelated page-edge outline on unbounded roots.

- Empty legacy pages now become transparent unbounded roots with zero layers;
  New, initial standby state and native file loading share that operation.
- Nonempty legacy pages still promote their surface and retain ownership/paints.
  Explicit Frames, including empty ones saved by the user, remain unchanged.
  Previously saved default Frames cannot be distinguished from user Frames and
  are not heuristically deleted.
- Root chrome forwards real selection overlays but does not draw page bounds;
  bounded documents retain their page border. No UI controls or dependencies added.
- Original failures are retained: two empty-migration unit assertions, initial
  standby-state assertion, and root-outline assertion; actual browser cold New
  showed one layer, and the subsequent outline test found 3684 painted pixels.
- Targeted native picker checks cover cold New, empty single-page import,
  empty paged import, missing-scene fallback, existing empty root, ZIP export/
  reopen, later New, explicit existing Frame, and nonempty legacy ownership.
  Empty cases assert zero real layers/selection/Frame labels and zero overlay
  alpha pixels. Pixel assertions wait two animation frames, not a mocked renderer.
- An initial chained-import fixture hit the browser-native file-system picker
  unsupported by Playwright's filechooser event; use the actual Home import
  route. Versionless scene fixtures were rejected by native deserialization;
  valid v2 fixtures now include scene version/type/ID and await the target engine.
  These harness failures are kept separately from the original product failures.
- Exact clean source `308b2ab2e985b062f98a6ad28add91848e0f3e4e` passed **121/121** release steps, 117 core browser suites, 4962 units / 4 historical skips, 607 unit files / 3 skipped, build and 1481-file design lint. Twenty-nine task JS/JSX files passed semicolon/final-newline formatting checks. No functional assertions were skipped for this change. Ten standalone checks remain not-run locally; functional coverage remains partial.
- The same verified production artifact was deployed with the project script and a server rollback backup. Canonical HTML plus 7 entry/critical resources match local SHA-256. Real online New and native import checks passed with zero layers/selection/Frame labels/overlay pixels; explicit Frame and legacy content remain. 77 actually loaded distinct JS/CSS assets match the verified build, with zero page errors.
- [PR #93](https://github.com/umaxzhao/voo-design/pull/93), [source CI](https://github.com/umaxzhao/voo-design/actions/runs/41348044318). Raw gate, original failures, scripts and production byte receipts: `/tmp/voo-empty-canvas-*` and local artifact directory `/Users/tt/.codex/visualizations/2026/10/26/01a175a0-cb5b-7133-9850-c4a861a4b01d/empty-canvas/`. Later documentation receipts do not change this application/test source.
  The first full gate on `f9bf3204` retained four stale default-Frame assertions:
  empty-page cases now require zero nodes; workspace-paint persistence uses an
  explicit authored Frame and retains paint, reopen and nonmutation assertions.
  The next gate on `3dafd02f` passed units but retained an actual drawing failure:
  artwork-only hit regions left empty-space drags routed to background panning.
  Creation tools now receive the full pointer plane; Select/Hand retain their
  existing artwork/background routing. Unmodified `qa_flows` pointer assertions
  pass after repair. Frame-dependent browser cases author a Frame explicitly,
  rather than requiring New to supply one; no selection/paint assertions are removed.
  Actual OS dialogs, installed Electron, external services and other browser
  engines remain unverified. No desktop tag, installer or Release is issued.

Cold-reopen selection in the continuous-creation fixture now clicks the actual
layer-name button: a row-center click fell into the thumbnail/name gap after
removing one hierarchy level. The original failure is retained; target-engine
readiness and exact selected image ID are asserted before real arrow/undo input.
The full continuous-create/save/cold-reopen scenario then passed unchanged pixel,
geometry and history checks.

The `0a945ed6` full gate retained a cold-New drawing timeout. A diagnostic showed
engine tool `rect` while the hit plane still cached `select`: tool notifications
do not repaint the detached page engine. Refreshing through React alone still
raced immediate input in the `3300b000` gate. Final routing subscribes to tool
transitions synchronously, before deferred UI notification; subscribers are
removed by both artwork teardown and engine disposal. Ordinary selection and
Hand keep their previous artwork/background routing and picture caching.

A second pointer diagnostic found an unbounded root still admitted the old
artboard-body drag handler. Roots can no longer start that gesture; explicit
bounded artboards retain it. The unchanged QA pointer scenario, cold-New native
file scenario, and complete creation/save/cold-reopen flow all passed together
at three-browser concurrency after these repairs. Units assert synchronous
notification, unchanged-mode deduplication, unsubscribe/disposal, invalid
subscriptions, and both empty/populated root gesture ownership. The final gate above
certifies only its recorded source; preceding failed reports remain retained
rather than rewritten as passes.

## Frame zoom bounds and panel reveal behavior · 2026-12-13

- Defect reproduced in the Windows Chromium editor: mixed 2D layer surfaces were sized from the visible viewport, and the canvas resize helper applied the same viewport cap to Frame-local canvases. When a Frame exceeded the window, its background and layer content were clipped at viewport bounds.
- Fix: size mixed 2D passes from their parent Frame surface; pass explicit Frame dimensions through the render path and bypass the window-size cap only for those local surfaces. Keep hard canvas pixel limits. Free-page background now fills its local stage.
- Regression evidence: `tests/e2e/canvas-zoom-preview.e2e.mjs` passed at the current working tree; 24 preview samples, positional spread 0.2614 document px, unchanged settled pixels. Mixed layer surfaces match the Frame surface dimensions and background fills the stage.
- Panel behavior: `tests/e2e/hide-panels.e2e.mjs` passed. Tab hides both panels from the canvas; the inset 8px reveal rails have no shadow and hovering reveals panels without a click. Menu toggle remains available.
- `npm run lint:design` passed (1758 files); `node scripts/editor-checks.mjs --check` passed (13 modules, 242 features, 338 browser suites, 31 additional checks). `node scripts/editor-checks.mjs --changed --json` selected 12 modules, no unmapped paths, fullReleaseRequired=false; functional coverage remains partial.
- This is local Windows Chromium evidence only. Tauri clients, other browser engines, physical input devices, and full release suites are not certified by these checks.
