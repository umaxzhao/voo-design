# 并发编辑 QA 报告（冲突提示 + 保存竞态/持久性）

范围：同一文档在两个编辑器实例中同时打开、分别编辑并保存时的持久化行为，以及保存冲突修复留下的三个风险。未涉及导入导出、迁移、崩溃恢复。

## 结论

- **静默覆盖已修复**：保存到原路径前比较“加载时的文件指纹”和“当前磁盘指纹”，不一致时提供
  **覆盖 / 另存为冲突副本 / 取消** 三个选择。
- **本轮处理了三个剩余风险**：写入期间的竞态（临时文件 + 重校验 + rename）、整文件哈希成本
  （mtime+size 预检，仅在元数据变化时哈希）、其他打开路径的指纹记录。
- 仍有一个物理上无法完全消除的小窗口（重校验到 rename 之间），以及 FSA 路径只能写后校验；
  详见“剩余风险”。

## 修复前基线（提交 dfb48413）

旧测试固定的是缺陷行为：整文档 last-write-wins，没有合并，也没有冲突提示。

| 检查点 | node-a | node-b |
| --- | --- | --- |
| 初始 | `alpha original` / `Label A` | `beta original` / `Label B` |
| A 保存后 | `alpha from A` / `Label A edited` | `beta original` |
| B 基于旧副本保存后 | **`alpha original`（A 的编辑丢失）** | `beta from B` |

旧测试连续两次 1/1 通过（775ms、725ms），`window.confirm` 从未被调用。

## 核心修复

- 打开文件时对实际字节计算 SHA-256 指纹（含长度）并记录 mtime+size 戳，存入
  `design_store.fileFingerprint` / `fileStamp`；两者都加入标签页快照字段。
- 保存到原路径时（Save As / 导出不检查）先比较 mtime+size；相同则跳过哈希，不同才读取
  磁盘字节并比较指纹。读取来源依次为 `electronAPI.readFileBytes`、FSA
  `handle.getFile()`、`workspaceStorage.readFileBytes`。
- 指纹不一致时调用 `conflictResolver`（`saveVooProject` 可注入）：
  - Electron 默认走原生三按钮对话框：`dialog:saveConflict` IPC →
    `preload.confirmSaveConflict`，文案在 `electron/native-messages.cjs`（中/英）；
  - 浏览器无原生对话框时用两次确认暴露三个结果。
- `overwrite` 写回原路径；`copy` 写入 `<名称> (conflicted copy <时间戳>).voo` 并切换为当前文件；
  `cancel` 不写文件并保持 dirty。

## 本轮修复的三个风险

### 1) 检查与写入之间的 TOCTOU

- Electron 保存改为：把字节写到同目录临时文件 → 重新检查目标文件 → `rename` 覆盖。
  新增 `fs:rename` / `fs:unlink` IPC（`electron/main.cjs`、`electron/preload.cjs`）。
- 重校验同样先用 mtime+size，戳变化才哈希。若写入期间目标又被其他窗口修改，会再次弹出
  三选一（参数带 `duringWrite: true`）；取消会删除临时文件并保留对方版本。
- 测试：在临时文件写入的回调里模拟另一个窗口改写目标，resolver 第一次返回 overwrite、
  第二次返回 cancel；断言第二次提示带 `duringWrite`，目标保留外部写入的字节，临时文件被删除。

### 2) 整文件哈希成本

- 在 20k 节点、130.9 MB 文档上实测：SHA-256 **54–56 ms**，stat **0.05–0.08 ms**
  （约 700–1100 倍差距），且哈希还需要完整读取文件。
- 因此加入 mtime+size 预检：戳未变时完全不读文件；戳变化时才哈希，避免“只是 touch”被误报冲突。
- 测试：未变化时 `readFileBytes` 一次都没有调用；只改 mtime 不改内容时哈希执行一次、resolver
  未被调用、保存成功。

### 3) 其他打开路径的指纹

- `openVooSource()` 现在在分支前统一计算指纹和戳，并传给 `.voo`、SVG、PSD、Figma、Pen 的
  `loadVooProject`，不再只有 `.voo` 记录。
- 测试：打开 SVG 后断言 store 中的 `fileFingerprint`（sha256）与 `fileStamp` 对应磁盘内容。
- 仍未覆盖：位图导入（不是文档）、功能上线前已打开的旧会话（无指纹）、无路径的下载保存、
  以及 FSA 路径只能写后校验（见下）。

## 行为表

| 场景 / 选择 | 原文件 | 冲突副本 | 当前 store | 测试断言 |
| --- | --- | --- | --- | --- |
| `overwrite` | B 的完整文档（A 的修改按用户选择被覆盖） | 无 | 原路径，`isDirty=false` | 原文件 node-a 为 `alpha original`、node-b 为 `beta from B`；重开与 B 文档深度相等 |
| `copy` | **保持不变，仍是 A 的版本** | 包含 B 的版本 | 副本路径，`isDirty=false` | 原文件与 A 保存后字节完全相同；副本重开与 B 文档深度相等 |
| `cancel` | 保持不变，仍是 A 的版本 | 无 | 原路径，`isDirty=true` | `{canceled:true, conflict:true}`，没有第二次写入 |
| mtime 被 touch、内容未变 | 正常写入 | 无 | 正常更新 | 哈希执行一次，resolver 未被调用 |
| 写入期间文件再次变化 | 保留外部写入的版本 | 无（本次选择 cancel） | 保持 dirty | resolver 被调用两次，第二次 `duringWrite:true`；临时文件被删除 |
| 未发生外部修改 | 正常写入 | 无 | 正常更新 | 不读取整文件，resolver 未被调用 |
| 未注入 resolver | 原生对话框 | — | — | `confirmSaveConflict` 收到 `{fileName, filePath}`，cancel 后不写入 |
| 非 `.voo` 打开（SVG） | — | — | 记录指纹与戳 | `fileFingerprint` 为 sha256，`fileStamp` 等于磁盘 mtime:size |

## 测试与两次结果

`tests/unit/concurrent_editing_qa.test.js`（8 个用例）：两个实例是两套独立模块图和 Zustand
store（显式断言不相等），共享同一个文件 Map 与 stat 表。

```
RUN 1: ✓ tests/unit/concurrent_editing_qa.test.js (8 tests) 1402ms
       Tests 8 passed (8) | Duration 1.62s

RUN 2: ✓ tests/unit/concurrent_editing_qa.test.js (8 tests) 1554ms
       Tests 8 passed (8) | Duration 1.75s
```

相关回归（本任务内运行，97 个用例全部通过，含新增 8 个）：`voo_file_save`(8)、
`roundtrip`(16)、`multi_document_tabs`(8)、`snapshot_io`(5)、`open-project`(16)、
`workspace_dashboard_integration`(11)、`adversarial_workspace_file_actions_challenge`(24)、
`large_document_qa`(1)。

20k 节点 / 130.9 MB 大文档的多次实测：保存 941–1191 ms、重开 667–1059 ms、
峰值 RSS 增量 1598–1642 MB（预算 2048 MB）、SHA-256 54–56 ms、stat 0.05–0.08 ms。

## 保存中途被杀（durability）

`tests/unit/kill_during_save_qa.test.js`（2 个用例）：

**项目文件保存（temp-write + rename）**

- 先成功保存一次建立基线（node-a = `baseline A`）。
- 第二次保存时，`writeFileBytes` 写完临时文件后返回一个永不 resolve 的 Promise，模拟进程在
  rename 前被杀；没有执行任何 catch 清理。
- 断言：目标文件的字节、mtime 与 size 与基线完全一致；孤儿 `.tmp` 文件存在，且其中是未提交的
  `uncommitted A`。
- 恢复：`vi.resetModules()` 模拟重启，新实例打开原文件得到 `baseline A`，随后继续编辑并保存成功
  （最终为 `recovered A`）。
- 打开项目时会清理遗留的孤儿临时文件：`cleanupStaleSaveTemps()` 只处理同目录下
  `<目标文件>.*.tmp`，跳过本进程正在写入的临时文件和 1 小时内的新文件；清理失败不阻塞打开。
- 测试：一个 2 小时前的孤儿、一个 1 秒前的新临时文件、一个正在挂起写入的活动临时文件，
  再次打开项目后只有孤儿被删除（`deleteFile` 仅收到孤儿路径），活动文件与新文件保留。
- 残余：被杀到下次打开之间的孤儿仍会短暂存在；清理只针对同一目标文件前缀。

**自动保存草稿（crash recovery）**

- 先写入旧草稿 `old-edit`（savedAt=10）。
- 下一次 `saveCrashDraft` 时，localStorage 的 `setItem` 在提交前抛错，模拟进程在原子写入完成前
  死亡；进程内代码回退到内存并返回 true。
- 重启后内存丢失：`loadLatestCrashDraft()` 仍返回旧草稿，`resolveCrashRecovery()` 成功恢复
  `old-edit`，未出现 `new-edit`，恢复后草稿被清除。
- localStorage 单键写入本身是原子的：被杀只会留下旧值或新值，不会半写；本用例验证旧值仍可恢复。

```
RUN 1: ✓ tests/unit/kill_during_save_qa.test.js (3 tests) 1131ms
RUN 2: ✓ tests/unit/kill_during_save_qa.test.js (3 tests) 903ms
```

## 冲突副本命名

`conflictedCopyPath()` / `uniqueConflictedCopyPath()` 在写副本前逐名检查是否已存在，存在则追加
` (2)`、` (3)`……；文件名按 UTF-8 字节截断，保证 basename ≤ 240 字节（为标记和后缀留余量）。

| 场景 | 候选 / 实际名称 | 结果 |
| --- | --- | --- |
| 普通冲突 | `Poster (conflicted copy 2026-01-02T03-04-05-006).voo` | 写副本，原文件不动 |
| 同一秒第二次冲突（候选已存在） | `… (conflicted copy …).voo` → `… (conflicted copy …) (2).voo` | 不覆盖已有副本 |
| 已有同名副本 | `… (2).voo` → `… (3).voo` | 继续追加后缀 |
| 超长原名 | 原名 stem 截断到 240 字节以内 + 标记 + `.voo` | 名称合法、仍可辨认 |
| 原文件 | 任何 copy 分支都不写原路径 | 字节不变 |

测试同时覆盖了真实保存路径：把候选副本文件预先放进共享存储，再让 B 以 `copy` 保存；
断言新副本带 ` (2)` 后缀、预置副本内容不变、原文件仍是 A 的版本、新副本是 B 的版本。

```
RUN 1: ✓ tests/unit/concurrent_editing_qa.test.js (11 tests) 1598ms
RUN 2: ✓ tests/unit/concurrent_editing_qa.test.js (11 tests) 3902ms
```

## 打开期间的磁盘变更检测

仓库已有工作区级 `fs.watch`（`workspace_manager` → `workspace:changed`），但打开中的编辑器文档
并不响应它，也没有针对当前文件的 watcher。本次新增：

- `createDiskChangeWatcher()`：优先用目录级 `fs.watch`（Electron `fs:watch` / `fs:unwatch`
  IPC，preload 暴露 `watchFile(path, handler)`），事件到达即检查；watch 不可用或抛错时回退到
  每 3 秒轮询。检查仍先用 mtime+size 预检，戳未变则完全跳过读取；戳变化才计算内容指纹。
  读完后再次读取 store，若期间自己的保存已完成则丢弃这次观察（避免误报）；同一外部指纹只提示
  一次；本进程有活动临时写入时跳过。
- `useDiskChangeWatch()`：挂在 `image_editor` 上，文件路径/句柄存在时启动。
- `reloadDocumentFromDisk()`：出现外部变更时提示。选择 reload 会从磁盘读取字节并经
  `openVooProject()` 重新打开，然后强制关闭旧标签页（真正丢弃本地编辑）；选择 keep 则保留。

延迟对比：修复前最坏 3000 ms（轮询间隔）；使用 `fs.watch` 后事件驱动，单元测试中从事件到
检测完成实测 **0.02 ms**（不含操作系统投递事件的时间）；watch 不可用时仍是最坏 3000 ms。

测试 `tests/unit/disk_change_watch_qa.test.js`（12 个用例）：

- 有 watch → 不启动轮询，事件到达即提示，stop 时调用 unsubscribe；
- 生命周期：10 次打开/关闭后活动 watcher 始终回到 0（watch 启动 10 次、释放 10 次）；
- 切换文档：先 stop 旧 watcher 再 start 新 watcher，活动数始终为 1，不会累积；
- 重复 stop 不会重复释放同一个 watcher；
- 轮询回退：10 次打开/关闭各调度一次、取消一次，第二次 stop 不会重复取消；
- watch 返回 null 或抛错 → 回退到 3000 ms 轮询，stop 时清理定时器；
- 默认 watch 通过 `window.electronAPI.watchFile(path, handler)` 接线，stop 调用其返回的 unsubscribe（preload 内部即 `fs:unwatch`）；
- 外部变更 → 带新指纹回调一次；
- mtime+size 未变 → 不读取文件、不提示；
- 读取期间自己的保存落地 → 不误报；
- 同一指纹重复事件 → 只提示一次；
- 选择 reload → 从磁盘重开并关闭旧标签（confirm 回调返回 true）；
- 选择 keep → 不重开、不关闭；
- 只有 FSA handle 时 → 通过 `getFile()` 读取并重开。

```
RUN 1: ✓ tests/unit/disk_change_watch_qa.test.js (12 tests) 5ms | Duration 874ms
RUN 2: ✓ tests/unit/disk_change_watch_qa.test.js (12 tests) 5ms | Duration 817ms
```

## 剩余风险

- 重校验与 rename 之间仍有极小的 TOCTOU 窗口；真正的原子比较写入需要存储层 CAS 支持。
- File System Access 路径没有原子 rename，只能在写完后重读校验；发现并发修改时返回
  `{success:false, conflict:true, uncertain:true}`，无法阻止已经发生的覆盖。
- FSA 的冲突副本重名检查依赖目录句柄；目录句柄不可用时仍由系统文件选择器的覆盖确认兜底。
- 有 `fs.watch` 时最坏延迟取决于操作系统投递事件（通常远小于 3 秒，但无法在 Node 单元测试中测量）；
  watch 不可用时仍有最多 3 秒延迟。部分平台可能丢事件或省略文件名，主进程会转发 null 文件名并让
  渲染进程重新检查。浏览器回退提示使用 `window.confirm`，不是原生三按钮。
- React hook 本身未做渲染测试；轮询与重载逻辑（`createDiskChangeWatcher` / `reloadDocumentFromDisk`）
  由 7 个单元用例直接覆盖。
- 原生三按钮对话框只有单元级注入测试，未做 Electron GUI 端到端点击验证。
- 首次保存到“已变化”的文件时仍需要一次完整哈希；无 stat 支持的主机也只能回退到哈希。
- 保存中途被杀仍会留下 `.tmp` 孤儿文件，直到下次打开同一项目时才清理；原文件不受影响。
- **IndexedDB 事务原子性（文档化限制）**：草稿 store 的写入依赖 IndexedDB 事务“整体提交或整体回滚”，
  因此进程被杀不会留下半条草稿记录。本次 Node 环境没有 IndexedDB，无法直接执行该路径；
  中断测试覆盖的是崩溃草稿的 localStorage 路径（单键写入同样是原子的）。

## 改动文件

产品代码：

- `src/canvas/store/project_io.js`（指纹、戳、预检、临时文件 + 重校验、三种选择、磁盘变更轮询、重载）
- `src/canvas/components/editor_hooks/use_disk_change_watch.js`、`src/canvas/components/image_editor.jsx`（挂载轮询）
- `src/store/design_store.js`（`fileFingerprint` / `fileStamp` 状态、标签页快照与重置）
- `electron/main.cjs`、`electron/preload.cjs`（`fs:stat` / `fs:rename` / `fs:unlink` 与原生冲突对话框）
- `electron/native-messages.cjs`（中/英文案）
- `src/shared/i18n/extended-en.js`、`src/shared/i18n/extended-zh.js`（浏览器回退文案）

测试与报告：

- `tests/unit/concurrent_editing_qa.test.js`
- `tests/unit/large_document_qa.test.js`（增加 SHA-256 / stat 计时）
- `tests/unit/kill_during_save_qa.test.js`（保存中途被杀与草稿中断）
- `tests/unit/disk_change_watch_qa.test.js`（打开期间的磁盘变更）
- `docs/qa/concurrent-editing-qa.md`（本报告）
