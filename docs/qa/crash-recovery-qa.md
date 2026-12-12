# 崩溃恢复 QA 报告

范围：仅验证未保存编辑在非正常退出后的恢复。未涉及导入导出、迁移或并发。

## 结论

**通过（PASS）**。自动保存写入的崩溃草稿可以在模拟进程崩溃后恢复出编辑内容；恢复会消费草稿，后续再次保存同一页面只覆盖一个草稿槽位；放弃恢复会清除草稿且不打开文档。

## 实现与测试入口

- 写入：`src/canvas/components/editor_hooks/use_editor_autosave.js` →
  `editor-autosave.js`（600 ms 防抖，`flush()` 立即写）→
  `src/store/design_store.js` 的 `saveEditorDrafts()` →
  `src/shared/crash_recovery.js` 的 `saveCrashDraft()`。
- 存储：优先 IndexedDB（`voo-crash-recovery/drafts`），不可用时回退 localStorage（键前缀 `voo.crashDraft.`），再回退进程内 Map。
- 恢复：应用启动时 `CrashRecoveryPrompt`（`src/canvas/components/crash_recovery_prompt.jsx`）调用
  `loadLatestCrashDraft()`，随后 `resolveCrashRecovery()` → `design_store.restoreCrashDraft()`，
  并清除草稿。
- 新增测试：`tests/unit/crash_recovery_qa.test.js`。

## 测试方法

1. 打开文档（`newVooProject`），对当前页做可观察编辑（新增一个带固定 id 的矩形），
   通过真实的 `createEditorDraftSaver().flush()` 触发自动保存。
2. 模拟崩溃：保留持久层（测试用内存实现的 localStorage 代替浏览器持久存储），
   用 `vi.resetModules()` 丢弃全部模块级缓存和 Zustand 内存 store；
   不调用 `dispose()`、不执行正常保存/卸载清理。
3. 重新加载恢复模块，`loadLatestCrashDraft()` → `resolveCrashRecovery(draft, true)`，
   断言恢复后的文档节点包含该编辑、`isDirty === true`、草稿已被清除。

反向验证：临时禁用 `saveCrashDraft` 的 localStorage 持久化分支后，用例 1 在草稿持久化断言处失败、
用例 2 因 `draft` 为 null 失败（3 个用例中 2 个失败），说明测试确实依赖崩溃草稿而不是内存残留；
产品代码已还原，工作区干净。

## 两次运行结果（连续）

```
RUN 1: ✓ tests/unit/crash_recovery_qa.test.js (3 tests) 246ms
       Test Files 1 passed (1) | Tests 3 passed (3) | Duration 577ms

RUN 2: ✓ tests/unit/crash_recovery_qa.test.js (3 tests) 276ms
       Test Files 1 passed (1) | Tests 3 passed (3) | Duration 569ms
```

相关回归（同一次运行，28 个既有用例）：

- `tests/unit/crash_recovery_prompt.test.jsx`：8 passed
- `tests/unit/commercial_robustness.test.js`：5 passed
- `tests/unit/selection_and_component_actions.test.js`：7 passed
- `tests/unit/multi_document_tabs.test.js`：8 passed

## 边界结果

- **恢复后再次保存不产生重复草稿**：恢复并清除后草稿数为 0；对恢复出的页面连续保存两次，
  localStorage 中仍只有一个 `voo.crashDraft.<pageId>` 键，`loadLatestCrashDraft()` 返回该页面。
- **恢复提示可关闭**：`resolveCrashRecovery(draft, false, store, onClose)` 会调用关闭回调、
  保持欢迎页且不打开文档，并删除草稿（之后 `loadLatestCrashDraft()` 为 null，不会再次弹出）。

## 观察与限制

- 当前启动提示是静默自动恢复：`CrashRecoveryPrompt` 渲染为 `null`，恢复后立即清除草稿；
  `CrashRecoveryDialog` 的“丢弃”路径即关闭入口。若产品希望改成用户可见的确认弹窗，需要另行改动
  （本任务按要求未改产品代码）。
- 测试环境为 Node，没有 IndexedDB，因此覆盖的是 localStorage 回退路径（既有单元测试同样如此）；
  IndexedDB 分支未在真实浏览器中验证。
- “崩溃”是模块/进程内存丢弃的模拟，不是真实进程 kill；持久层保留，符合崩溃恢复的核心前提。

## 改动文件

- `tests/unit/crash_recovery_qa.test.js`（新增）
- `docs/qa/crash-recovery-qa.md`（本报告）
