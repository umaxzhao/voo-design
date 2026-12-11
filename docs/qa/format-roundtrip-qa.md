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

- 来自 mask/clip 的布尔（`maskBase`）只要合并出至少两个环，就会被打上完整的
  `data-voo-boolean` 操作序列并在重开时重建，不再告警；
- 仍告警的是无法表达为布尔链的情况：没有 `maskBase`（普通布尔图层的来源树不随
  outline 导出）、或合并结果不足两个环；
- 原先的 `svg.save.lossMaskGroup` 已移除：clip 引用去重且布尔组可重建后，没有对应的真实损失。

测试在合成文档上断言“不可保留的布尔会告警、普通 clip 组不告警”，并在真实
`graphic-*.svg` 夹具与合成的嵌套 even-odd 夹具上断言 `[]`。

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
  两环用例与嵌套用例都是普通通过测试。
- 仍然只有 `maskBase` 布尔会被标记：普通布尔图层的 `sources` 可能包含文字、图片或分组，
  合并 outline 只能保留外观，无法还原原始来源树，因此继续告警。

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
RUN 1: ✓ tests/unit/svg_document_io.test.js (9 tests) 7ms
       ✓ tests/unit/svg-scene-raster.test.js (3 tests) 4ms
       ✓ tests/unit/svg_defs_import.test.js (9 tests) 15ms
       ✓ tests/unit/container-opacity.test.js (8 tests) 6ms
       ✓ tests/unit/boolean-outline.test.js (15 tests) 9ms
       ✓ tests/unit/format_roundtrip_qa.test.js (17 tests) 133ms
       ✓ tests/unit/stroke-paint-consistency.test.js (9 tests) 10ms
       ✓ tests/unit/fill_none_and_svg_fidelity.test.js (11 tests) 11ms
       ✓ tests/unit/roundtrip.test.js (16 tests) 87ms
       Test Files 9 passed (9) | Tests 97 passed (97) | Duration 1.15s

RUN 2: ✓ tests/unit/svg_document_io.test.js (9 tests) 8ms
       ✓ tests/unit/svg-scene-raster.test.js (3 tests) 4ms
       ✓ tests/unit/svg_defs_import.test.js (9 tests) 17ms
       ✓ tests/unit/container-opacity.test.js (8 tests) 6ms
       ✓ tests/unit/boolean-outline.test.js (15 tests) 8ms
       ✓ tests/unit/format_roundtrip_qa.test.js (17 tests) 130ms
       ✓ tests/unit/stroke-paint-consistency.test.js (9 tests) 11ms
       ✓ tests/unit/fill_none_and_svg_fidelity.test.js (11 tests) 13ms
       ✓ tests/unit/roundtrip.test.js (16 tests) 79ms
       Test Files 9 passed (9) | Tests 97 passed (97) | Duration 1.13s
```

17 个往返用例 = 6 个 FIG/PSD 无损用例 + 3 个 SVG 内容用例 + 3 个 SVG clip/`clipTo` 用例
+ 3 个 SVG 布尔身份用例 + 1 个嵌套 even-odd 重建用例 + 1 个包含树前序用例。

相关回归（97 个用例两次全部通过）：`svg_document_io`(9)、`svg-scene-raster`(3)、
`svg_defs_import`(9)、`container-opacity`(8)、`boolean-outline`(15)、
`stroke-paint-consistency`(9)、`fill_none_and_svg_fidelity`(11)、`roundtrip`(16)。

## 限制

- PSD 导出的图层像素来自测试渲染器（1×1），因此比较的是图层结构、名称、样式、资产数量/
  引用/尺寸，不是像素级保真。
- FIG 夹具不含图片资产，图片资产路径只在 PSD 上验证。
- 文本“0/0”表示导入器把 PSD 文字层栅格化为图片，不是往返丢失。

## 改动文件

- `src/canvas/editor/svg-boolean.js`（包含树前序 + 完整操作序列）
- `src/canvas/editor/editor_svg_import.js`（按序列重建布尔链）
- `tests/unit/format_roundtrip_qa.test.js`（嵌套 even-odd 与包含树前序用例）
- `docs/qa/format-roundtrip-qa.md`（本报告）
