# 大文档持久化 QA 报告

范围：验证大型 `.voo` 文档的保存/重开，以及重复打开-保存 5 轮的内存稳定性。未涉及导入导出、并发、崩溃恢复或迁移。

## 结论

**通过（PASS）**。20,131 节点的项目在真实保存管线中耗时 < 1 秒、生成 130.9 MB 文件，重新打开 < 0.6 秒，峰值内存增量约 1.7 GB；保存后重开的文档与保存前逐字段一致（节点数、id、name、text、样式及其余全部字段）。重复打开-保存 5 轮、每次强制 GC 后，保留堆稳定在 70.8–70.9 MB（增长 +0.1 MB，预算 12 MB），未发现泄漏。未改动产品代码。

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
| 保存耗时 | < 60 s | 781 ms / 783 ms |
| 文件大小 | 50 MB – 150 MB | 130.9 MB |
| 重开耗时 | < 60 s | 602 ms / 616 ms |
| 峰值内存（maxRSS 增量） | < 2048 MB | 1687 MB / 1409 MB |
| SHA-256（130.9 MB） | 仅记录 | 49 ms / 66 ms |
| stat（mtime+size） | 仅记录 | 0.05 ms / 0.06 ms |
| 5 轮保留堆增长 | < 12 MB | +0.1 MB |
| 字段一致性 | 全部相等 | 通过 |

峰值内存测量：测试开始时记录 `process.resourceUsage().maxRSS` 基线，保存与重开结束后读取高水位。
哈希与 stat 的对比说明为何保存路径先用 mtime+size 预检：130 MB 文档的 SHA-256 约 50–70 ms，
stat 不到 0.1 ms。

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

## 内存稳定性（5 轮打开-保存）

第二轮用例：先用同一大文档做一次预热，然后连续 5 次“打开 → 保存 → 丢弃 store → 强制 GC”，
每次 GC 后记录 `process.memoryUsage()`。GC 优先使用 runner 提供的 `global.gc`
（`NODE_OPTIONS=--expose-gc`），否则通过 `v8.setFlagsFromString("--expose_gc")` 取得等价函数；
两种方式都实际运行过。

| 轮次 | heapUsed | external | arrayBuffers |
| --- | --- | --- | --- |
| 1 | 70.8 MB | 70.1 MB | 66.1 MB |
| 2 | 70.8 MB | 70.1 MB | 66.1 MB |
| 3 | 70.8 MB | 70.1 MB | 66.1 MB |
| 4 | 70.8 MB | 70.1 MB | 66.1 MB |
| 5 | 70.9 MB | 70.1 MB | 66.1 MB |

增长 +0.1 MB，低于 12 MB 预算；没有任何一轮出现超过预算的跳变，external/arrayBuffers
也保持恒定。`--expose-gc` 环境下同样为 70.7 MB 平坦曲线，因此没有需要进一步定位的保留对象。

## 两次运行结果（连续）

```
RUN 1: large-document: nodes=20131 size=130.9MB save=781ms reopen=602ms
       sha256=49ms stat=0.05ms peakRSS=1901MB deltaRSS=1687MB
       memory-stability: #1..#4 heap=70.8MB, #5 heap=70.9MB
       ✓ 2 tests passed | Duration 11.37s

RUN 2: large-document: nodes=20131 size=130.9MB save=783ms reopen=616ms
       sha256=66ms stat=0.06ms peakRSS=1630MB deltaRSS=1409MB
       memory-stability: #1..#4 heap=70.8MB, #5 heap=70.9MB
       ✓ 2 tests passed | Duration 11.83s
```

相关回归（顺序运行，98 个用例全部通过）：`voo_file_save`(8)、`roundtrip`(16)、
`multi_document_tabs`(8)、`snapshot_io`(5)、`open-project`(16)、
`workspace_dashboard_integration`(11)、`adversarial_workspace_file_actions_challenge`(24)、
`large_document_qa`(2)、`concurrent_editing_qa`(8)。

## 观察

- 文件大小约为源文档 JSON 的两倍：当前 v2 项目信封既在顶层保存主页面，又在
  `document.pages[0].sceneDoc` 保存同一页面。这是现有格式行为而非数据丢失，但会放大文件与
  编码时的内存占用；本次未改产品代码。
- 峰值内存主要由“文档对象 + 顶层/页面重复的 JSON 字符串 + 编码字节 + 输出字节”叠加，
  约为文件大小的 13 倍。对 130 MB 文档属可接受，但更大文档应关注。
- 测试使用临时目录并在结束后删除，不向仓库提交大文件。
- 5 轮内存曲线是平坦的，没有需要定位的保留对象。

## 限制

- 覆盖到 store 加载结果，未启动渲染器/引擎做节点反序列化与绘制。
- 夹具不含图片资产，因此资产 hydration 路径未覆盖。
- 时间为本机实测，CI 机器可能更慢；预算留有数十倍至约 100 倍余量。峰值 RSS 为进程高水位，
  包含 vitest worker 基线。
- 内存结论基于强制 GC 后的 `heapUsed` 采样（5 轮），不是堆快照的对象级 diff；但平坦曲线
  + 恒定的 external/arrayBuffers 足以排除随轮次累积的泄漏。
- 9 个文件全并行运行时曾出现 1 次时序敏感的超时，顺序运行 98/98 通过；与本用例的断言无关。

## 改动文件

- `tests/unit/large_document_qa.test.js`（新增测试）
- `docs/qa/large-document-qa.md`（本报告）
