# 基线全量单测分析（Baseline Test Triage）

- 工作树：`/Users/umax/orca/workspaces/voo_design/voo-baseline-full-tests`
- 分支：`umaxzhao/voo-baseline-full-tests`
- 基线提交：`617f2806 docs(mcp): refresh the runner hash for the export fix`
- 环境：macOS arm64、Node `v24.22.3`、npm `11.19.1`、Vitest `2.1.9`
- 依赖：`npm ci --no-audit --no-fund`（583 个包）
- 运行命令：`npx vitest run`
- 原始日志：`/private/tmp/voo-baseline-tests.log`
- 构建 `dist/` 后的复跑日志：`/private/tmp/voo-baseline-tests-after-dist.log`

## 结论摘要

首次全量运行（干净工作树，未构建 `dist/`）：

- 测试文件：793 个，4 个失败、789 个通过
- 用例：6,336 个，10 个失败、6,326 个通过、0 跳过

分类数量（按失败用例）：

| 类别 | 数量 | 说明 |
| --- | --- | --- |
| A 真实产品 bug | 0 | 无 |
| B 上游缺失文件 | 1 | `reports/r7/accept-console.log` 被 MANIFEST 引用但仓库中没有 |
| C 环境/依赖问题 | 5 | 未构建 `dist/`；执行 `node scripts/ensure-dist.mjs` 后 5 项全部通过 |
| D flaky | 0 | 同一测试重跑 2 次结果完全一致，均失败 |
| E 测试契约漂移（补充类别） | 4 | 测试仍断言旧实现；产品功能本身未发现错误 |

> A-D 四个类别无法准确描述“实现已按提交 `fac16d5c` 变更、测试未同步”的 4 项失败，故补充
> E 类（测试过期/契约漂移），并明确它们不是功能 bug。若必须归入 A-D，它们最接近 A
> （产品侧契约变更导致），但不应作为 A 类产品缺陷处理。

构建 `dist/` 后完整复跑：3 个文件失败、790 个通过；用例 5 个失败、6,331 个通过。
即首次运行中的 5 个 `dist/` 相关失败全部消失。

## 失败明细

| # | 文件 | 用例 | 类别 | 证据（错误摘要） | 重跑结果 |
| --- | --- | --- | --- | --- | --- |
| 1 | `tests/unit/adversarial_isolation_electron_safety.test.js` | Adversarial Challenger: Runtime Isolation & Artifact Leaks > dist directory exists and contains index.html and assets | C | `AssertionError: expected false to be true`（`:14`，`dist/` 不存在） | 重跑 2 次均失败；`node scripts/ensure-dist.mjs` 后通过 |
| 2 | 同上 | strictly zero hardcoded `/Users/` or absolute filesystem path leaks in dist | C | `ENOENT: no such file or directory, scandir '.../dist/assets'`（`:41`） | 同上，构建后通过 |
| 3 | 同上 | all static/dynamic imports and CSS url references resolve without 404s | C | `ENOENT: ... scandir '.../dist/assets'`（`:61`） | 同上，构建后通过 |
| 4 | 同上 | ONNX Runtime WASM exists and is non-empty | C | `AssertionError: expected false to be true`（`:111`，`dist/ort/...` 不存在） | 同上，构建后通过 |
| 5 | 同上 | surfaces security vulnerabilities: Missing CSP, unconstrained fs IPC, and missing navigation guards | C | `ENOENT: ... open '.../dist/index.html'`（`:334`） | 同上，构建后通过 |
| 6 | `tests/unit/tauri_desktop_file_io.test.js` | writes optional text content when saveFileDialog is called with content | E | 期望 `["write_file_text", {...}]`；实际第二次调用为 `["write_file_text", {...}, undefined]`，多一个显式 `undefined` 第三参（`:50`） | 重跑 2 次均失败；功能行为正确 |
| 7 | 同上 | drains Finder-open paths from the native queue without using the picker | E | 期望 2 个参数；实际 `["take_pending_voo_files", {}, undefined]`（`:80`） | 重跑 2 次均失败 |
| 8 | 同上 | serializes Uint8Array bytes cleanly in writeFileBytes | E | 期望单次 `write_file_bytes`；实际为 `write_start` → `write_chunk`（raw bytes + `x-write-id` header）→ `write_finish`（`:91`），来自提交 `fac16d5c perf(tauri): stream large writes in chunks with backpressure` | 重跑 2 次均失败；Rust 侧 `write_chunk` 命令存在并按 raw body 处理 |
| 9 | `tests/unit/unified_voo_storage.test.js` | Tauri desktop bridge native workspace disk adapter > exposes workspace bridge on vooDesktop and electronAPI with Uint8Array read/write and change notifications | E | 期望 `["workspace_write_file_bytes", {...}]`；实际第三参为显式 `undefined`（`:158`），参数内容本身一致 | 重跑 2 次均失败 |
| 10 | `tests/unit/windows_acceptance_verifier.test.js` | Windows acceptance verifier > hard-gates a real report through package-check and writes the summary | B | `package-check` 退出 1：`missing ./reports/r7/accept-console.log`（`:190`）。`deliverables/windows-storyboard-acceptance/MANIFEST.sha256:16` 引用了该文件，但 `git ls-files` 中不存在 | 重跑 2 次均失败 |

## 分类说明

### A 类：真实产品 bug

无。

### B 类：上游缺失文件

`deliverables/windows-storyboard-acceptance/reports/r7/accept-console.log` 被
`MANIFEST.sha256` 引用，但未提交到仓库；`package-check.mjs` 会校验 MANIFEST 中的每个文件，
因此测试中的真实报告门禁必然失败。若该日志是验收时生成的产物，应将其从 MANIFEST 移除、
提交一份样例，或让 `package-check` 对生成型日志提供显式豁免。

### C 类：环境/依赖问题

`npx vitest run` 不会触发 `npm test` 的 `pretest`（`copy:canvaskit` + `scripts/ensure-dist.mjs`），
所以干净工作树中没有 `dist/`，`adversarial_isolation_electron_safety.test.js` 的 5 项检查
直接失败。执行 `node scripts/ensure-dist.mjs`（生产构建）后，该文件 8 项全部通过。
这不是产品缺陷；用 `npm test` 或在运行前构建 `dist/` 即可消除。

### D 类：flaky

无。4 个失败文件各重跑 2 次，失败集合与首次运行完全相同（10/10）。

### E 类：测试契约漂移（补充）

- 提交 `fac16d5c` 将 `tauriInvoke(cmd, args, options)` 改为始终把 `options` 作为第三参传给
  `invoke`，即使其为 `undefined`；3 项断言使用精确参数匹配的测试因此失败。
- 同一提交把 `writeFileBytes` 从单次 `write_file_bytes` 改为分块流式写入，但
  `tauri_desktop_file_io.test.js` 仍断言旧协议。
- 建议：更新上述测试到新契约；或让 `tauriInvoke` 仅在 `options !== undefined` 时传第三参。
  未发现需要修改产品功能的证据。

## 复现命令

```sh
npm ci --no-audit --no-fund
git log --oneline -1
npx vitest run                    # 10 项失败
node scripts/ensure-dist.mjs      # 生成 dist/
npx vitest run                    # 5 项失败（仅剩 B、E 类）
```
