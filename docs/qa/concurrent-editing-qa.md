# 并发编辑 QA 报告（冲突提示修复后）

范围：同一文档在两个编辑器实例中同时打开、分别编辑并保存时的持久化行为。未涉及导入导出、迁移、崩溃恢复或大文档性能。

## 结论

**已修复静默覆盖**。保存到原路径前会比较“加载时的文件指纹”和“当前磁盘指纹”；不一致时给出三个选择：**覆盖 / 另存为冲突副本 / 取消**。不再无提示地丢弃先保存者的修改。

## 修复前基线（提交 dfb48413）

旧测试固定的是缺陷行为：整文档 last-write-wins，没有合并，也没有冲突提示。

| 检查点 | node-a | node-b |
| --- | --- | --- |
| 初始 | `alpha original` / `Label A` | `beta original` / `Label B` |
| A 保存后 | `alpha from A` / `Label A edited` | `beta original` |
| B 基于旧副本保存后 | **`alpha original`（A 的编辑丢失）** | `beta from B` |

旧测试连续两次 1/1 通过（775ms、725ms），`window.confirm` 从未被调用。该用例已改写为下表的选择分支测试。

## 修复内容

- 打开 `.voo` 时对实际字节计算 SHA-256 指纹（含长度），通过
  `loadVooProject({ fileFingerprint })` 存入 `design_store.fileFingerprint`；
  该字段加入标签页快照字段，切换文档不会丢失。
- 保存到原路径时（Save As / 导出不检查）重新读取磁盘字节并比较指纹：
  Electron 走 `window.electronAPI.readFileBytes`，File System Access 走
  `handle.getFile()`，其余走 `workspaceStorage.readFileBytes`。
- 指纹不一致时调用 `conflictResolver`（`saveVooProject` 可注入，测试即用此入口）：
  - Electron 默认走新增的原生三按钮对话框：`dialog:saveConflict` IPC →
    `preload.confirmSaveConflict`，文案在 `electron/native-messages.cjs`（中/英）。
  - 浏览器无原生对话框时用两次确认暴露三个结果。
- 选择结果：
  - `overwrite`：写入原路径，并更新已保存指纹；
  - `copy`：写入同目录的 `<名称> (conflicted copy <时间戳>).voo`，当前会话切换到该副本；
  - `cancel`：不写任何文件，文档保持 dirty。

## 修复后行为表

| 场景 / 选择 | 原文件 | 冲突副本 | 当前 store | 测试断言 |
| --- | --- | --- | --- | --- |
| `overwrite` | B 的完整文档（A 的修改按用户选择被覆盖） | 无 | 仍指向原路径，`isDirty=false` | 原文件 node-a 回到 `alpha original`、node-b 为 `beta from B`；重开与 B 文档深度相等 |
| `copy` | **保持不变，仍是 A 的版本** | 包含 B 的版本 | 指向副本路径，`isDirty=false` | 原文件与 A 保存后字节完全相同；副本中 node-a 为 `alpha original`、node-b 为 `beta from B`；重开副本与 B 文档深度相等 |
| `cancel` | 保持不变，仍是 A 的版本 | 无 | 仍指向原路径，`isDirty=true` | 返回 `{canceled:true, conflict:true}`；没有第二次写入 |
| 未发生外部修改 | 正常写入 | 无 | 正常更新 | resolver 未被调用 |
| 未注入 resolver | 原生对话框 | — | — | `confirmSaveConflict` 收到 `{fileName:"concurrent.voo", filePath:"/shared/concurrent.voo"}`，返回 cancel 后不写入 |

## 测试与两次结果

`tests/unit/concurrent_editing_qa.test.js`（5 个用例）：两个实例是两套独立模块图和 Zustand store
（显式断言不相等），共享同一个文件 Map。A 先保存，B 仍持有打开时的旧副本，再按不同选择保存。

```
RUN 1: ✓ tests/unit/concurrent_editing_qa.test.js (5 tests) 1271ms
       Tests 5 passed (5) | Duration 1.48s

RUN 2: ✓ tests/unit/concurrent_editing_qa.test.js (5 tests) 1171ms
       Tests 5 passed (5) | Duration 1.38s
```

相关回归（本任务内运行，89 个既有用例全部通过）：`voo_file_save`(8)、`roundtrip`(16)、
`multi_document_tabs`(8)、`snapshot_io`(5)、`open-project`(16)、
`workspace_dashboard_integration`(11)、`adversarial_workspace_file_actions_challenge`(24)、
`large_document_qa`(1，峰值 RSS 增量 1646–1808 MB，仍低于其 2048 MB 预算)。

## 剩余风险

- 指纹在打开和保存时都要读取并哈希整个文件；大文档保存会多一次完整读取（本次大文档用例仍通过预算，但余量变小）。
- 检查与写入之间仍有 TOCTOU 窗口；真正的原子比较写入需要存储层支持 CAS。
- 只对 `.voo` 打开路径记录指纹；PSD/Fig/Pen 等“写回源文件”的保存仍不检查外部修改。
- 原生三按钮对话框只有单元级注入测试，未做 Electron GUI 端到端点击验证。

## 改动文件

产品代码：

- `src/canvas/store/project_io.js`（指纹、冲突比较、三种选择）
- `src/store/design_store.js`（`fileFingerprint` 状态、标签页快照与重置）
- `electron/main.cjs`、`electron/preload.cjs`、`electron/native-messages.cjs`（原生三按钮对话框）
- `src/shared/i18n/extended-en.js`、`src/shared/i18n/extended-zh.js`（浏览器回退文案）

测试与报告：

- `tests/unit/concurrent_editing_qa.test.js`
- `docs/qa/concurrent-editing-qa.md`（本报告）
