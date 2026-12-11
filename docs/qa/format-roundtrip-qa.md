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
| SVG | **5 → 6** | 5/5 | 1/1 | 5/5 | 0 → 0 | **FAIL：遮罩/裁剪结构丢失** |

### SVG 的真实损失

- 导入时的 `boolean`（mask/clip 组合）在导出再导入后变成普通 `path`；
- 遮罩组被写成额外的黑色 `rect`，图层数 5 → 6；
- `svgSaveLosses()` 对这些文档返回 `[]`，即产品声明“无损失”，与实际不符，属于静默结构丢失。
- 文本样式仅存在等价差异（字体名引号、`normal`/`400`），归一化后 5/5 匹配；名称与文本内容完整保留。

## 失败测试

`tests/unit/format_roundtrip_qa.test.js` 中每个 SVG 夹具有一个
`it.fails("SVG <fixture> keeps the mask/clip layer structure")`：断言图层数与 kind 序列不变。
Vitest 以“预期的失败”记录（共 3 个），套件整体保持绿色；修复导出器后应移除
`it.fails` 包装。FIG/PSD 的无损断言是普通通过用例。

## 平凡映射 bug

产品代码没有需要修复的平凡映射 bug，本次未改动产品代码。首次测量时 PSD 的 mask 资产 4 → 3
是测试渲染器没有提供 `maskData` 造成的夹具缺口，补齐后 4 → 4；颜色大小写与字重差异属于
表示归一化，不是产品缺陷。SVG 的遮罩/裁剪丢失需要导出器功能改动，不属于“平凡映射”。

## 两次运行结果（连续）

```
RUN 1: ✓ tests/unit/format_roundtrip_qa.test.js (12 tests) 217ms
       Tests 12 passed (12) | Duration 2.26s

RUN 2: ✓ tests/unit/format_roundtrip_qa.test.js (12 tests) 259ms
       Tests 12 passed (12) | Duration 3.26s
```

12 = 6 个 FIG/PSD 无损用例 + 3 个 SVG 内容用例 + 3 个 SVG 预期失败用例。

相关回归（54 个既有用例全部通过）：`roundtrip`(16)、`svg_document_io`(7)、
`psd_to_voo`(16)、`figma-text-fidelity`(15)。

## 限制

- PSD 导出的图层像素来自测试渲染器（1×1），因此比较的是图层结构、名称、样式、资产数量/
  引用/尺寸，不是像素级保真。
- FIG 夹具不含图片资产，图片资产路径只在 PSD 上验证。
- 文本“0/0”表示导入器把 PSD 文字层栅格化为图片，不是往返丢失。

## 改动文件

- `tests/unit/format_roundtrip_qa.test.js`（新增）
- `docs/qa/format-roundtrip-qa.md`（本报告）
