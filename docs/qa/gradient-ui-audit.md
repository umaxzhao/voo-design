# VOO 界面核查与 SVG 渐变回归

基线为 `origin/release/consolidate-3` 的 `75c3d4a50eda12ce3e49ceae23791e5d0a254692`。生产修复和回归提交为 `1580a5800543bfa40a4550319cf984a8fe05a5d7`。机器为 macOS arm64、Node 24.22.3、Playwright Chromium。使用新浏览器配置、随机回环端口、合成矩形，主流程关闭 MCP 并限制页面请求到回环地址。桌面宽度指 Web 视口。

## 分母和入口

40 个场景中，24 个实测通过，4 个仅代码可达，1 个既有套件失败，2 个依赖外部条件，9 个未测。第 08、09 行记录两个生产缺陷的修复前后结果。第 17、18 行原有测试分别等待旧的 `Format` 名称和无选图时不显示的橡皮菜单，两轮都超时。提交 `17bf9563ef47245badb0a535e0dece1ec995afff` 改为检查包含当前格式的名称，并先插入合成图片再验证菜单及清空选区的结果。未更改键盘焦点、登录引导、设计系统或原生行为。

`src/App.jsx` 按 `welcomeOpen`、`activeDocumentId`、`browserDrawerOpen` 和移动端分屏状态切换界面。`src/app_title_bar.jsx` 提供文件入口。`src/canvas/editor/command_table/definitions.js` 有 41 个定义，`src/canvas/commands/command_registry.js` 过滤命令并合并 `use_editor_palette_actions.js` 的动作。选中矩形时命令面板渲染 69 个选项。命令定义与面板选项有交集。

`npm run check:modules` 读出 13 模块、204 个能力组、330 个注册浏览器套件和 31 个附加检查。本次没有执行全量套件。以下三个口径分开统计。

- 主流程输出的 JSON 逐项列出命令 ID 及 10 个界面状态下的 431 次控件出现。两轮 JSON 相同。选择有布局框且可见的 button、input、select、textarea 及 menuitem、option、tab，记录角色、标签及禁用状态。此口径允许同一控件在不同状态重复，包含滚动区内的控件，遗漏纯画布手柄和其他未打开的浮层。
- `welcome` 31、`empty` 53、`export` 18、`rectangle` 127、`effects` 78、`palette` 71、`layerMenu` 9、`canvasMenu` 6、`settings` 22、`narrow` 16。`palette` 含搜索及关闭。`effects` 含搜索、关闭、预设以及同名的不同项目。未列入实测行的控件一律不计通过。
- 下表按任务场景分组。一行算一个场景。表中 W 对应 `tests/e2e/gradient-workflow.e2e.mjs`，其余代号见复核命令。代码可达只表示已找到处理路径。外部项需要额外环境或资源。缺陷列记录修复前结果，修复后通过的场景只计一次。

|编号|前提、入口和动作|实际结果或待查内容|证据|状态|
|---|---|---|---|---|
|01|首次欢迎页，导入后取消，再点 New File|取消时无编辑器，随后建立可绘制文件|W welcome、empty|实测|
|02|空文件，顶部 Export|Selected layers 禁用，Cancel 后可绘制|W export|实测|
|03|空文件按 R，在画布拖 240×140 屏幕像素|生成 rect，后续导出为 411×240 文档像素|W rectangle|实测|
|04|选中矩形，Corner radius 输入 19 并提交|节点及重开结果均为 19|W cornerRadius|实测|
|05|Fill → Gradient，点 Select，拖中点 52×28|位置 x 不变，渐变记录端点 36.31%、34.64%、107.02%、105.36%|W edited|实测|
|06|工具栏 Undo、Redo|分别恢复原始、编辑后填充串|W before、edited|实测|
|07|顶部 Export → Selected layers → PNG|下载文件能解码，四点灰度 212、221、226、234|W sampleExport|实测|
|08|同一选区导出 SVG，在浏览器解码|缺陷曾为 219、234、232、248，修复后四点 RGBA 均与 PNG 相同|W sampleExport|实测|
|09|将下载的 SVG 交给项目解析器|缺陷曾仅余角度，修复后几何与源填充一致。未走 SVG 文件选择器|W、svg_defs_import|实测|
|10|属性 Add effect 搜索 Drop shadow|启用阴影，重开保留颜色、偏移、模糊和不透明度，加载器补默认 spread 0|W effects|实测|
|11|命令面板搜索 portable .zip snapshot|下载 ZIP 后全新浏览器用标题栏导入，矩形尺寸、填充栈、圆角和阴影相符|W palette、Cold ZIP import|实测|
|12|等待自动保存，读取工作区 Design1.voo，刷新后点同名文件|解码字节及重开后均保留渐变、圆角和阴影，出现恢复提示时按 Escape|W Workspace bytes decoded|实测|
|13|冷导入后右键 Rectangle 1 → Duplicate，再撤销|节点数 1→2→1|W layerMenu|实测|
|14|空白处右键 → Select all|选中 ID 与重开节点相同|W canvasMenu|实测|
|15|Settings → General → Show rulers|顶部标尺由不可见变可见|W settings|实测|
|16|390×844 顶栏 More → Export → Cancel|真实导出弹窗打开并关闭，未在窄屏下载|W narrow|实测|
|17|有矩形，属性导出 PNG、SVG 并进入更多格式|PNG 80×60，SVG 有红色 rect，预设与选区保留|I|实测|
|18|工具栏悬停 Select、Healing、Eraser，再选择 Eraser|菜单开合，橡皮工具激活|T|实测|
|19|选中图像时打开 Eraser 菜单，再清除选区|Remove Background 随菜单消失，文档不变，未执行模型推理|T|实测|
|20|欢迎侧栏从 1440 改到 390，打开抽屉|条目与宽屏一致，抽屉位于边框内|D|实测|
|21|调整桌面属性不透明度滑杆，取消拖动和数字输入|预览与数字同步，取消后恢复|S|实测|
|22|390px Tools → 属性 → Opacity 输入 37|检查节点和滑杆值|S|实测|
|23|图层名设空白、超长、重复和特殊字符，再撤销|空名清除、长度上限 128、重复名保留、首尾空格去除，撤销还原|L|实测|
|24|将桌面属性套件切到 390px，选择 audit-rect|两轮在 inspector-dropdown-surfaces.mjs:76 失败，旧属性面板无可见下拉框。当前入口是 mobile-tools-toggle 与 mobile-edit-properties。该套件后续对齐、布局、图层操作和多语言组合均未验，需单独迁移|P|缺陷|
|25|390px 导出面板遍历格式并关闭|检查面板边界和可达性，未逐格式验产物|N|实测|
|26|已有工作区项目，欢迎页列表、星标、重命名及回收站|文件集合和菜单绑定回调，待验证磁盘与恢复|welcome_file_collection.jsx、welcome_file_context_menu.jsx|代码可达|
|27|选中图层，右键置顶、置底、栅格化、转路径、删除|已定位按钮与处理函数，待核对顺序、像素和撤销|editor_layer_context_menu.jsx|代码可达|
|28|画布右键复制画布、删除画布、导入媒体、导出代码、快捷键|已定位菜单回调，待逐项验结果|editor_context_menu.jsx|代码可达|
|29|有选区，命令面板翻转、布尔运算、组件、网格、标尺及缩放|已定位引擎回调，未从命令面板逐项执行|palette_actions.js、use_editor_palette_actions.js|代码可达|
|30|设置，语言、主题、版本记录、快捷键|仅检查入口，未验证设置持久化|W settings|未测|
|31|效果选择器，除 Drop shadow 外各项及组合|未比对舞台、保存与导出|W effects|未测|
|32|JPEG、WebP、PSD、PDF、FIG、视频、HTML ZIP 和倍率|仅查到入口，未验这些格式的产物|W export|未测|
|33|导入坏文件、磁盘写满、权限拒绝、崩溃恢复按钮|本轮只覆盖取消、无选区和无图层，未模拟这些错误|W、T|未测|
|34|画笔、文字、钢笔、蒙版、时间线、页面和移动工具抽屉|尚未逐项创建、编辑和重开|W empty、rectangle、narrow|未测|
|35|跨文档粘贴、图层手势、原生性能|独立分支负责，未计通过|分工边界|未测|
|36|macOS 原生壳、Windows、Linux、Firefox、WebKit、真机触控|未运行这些平台|本机仅 Chromium|未测|
|37|社区、分享、登录、远端服务、Agent 生成、模型下载|需账号、网络或模型，未发起请求验证|W welcome、settings|外部|
|38|桌面目录选择、Rescan、系统文件关联、原生菜单|需桌面宿主与隔离目录，未接触真实文件|W settings、src/App.jsx|外部|
|39|欢迎页 Figma、Browser、截图重建、参考图|仅记录入口，未走转换流程|W welcome|未测|
|40|非等比任意路径、文字渐变描边、任意 SVG 旋转或斜切变换|仅检查不同宽高比的定义分离与描边引用，未验这些像素|fill-paint-values|未测|

## 复核

在已安装项目依赖和 Playwright Chromium 的独立工作区执行。每个浏览器套件单独选择随机回环端口。将 `VOO_UI_INVENTORY` 指向自己的输出文件，避免覆盖其他验收证据。

```sh
set -eu
export TMPDIR="$PWD/node_modules/.astra-ui"
mkdir -p "$TMPDIR"
for pass in 1 2; do
  npm run check:modules
  node_modules/.bin/vitest run --maxWorkers=1 --minWorkers=1 tests/unit/svg_defs_import.test.js tests/unit/fill-paint-values.test.js tests/unit/fill_none_and_svg_fidelity.test.js tests/unit/export_quality.test.js tests/unit/svg_nested_viewbox.test.js
  VOO_UI_INVENTORY="$TMPDIR/inventory-$pass.json" node tests/e2e/gradient-workflow.e2e.mjs
  node tests/e2e/gradient-shape-svg-export.e2e.mjs
done
for pass in 1 2; do
  export VOO_BROWSER_EVIDENCE_DIR="$TMPDIR/extra-$pass"
  # I, T, D, S, L, N
  for suite in inspector-export-formats toolbar-hover-menu welcome-sidebar-drawer-parity parameter-sliders layer-rename-inputs export-dialog-narrow; do
    node "tests/e2e/$suite.e2e.mjs"
  done
done
# P 单独复现第 24 行的旧面板定位失败
node tests/e2e/ui-inspector-interaction.e2e.mjs
```

两轮主流程均通过模块注册检查、5 个文件的 113 项单测、W 和原有 `gradient-shape-svg-export`。每轮输出的 PNG 与 SVG 四点灰度依次为 212、221、226、234，alpha 均为 255。两次冷导入均从下载字节重建文档。旁路套件 P 两轮停在同一条断言，失败截图位于对应 `VOO_BROWSER_EVIDENCE_DIR/voo-ui-inspector/failure.png`。

在基线上仅应用新测试即可复现第 08 行。先应用导出变更再运行 `svg_defs_import.test.js` 可单独复现第 09 行。导入器保留有正向缩放且使用对象边界坐标的线性渐变端点，未扩展用户空间单位、旋转和斜切。
