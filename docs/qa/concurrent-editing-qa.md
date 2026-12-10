# 并发编辑 QA 报告

范围：同一文档在两个编辑器实例中同时打开、分别编辑并保存时的持久化行为。未涉及导入导出、迁移、崩溃恢复或大文档性能。

## 结论

**实际行为是整文档“最后写入者获胜”（last-write-wins），没有合并，也没有冲突提示。**
先保存的实例所做的编辑会被后保存实例的旧内存副本静默覆盖，属于**数据静默丢失缺陷**。本任务按要求只记录并钉住行为，未修改产品代码。

## 测试

`tests/unit/concurrent_editing_qa.test.js`

- 两个“编辑器实例”：通过 `vi.resetModules()` 得到两套独立的模块图和 Zustand store，共享同一个文件 Map（等价于两个窗口共享同一工作区文件）。测试显式断言 `useDesignStore` 两个实例不相等。
- 两个实例都在任何写入之前打开同一份字节。
- A 修改 `node-a`（text/name）并保存 → 共享存储中出现 A 的版本。
- B 仍持有保存前的内存副本，修改 `node-b` 后保存 → 整个旧文档覆盖 A 的版本。
- 第三个全新实例重新打开共享存储中的文件，检查落盘结果。

## 证据（断言固定的实际结果）

| 检查点 | node-a | node-b |
| --- | --- | --- |
| 初始 | `alpha original` / `Label A` | `beta original` / `Label B` |
| A 保存后 | `alpha from A` / `Label A edited` | `beta original` |
| B 保存后（落在存储中的最终值） | **`alpha original` / `Label A`（A 的编辑丢失）** | `beta from B` / `Label B edited` |

- 两次保存都返回 `success: true`，且写入同一个路径两次（`writes === [SHARED_PATH, SHARED_PATH]`）。
- 重开的文档与 B 的内存文档深度相等，即存储内容完全由最后保存者决定。
- `window.confirm` 从未被调用：没有任何冲突提示。

## 缺陷报告

**CONCURRENT-OVERWRITE-01：两个窗口编辑同一文档时，后保存者静默覆盖先保存者的修改**

- 严重度：高（无提示的用户数据丢失）
- 最小复现：
  1. 打开文档 `/shared/concurrent.voo`；
  2. 在窗口 B 中打开同一个文档（两个窗口都持有完整内存副本）；
  3. 在窗口 A 中把 `node-a` 的文本改为 `alpha from A` 并保存；
  4. 在窗口 B 中把 `node-b` 的文本改为 `beta from B` 并保存（B 未收到/未应用 A 的更新）；
  5. 重新打开文件：`node-a` 回到 `alpha original`，A 的修改消失，且全程没有提示。
- 期望：合并双方修改，或至少弹出冲突确认。
- 实际：整文档覆盖，先写入者的修改静默丢失。
- 代码证据：`saveVooProject()` 直接写入整个文件，没有 revision/CAS 校验或冲突分支；
  仓库中的 `src/canvas/store/merge.js`、`src/canvas/store/sync.js` 未被设计文档的打开/保存路径引用
  （`mergeWorkflowDocuments`/`announceWrite`/`onRemoteWrite` 在仓库内无调用点；`merge.js` 仅被撤销历史的 rebase 使用）；
  `persistence_contract.js` 虽定义了 `REVISION_CONFLICT`，但设计文档保存路径没有产生它的位置。
- 修复：未做（任务要求不改产品代码）。

## 两次运行结果（连续）

```
RUN 1: ✓ tests/unit/concurrent_editing_qa.test.js (1 test) 775ms
       Tests 1 passed (1) | Duration 973ms

RUN 2: ✓ tests/unit/concurrent_editing_qa.test.js (1 test) 725ms
       Tests 1 passed (1) | Duration 911ms
```

相关回归（同次运行，44 个既有用例全部通过）：`collab_core`(30)、
`collab_two_devices`(2)、`collab_undo`(4)、`multi_document_tabs`(8)。

## 限制

- 用 Node 中的两套独立模块图 + 共享文件 Map 模拟两个浏览器窗口，不是真实浏览器的
  Playwright 双页面测试；但打开、编辑、保存调用的是真实 store 与 `saveVooProject()`。
- 两次保存按顺序发生，覆盖了“B 基于旧副本保存”的典型冲突；同一毫秒级别的物理并发写
  由操作系统决定，未覆盖。
- 文档不含图片资产，未覆盖资产写入的并发。

## 改动文件

- `tests/unit/concurrent_editing_qa.test.js`（新增测试，固定上述行为）
- `docs/qa/concurrent-editing-qa.md`（本报告）
