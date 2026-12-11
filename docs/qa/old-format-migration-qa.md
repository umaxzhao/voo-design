# 旧格式迁移 QA 报告

范围：仅验证旧格式 `.voo` 文件经当前加载器打开时的数据完整性。未涉及导入导出、并发或崩溃恢复。

## 结论

**通过（PASS）**。两个来自 git 历史的旧格式 `.voo` 均可被当前加载器打开：305 个原始节点的 id、kind、name 与文本内容全部保留，仅按现有迁移逻辑新增 1 个画布根 Frame（共 306 个节点，id 唯一）；保存为当前二进制格式后重新打开，文档与首次加载结果逐字段一致。未改动产品代码。

## 测试夹具

来源：git 历史提交 `e7127e3362e63483fd9cdc7037fa36f25868504b` 中的
`deliverables/candidates/double11-editor-acceptance/`。

为减小 checkout 体积，提交到 `tests/fixtures/old-format/` 的是 gzip 压缩的原文件；
测试解压后校验 sha256，确保夹具就是历史原文。

| 夹具 | 解压后 sha256 | 节点 | 有名称节点 | 文本节点 |
| --- | --- | --- | --- | --- |
| `double11-original.voo.gz` | `457ffcab...186d73b` | 305 | 76 | 62 |
| `double11-redo.voo.gz` | `d5e11561...8c12a930` | 305 | 76 | 62 |

`double11-original.voo` 与 `double11-undo.voo` 内容完全相同（同一 sha256），因此选用
original + redo 两个不同内容。两个文件都是 `format: "voo-editor"`、`version: 2`、
`kind: "design"` 的 JSON 信封，`document.pages` 不存在（单页扁平文档），`document.nodes`
为 305 个节点，assets/images 为空。

## 加载路径

`openVooProject()` → `openVooSource()`：非二进制（无 `VOOBIN01` magic）→
`JSON.parse` → `normalizeVooFile()` → `isValidVooFile()` → `hydrateVooImages()` →
`design_store.loadVooProject()` → 单文档分支的 `promoteFixedPageToFrame()`。

## 断言（`tests/unit/old_format_migration_qa.test.js`）

每个夹具两个用例，共 4 个：

1. **加载无损**：按 id 一一对应，原始 305 个节点全部存在；`kind`、`name`（含未命名节点的
   `undefined`）完全一致；62 个文本节点的 `text` 逐字一致；迁移后恰好 306 个节点
   （305 + 1 个 Frame 根），且 id 唯一。
2. **保存后重载**：用真实的 `buildProjectVooFile()` 生成当前 v2 项目信封，
   `encodeVooBinary()` 写成二进制 `.voo`，再经 `openVooProject()` 打开；
   节点数、id 顺序一致，`JSON` 规范化后整个文档深度相等，并再次通过无损断言。

反向验证：临时把 `promoteFixedPageToFrame()` 的节点拼接改为丢弃最后一个节点，4 个用例全部
失败（`node <id> missing after load`），证明测试能检测真实的数据丢失；产品代码已还原，
工作区干净。

## 两次运行结果（连续）

```
RUN 1: ✓ tests/unit/old_format_migration_qa.test.js (4 tests) 168ms
       Test Files 1 passed (1) | Tests 4 passed (4) | Duration 989ms

RUN 2: ✓ tests/unit/old_format_migration_qa.test.js (4 tests) 174ms
       Test Files 1 passed (1) | Tests 4 passed (4) | Duration 1.00s
```

相关回归（同一次运行，34 个既有用例全部通过）：

- `tests/unit/voo_file_format_compat.test.js`：5 passed
- `tests/unit/voo_binary.test.js`：8 passed
- `tests/unit/snapshot_io.test.js`：5 passed
- `tests/unit/roundtrip.test.js`：16 passed

## 限制

- 测试覆盖到 store 的加载结果，未启动渲染器/引擎做节点反序列化与绘制。
- 两个旧文件不含图片资产，因此图片 hydration 路径未覆盖。
- 测试环境为 Node，无 IndexedDB；本次旧文件也不需要它。
- 夹具在仓库中以 gzip 保存，测试运行时解压并校验 sha256。

## 改动文件

- `tests/fixtures/old-format/double11-original.voo.gz`（新增夹具）
- `tests/fixtures/old-format/double11-redo.voo.gz`（新增夹具）
- `tests/unit/old_format_migration_qa.test.js`（新增测试）
- `docs/qa/old-format-migration-qa.md`（本报告）
