# 跳过测试审计（Skipped Tests Audit）

| 项 | 值 |
| --- | --- |
| 日期 | 2026-12-11 |
| 分支 | `umaxzhao/voo-skipped-tests-audit` |
| 基线 | `617f2806` |
| 范围 | `tests/unit`（Vitest）、`tests/e2e`（Playwright harness）、`tests/export`、`deliverables/**` 中的独立 Vitest、`native/**` Rust 测试 |
| 方法 | 只读静态检索；用 `node` 直接 ESM import 探测 skip 条件；未执行 Vitest / Playwright（本 worktree 没有 `node_modules`） |
| 产品代码改动 | 无 |

## 1. 结论摘要

当前代码库**没有硬跳过标记**：`it.skip` / `test.skip` / `describe.skip` / `xit` / `xdescribe` / `it.todo` / `test.todo` 均为 0，也没有 `.only` / `fit` / `fdescribe`、Rust `#[ignore]`、`pytest.skip` 或 `unittest.skip`。

唯一的代码级条件跳过是 **14 个 `describe.skipIf(!isImplemented)`**，分布在 2 个文件，覆盖 **69 个 `it`**。它们依赖“被测模块是否存在并导出约定函数”。在本 worktree 中两个模块都存在且导出正常，实测 `isImplemented === true`，所以这 69 个用例**当前实际没有被跳过**；但一旦模块 import 失败，它们会连同整个 describe 静默消失，而配套的 availability 测试用 `expect(true).toBe(true)` 占位，不会报警。

另外有 **1 个 Vitest 用例**依赖未设置的 `VOO_LEAK_CHECK_PATH` 而静默通过；**e2e** 侧有 **4 个整脚本**、**6 个流程检查**、**2 个断言段**以及 `ui-audit` 的动态状态可以被跳过。

### 1.1 统计总览

| 跳过类型 | 命中 | 当前实际跳过 |
| --- | --- | --- |
| 硬跳过标记（`.skip` / `.todo` / `xit` / `xdescribe`） | 0 | 0 |
| 条件跳过 `describe.skipIf` | 14 个 describe / 69 个 `it`（2 个文件） | 0（模块已实现并导出，`isImplemented === true`） |
| 运行时环境变量静默通过（unit） | 1 个 `it` | 1（`VOO_LEAK_CHECK_PATH` 未设置时） |
| e2e 整脚本跳过 | 4 个脚本 | 视环境 |
| e2e 流程级 `SKIP` | 6 处（4 个 flow） | 视 UI 状态；`SKIP` 会使脚本退出码为 1 |
| e2e 断言级软跳过 | 2 处 | 视浏览器能力 / 异常 |
| `ui-audit` 状态跳过 | 2 个 state × 若干宽度组合 | 视宽度 |
| 默认门禁外测试 | `tests/export` 1 文件、`deliverables` 1 文件、167 个 `*.e2e.mjs` | 是（需显式运行） |

### 1.2 按原因分类

| 原因 | 数量 | 明细 |
| --- | --- | --- |
| 能力探测（模块是否存在） | 14 块 / 69 `it` | Boolean 7 块 / 36 `it`；Expand Stroke 7 块 / 33 `it` |
| 环境变量缺失（URL / 凭证 / 检查路径） | unit 1 `it`；e2e 3 脚本 | `online-editor-smoke`、`online-alt-group`、`claude_agent`；`adversarial_isolation_electron_safety` 的 leak check |
| 平台不适用 | e2e 1 脚本 | `linux-window-chrome` |
| 浏览器能力 | e2e 1 处 | MP4 recorder |
| 响应式状态不存在 | 2 个 state | `editor-tool-options-menu`、`home-settings` |
| 异常被吞 | e2e 1 处 | `presentation-export-stress` 的 worker 质量检查 |
| 诊断 / 子集开关 | 4 个开关 | `canvas_fps`、`image-network`、`roundtrip`（`hosted-web-image` 的两个 env 是模式选择，不是跳过） |

### 1.3 建议恢复的数量

**建议恢复 15 项**：14 个 `describe.skipIf` 改为普通 `describe`（即 69 个 `it` 全部无条件执行），加上 1 个 `VOO_LEAK_CHECK_PATH` 条件用例。另有 **7 处软跳过建议改为硬失败**（6 个 `critical_flows` 流程 + 1 个 worker 质量检查）。没有测试文件必须删除；`online-alt-group.smoke.mjs` 建议合并或接线（见 §5.3）。

## 2. 条件跳过：`describe.skipIf`

两个文件的写法一致（`tests/unit/boolean_engine_e2e.test.js:13-29`、`tests/unit/expand_stroke_e2e.test.js:12-28`）：

```js
const engine = await (async () => {
  try { return await import(/* @vite-ignore */ "../../src/canvas/editor/path_boolean_engine.js"); }
  catch { return null; }
})();
const isImplemented = Boolean(engine && typeof engine.booleanUnion === "function" && ...);
const { booleanUnion = () => null, ... } = engine || {};
...
describe.skipIf(!isImplemented)("Boolean Engine - Tier 1: Union Operations", () => { ... });
```

`expand_stroke_e2e.test.js` 同理，探测 `expandStrokeToPathNode`。

**探测结果（本 worktree，直接 ESM import）**：

```text
booleanUnion:function booleanSubtract:function booleanIntersect:function booleanExclude:function
expandStrokeToPathNode:function
```

因此 14 个块当前都不会被跳过。若模块缺失，最多会有 69 个 `it` 被跳过。

| # | 文件:行 | 名称 | it 数 | 跳过原因 | 是否仍然合理 | 替代覆盖 | 建议 |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| 1 | `tests/unit/boolean_engine_e2e.test.js:145` | Boolean Engine - Tier 1: Union Operations | 5 | `skipIf(!isImplemented)`；模块缺失或导出不全时跳过 | **否**：milestone 门闩已过期，模块已实现 | `path_boolean_engine.test.js`、`path-boolean-contract.test.js`、`path_boolean_topological_invariants.test.js`、`challenger_m1_boolean_stress.test.js`、`boolean-outline.test.js` | 改为普通 `describe` |
| 2 | `tests/unit/boolean_engine_e2e.test.js:210` | Boolean Engine - Tier 1: Subtract Operations | 5 | 同上 | **否** | 同上 | 同上 |
| 3 | `tests/unit/boolean_engine_e2e.test.js:270` | Boolean Engine - Tier 1: Intersect Operations | 5 | 同上 | **否** | 同上 | 同上 |
| 4 | `tests/unit/boolean_engine_e2e.test.js:330` | Boolean Engine - Tier 1: Exclude (XOR) Operations | 5 | 同上 | **否** | 同上 | 同上 |
| 5 | `tests/unit/boolean_engine_e2e.test.js:386` | Boolean Engine - Tier 2: Boundary Cases | 9 | 同上 | **否** | 同上 | 同上 |
| 6 | `tests/unit/boolean_engine_e2e.test.js:497` | Boolean Engine - Tier 3: Pairwise Combinations | 2 | 同上 | **否** | 同上 | 同上 |
| 7 | `tests/unit/boolean_engine_e2e.test.js:560` | Boolean Engine - Tier 4: Real-World Scenarios | 5 | 同上 | **否** | 同上 | 同上 |
| 8 | `tests/unit/expand_stroke_e2e.test.js:139` | Expand Stroke - Tier 1: Stroke Caps | 5 | `skipIf(!isImplemented)`；`expandStrokeToPathNode` 缺失时跳过 | **否**：模块已实现 | `container-command-boundaries.test.js:132`、`tests/e2e/destructive-boolean.e2e.mjs` | 改为普通 `describe` |
| 9 | `tests/unit/expand_stroke_e2e.test.js:207` | Expand Stroke - Tier 1: Stroke Joins | 5 | 同上 | **否** | 同上 | 同上 |
| 10 | `tests/unit/expand_stroke_e2e.test.js:278` | Expand Stroke - Tier 1: Stroke Alignments | 5 | 同上 | **否** | 同上 | 同上 |
| 11 | `tests/unit/expand_stroke_e2e.test.js:336` | Expand Stroke - Tier 1: Open vs Closed & Profiles | 5 | 同上 | **否** | 同上 | 同上 |
| 12 | `tests/unit/expand_stroke_e2e.test.js:418` | Expand Stroke - Tier 2: Boundary Cases | 6 | 同上 | **否** | 同上 | 同上 |
| 13 | `tests/unit/expand_stroke_e2e.test.js:508` | Expand Stroke - Tier 3: Pairwise Combinations | 2 | 同上 | **否** | 同上 | 同上 |
| 14 | `tests/unit/expand_stroke_e2e.test.js:565` | Expand Stroke - Tier 4: Real-World Scenarios | 5 | 同上 | **否** | 同上 | 同上 |

> 说明：这 14 个块今天并没有被跳过，所以“恢复”的实际收益不是增加执行，而是**消除静默跳过的可能性**。建议同时删掉 `= () => null` 的 no-op 兜底和 availability 测试里的 `else { expect(true).toBe(true); }`（`boolean_engine_e2e.test.js:129-143`、`expand_stroke_e2e.test.js:126-137`），改为静态 import + 直接断言导出契约；模块缺失时应在收集阶段直接失败。

## 3. 运行时跳过

### 3.1 Vitest（`npm test`）

| 文件:行 | 名称 | 触发条件 | 跳过原因 | 是否仍然合理 | 替代覆盖 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| `tests/unit/adversarial_isolation_electron_safety.test.js:19` | strictly zero parent repository path leaks in production build artifacts | `process.env.VOO_LEAK_CHECK_PATH` 未设置时 `if (!parentRepoString) return;` | 由环境变量提供“绝不能出现在构建产物里的路径” | **否**：全仓库没有任何脚本或 CI 设置该变量，测试永远空跑 | 同一文件另有 “`/Users/` 或绝对路径泄漏” 检查，但不检查指定的父仓库路径 | 默认使用 worktree 根路径；或未设置时直接 fail，并在 CI 设置 |

### 3.2 e2e / 浏览器 harness

这些文件不在 `npm test` 的 include 内（见 §4），需要显式运行。

| 文件:行 | 名称 | 触发条件 | 跳过原因 | 是否仍然合理 | 替代覆盖 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| `tests/e2e/online-editor-smoke.mjs:14` | 整个 online smoke 脚本 | `VOO_SMOKE_URL` 未设置 → `process.exit(0)` | 需要已部署的编辑器地址 | **是**：`deploy-editor.yml` 的 `online-smoke` job 与 `online-editor-smoke.yml` 会设置；本地有完整 e2e | 本地 e2e 套件 | 保留；可考虑加定时任务 |
| `tests/e2e/online-alt-group.smoke.mjs:6` | 整个 Alt Group online smoke | `VOO_SMOKE_URL` 未设置 → `process.exit(0)` | 同上 | **部分**：没有任何 workflow / npm script 设置它，而且 `online-editor-smoke` 已包含 Alt Group copy 检查 | `online-editor-smoke` 的 Alt Group 流程 | 合并进 online smoke，或接线后保留 |
| `tests/e2e/claude_agent.e2e.mjs:9` | 整个 Claude agent live 集成 | Claude CLI 缺失或未登录 → `process.exit(0)` | 需要本机已登录的外部 CLI | **是**：`editor-module-catalog.mjs` 已归类为 `platform/external` | `codex_agent.e2e.mjs`、unit agent 测试 | 保留为手动集成 |
| `tests/e2e/linux-window-chrome.e2e.mjs:12` | 整个 Linux 窗口 chrome 检查 | `process.platform !== "linux"` → `process.exit(0)` | 平台限定（Electron 窗口/菜单） | **是**：catalog 归类为 `platform/native` | `desktop-window-native.e2e.mjs`（Linux）、Windows 验收文档 | 保留；确保 Linux 发布验证执行 |
| `tests/e2e/critical_flows.e2e.mjs:71,80,94,101,109,149` | New design / Draw and select（3 处）/ Undo and redo / Share link | 对应按钮或面板找不到时 `return "<...> unavailable"`，`flow()` 记为 `SKIP` | UI 控件在当前构建中缺失 | **部分**：`SKIP` 会被打印且最终退出码为 1，不会假装通过；但“控件消失”本身就是回归，应直接断言失败 | 无（这是唯一的本地 critical path） | 改为 `assert` / `throw`，让失败信息直接指出缺失控件 |
| `tests/e2e/editor-project-export.e2e.mjs:91` | MP4 导出用例 | 浏览器不提供 MP4 recorder → `continue` | 浏览器编码能力 | **是** | `tests/unit/media_export.test.js` 等导出单测 | 保留；如可能，在支持的浏览器上覆盖 |
| `tests/e2e/presentation-export-stress.e2e.mjs:89` | worker vs main PNG 编码质量检查 | `catch` 任意异常后只打印 `worker quality check skipped`，`if (quality)` 不执行断言 | 异常被吞 | **否**：worker 编码失败会被静默放过 | 仅此处做 worker/main 像素对比 | 只对已知不支持的能力放行，其余异常应失败 |
| `tests/e2e/ui-audit.e2e.mjs:143` | `editor-tool-options-menu`、`home-settings` 状态 | 窄宽度下 trigger / opener 不可见，`enter()` 返回 `false` → 记入 `statesNotApplicable` | 响应式布局下该状态不存在 | **是**：会写入汇总 JSON，其他宽度仍覆盖 | 其他宽度 / locale / theme 组合 | 保留；补一个“每个 state 至少一个宽度必须执行”的断言 |
| `tests/e2e/canvas_fps.e2e.mjs:188,414` | 节点规模场景与 FPS 阈值 | `VOO_FPS_PIXELS_ONLY=1` 时跳过 `NODE_COUNTS` 循环和 `assertFpsThreshold` | 显式诊断模式 | **是**：默认模式完整执行 | 默认模式 | 保留 |
| `tests/e2e/image-network.e2e.mjs:17` | 未列入 `VOO_NETWORK_CASES` 的网络用例 | 未选中的 case 返回 `Promise.resolve()` | 调试子集 | **部分**：过滤运行时未选 case 也会“通过”，容易被误读为全绿 | 默认全量执行 | 保留默认全量；输出显式的 subset 警告，CI 禁止设置 |
| `tests/e2e/roundtrip.e2e.mjs:101` | 未匹配 `ROUNDTRIP_FILTER` 的 fixture | 过滤 fixture 列表 | 调试子集 | **部分**：同上 | 默认全量执行 | 同上 |

## 4. 默认门禁之外的测试套件

`vite.config.js` 的 Vitest 配置只有：

```js
include: ["tests/unit/**/*.test.{js,jsx}"]
```

因此下列测试不会被 `npm test` 收集：

| 套件 | 位置 | 原因 | 是否仍然合理 | 替代覆盖 | 建议 |
| --- | --- | --- | --- | --- | --- |
| 导出像素回归 | `tests/export/pixels.test.js`（独立配置 `tests/export/export.config.mjs`） | 需要 Playwright + Vite server + golden 像素 | **部分**：它是真正的端到端导出回归，但没有接入 `npm test` 或 `verify-editor-release` | `media_export`、`export_presets`、`image_export_formats`、`export_preview_bounds` 等单测 | 接入 release 验证或明确的 CI 手动任务 |
| Windows Storyboard 协议测试 | `deliverables/windows-storyboard-acceptance/protocol-test/agent_storyboard_acceptance.vitest.test.js` | 独立交付物，不在主应用门禁 | **是** | `tests/unit/agent_storyboard_acceptance.test.js` | 保留 |
| 浏览器 e2e | `tests/e2e/**/*.mjs`（220 个 `.mjs`，其中 167 个 `*.e2e.mjs`） | 需要浏览器、服务器、GPU 或外部服务 | **是**（但不能当作已通过） | 发布验证只运行 `RELEASE_BROWSER_SUITES`（`scripts/editor-module-catalog.mjs:535`）加 `mcp_gateway`；`ADDITIONAL_BROWSER_CHECKS` 明确把 12 项标为 `not-run`（`editor-module-catalog.mjs:537-550`） | 保持“未运行 ≠ 通过”的分类，按优先级逐步接线 |

## 5. 建议

### 5.1 应恢复（15 项）

1. **14 个 `describe.skipIf`（69 个 `it`）** → 普通 `describe`。两个模块均存在并导出，门闩只会在 import 失败时静默吞掉用例。
2. **`tests/unit/adversarial_isolation_electron_safety.test.js:19`** → 默认使用 worktree 根路径，或在 `VOO_LEAK_CHECK_PATH` 未设置时失败，避免永久空跑。

### 5.2 应改为硬失败（7 处）

- `tests/e2e/critical_flows.e2e.mjs` 的 6 个 `return "... unavailable"`：控件缺失应失败并指出控件名。
- `tests/e2e/presentation-export-stress.e2e.mjs:89`：worker 编码异常不应被吞掉。

### 5.3 可删除 / 合并（1 个脚本）

- `tests/e2e/online-alt-group.smoke.mjs`：没有任何 workflow 或 npm script 接线，且 `online-editor-smoke.mjs` 已覆盖 Alt Group copy。建议合并进 online smoke；若确认它提供额外场景，则接线到 `deploy-editor.yml` 或手动 workflow。

没有测试文件建议直接删除。

### 5.4 需要新增测试（5 项）

1. **防静默跳过元测试**：扫描 `tests/**`，禁止“模块缺失时 `expect(true).toBe(true)`”或 `skipIf(!isImplemented)` 这类没有配套失败断言的写法。
2. **leak check 强制化**：测试 `VOO_LEAK_CHECK_PATH` 未设置时是否按预期 fail，或在 CI 中固定设置。
3. **Expand Stroke 的独立单测**：目前除 `expand_stroke_e2e.test.js` 外只有 `container-command-boundaries.test.js:132` 一个直接用例；建议补充 miter limit、inside/outside 对齐、taper profile 等边界。
4. **MP4 导出路径**：若 Playwright Chromium 不支持 MP4 recorder，至少为 `mp4-muxer` / `media-export` 的封装补单测，避免只能靠 e2e 的 `continue`。
5. **`ui-audit` 状态覆盖断言**：确保每个定义的状态至少在一个宽度真正执行，而不是全部落入 `statesNotApplicable`。

### 5.5 建议保留（无需动作）

`online-editor-smoke` 的 URL 条件（已接线）、`claude_agent` 的外部凭证条件、`linux-window-chrome` 的平台条件、MP4 能力跳过、`canvas_fps` 的显式诊断开关，以及 `ui-audit` 的响应式 N/A 状态。

## 6. 其他发现 / 文档漂移

- `docs/audits/benchmark-parity-audit.md:36,131` 仍写着 `snapping_e2e` 有 5 个 `describe.skipIf`。这些块在 `b329d72d`（2026-10-29）被移除，相关覆盖现在由 `tests/unit/snapping-grid.test.js` 等承担；文档已过期。
- `docs/quality-progress.md:206` 写着 “5203 passed / 4 skipped”，与当前树的 0 个硬跳过不一致，属于历史记录。
- `tests/e2e/model3d-pbr.e2e.mjs:3` 的注释声称“WebGL2 缺失时跳过纹理像素断言”，但文件中没有对应的能力判断代码；属于注释漂移，建议改注释或补真实判断。
- `tests/e2e/hosted-web-image.e2e.mjs:12-13` 的 `VOO_WEB_IMAGE_LIVE` / `VOO_TEST_ATTACH_ON_DEMAND` 是分支模式选择，不是跳过；两种模式都会执行真实路径。
- 未发现 `.only` / `fit` / `fdescribe` 焦点标记，也未发现 Rust `#[ignore]`、`pytest.skip`、`unittest.skip` 或 node:test 的 `{ skip: true }`。

## 附录 A：检索命令

```sh
# 显式跳过 / 焦点标记
rg -n --glob '!node_modules' -e '\b(it|test|describe)\.skip\b' -e '\b(it|test|describe)\.todo\b' \
  -e '\bxit\(' -e '\bxdescribe\(' -e '\.skipIf\(' -e '\brunIf\b' -e '\.only\(' .

# 注释掉的测试
rg -n --glob 'tests/**' -e '^\s*//\s*(it|test|describe)\(' -e '/\*\s*(it|test|describe)\(' tests

# 其他框架
rg -n -e '#\[ignore' -e '@Ignore' -e 'pytest\.skip' -e 'unittest\.skip' -e 'XCTSkip' .

# 运行时条件
rg -n --glob 'tests/**' -e 'process\.env\.' -e 'process\.platform' -e 'process\.exit\(0\)' -e 'SKIP|skip' tests
```

## 附录 B：`isImplemented` 探测证据

```text
$ node --input-type=module -e "const m=await import('./src/canvas/editor/path_boolean_engine.js'); ..."
booleanUnion:function booleanSubtract:function booleanIntersect:function booleanExclude:function

$ node --input-type=module -e "const m=await import('./src/canvas/editor/path_expand_stroke.js'); ..."
expandStrokeToPathNode:function
```

两个模块及其传递依赖（`path-boolean-geometry.js`、`path-boolean-clipping.js`、`path-boolean-reconstruction.js`、`shape_to_path.js`、`path_offset.js` 等）均存在，因此 `skipIf(!isImplemented)` 在本 worktree 中为 `skipIf(false)`。
