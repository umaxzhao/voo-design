# Dogfooding QA: real user flows

日期: 2026-12-11 (worktree `voo-dogfood-qa`, branch `umaxzhao/voo-dogfood-qa`)
驱动方式: `tests/e2e/dogfood_flows.e2e.mjs` (Playwright + 仓库自带 Vite/CLI bridge harness)
环境: macOS, Node 24.22.3, headless Chromium (Playwright 1.65), viewport 1440×1000,
locale `en`, 文档 1200×800。

## 结论

- 流程总数: **15**，通过 **14**，失败 **1**（这是修复前的基线；修复后复跑 **15/15**，见文末“修复记录”）。
- 确认缺陷: **1** (Medium) - 建组时包围盒忽略子对象的旋转。
- 另有 **2** 个低优先级问题/限制（不计入 FAIL）: 重新编辑文本时全选；PSD 文本图层导入后为位图。

失败流程都只通过真实指针/键盘/菜单操作复现，测试只读 engine 状态做断言，不修改产品代码。

## 运行方法

```sh
npm ci
npm run copy:ort && npm run copy:canvaskit
node tests/e2e/dogfood_flows.e2e.mjs          # 流程表；失败时 exit code 1
npx vitest run tests/unit/dogfood_group_bounds.test.js   # 失败回归测试
```

harness 自己启动 Vite 和 CLI bridge，不需要外部 dev server；截图/导出文件写到
`mkdtemp` 的临时目录，运行时最后一行会打印路径。

## 流程表

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 1 | 新建文档 → 矩形/椭圆/路径/文本 → 选中 → 拖动 → 撤销/重做 | PASS | 4 个图层 kind 正确；拖动后 x/y 改变；`Cmd+Z` 回到原位，`Cmd+Shift+Z` 恢复；方向键微移 3px 后撤销/重做一致 |
| 1b | 二次编辑文本 → 撤销/重做 | PASS | 第二次编辑提交 `…1X23!`；撤销恢复 `…1X23`；重做恢复 `…1X23!`，节点未丢失 |
| 2 | 多选 → 建组 → 包围盒 = 子对象并集 → 取消分组 | PASS | group `(183,100,297,180)` = 未旋转子对象并集；ungroup 后两个子图层都保留 |
| 2b | **旋转子对象后建组 → 包围盒** | **FAIL** | group `(183,100,297,180)` vs 子对象 AABB 并集 `(183,61,316,219)`，见问题 1 |
| 2c | 选中组后方向键微移 | PASS | group + 两个子对象各移动 5px（没有二次位移） |
| 3 | 复制粘贴（同页）→ 撤销 → 新建第二页 → 粘贴 → 撤销 | PASS | 同页粘贴生成新 id；跨页粘贴到新页并保持尺寸；两次撤销都干净移除 |
| 3b | 复制/粘贴整个组 | PASS | 新组尺寸相同，两个子图层 id 都是新的且 `parentId` 指向新组 |
| 3c | 粘贴后撤销 → 选择集完整性 | PASS | 撤销后 selection 中没有已删除的 id (`dangling: []`)，编辑器仍响应后续按键 |
| 4 | 中英文混排输入 → 光标位置 → 退出编辑 | PASS | `"你好 VOO 世界 123"`；光标在末尾 13；左移两次到 11；插入 `X` 后值为 `"你好 VOO 世界 1X23"` 且光标在 12；Esc 提交且文本框已测量 (284×40) |
| 4b | 多行文本 / 空文本取消 | PASS | `"line one\n第二行"` 提交，高度增长；空文本 Esc 后没有留下空图层 |
| 5 | 导出 PNG 与 SVG | PASS | PNG IHDR 1200×800；矩形内部像素 `[212,212,212,255]`，背景透明；SVG 有 rect/ellipse/path/text 且 viewBox 正确 |
| 5b | 仅导出选中对象 (1×/2×) | PASS | 对话框标注 160×120 / 320×240，与 PNG IHDR 完全一致 |
| 5c | 旋转后的对象导出 SVG | PASS | `<rect … transform="rotate(30 267 220)"/>`，旋转没有丢失 |
| 5d | 旋转对象的选择区导出边界 | PASS | 2× 下 IHDR 397×368，覆盖旋转后的 AABB，标注与文件一致 |
| 6 | 导入 FIG/PSD 夹具 → 图层数与名字 | PASS | PSD: 5 个节点 `Frame, Artwork, Accent, Caption, Masked`；FIG: 8 个节点，含 `Card, Content, Accent, Badge, Heading, Triangle`，Heading 文本 `Design 1` |

## 问题清单（按严重度）

### 1. [Medium] 建组包围盒忽略子对象的旋转 - FAIL 2b

**影响**: 用户把一个旋转过的对象和另一个对象建组后，组的包围盒仍是未旋转矩形的并集。
组的盒子被用于选择框/控制点、对齐、吸附、组级导出边界等，旋转对象会超出组的盒子
（本案例上方超出约 39px），看起来像被裁掉或对不齐。

**最小复现**:
1. 新建文档，画一个矩形 (100,100 → 260,220) 和一个椭圆 (320,100 → 480,220)。
2. 选中椭圆，在属性面板 Rotation 输入 `45` 并回车。
3. Shift 多选矩形 + 椭圆，按 `Cmd+G`。

**证据** (engine 文档状态 + 图层行):

```json
{
  "group": { "x": 183, "y": 100, "width": 297, "height": 180 },
  "union": { "x": 182.99999999999994, "y": 61.005080403463076, "width": 315.99495447376904, "height": 218.994937035153 },
  "children": [
    { "kind": "rect",    "x": 183, "y": 160, "width": 160, "height": 120, "rotation": 0 },
    { "kind": "ellipse", "x": 320, "y": 100, "width": 160, "height": 120, "rotation": 45 }
  ]
}
```

组的盒子等于子对象**未旋转**盒子的并集；用 `nodeAABB()`（考虑 rotation/shear）算出的并集
在 y 方向从 100 扩展到 61，在 x 方向从 480 扩展到 499。

**原因定位**（只读代码，未改产品代码）: `src/canvas/editor/editor_engine_groups.js`
的 `groupSelection()` 用 `node.x / node.y / node.x + node.width` 计算盒子；只有
`frameSelection()` 分支才用 `nodeAABB()/combinedBounds()`。

**失败测试**: `tests/unit/dogfood_group_bounds.test.js`。当前红色:

```
- Expected: { x: 79.29, y: 79.29, width: 270.71, height: 141.42 }
+ Received: { x: 100,   y: 100,   width: 250,    height: 100 }
```

### 2. [Low, UX observation] 重新编辑文本时整层全选 - 来自 PASS 1b

双击已有文本图层进入编辑时，textarea 打开即 `select()` 全选（`start: 0, end: 14`）。
用户接着输入的第一个字符会替换整段文本，而不是插入到光标处；多数设计工具会把光标放在
点击位置（或选中一个词）。有撤销兜底，所以没有计为 FAIL，但这属于容易误伤内容的交互。

**证据**: `{"onOpen":{"value":"你好 VOO 世界 1X23","start":0,"end":14}}`
(`src/canvas/components/editor_text_overlay.jsx` 的 `useLayoutEffect` 无条件
`element.select()`。)

### 3. [Low, limitation] PSD 文本图层导入后是不可编辑的位图 - 来自 PASS 6

`poster-1.psd` 里的 `Caption` 文本层导入为 `kind: "image"`，`text` 为 `null`
（`{"kind":"image","name":"Caption","x":20,"y":60,"width":60,"height":16}`）。
当前 PSD 导入器只保留像素，不保留可编辑文本；名字和图层数正确，所以不计为 FAIL，
但用户会认为“文本导进来应该还能改”。

## 未发现问题的说明

- 测试本身也暴露过一个时序问题（切页后立刻按快捷键时，页面切换还没稳定），加入等待后
  可稳定通过；这是 harness 的时序，不是产品缺陷，未计入问题清单。
- `Content` 在 FIG 导入中出现两次是导入器为“组自身带填充”生成的背景子图层
  (`figma-scene-nodes.js`)，不是重复图层。

## 修复记录 (follow-up)

### 问题 1 - 已修复: 建组包围盒使用子对象 AABB

- 代码: `groupSelection()` 现在和 `frameSelection()` 一样使用
  `combinedBounds(units.map(nodeAABB))`，不再用未旋转的 x/y/width/height。
- **Before**: group `(183, 100, 297, 180)` vs child AABB union `(183, 61.005, 315.995, 218.995)`。
- **After**: group `(183, 61.01, 315.99, 218.99)` vs union `(183, 61.005, 315.995, 218.995)`
  （误差来自显示时的 2 位小数舍入）。
- 回归测试 `tests/unit/dogfood_group_bounds.test.js` 已从红变绿；group 相关 17 个文件 /
  164 个测试连跑两次全绿；undo/history 相关 9 个文件 / 58 个测试连跑两次全绿。
- 浏览器 dogfood harness 复跑: **15/15 flows PASS**（2b PASS）。

### 问题 2 - 已修复: 重新编辑文本不再整层全选

- `EditorTextOverlay` 打开时，空文本仍 select-all；已有文本改为把光标放到末尾
  (`initialTextCaret()`)，第一个按键是插入而不是替换整层。
- **Before**: `onOpen {start: 0, end: 14}`；**After**: `onOpen {start: 14, end: 14}`。
- 单测覆盖 `initialTextCaret()`（`tests/unit/editor_text_overlay.test.jsx`）；dogfood flow 1b
  增加了“光标必须是收拢的”断言；text/typography 相关 31 个文件 / 261 个测试全绿。

### 问题 3 - 保持为已知限制

PSD 文本图层仍以位图导入（`Caption` 为 `kind: "image"`、`text: null`），本次未改 PSD 导入器。

## 第二轮: 更多真实流程

同一 harness (`tests/e2e/dogfood_flows.e2e.mjs`) 扩展到 **21 个流程**: **20 PASS / 1 FAIL**。
新增流程:

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 7 | 布尔运算 union/subtract → 撤销 | PASS | union 结果为 path `(187, 99.96, 297, 180.04)`；`Cmd+Z` 后原始 rect/ellipse 按 id 恢复；subtract 同样通过 |
| 8 | 图片裁剪蒙版 (clipping mask) → 撤销 | PASS | 通过真实媒体选择器放入 PNG image `(520,340,160,120)`；在其上画 80×60 矩形并右键 Masks → Create clipping mask，矩形 `clipTo` = image id；撤销后 `clipTo` 移除 |
| 9 | 自动布局 添加/缩放/移除 | PASS | Layout = Horizontal 后两个子层横向排列（第二个 x = 第一个右边 + gap）；容器宽度 +140 后子层仍在盒内；移除后连按 3 次撤销恢复布局/宽度/无布局 |
| 10 | 文本样式 Bold/Italic/48px → 撤销 | PASS | 原始 `normal / italic:false / 32px` → 设置后 176×120；逐级撤销回 32px、非斜体、normal，节点未丢失 |
| 11 | 导出 PDF | PASS | `%PDF-` 头、`%%EOF` 尾、1 页；MediaBox `900×600 pt` = 1200×800 px（PDF 使用 72dpi 点，0.75 pt/px） |
| 12 | 多页 create/rename/reorder/delete → 撤销 | **FAIL** | 新建、重命名为 “Dogfood Renamed”、拖拽到首位、删除都成功；但删除后 `Cmd+Z` 不能恢复页面，见问题 4 |

### 问题 4 - [Medium] 页面操作不可撤销

**影响**: 删除页面（以及重命名/排序）后按 `Cmd+Z` 不会恢复，用户会永久丢失整页内容；
页面操作走的是 `src/store/design_store.js` 的普通 store mutation，没有进入
`undoStack`。

**最小复现**:
1. 打开页面切换器，点 “+ New page”。
2. 双击新页面名字改为 “Dogfood Renamed”。
3. 拖动该页到列表首位。
4. 点该页的 Delete page，然后按 `Cmd+Z`。

**证据**:

```
undo delete: deleting a page is not undoable with Cmd+Z:
before=["Design 1","Page 1"] after=["Design 1","Page 1"]
```

**失败测试**: `tests/unit/dogfood_page_undo.test.js`（`canUndo()` 在删除后仍为 false）。
后续确认该能力已在另一分支由 UI 线程实现（commits `bf0caba6`, `faa2a4ff`, `461977ef`）；本 base 上保留失败测试作为证据，不重复实现。

## 第三轮: 组件、评论、原型、裁剪、锁定/隐藏、相机恢复

同一 harness 扩展到 **27 个流程**: 初次运行 **24 PASS / 3 FAIL**（12、13、18）。
修复/复查后 **26 PASS / 1 FAIL**（只剩 flow 12；该能力已在另一分支实现，见问题 4）。
新增流程:

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 13 | 创建组件 + 实例 overrides | **FAIL → PASS** | 初次误报：`window.__vooEditor` 在多页模式下指向最后挂载的组件 master engine；host engine 在 `window.__vooEditors[focusedId]` 中且文档确有 `canvasInstance`。harness 修正读取后 PASS：master 页面 +1，override row 1 个，override 写入后撤销可恢复 |
| 14 | 评论 pin 添加 + 回复 | PASS | 点击画布 (300,650) 后 pin 落在 `(300, 650.0001)`；评论 `Dogfood comment`，回复 `Dogfood reply` 都写入 messages |
| 15 | 原型链接创建 | PASS | 画两个 Frame 后选中第一个，添加 interaction；`sourceId` = 选中 Frame，`targetId` = 另一个 Frame，`trigger: click`, `action: navigate`；撤销后 interactions 为空 |
| 16 | 图片裁剪 + 撤销 | PASS | 通过媒体选择器放入 160×120 PNG，按 C 进入图片裁剪（`isImageCrop: true`），拖角后 crop 变 96×72，Enter 后图层变 96×72 且带 `crop`；撤销恢复 160×120 且无 crop |
| 17 | 图层隐藏/锁定 + 撤销 | PASS | 隐藏后 `visible:false`，撤销恢复；锁定后 `locked:true`，撤销恢复，图层仍在 |
| 18 | 切页后 zoom/pan 恢复 | **FAIL → PASS** | 修复前：zoom `0.911`、camera `(234.875, 215.292)` → 切页回来 `0.583` / 另一页 camera。修复后（`5f79d049`）：camera 与 engine zoom 都精确恢复，见问题 6 |

### 问题 5 - 撤回: 不是产品缺陷（harness 读错了 engine）

复查结论：组件创建本身是正确的。`window.__vooEditor` 只是“最后挂载的 engine”的全局指针；
打开组件 master 页面后它指向 master engine（内容正好是原来的 rect），而 host 页面的 engine 在
`window.__vooEditors[focusedId]` 中，其文档确实包含 `canvasInstance`：

```
editorsById: { "Design 1": ["canvasInstance"], "Component 1": ["rect"] }
focusedEditorKinds: ["canvasInstance"]
```

harness 现在通过 `__focusedEngine()`（`__vooEditors[editingNodeId] ?? __vooEditor`）读取状态，
flow 13 PASS。初始的 FAIL 是测试误报，不是同步路径的产品缺陷。

### 问题 6 - [Low] 切页后页面 zoom 不恢复

**影响**: 在页面里用 Zoom in（或 ⌘+滚轮）放大到 0.911，切到另一页再回来，视图被重置为 fit 的 0.583。
页面引擎的 viewport 变化没有同步回 shared camera，切页时用的是旧 camera / 重新 fit。

**最小复现**:
1. 在页面 1 点两次底部 “Zoom in”（0.583 → 0.911）。
2. 打开页面切换器，点另一页，再点回页面 1。
3. 观察缩放回到 0.583。

**证据**:

```json
{"zoomed":{"zoom":0.9114583333333335,"panX":0,"panY":0},
 "restored":{"zoom":0.5833333333333334,"panX":0,"panY":0}}
```

说明: 在本 base 上，滚轮/空格拖拽的 pan 手势没有产生可测量的 viewport 或 camera 变化（shared camera 在 fit 状态被 clamp），因此 pan 恢复没有被单独验证；zoom 恢复已经可以稳定复现失败。

**当前失败测试**: harness 的 flow 13、18（以及已记录的 flow 12）会让 `node tests/e2e/dogfood_flows.e2e.mjs` 以 exit code 1 结束，并打印每个 FAIL 的证据。

### 问题 6 - 修复记录: 切页后恢复页面 zoom/pan

- **原因**: `focusEditorPage()` 已经把目标页的 camera 写回 `editorCamera`，但
  `use_editor_shared_camera` 的首次 fit effect 随后因为 page signature 变化又执行 `fitAll()`，
  把刚恢复的 camera 覆盖掉。
- **修复**: `focusEditorPage()` 在恢复已存在的 page camera 时设置
  `pendingEditorCameraRestore: true`，`cameraFitDecision()` 因此返回 `restore` 而不是 `fit`。
- **Before**: zoom/pan `{panX:234.875, panY:215.292, zoom:0.911}` → 切页回来 engine zoom `0.583`，
  store camera 仍是另一页的 `{panX:304, panY:230.667, zoom:0.583}`。
- **After**: 切页回来 `restoredCamera {panX:234.875, panY:215.292, zoom:0.911}`，
  engine zoom `0.911`。
- **测试**: `tests/unit/page_camera_restore.test.js`（修复前红、修复后绿）；harness flow 18 PASS
  （zoom 和 pan 都断言，pan 通过 space-drag 改变 shared camera 来测量）。

## 第四轮: SVG/PDF 内容、原型播放、评论 resolve、变量模式

同一 harness 扩展到 **32 个流程**: **31 PASS / 1 FAIL**（仅 flow 12，见问题 4），连续两次运行一致。
新增流程:

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 5e | SVG 导出内容检查 | PASS | 选中 rect+ellipse+text 导出: `<rect x="187" y="160" width="160" height="120" fill="#D4D4D4"/>`、`<ellipse cx="404" cy="160" rx="80" ry="60"/>`；多行文本按行保留为 `<tspan>`；没有 `<image>` 位图回退 |
| 11b | PDF 导出的页面结构 | PASS | 整页: 1 个 `/Type /Page`、`/Count 1`、`/Pages`、`/Contents`、xref、`%%EOF`，MediaBox `[0 0 900 600]` pt；选择区导出 MediaBox `[0 0 120 90]` pt = 160×120 px × 0.75 |
| 15b | 原型播放 | PASS | 建好链接后 Run prototype: 1 个 hotspot；点击前没有 Back，点击后 Back 出现（发生导航） |
| 14b | 评论 resolve / reopen | PASS | Resolve 后文档 `resolved: true`，列表显示 Resolved 徽标；Reopen 后 `resolved: false` |
| 19 | 变量与 mode 切换 | PASS | 新建 collection + Mode 变量 `Color 1`；Mode 下值改为 `#ff0000` 并绑定 → 图层 fill `#ff0000`；切回 Default → `#000000`；再切回 Mode → `#ff0000` |

说明: 变量/mode UI 在本版本存在（Variables 面板），不需要按 “if present” 跳过。
本轮没有发现新的产品缺陷，因此没有新增失败测试；flow 12 的失败保持原样，等待另一分支合入。

## 第五轮: 文本宽度模式、评论删除、组件变体

同一 harness 扩展到 **35 个流程**: 初次 **34 PASS / 1 FAIL**（13b），修复后 **35/35**。
（修复验证时有一次 flow 6 导入超时的偶发失败，重跑即通过；其余两次完整运行都是 35/35。）
新增流程:

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 4c | 文本 auto/fixed width 缩放 | PASS | 单行文本 605×40；切 Fixed width 并把文本框宽设为 120 后高度 280（自动换行）；切回 Auto width 恢复 605×40 |
| 14c | 评论删除 + 撤销 | PASS | 删除前 1 条；点击 Delete comment 后 0 条；`Cmd+Z` 恢复 1 条。注意：删除没有确认框（`confirmVisible:false`），靠撤销兜底 |
| 13b | 组件 variant 创建与切换 | **FAIL → PASS** | 修复前 master engine 有 `State=Default` / `State=Hover`，实例 State 下拉只有 `Default`。修复后下拉为 `Default`、`Hover`，切到 Hover 后实例 `sourceCanvasId` 改变，切回 Default 恢复 |

### 问题 7 - [Medium] master 页上的 variant 编辑没有同步到 store 的组件快照，实例看不到

**影响**: 用户在组件 master 页新增 variant 后，回到实例只能看到旧的 `Default`，无法切换；
variant 的编辑实际上只存在于 master 页的 engine 里。

**最小复现**:
1. 画一个 Frame 并在里面放一个矩形，选中 Frame，`Cmd+Alt+K` 创建组件。
2. 选中实例，点 “Edit shared master”。
3. 选中 master 的 Frame，在 Variants 里添加属性 `State`，值 `Default, Hover`。
4. 点 “Return to instance”，选中实例，打开 `State` 下拉。

**证据**:

```
options=["Default"]
masterEngineVariants=["State=Default","State=Hover"]
storeVariants=[]
```

即 master engine 有 2 个 variant，而 `node.data.editorDoc.components`（实例解析变体所用的 store 快照）仍是空的。
这一轮没有修复：需要把 master 页的组件文档变更写回 store（或让实例从 live master engine 解析），不是局部小改。

### 问题 7 - 已修复: master variant 编辑同步到 store，并被实例解析

根因有三层，都是小改动:

1. `VariantsSection` 在 master 上修改 variant 后只调用了 `engine.setDoc()`，没有写回 store 的
   `node.data.editorDoc`。现在属性/变体创建后会同步该 master 页面节点。
2. `createVariantDocument()` 会把当时的 canonical master 副本存进 `components[sourceId]`；
   `componentVariants()` 的展开顺序让这个旧副本覆盖了 live canonical source。现在 canonical
   source 最后展开（与其“canonical wins”的注释一致）。
3. `resolveCanvas()` 先扫描所有 engine 的 `components[sourceId]`，会拿到上面的旧副本；
   现在先看“就是该 source 的 live 页面”，再看其他 engine 的副本。

**Before**: 实例下拉 `["Default"]`（store master 无 variant）。
**After**: `options ["Default","Hover"]`，切换后 `sourceCanvasId` 从
`9c187db6…` 变为 `2fdceed4…`，再切回恢复。
**测试**: `canvas_component_variants` / `component_variants` / `variant_properties` 等 6 个文件、56 个测试全绿；
harness 两次完整运行 **35/35**。

## 第六轮: 画笔路径编辑、路径文字、裁剪+蒙版

同一 harness 扩展到 **38 个流程**: **38/38 PASS**，连续两次运行（每次都是全新的 Chromium profile，
没有持久化用户数据）。新增流程:

| # | 流程 | 结果 | 关键证据 |
|---|------|------|----------|
| 20 | 画笔路径编辑 | PASS | 画笔绘制 3 点路径；双击进入编辑，拖动锚点后坐标改变；点击线段中点插入第 4 个锚点；Esc 后连续撤销恢复锚点数与原始坐标 |
| 21 | 路径文字 | PASS | 选中 pen path，右键 Paths → Type on Path；生成的 text 层 `textPath.points` 有 3 个点；双击进入编辑，全选替换为 `Dogfood on path`；两次撤销先恢复默认文字再删除该层 |
| 22 | 图片裁剪 + 图层蒙版 | PASS | 160×120 PNG 裁剪为 104×78（带 `crop`）；随后加图层蒙版，`crop` 与 `maskId` 同时存在；撤销一次只移除蒙版（crop 保留），再撤销恢复 160×120 且无 crop |

说明: 早前的一次运行出现过 flow 6（FIG/PSD 导入）120s 超时，重跑即通过；这是已知的偶发
导入超时，不是本轮新增的产品缺陷，本轮没有新的失败测试。
