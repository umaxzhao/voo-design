# 格式导入/导出往返完整性 QA

范围：仓库自带 FIG / PSD / SVG 夹具的“导入 → 导出回原格式 → 再导入”数据完整性。未涉及大文档、并发或存储。

## 方法

- 每个格式使用 `tests/fixtures/roundtrip/` 的全部 3 个夹具。
- 导入使用产品导入器：`importFigFile`、`psdBytesToVooFile`、`svgBytesToVooFile`。
- 导出使用产品写入器：
  - FIG：`createFigmaExportTemplate(figSource)` → `buildFigContainer()` → `serializeFigArchive()`；
  - PSD：`buildPsd()` → `encodePsd()`（测试渲染器为每个图层提供像素，并在节点有 mask 时提供 maskData）；
  - SVG：`documentToSvg()`。
- 再导入仍使用同一个导入器，比较：图层数、名称多重集、文本多重集、样式投影多重集、图片资产数量/引用/PNG 尺寸。

比较前会折叠**语义等价**的表示差异：十六进制颜色大小写、字体名引号、`fontWeight: "normal"` 与 `400`。
这些不是数据丢失；原始值的差异会在下表中注明。

## 结果表（每格式 3 个夹具，数值一致）

| 格式 | 图层数 | 名称 | 文本 | 样式（归一化后） | 图片资产 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| FIG | 8 → 8 | 8/8 | 1/1 | 8/8 | 0 → 0 | **PASS** |
| PSD | 4 → 4 | 4/4 | 0/0（导入时文字层已栅格化为图片） | 4/4 | 4 → 4，引用全部可解析，PNG 尺寸一致 | **PASS** |
| SVG | 5 → 5 | 5/5 | 1/1 | 5/5 | 0 → 0 | **PASS**（布尔组已重建） |

### SVG 结果

- 图层数 5 → 5：clipPath 只定义一次、只被一个 `<g clip-path>` 引用，`clipTo` 仍指向同一个裁剪基座；
- `boolean` 节点重开后仍是 `boolean`，`operation: subtract`，且 `sources.length >= 2`；
- 文本样式仅存在等价差异（字体名引号、`normal`/`400`），归一化后 5/5 匹配；名称与文本内容完整保留；
- 对这三个夹具，`svgSaveLosses()` 返回 `[]`（确实无损），不再有静默损失。

## SVG 损失告警（本次修复）

`svgSaveLosses()` 只对**无法保留身份**的布尔图层报告 `svg.save.lossBoolean`：

- 任何布尔图层（不再要求 `maskBase`）只要合并 outline 至少有两个环且包含关系是一棵森林，
  就会被打上完整的 `data-voo-boolean` 操作序列并在重开时重建，不再告警；
- 仍告警的是无法表达为布尔链的情况：合并结果不足两个环（单个轮廓或空），或环的包含
  关系成环（重合/交叉轮廓，无法构成包含树，导入时保留为 path）；
- 原先的 `svg.save.lossMaskGroup` 已移除：clip 引用去重且布尔组可重建后，没有对应的真实损失。

测试在合成文档上断言“不可保留的布尔会告警、普通 clip 组不告警”，并在真实
`graphic-*.svg` 夹具、合成的嵌套 even-odd 夹具、普通布尔与嵌套布尔 mask 基座上断言 `[]`。

## 导出保留尝试

第一次尝试（拆分合并路径）未保留。本轮有界重试改为在导出侧**合并 clip 引用**：

- 同一个 clipPath 只在 `<defs>` 中定义一次，并且只被一个外层 `<g clip-path>` 引用；
- mask 内部不再重复同一个 clip（`skipClipId`），mask 只负责遮罩内容；
- 被遮罩的图层仍通过 mask 应用，`clipTo` 在重开后保留在布尔子节点上；
- 重开图层数 5 → 5，clip 基座只有一个。

结果：图层数与 `clipTo` 已往返一致；布尔节点仍退化为 path，因此保留 `svg.save.lossBoolean`
告警和对应的 `it.fails`。

随后的布尔身份重试成功：

- 合并 outline 额外写出 `data-voo-boolean="<operation,...>"`（非标准属性，其他消费者会忽略），
  例如两环 subtract 为 `subtract`，外层-孔-岛的嵌套为 `subtract,union`；
- 环按包含树的前序排列（父环、它的孔、孔里的岛，再下一个兄弟），因此左结合的布尔链
  与 even-odd 填充完全等价；只按深度排序会把兄弟孔交错进来，导致孔被 union 成实心；
- 导入器识别该属性，把 path 的各个子路径环拆成 pen source，按序列用 `createBooleanNode`
  逐级重建布尔组，outline 不变；缺少序列项时按环的嵌套深度奇偶回退；
- 重开后 `kind: boolean`、`operation` 为链的最后一步、`sources >= 2`，`clipTo` 与图层数均保持。
  两环用例、嵌套用例、普通布尔与嵌套布尔 mask 基座都是普通通过测试。
- 标记不再要求 `maskBase`：mask/clip 基座是布尔时（如 `graphic-*.svg` 的 luminance mask），
  标签写在 `<mask>` 内的 path 上，重开仍是布尔 mask 基座；普通布尔图层也能保留布尔身份。
- 仍不能往返的是**来源树**：重开得到的是 pen 环组成的布尔链，原来的文字/图片/分组来源
  不会还原（外观保持，可编辑性丢失）。单环/空 outline 与包含关系成环的 outline 仍以 path
  导出并保留告警。

## 失败测试

`tests/unit/format_roundtrip_qa.test.js` 中每个 SVG 夹具有三个普通通过用例：内容字段、
单一 clip 基座与 `clipTo`、布尔 kind/operation/sources。已无 `it.fails`；FIG/PSD 的无损断言
同样是普通通过用例。

## 平凡映射 bug

首次测量时 PSD 的 mask 资产 4 → 3 是测试渲染器没有提供 `maskData` 造成的夹具缺口，补齐后 4 → 4；
颜色大小写与字重差异属于表示归一化，不是产品缺陷。SVG 的 clip 重复引用通过导出侧分组修正
（`editor_svg.js` / `svg-mask-references.js`）；布尔身份通过非标准 `data-voo-boolean` 属性
（`svg-boolean.js`）与导入器重建（`editor_svg_import.js`）兼容地保留。

## 两次运行结果（连续）

```
RUN 1: ✓ tests/unit/path_boolean_engine.test.js (14 tests) 5ms
       ✓ tests/unit/boolean_engine_e2e.test.js (68 tests) 33ms
       ✓ tests/unit/path_boolean_topological_invariants.test.js (27 tests) 39ms
       ✓ tests/unit/challenger_m1_boolean_stress.test.js (22 tests) 70ms
       ✓ tests/unit/svg_defs_import.test.js (9 tests) 12ms
       ✓ tests/unit/boolean-resize.test.js (15 tests) 12ms
       ✓ tests/unit/svg_document_io.test.js (9 tests) 6ms
       ✓ tests/unit/svg-scene-raster.test.js (3 tests) 4ms
       ✓ tests/unit/boolean-outline.test.js (15 tests) 8ms
       ✓ tests/unit/container-opacity.test.js (8 tests) 18ms
       ✓ tests/unit/path-boolean-contract.test.js (8 tests) 6ms
       ✓ tests/unit/format_roundtrip_qa.test.js (20 tests) 122ms
       ✓ tests/unit/stroke-paint-consistency.test.js (9 tests) 9ms
       ✓ tests/unit/fill_none_and_svg_fidelity.test.js (11 tests) 10ms
       ✓ tests/unit/roundtrip.test.js (16 tests) 72ms
       Test Files 15 passed (15) | Tests 254 passed (254) | Duration 1.10s

RUN 2: ✓ tests/unit/path_boolean_engine.test.js (14 tests) 5ms
       ✓ tests/unit/boolean_engine_e2e.test.js (68 tests) 34ms
       ✓ tests/unit/path_boolean_topological_invariants.test.js (27 tests) 41ms
       ✓ tests/unit/challenger_m1_boolean_stress.test.js (22 tests) 94ms
       ✓ tests/unit/svg_document_io.test.js (9 tests) 7ms
       ✓ tests/unit/svg_defs_import.test.js (9 tests) 13ms
       ✓ tests/unit/boolean-resize.test.js (15 tests) 14ms
       ✓ tests/unit/svg-scene-raster.test.js (3 tests) 4ms
       ✓ tests/unit/container-opacity.test.js (8 tests) 5ms
       ✓ tests/unit/boolean-outline.test.js (15 tests) 8ms
       ✓ tests/unit/path-boolean-contract.test.js (8 tests) 6ms
       ✓ tests/unit/format_roundtrip_qa.test.js (20 tests) 123ms
       ✓ tests/unit/stroke-paint-consistency.test.js (9 tests) 9ms
       ✓ tests/unit/fill_none_and_svg_fidelity.test.js (11 tests) 10ms
       ✓ tests/unit/roundtrip.test.js (16 tests) 72ms
       Test Files 15 passed (15) | Tests 254 passed (254) | Duration 1.40s
```

20 个往返用例 = 6 个 FIG/PSD 无损用例 + 3 个 SVG 内容用例 + 3 个 SVG clip/`clipTo` 用例
+ 3 个 SVG 布尔身份用例 + 1 个嵌套 even-odd 重建用例 + 1 个包含树前序用例
+ 1 个普通布尔用例 + 1 个嵌套布尔 mask 基座用例 + 1 个单环告警用例。

相关回归（254 个用例两次全部通过，15 个文件）：`path_boolean_engine`(14)、
`boolean_engine_e2e`(68)、`path_boolean_topological_invariants`(27)、
`challenger_m1_boolean_stress`(22)、`svg_defs_import`(9)、`boolean-resize`(15)、
`svg_document_io`(9)、`svg-scene-raster`(3)、`boolean-outline`(15)、
`container-opacity`(8)、`path-boolean-contract`(8)、`stroke-paint-consistency`(9)、
`fill_none_and_svg_fidelity`(11)、`roundtrip`(16)。

## 限制

- PSD 导出的图层像素来自测试渲染器（1×1），因此比较的是图层结构、名称、样式、资产数量/
  引用/尺寸，不是像素级保真。
- FIG 夹具不含图片资产，图片资产路径只在 PSD 上验证。
- 文本“0/0”表示导入器把 PSD 文字层栅格化为图片，不是往返丢失。
- 布尔图层只保留合并后的外观与布尔 kind：原始来源树（文字、图片、分组等）不往返，
  重开是 pen 环组成的布尔链；单环/空 outline 与包含关系成环的 outline 仍以 path 导出并告警。

## SVG boolean roundtrip: supported / not supported

**可往返（写出 `data-voo-boolean` 操作序列）**

- 普通布尔、mask/clip 基座布尔、嵌套 even-odd：只要合并 outline 至少两个环且包含关系
  是一棵森林，就写出完整序列（如 `subtract`、`subtract,union`），重开时按包含树前序
  逐级重建为布尔链；布尔 `kind`、`clipTo`/`parentId`、mask 的 `maskType` 与外观保持。

**仍为 path + `svg.save.lossBoolean` 告警**

- 少于两个环的 outline（单个轮廓或空结果）：无法构成至少两级布尔链；
- 包含关系成环的 outline（重合/交叉轮廓）：包含树不成立，重建会丢环，因此导入器保留 path。

**只保外观、不保结构**

- 重开后的布尔由 pen 环组成，原始来源树（文字、图片、分组）与原 `operation` 名称不还原
  （`operation` 是链的最后一步）。外观与布尔 kind 保留，来源可编辑性丢失。

## SVG 导出性能（10k 节点）

合成一个确定性的 10k 节点文档（rect/ellipse/path/text/group/boolean 混合），用
`documentToSvg()` 连续导出并取 9 次中位数；输出为 1,207,677 字节，
sha256 `158903695a779eadb2977ffabfe6015bf78ae53b0b462a012f050ff434ae008e`。

- texture 修复前：中位 ~21.2ms（min ~19.5ms）；
- texture key 修复（08987bfc）后：中位 ~14.6ms（min ~13.3ms），约 -31%，输出字节与 hash 不变；
- 本次用 `--cpu-prof --cpu-prof-interval=100` 对 120 次导出重新采样，占比最高的是
  `singleNodeMarkup` 23.1%、`documentToSvg` 15.1%、`svgStrokeMarkup` 6.8%、
  `escapeXml` 4.4%、`alignedMarkup` 4.3%、`pick` 3.9%、`shapeAttributes` 3.8%、
  GC 3.6%、`pathData` 2.6%；
- 超过 10% 的只有聚合分发函数（`singleNodeMarkup`、`documentToSvg`）；单行最高的是
  rect 标记模板（11.8%），成本分散在 4 次数字格式化、`shapeAttributes` 与不可避免的
  字符串拼接。尝试给 `shapeAttributes` 加单 fill 快路径后整次导出没有可测收益
  （中位 15.0ms vs 14.7ms），已回退；按要求不再做低收益的微优化。
- 结论：当前没有单项能带来明确 >10% 的字节等价优化，性能方向到此结束。

回归：22 个 SVG/布尔/渐变测试文件共 330 个用例，连续两次全部通过（3.49s / 2.92s）。

## SVG 导入性能（10k 节点）

合成一个确定性的 10k 元素 SVG（rect/circle/ellipse/path/polyline/text/group，882,070 字节），
用 `svgBytesToVooFile()` 连续导入 9 次取中位数，并在 `--expose-gc` 下测保留堆。导入得到
9900 个节点（100 个无 id 的 `<g>` 默认被扁平化）；id 用确定性 UUID 生成器固定后，整份
文档与几何的 hash 在优化前后一致：document `8d25576897109dc2baece80c95274c5113b7f66eba7da636f5672ce8ad29c5de`，
geometry `c24131019fb7345152ffbe4a3650b0b3a5db8472b34a00686790ff2d26441d05`，保留堆 39.8MB。

profile（`--cpu-prof --cpu-prof-interval=100`，40 次导入）热点：GC 33.6%、
`createDefaultAdjustments` 13.4%、`parseAttributes` 8.2%、`decodeXml` 6.5%、
`parseSvgTree` 4.2%、`walk` 3.7%。

优化（本次一处）：`decodeXml` 先检查值中是否含 `&`，不含时直接返回，跳过实体正则；
SVG 的绝大多数属性值没有实体。

| | 中位导入 | 最小导入 |
| --- | --- | --- |
| 优化前 | ~38.1ms | ~31.4ms |
| 优化后 | ~31.6ms | ~27.2ms |
| 变化 | ~-17% | ~-13% |

`decodeXml` 自耗时从 6.5% 降到 0.5%，导入文档的 document/geometry hash 不变。剩余 >10% 的
项是 GC 与 `createDefaultAdjustments`：后者为每个节点构造独立的默认 adjustments 对象图，
复制实测更慢（20k 次：字面量 14.5ms vs JSON.parse 172ms vs structuredClone 410ms）；50k 时改用
共享冻结记录 + 写时复制，见下节。

回归：22 个 SVG/布尔/渐变测试文件共 330 个用例，连续两次全部通过（1.55s / 1.31s）。

## SVG 导入性能（50k 节点）

把同一合成 SVG 放大到 50k 元素（4,396,367 字节）：导入得到 49,500 个节点（500 个无 id 的
`<g>` 被扁平化）。id 用确定性 UUID 生成器固定，先预热 2 次，每次测量前 `gc()`，共 7 次
取中位数；堆在 `--expose-gc` 下用一次保留导入前后差测量。

- 基线（e75188ab）：中位 ~143.9ms（三次 137.8 / 143.9 / 146.4），保留堆 199.2MB；
  document `e491fc8935ff7c49fc8326ade6d47a7f2a46614e86cf6fde5287f3b12ba763f4`，
  geometry `2893802c89a3efbf23fcbc91085373a0f275c9fb0561411bb1f18b615a399016`；
- 50k profile：GC 38.1%、`createDefaultAdjustments` 13.7%、`parseAttributes` 8.5%
  （加正则 2.3%）、`walk` 5.3%、`parseSvgTree` 4.1%。

优化（两处同一方向：减少导入路径的临时对象）：

1. `getBaseDefaults()` 共享一个深度冻结的中性 adjustments 记录（每个节点原本新建约 40 个
   嵌套对象）；唯一就地修改它的 PSD 导入改为只复制被改的分支（写时复制），其他就地修改会
   在严格模式下直接报错而不是污染共享默认值；
2. `parseAttributes` 对规范标记改用 `indexOf` 扫描，不分配正则 match 数组；异常/畸形标记
   回退到原正则解析器以保证行为完全一致。`decodeXml` 的实体正则与回调也提到模块级。

| | 中位导入 | 最小导入 | 保留堆 |
| --- | --- | --- | --- |
| 基线 | ~143.9ms | ~133ms | 199.2MB |
| 优化后 | ~76.5ms | ~74.5ms | 22.7MB |
| 变化 | ~-47% | ~-44% | ~-89% |

优化后 document/geometry hash 与基线完全一致；GC 占比从 38.1% 降到 25.1%，
`createDefaultAdjustments` 不再出现在 profile 中。属性扫描器在隔离微基准中约快 17%，
端到端约 2%；逐字符手写扫描器端到端无收益（144.5ms vs 145.2ms），未采用。

回归：45 个 SVG/布尔/渐变/adjustments 测试文件共 522 个用例，连续两次全部通过
（4.01s / 3.69s）。

## 50k 文档的导出、编辑与保存

在上一节的 49,500 节点文档上（确定性 UUID/getRandomValues，每次测量前 `gc()`，堆取 5 次
GC 后的值），依次测量 SVG 导出、FIG 导出、100 次编辑和保存：

| 阶段 | 中位时间 | 产物 | hash | 保留堆 |
| --- | --- | --- | --- | --- |
| 载入 50k SVG | - | 4,396,367 B 输入，49,500 节点 | document `e491fc8935ff7c49fc8326ade6d47a7f2a46614e86cf6fde5287f3b12ba763f4` / geometry `2893802c89a3efbf23fcbc91085373a0f275c9fb0561411bb1f18b615a399016` | 62.8MB（较空进程 +23.1MB） |
| SVG 导出 | 104.5ms | 8,632,693 B | `89f2448b8855a9eeceb8621b24cccd6fb1954fc1c4960703c603059c6814f753` | 73.1MB |
| FIG canvas 导出 | 935ms | 1,692,595 B | `57437375288380387e1c106079aa009367c5871448e164fefa8a72068acc71d7` | 45.7MB |
| FIG 归档（zip） | 1,083ms | 1,659,048 B | 含导出时间戳，不比较 | - |
| 100 次编辑后 | - | - | document `4c84c46d8c2f5b5079806a0eb17bb5099d5a16dadc53e73c048b05b0f5dc8285` / geometry `7170abe07f33beacabc4a39d61924d6adedff4898e87312e9a840172a4148d41` | 45.7MB |
| 保存 `.voo` | 314ms | 164,164,577 B | `cd78e85458bdc6d3f6208fb6e52cfb06b417b1f45d55fbfbb998d2e457d4212d` | 45.7MB（峰值 heap ~432MB / external ~317MB） |
| 重新解码 | - | - | document `4c84c46d8c2f5b5079806a0eb17bb5099d5a16dadc53e73c048b05b0f5dc8285`（与保存前一致） | - |

- 各 hash 在多次运行间稳定；载入的 document/geometry 与上一节 50k 基线一致。
- FIG 归档的 `meta.json` 含 `exported_at` 时间戳，因此只对 `canvas.fig` 比较 hash；归档大小稳定。
- **新的内存热点是保存**：文档常驻只有 23.1MB，但 `.voo` 头是 164MB——每个节点都完整
  序列化了共享的默认 adjustments；编码时峰值 heap ~432MB、external ~317MB。保存、解码
  与哈希完成后保留堆回落到 ~45MB，没有泄漏，但峰值约为文档的 7 倍。
- SVG 首次导出后进程堆 +10.3MB，重复导出不再增长（一次性代码/缓存），不是逐次泄漏。
- 100 次编辑与保存后没有额外常驻增长。
- FIG 导出时根层超过 94×94 兄弟上限，基准中临时按 5000/组包装；hash 仍稳定。

回归：45 个 SVG/布尔/渐变/adjustments 测试文件共 522 个用例，连续两次全部通过
（3.03s / 2.92s）。

## 50k 保存瘦身（中性 adjustments）

上一节的保存峰值来自每个节点都完整序列化的中性 adjustments。原型：`encodeVooBinary`
在节点 adjustments 等于默认值时省略该字段（`NEUTRAL_ADJUSTMENTS` 身份或
`isDefaultAdjustments` 结构比较），并在头部写 `adjustmentsOmitted: true`；
`decodeVooBinary` 在 `clipTo` 之后把中性树插回（与节点工厂的 key 顺序一致），因此解码后的
原始 JSON 与保存前完全相同。后续把 marker 从 envelope 移到每个被省略的 document 上，
以精确保留 page 副本中没有 adjustments 的节点；大小/时间基本不变，编码 hash 会变化，
本节的表格保留当时的测量值。

同一 50k 夹具（49,500 节点）的前后对比：

| | 文件大小 | 编码 | 解码 | 编码后 heap / external | 进程峰值 RSS |
| --- | --- | --- | --- | --- | --- |
| 前 | 164,164,680 B | ~291ms | ~656ms | 218MB / 476MB | ~1.8GB |
| 后 | 21,357,206 B | ~55ms | ~88ms | 127MB / 67MB | ~1.1GB |
| 变化 | -87% | -81% | -87% | - | - |

- 解码文档的原始 JSON hash 前后一致：
  `e491fc8935ff7c49fc8326ade6d47a7f2a46614e86cf6fde5287f3b12ba763f4`；
  编码字节 hash 变为 `24af3bce13eeff52f06e764bc70de678de729cdd231ed78afcb270e7024e6b19`
  （预期，文件内容确实变了）。
- 兼容性：旧解码器已经会补缺失字段——`deserialiseDocument` 对每个节点调用
  `normalizeAdjustments(node.adjustments)`，`undefined` 返回全新的中性基线
  （`editor_engine_init` 的打开路径就是这个）；`isValidVooFile` 信任 document，
  `adjustmentsOmitted` 是附加字段，旧解码器会忽略。新解码器读旧文件时没有 marker，
  不会覆盖已有的 adjustments。所以不需要提升格式版本。
- 剩余 21.4MB 主要是节点的非 adjustments 字段；保存后保留堆仍回落到 ~45MB。

回归：55 个 SVG/布尔/渐变/adjustments/保存格式测试文件共 606 个用例，连续两次全部通过
（5.33s / 4.82s）。

## 50k autosave window（draft 路径）

`draft_autosave.js` / `design_store.js` 已直接使用 `encodeVooBinary`，没有第二套编码器，
所以省略自动适用。draft 文档同时保存主文档与 `pages[].sceneDoc`（同一 nodes 数组）：
起初只有顶层 nodes 被省略，现在 `withoutNeutralAdjustments` 递归 page 的
`sceneDoc`/`document`，并按 nodes 数组身份 memoize；marker 也从 envelope 移到每个被省略的
document 上，并记录“本来就没有 adjustments”的节点下标，只有真正省略过的列表才会在解码时
恢复。

50k 夹具，autosave 文档 = 主文档 + 一页 sceneDoc；窗口 = `buildVooFile` + `encodeVooBinary`：

| | 编码大小 | 编码时间 | autosave 窗口 | 编码后 heap / external |
| --- | --- | --- | --- | --- |
| 原始（无省略） | 328,329,524 B | ~621ms | ~623ms | 376MB / 942MB |
| 仅顶层（824aaaf2） | 185,522,050 B | ~382ms | ~384ms | 284MB / 533MB |
| 含 page 副本（本次） | 42,714,576 B | ~90ms | ~92ms | 148MB / 125MB |

- 相对原始：大小 -87%，编码 -86%；相对仅顶层：大小 -77%，编码 -77%。
- 解码后的 autosave 文档原始 JSON hash 为
  `b586d7246aa5747d470147f8566c6af29e9bf08728ad0f48c26ab32698b5c102`，三种情况下一致。
- 编码字节 hash：`95fa2fda…`（原始）、`4623c2a1…`（仅顶层）、`936f2b3a…`（本次）。
- 兼容性不变：旧解码器通过 `deserialiseDocument` 的 `normalizeAdjustments` 补默认值；
  新解码器读旧文件时没有 marker，不会改动已有的 adjustments。新增测试覆盖旧文件带显式
  adjustments 解码不变，以及 page 副本的省略/恢复。
- 约束：只有整份 node 列表都带 adjustments 时才省略；否则该列表保持原样，避免把
  “本来就没有 adjustments”的节点在解码时补出来。

崩溃恢复端到端（`tests/unit/draft_format_recovery_qa.test.js`）：用真实的
`writeDraftSnapshot` 写入带省略的 draft，`vi.resetModules()` 丢弃进程内状态模拟崩溃，
再通过真实的 `openVooProject` 重新打开；恢复后的 editorDoc hash 与编辑后的原文档一致，
同时验证旧格式 draft（显式 adjustments、无 marker）解码后保持不变。回归：56 个文件
609 个用例，连续两次全部通过（4.02s / 3.88s）。

## 100-image autosave window（内容寻址资产）

合成 100 张 512px 图片（每张 200KB 原始像素，data URL 共 27.3MB）的文档，用真实
`writeDraftSnapshot` 测量（draft_store 用内存替身，只记录实际写入的字节）。

- 方案选择：先量 `structuredClone(vooFile)` = 5.2–10.7ms（中位 ~8ms），远大于优化后的
  热路径 0.2ms，所以 (b) 移到 worker 不划算；采用 (a) 内容寻址资产。
- 实现：资产行 `asset:<sha256>` 与 draft 行存在同一个 key-value store；draft 行只存
  document skeleton + `assetRefs`（asset id -> hash）。`prepareDraftPayload` /
  `hydrateDraftPayload` 负责拆分与重建，`loadDraftBytes` 在打开时重建完整 `.voo` bytes；
  旧 draft 行没有 `assetRefs`，原样返回。删除 draft 时清理无引用资产。

| | 首次 autosave | 后续 autosave（中位） | 单次 draft 行 | 5 次 autosave 后总存储 |
| --- | --- | --- | --- | --- |
| 前 | ~85ms | ~73ms | 20,519,562 B | 102,597,810 B |
| 后 | ~25ms | 0.2ms | 33,232 B + 27,309,000 B 资产（一次） | 27,342,232 B |
| 变化 | ~-70% | ~-99.7% | -99.8% | -73% |

- 恢复语义：`saveDraftPayload` → `loadDraftBytes` → `decodeVooBinary` 的 document JSON
  与写入前完全一致（测试断言）；旧格式 draft（显式 adjustments、无 refs）仍原样解码。
- 资产以 data URL 存储（27.3MB），比嵌入二进制的 20.5MB 大（base64），但只存一次；
  资产按内容去重，删除最后一个引用它的 draft 时清除。
- 100 次连续 autosave 的存储曲线（同一 100 图夹具）：

  | cycle | asset 行数 | asset 字节 | draft 行字节 | 合计 |
  | --- | --- | --- | --- | --- |
  | 1 | 100 | 27,309,000 | 33,232 | 27,342,232 |
  | 2 / 10 / 25 / 50 / 100 | 100 | 27,309,000 | 33,232 | 27,342,232 |

  第一次写入后不再增长（去重成立），draft 行始终 <200KB；第 100 次后从 draft 重建的
  document 节点与原始 100 图文档内容一致（规范 hash 相同），删除 draft 后 asset 行归零。
- 回归：59 个文件 630 个用例，连续两次全部通过（10.07s / 11.30s）。

## 改动文件

- `src/canvas/editor/svg-boolean.js`（包含树前序 + 完整操作序列，所有布尔可标记）
- `src/canvas/editor/editor_svg_import.js`（按序列重建布尔链，成环时保留 path；decodeXml 无实体值时直接返回）
- `tests/unit/format_roundtrip_qa.test.js`（嵌套 even-odd、包含树前序、普通布尔、嵌套布尔 mask 基座、单环告警）
- `src/canvas/editor/editor_svg_shapes.js`（texture key 只在确有 texture 时序列化）
- `src/canvas/editor/scene_doc_factory.js`（共享深度冻结的中性 adjustments）
- `src/canvas/store/psd_to_voo.js`（adjustment 修改改为写时复制）
- `src/canvas/store/voo_binary.js`（中性 adjustments 不写入，解码时插回）
- `tests/unit/voo_binary.test.js`（省略/恢复与原始 JSON 一致性）
- `tests/unit/draft_format_recovery_qa.test.js`（真实 autosave → 崩溃 → 重开）
- `tests/unit/shared_neutral_adjustments.test.js`（共享/冻结/工厂仍返回可变副本）
- `docs/qa/format-roundtrip-qa.md`（本报告）
