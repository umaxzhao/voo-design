# 大文档持久化 QA 报告

范围：仅验证大型 `.voo` 文档的保存与重新打开。未涉及导入导出、并发、崩溃恢复或迁移。

## 结论

**通过（PASS）**。20,131 节点的项目在真实保存管线中耗时 < 1 秒、生成 130.9 MB 文件，重新打开 < 0.6 秒，峰值内存增量约 1.7 GB；保存后重开的文档与保存前逐字段一致（节点数、id、name、text、样式及其余全部字段）。未改动产品代码。

## 测试构造

`tests/unit/large_document_qa.test.js`：

- 以 `tests/fixtures/old-format/double11-original.voo.gz`（305 节点的真实旧文档）为基座，
  程序化复制 66 份：每份节点 id 加前缀、`parentId` 同步重映射，得到 **20,130** 个节点；
  经当前加载器迁移后增加 1 个画布根 Frame，共 **20,131** 个节点。处于任务要求的 20k–50k 区间。
- 首次加载：把大文档包成旧式 JSON 信封，经 `openVooProject()` 打开。
- 保存：使用真实 `saveVooProject()`（`buildProjectVooFile()` → `encodeVooBinary()`），
  electron 文件接口用临时目录中的真实文件读写代替，测的是完整保存管线而非只测编码函数。
- 重新打开：读取刚写出的文件字节，再经 `openVooProject()` 加载。

## 断言与预算

| 指标 | 断言 | 实测（两次） |
| --- | --- | --- |
| 保存耗时 | < 60 s | 628 ms / 716 ms |
| 文件大小 | 50 MB – 150 MB | 130.9 MB |
| 重开耗时 | < 60 s | 527 ms / 563 ms |
| 峰值内存（maxRSS 增量） | < 2048 MB | 1686 MB / 1682 MB |
| 字段一致性 | 全部相等 | 通过 |

内存测量：测试开始时记录 `process.resourceUsage().maxRSS` 基线，保存与重开结束后读取高水位；
同时记录绝对峰值 RSS（1906 MB / 1902 MB）、结束时 heapUsed（330 MB / 329 MB，基线约 85 MB）。

字段一致性检查：

- 节点数与 id 顺序：20,131 个，唯一且顺序不变；
- name：全部 20,130 个源节点逐一比对；
- text：4,092 个文本节点逐字比对；
- styles：`fill/fills/stroke/strokes/effects/opacity/blendMode/fontSize/fontFamily/fontWeight/…`
  等 30 个样式相关字段的投影逐一比对；
- 保存-重开往返：对每个节点做完整 JSON 指纹比对（含 id、parentId 与全部字段）。

反向验证：临时让保存引擎改动第 12345 个节点的 name，测试在
`field mismatch on node qa40-93a0a44e-…` 处失败，证明往返比对能发现真实字段差异；
测试文件已还原。

## 两次运行结果（连续）

```
RUN 1: large-document: nodes=20131 size=130.9MB save=628ms reopen=527ms
       peakRSS=1906MB deltaRSS=1686MB heap=330MB (baseline heap 85MB)
       ✓ 1 test passed | Duration 3.42s

RUN 2: large-document: nodes=20131 size=130.9MB save=716ms reopen=563ms
       peakRSS=1902MB deltaRSS=1682MB heap=329MB (baseline heap 85MB)
       ✓ 1 test passed | Duration 3.43s
```

相关回归（同次运行，41 个既有用例全部通过）：`voo_binary`(8)、`snapshot_io`(5)、
`voo_file_format_compat`(5)、`roundtrip`(16)、`crash_recovery_qa`(3)、
`old_format_migration_qa`(4)。

## 观察

- 文件大小约为源文档 JSON 的两倍：当前 v2 项目信封既在顶层保存主页面，又在
  `document.pages[0].sceneDoc` 保存同一页面。这是现有格式行为而非数据丢失，但会放大文件与
  编码时的内存占用；本次未改产品代码。
- 峰值内存主要由“文档对象 + 顶层/页面重复的 JSON 字符串 + 编码字节 + 输出字节”叠加，
  约为文件大小的 13 倍。对 130 MB 文档属可接受，但更大文档应关注。
- 测试使用临时目录并在结束后删除，不向仓库提交大文件。

## 限制

- 覆盖到 store 加载结果，未启动渲染器/引擎做节点反序列化与绘制。
- 夹具不含图片资产，因此资产 hydration 路径未覆盖。
- 时间为本机实测，CI 机器可能更慢；预算留有数十倍至约 100 倍余量。峰值 RSS 为进程高水位，
  包含 vitest worker 基线。

## 改动文件

- `tests/unit/large_document_qa.test.js`（新增测试）
- `docs/qa/large-document-qa.md`（本报告）
