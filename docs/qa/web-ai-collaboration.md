# Web AI 协作 QA：Gemini / ChatGPT / 本地模型 / VOO Cloud

- 日期：2026-12-11
- 环境：macOS（Apple M4 Pro，24 GB），Chrome 159.0.8154.58，Playwright `channel: "chrome"`（headless）
- 站点：https://voo.run/editor/
- 登录态：把 Chrome 用户数据目录复制到临时目录后使用；原目录未修改，测试结束删除副本。未记录任何密码、cookie 或 token。
- 统一提示词：`设计一张极简咖啡海报，给图层`（协作测试使用更小的任务，见下文）
- 证据：`docs/qa-evidence/web-ai-collab/`

## 结论摘要

| 能力 | 结论 |
| --- | --- |
| VOO Cloud Agent（DeepSeek V4 Pro） | **可用**：139.8 s 生成 59 个可编辑图层，质量好 |
| VOO Cloud Gemini 模型 | **不可用**：3.1 Pro 连续两次 504；4 Neon 402（积分不足） |
| VOO Cloud ChatGPT 模型 | **不可用**：GPT-6.2 Sol 403 `modelNotPriced`；GPT-6 Luna 402（积分不足） |
| ChatGPT Web / Gemini Web | **不可用**：网页会话未安装 VOO Chrome 扩展，提交后弹出安装引导 |
| 本地模型 | **不可用**：Web 端没有 VOO Local Engine，模型菜单只有 VOO Cloud 一组 |
| 多 Bot 协作 | 共享画布和同一个会话；模型是全局设置；跨 Bot 的图层读取失败（见第 5 节） |

测试期间账号积分从 70 降到 14（4 Neon 的提示显示“余额 70，需预留 146”；后续请求显示“余额 14，需预留 19”）。未充值。

## 1. 测试方法

1. 复制 Chrome 用户数据目录到临时目录，用 Playwright `launchPersistentContext` + `channel: "chrome"` 启动。
2. 打开 `/editor/` → “新建”进入编辑器 → 点右下角 VOO Agent 头像打开右侧 Agent 面板。
3. 每个模型先“新建对话”，在模型选择器中显式选择，再发送同一提示词。
4. 计时从点击“发送”开始，到“取消”按钮消失且发送按钮恢复可用为止。界面出现“重试上一条提示词”时重试一次。
5. 记录 Agent 回复、图层数、页面错误、HTTP 4xx/5xx 和截图。

## 2. 模型矩阵

| 模型 | 入口 | 结果 | 耗时 | 问题 | 截图 |
| --- | --- | --- | --- | --- | --- |
| 3.1 Pro（Gemini，`gemini-3.1-pro-preview`） | Agent 面板 → 模型选择 | 失败（重试 2 次） | 307.7 s（171.9 + 135.8） | `504 Gateway Time-out`（nginx），POST `v1/ai/google/.../gemini-3.1-pro-preview:streamGenerateContent` | `docs/qa-evidence/web-ai-collab/gemini-3.1-pro.png` |
| 4 Neon（Gemini，`gemini-4-neon`） | Agent 面板 → 模型选择 | 失败 | 5.5 s | `402`：VOO 积分不足，余额 70，本次需预留 146 | `docs/qa-evidence/web-ai-collab/gemini-4-neon.png` |
| GPT-6.2 Sol（ChatGPT） | Agent 面板 → 模型选择 | 失败（重试 2 次） | 11.0 s | `403 {"error":"modelNotPriced"}`，POST `v1/ai/openai/v1/chat/completions` | `docs/qa-evidence/web-ai-collab/gpt-6.2-sol.png` |
| GPT-6 Luna（ChatGPT） | Agent 面板 → 模型选择 | 失败 | 5.5 s | `402`：VOO 积分不足 | `docs/qa-evidence/web-ai-collab/gpt-6-luna.png` |
| DeepSeek V4 Pro | Agent 面板 → 模型选择 | **成功** | 139.8 s | 无；生成 59 个可编辑图层 | `docs/qa-evidence/web-ai-collab/deepseek-v4-pro.png` |
| Qwen4 Max（第一次） | Agent 面板 → 模型选择 | 未完成 | 210.9 s 时仍在执行 | 仍显示“正在检查整体设计…”，已有 39 个可见图层行 | `docs/qa-evidence/web-ai-collab/qwen4-max.png` |
| Qwen4 Max（长等待重试） | Agent 面板 → 模型选择 | 失败 | 167.1 s | `402`：VOO 积分不足 | `docs/qa-evidence/web-ai-collab/qwen4-max-long.png` |
| Test Model（`voo-trial`，免费） | Agent 面板 → 模型选择 | 简单任务可用 | 21.5 s | 画一个圆形可完成；同样的模型做整张海报时 > 301 s 仍未完成 | `docs/qa-evidence/web-ai-collab/collab-1-voo-poster.png` |
| ChatGPT Web | 选中图层 → 浮动工具栏 → ChatGPT 网页生图 | 不可用 | - | 未安装 VOO Chrome 扩展，提交后弹出安装引导 | `docs/qa-evidence/web-ai-collab/web-ai-chatgpt-extension-guide.png` |
| Gemini Web | 选中图层 → 浮动工具栏 → Gemini 网页生图 | 不可用 | - | 同上 | `docs/qa-evidence/web-ai-collab/web-ai-gemini-extension-guide.png` |
| 本地模型 | Agent 面板 → 模型选择 / 设置 | 不可用 | - | 模型菜单只有 `VOO Cloud` 组；Web 端无 Local Engine | `docs/qa-evidence/web-ai-collab/agent-model-menu.png` |

## 3. 输出质量

### DeepSeek V4 Pro（唯一完整成功）

- Agent 回复：“已在画布中生成可编辑页面（共 59 个图层）。”
- 结构：`Generated page` → `poster-root` → `central-art`（`cup-wrap`、`vector-cup` 等矢量杯子）、`hero-type-block`（标题与竖排文字）、`bottom-colophon`（三栏版本/日期信息）、`bean-photo` 等。
- 文本：`COFFEE` 大标题、竖排副标题、底部版权栏；图层命名可读（`col-brew`、`col-edition`、`col-dates`）。
- 样式：奶油底色、深色文字、橙色点缀，是完整的极简海报而不是一张位图。
- 问题：无功能性错误；生成后页面显示“未保存”。

### Qwen4 Max

- 210 s 时已有 `title-block`、`title-coffee`、`colophon`、`reg-mark` 等 39 个可见图层，但仍在“检查整体设计”，无法确认最终图层总数和质量；重试被 402 拦截。

### Gemini / ChatGPT 模型

- 没有产生任何图层或文本输出；失败发生在流式请求阶段（504）或服务端定价/积分校验阶段（403/402）。

### Test Model（voo-trial）

- 简单任务（画圆）21.5 s 完成，但 Agent 自述 `find_layers` / `inspect_layer_tree` 返回空，无法读回图层 ID。
- 同一模型做整张海报时 301 s 仍在“正在逐步放置可编辑元素…”，取消按钮未消失。

## 4. Web AI 入口（ChatGPT Web / Gemini Web）

两个按钮都在“选中图层后的浮动工具栏”里。点击按钮只打开提示词输入框；提交提示词时才去解析扩展桥接：

- 未安装 VOO Chrome 扩展 → 弹出“安装或更新Voo Create”引导（下载 zip、`chrome://extensions`、开发者模式、加载已解压扩展）。
- AI 工具菜单证据：`docs/qa-evidence/web-ai-collab/web-ai-tools-menu.png`。
- 本轮无法验证真实网页生图链路；只能验证上述降级行为。
- ChatGPT 证据：`web-ai-chatgpt-extension-guide.png`；Gemini 证据：`web-ai-gemini-extension-guide.png`。

## 5. 协作模式（多 Bot 同画布）

UI 入口：编辑器右下角的 Design Bot 编队（Voo、Hex、Milo、Mono、Pip、Blue、Mint）。可以把多个 Bot 固定到 dock；点击某个 Bot 会切换 Agent 面板的人格。

实现层面的实测结论：

- **共享**：同一个画布文档、同一套工具、同一个活动会话列表。不新建对话直接切换 Bot 时，后一个 Bot 能看到前一个 Bot 的提示词和回复（实测 Voo → Hex → Voo，两个提示词都在同一会话里）。
- **不共享**：每个 Bot 没有独立会话；“新建对话”是面板级操作，会把当前会话换掉，旧会话只能从“对话记录”找回。
- **模型是全局设置**：在 Hex 面板把模型从 `voo-trial` 切到 `deepseek-v4-flash` 后，切回 Voo，Voo 的模型 pill 也显示 `deepseek-v4-flash`。每个 Bot 没有独立模型。
- **跨 Bot 画布上下文丢失**：Voo 在画布上创建了 `QA-dot`（160×160 红色圆形）后，Hex 在新会话里被问到“画布上现在有哪些图层”，回答“画布上目前没有任何图层，是空的”。Hex 的 `inspect_layer_tree` 同样返回空；Voo 自己也报告 `find_layers` / `inspect_layer_tree` 返回空。因此这不是单纯的人格隔离，而是图层读回工具在本次会话中不可用。

| 步骤 | Bot（模型） | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | Voo（`voo-trial`） | 21.5 s 创建 `QA-dot`；自述图层读回工具返回空 | `collab-1-voo-poster.png` |
| 2 | Hex（`voo-trial`），新建对话 | 回答“画布上没有任何图层”，未看到 `QA-dot` | `collab-2-hex-context.png` |
| 3 | Hex（切换为 `deepseek-v4-flash`） | 请求被 402 拦截（余额 14，需 19），修改未执行 | `collab-3-hex-edit.png` |
| 4 | 切回 Voo | 模型 pill 仍为 `deepseek-v4-flash`（全局）；原会话因“新建对话”已不在当前面板 | - |
| 5 | Voo → Hex（不新建对话） | 两个提示词在同一会话中可见，人格切换不切换会话；两轮均被 402 拦截 | `collab-4-hex-same-session.png` |

## 6. 失败的最小复现

1. **Gemini 3.1 Pro 504**：Agent 面板 → 新建对话 → 选择“3.1 Pro” → 发送提示词 → 约 2–3 分钟后 `504 Gateway Time-out`；点“重试上一条提示词”再次 504。
2. **GPT-6.2 Sol 403**：选择“GPT-6.2 Sol” → 发送 → 约 5 s 后 `403 {"error":"modelNotPriced"}`。
3. **402 积分不足**：余额不足时选择 4 Neon / GPT-6 Luna / Qwen4 Max → 发送 → 提示“VOO积分不足。当前余额 N 积分，本次请求需预留 M 积分”。
4. **ChatGPT Web / Gemini Web 不可用**：选中图层 → 浮动工具栏点网页生图 → 输入提示词并提交 → 弹出 Chrome 扩展安装引导。
5. **本地模型缺失**：Agent 面板模型菜单只有 `VOO Cloud` 分组；`window.vooDesktop` 不存在，`localStorage["voo.localEngineEndpoint"]` 为 `null`。
6. **跨 Bot 图层读回为空**：Voo 创建一个图层 → 不新建对话切到 Hex → 问“画布上有哪些图层” → Hex 回答“没有任何图层”。（同时 Voo 自己的 `find_layers` / `inspect_layer_tree` 也返回空。）
7. **免费 Test Model 做复杂任务卡住**：选择“Test Model” → 发送海报提示词 → 301 s 后仍显示“正在逐步放置可编辑元素…”，取消按钮仍在。

## 7. 未决问题与限制

- `DeepSeek V4.1 Flash` 有一次在模型菜单中选中后，模型 pill 仍显示 `voo-trial`；`DeepSeek V4 Flash` 的切换则正常。只有一次观察，需在积分充足时复测，暂不作为确认 bug。
- 没有可用的 VOO Chrome 扩展，ChatGPT Web / Gemini Web 的真实生图链路未验证。
- Web 端没有 Local Engine；桌面端的本地 ONNX/GGUF 模型不在本轮 Web QA 范围。
- 账号仅剩 14 积分，未充值。Hex 的实际修改、以及“同一会话中用不同模型完成协作”的多轮测试因此被 402 阻断。
- Qwen4 Max 与 Test Model 的首轮都在等待上限内未完成，最终质量未知。

## 8. 协作缺陷调查（无付费调用）

### 8.1 模型是全局设置，而不是每个 Bot 独立

**当前行为（代码）**

- 模型只有一个设置键：`AGENT_SETTING.MODEL = "agent.model"`（`src/canvas/agent/agent-settings.js:5`，同步镜像在 `src/shared/settings.js:22`）。
- Agent 面板从该键初始化并订阅它：`src/canvas/components/canvas_agent_panel.jsx:121-129`；`handleSelectModel` 直接写该键（`:224-228`）；`currentModel` 也读它（`:563`）。
- 切换 Bot 只改人格：`setActiveDesignBot` 只保存 `voo.agent.activePersonaId` 并派发事件（`src/shared/agent_persona.js:512-530`），没有任何模型随 Bot 切换。
- 会话对象没有模型字段（`src/canvas/agent/session_history.js` 的 `createEmptySession`），重新打开历史会话无法恢复当时使用的模型。
- 同一个全局键还被欢迎页、onboarding、设置页、`unlimited-svg-client`、本地 CLI Agent 设置读取（`welcome_dashboard.jsx:64/134/162`、`first_run_onboarding.jsx:130/218`、`agent_models_settings.jsx:80-84/139`、`unlimited-svg-client.js:21`、`settings_local_cli_agents.jsx:72/108`）。
- 实测：Hex 面板把模型切到 `deepseek-v4-flash` 后，切回 Voo，Voo 的模型 pill 也是 `deepseek-v4-flash`。

**最小 per-bot 模型设置方案**

1. 新增一个键：`agent.modelByBot`（JSON：`{ [botId]: modelId }`）。
2. 新增一个小 helper（例如 `src/canvas/agent/agent-model-selection.js`）：
   ```js
   export function getModelForBot(botId) {
     const map = getSetting(AGENT_SETTING.MODEL_BY_BOT) || {};
     return map[botId] || getSetting(AGENT_SETTING.MODEL) || DEFAULT_AGENT_MODEL;
   }
   export function setModelForBot(botId, modelId) {
     const map = getSetting(AGENT_SETTING.MODEL_BY_BOT) || {};
     setSetting(AGENT_SETTING.MODEL_BY_BOT, { ...map, [botId]: modelId });
     setSetting(AGENT_SETTING.MODEL, modelId); // 保留旧键作为默认值
   }
   ```
3. 面板改为：初始化/订阅 `agent.modelByBot` + `AGENT_BOT_CHANGED_EVENT`；`handleSelectModel` 调用 `setModelForBot(activeBot.id, modelId)`；`currentModel` 用 `getModelForBot(activeBot.id)`。
4. 创建会话时把 `model` 写进 session，打开历史会话时恢复；没有值时回退到 `getModelForBot`。

影响面：1 个设置键 + 1 个 helper + 约 30 行面板改动，不动 `agent_persona.js`。折中：欢迎页/onboarding/MCP 等其他消费方仍读旧默认键，彻底统一需要后续把它们的读取也换成 `getModelForBot(activeBot.id)`。

### 8.2 跨 Bot 图层读取为空

**原因**

- `executeCanvasTool` 接受 `context.editor`（`src/canvas/agent/canvas_tools.js:1254`），但 `inspect_layer_tree`（`canvas_tools.js:643`）和 `find_layers`（`canvas_tools_layout.js:371`）都调用各自的 `requireEditor()`，后者只读全局单例 `window.__vooEditor`（`canvas_tools.js:466`、`canvas_tools_layout.js:26-29`）。
- 多 Bot / 多画板会话里会同时存在多个 editor engine：`use_editor_engine.js` 把每个 engine 注册进 `window.__vooEditors[sourceWorkflowNodeId]`，并把 `window.__vooEditor` 指向最后创建的那个（`:137-157`），它不一定是当前 Bot 正在操作的那一个。
- Agent 面板绑定的是 `window.__vooEditor`（`canvas_agent_panel.jsx:305`），而 `runAgentTurn` 的 `toolContext` 只有 `{ signal, llm }`（`canvas_agent.js:400`），没有把 editor 传下去；因此工具可能读到一个空的、别的画板的文档。
- 仓库已经有 `resolveTargetEditorBridge`（`src/canvas/editor/editor_target_resolver.js`）来禁止多画板时隐式读全局单例，但 canvas 工具没有走它。

**复现（无云端调用）**

新增失败测试：`tests/unit/agent_multi_editor_targeting.test.js`。测试构造两个 engine（一个含 `QA-dot`，一个为空），让 `window.__vooEditor` 指向空 engine，并把含图层的 engine 作为 `context.editor` 传给工具：

```
FAIL  tests/unit/agent_multi_editor_targeting.test.js > inspect_layer_tree inspects the editor passed in the tool context
AssertionError: expected 0 to be 1
FAIL  tests/unit/agent_multi_editor_targeting.test.js > find_layers searches the editor passed in the tool context
AssertionError: expected [] to deeply equal [ 'qa-dot' ]
```

对照实验：只把 `window.__vooEditor` 改成含图层的 engine，同一测试立即通过，说明结果由全局单例决定，而不是由显式传入的 editor 决定。

**修复方向**

1. 在 Agent 面板发起 turn 时把当前 editor 放进 tool context（`canvas_agent_panel.jsx` 的 `liveEditor` → `runAgentTurn` → `toolContext.editor`）。
2. 每个工具执行器统一用 `context.editor ?? requireEditor()`，多 engine 时用显式 target（当前 Bot 的 `sourceWorkflowNodeId`）通过 `resolveTargetEditorBridge` 解析，禁止静默退回全局单例；单 engine 时保留现有回退。

## 9. 实施结果（before / after）

### 9.1 Per-bot 模型（commit `4f56c4d2`）

- **Before**：`agent.model` 是唯一模型键；切换 Bot 只换人格；Hex 改模型后 Voo 也显示同一模型。
- **After**：新增 `agent.modelByBot` 与 `getModelForBot` / `setModelForBot`；Agent 面板按 `activeBot.id` 读写并订阅；欢迎页、onboarding、模型设置、本地 CLI 默认值和 unlimited-SVG client 都改为读取当前 Bot 的模型；`agent.model` 保留为未设置 Bot 的全局默认。
- **测试**：`tests/unit/agent_model_per_bot.test.js`（3 个用例：两个 Bot 切换后各自保留模型、未设置的 Bot 使用全局默认、JSON 镜像格式也能读取）通过；相关 8 个文件 109 个用例通过。

### 9.2 显式 editor target（commit `7867bc53`）

- **Before**：`tests/unit/agent_multi_editor_targeting.test.js` 失败：`expected 0 to be 1`、`expected [] to deeply equal [ 'qa-dot' ]`；`inspect_layer_tree` / `find_layers` 忽略 `context.editor`，读 `window.__vooEditor`。
- **After**：`executeCanvasTool` 按 `context.editor` → 当前编辑页的 bridge → 唯一打开的 bridge → 全局单例的顺序解析目标；全部 canvas 工具执行器改为读取 `context.editor`；Agent 面板把解析后的 editor 传入 turn。该测试 3 个用例全部通过（含新增的 bridge 解析用例）。
- **回归**：agent/canvas tool/model3d 相关 42 个测试文件运行两次，第二次 452/452 通过；第一次在机器高负载下有 7 个超时，重跑后全部通过。

### 9.3 剩余全局 `agent.model` 消费方迁移

用 `rg 'AGENT_SETTING\.MODEL\b|"agent\.model"' src` 复查，仍直接读/写全局模型键的消费方有三处，全部改为 `getActiveBotModel()` / `setActiveBotModel()`：

1. `src/canvas/components/onboarding/onboarding_agent_model.js`（`applyAgentModel` 写模型）。
2. `src/canvas/components/onboarding/account_defaults.js`（`applyAccountCloudDefaults` 读当前模型并写云端默认值）。
3. `src/canvas/components/onboarding/step_agent_mode_config.jsx`（自定义模型选择和 provider 卡片选择）。

迁移后仍然引用全局键的位置是有意保留的：`src/shared/settings.js` 的存储键、`src/canvas/agent/agent-settings.js` 的常量、`agent-model-selection.js` 的默认回退与镜像，以及 Agent 面板 / 模型设置 / 欢迎页对 `onSettingChange(AGENT_SETTING.MODEL)` 的订阅（需要响应默认值变化）。

新增测试 `tests/unit/agent_model_per_bot_surfaces.test.js`：激活第二个 Bot（Hex/`designer`）后调用 onboarding 的 `applyAgentModel("codex")`，断言模型写入 `designer` 自己的条目、且不会给 `general` 建条目；另一个用例断言没有条目的 Bot 仍使用存储的全局默认。Agent 测试集连续运行两次：20 个文件 / 141 个用例，两次全部通过。

### 9.4 真实浏览器 E2E：两个窗口、两个 Bot、两个模型

新增 `tests/e2e/agent_multi_bot_models.e2e.mjs`，用仓库现有的 `editor-browser-server.mjs` 启动 Vite + CLI bridge，再用 Playwright（优先本机 Chrome，缺失时回退 Chromium）打开两个独立的浏览器 context 代表两个编辑器窗口。两个窗口预置同一份 `agent.modelByBot`（`general → credits::voo-trial`，`designer → credits::deepseek-v4-flash`）和 mock 的 `/v1/ai/models` 目录，不调用任何模型、不消耗积分。

断言与结果（连续两次运行均通过）：

```
PASS each panel shows its own model: A=credits::voo-trial B=credits::deepseek-v4-flash
PASS switching bots in one window switches the panel model
PASS canvas tool edits window A only
PASS models survive reload: A=credits::gpt-6-luna B=credits::qwen4-max
agent_multi_bot_models: PASS
```

- 每个面板显示自己 Bot 的模型；在同一窗口切换 Bot，pill 也跟着切换。
- 在窗口 A 调用 `executeCanvasTool("create_shape", ..., { editor })` 后，A 的文档出现 `BotA-only`，B 的文档保持不变。
- 两个窗口分别把模型改成 `gpt-6-luna` / `qwen4-max` 并 reload 后，面板仍显示各自的新模型。

同一 e2e 的第二个场景验证跨 Bot 交接：在同一个文档里让 Voo 创建 `Handoff-dot`（椭圆，#3b82f6），切到 Hex 后用 `inspect_layer_tree`（1 个图层）和 `find_layers`（按名字找到同一 id）读取，再由 Hex 用 `mutate_layer_style` 改成 #ef4444；随后分别以 Voo 和 Hex 身份 `inspect_layer_tree`，两者都读到 #ef4444；执行一次 `undo` 后，两者都恢复为 #3b82f6。两次运行均输出 `PASS cross-bot handoff: Hex read and recoloured Voo's shape, one undo restored it`。

第三个场景验证两个 Bot 同时编辑（发出第二个工具调用前不等待第一个）。实测行为：对同一图层并发执行 `mutate_layer_style`（#ef4444）和 `mutate_layer_layout`（x=520），两个调用都返回 `ok`，最终图层同时具有 `fill=#ef4444` 和 `x=520`，没有冲突提示；两个并发 `create_shape`（Race-Voo / Race-Hex）也都落盘。补充观察：对同一属性并发写两次时两个调用都成功，但最终只保留一个值（实测后写的 #22c55e 胜出，即另一个变更被覆盖）。该 e2e 连续两次运行均输出 `PASS concurrent edits: both changes present, both creates landed, same-property race kept #22c55e`。

### 9.5 同一属性并发写的 stale-base 守卫

**Before**：两个 Bot 对同一图层并发写同一属性时，两个调用都成功，后写的静默覆盖前一个（9.4 记录的 last-writer-wins），没有任何冲突提示。

**Guard（最小实现）**：
- 新增 `src/canvas/agent/document_revision.js`：用编辑器撤销历史的当前条目 id 作为文档 revision（`getHistoryEntries()` + `getCurrentHistoryIndex()`），没有历史 API 的编辑器返回 null。
- `canvas_agent.js` 在每轮 Agent turn 开始时读取 revision，放进 `toolContext.documentRevision`。
- `executeCanvasTool` 在执行任何非只读工具前比较 `context.documentRevision` 与当前 revision；不一致时抛出可读错误 `agentStaleDocument`（包含 expected/current revision 和 "Re-inspect the layer tree and apply the change again."），并且不执行该次修改。冲突后会把 token 刷新为当前 revision，模型重新 inspect 后可以在同一轮重试。
- 只读工具（`inspect_layer_tree`、`find_layers` 等）不受影响；没有传 revision 的调用方（MCP、旧测试）保持原有行为。
- `READ_ONLY_TOOL_NAMES` 从 `canvas_agent.js` 移到 `canvas_tools.js` 并由两处共用，避免两份清单漂移。

**After / 证据**：
- 新单测 `tests/unit/agent_stale_document_guard.test.js`（3 个用例）：同一 base revision 的第二个写请求被 `agentStaleDocument` 拒绝且没有覆盖第一个值，刷新 token 后重试成功；只读工具在 stale base 下仍可用；未提供 revision 的调用方不受影响。
- e2e 的并发场景改为：两个 Bot 用同一个 base revision，Voo 先写 #ef4444，Hex 再写 #22c55e 时收到 `agentStaleDocument`，画布仍是 #ef4444；用刷新后的 token 重试才变成 #22c55e。
- 相关单测套件连续运行两次：38 个文件 / 381 个用例，两次全部通过；e2e 连续运行两次均 PASS（`PASS concurrent edits: both changes present, both creates landed, stale base reported as agentStaleDocument`）。

### 9.6 冲突提示（用户可见）

**Before**：`agentStaleDocument` 只作为工具错误返回给模型，用户在界面上看不到任何提示。

**After**：
- 守卫在返回冲突前派发 `voo:agent-stale-document` 事件，detail 为 `{ expectedRevision, actualRevision }`。
- Agent 面板监听该事件，显示非阻塞的琥珀色提示条（`data-testid="agent-stale-document-notice"`，带 `data-revision` 为刷新后的 revision）：中文文案“文档已被其他窗口修改，已重新读取，请重试”，英文为 “The document changed in another window. It was re-read; please retry.”。提示条可手动关闭，8 秒后也会自动消失。
- 新增 `src/canvas/components/agent-panel/stale_document_notice.jsx`，由 `agent_panel_view.jsx` 渲染。

**测试**：
- `tests/unit/agent_stale_document_notice.test.jsx`：提示条渲染出 testid、规定的中文文案和刷新后的 revision；没有冲突时不渲染；中文词典包含规定文案。
- `tests/unit/agent_stale_document_guard.test.js` 增加断言：冲突时派发的事件 detail 等于 `{ expectedRevision: base, actualRevision: 当前 revision }`。
- e2e 并发场景：真实冲突后提示条出现、`data-revision` 匹配、可关闭；随后用刷新后的 token 重试成功（#22c55e）。
- 相关单测套件连续两次 384/384 通过；e2e 连续两次 PASS（`PASS concurrent edits: ... stale base reported with a dismissible notice`）。

### 9.7 冲突提示的可访问性与窄屏验证

- 提示条显式带 `role="status"`、`aria-live="polite"`、`aria-atomic="true"`；没有 `tabindex`/`autofocus`，出现前后 `document.activeElement` 不变（不抢焦点）。
- 关闭按钮有 `aria-label`（中文“关闭”/英文“Dismiss”）且可见。
- 390×844 视口实测：提示条宽 340px，完整落在视口内（x≥0，右边界≤390），文本使用 `break-words` 换行而不是水平裁切。
- 连续派发 3 个 `voo:agent-stale-document` 事件后 DOM 中仍只有 1 个提示条，`data-revision` 为最后一个 revision（后到的冲突替换前一个，不堆叠）。
- 测试：`agent_stale_document_notice.test.jsx` 增加 role/aria-live/aria-atomic/关闭按钮 label/无 tabindex-autofocus 断言；e2e 新增第七个场景（390px 下真实冲突 → 提示出现 → 可访问性断言 → 重复事件不堆叠 → 关闭）。相关单测连续两次 384/384 通过，e2e 连续两次 PASS（`PASS stale notice accessibility at 390px: ... single notice (340px wide)`）。

### 9.8 冲突前后的历史正确性

在 e2e 的 stale-base 场景中补充历史断言：被拒绝的写请求不新增历史条目（`entriesAfterConflict === entriesBeforeConflict`），成功重试只新增一个条目（`entriesAfterRetry === entriesBeforeConflict + 1`）；随后一次 `undo` 回到重试写之前的状态（#ef4444），`canRedo` 为 true，`redo` 又回到 #22c55e。也就是说冲突没有留下悬挂的历史条目，一次撤销正好回退重试的那次写。e2e 连续两次 PASS（`... stale base reported with a dismissible notice and one clean undo entry`）。

### 9.9 两个边界情况：own save 与关闭标签页

- **Own-save 不误报**：e2e 里在一个 turn 的 revision 基础上执行同一窗口的保存路径（`markApplied()` + `commitEditorDocument()`），断言 revision 不变、随后的 `mutate_layer_style` 正常成功且不出现 stale 提示。保存不推历史条目，因此不会把本窗口的保存误判成其他窗口的修改。
- **关闭标签页不丢草稿**：新增 `src/canvas/components/agent-panel/composer_draft.js`，按 Bot 把未发送的输入存到 `localStorage["voo.agent.composerDraft.<botId>"]`，面板挂载/切换 Bot 时恢复，发送成功时清除，失败时保留。e2e 在冲突提示待处理时输入草稿，关闭页面后在同一次 context 重新打开，断言 textarea 恢复原文。
- 相关单测连续两次 384/384 通过；e2e 连续两次 PASS（`PASS draft survives closing the tab while a conflict notice is pending`）。

### 9.10 每个 Bot 的草稿隔离

e2e 新增场景：同一窗口里 Voo 输入 `draft for Voo`，切到 Hex 时输入框为空、输入 `draft for Hex`，再切回 Voo 读回原草稿、切回 Hex 读回自己的草稿。随后以 Voo 身份发送（用被路由拦截的 SSE mock 代替云端模型，不消耗积分），断言输入框清空、只删除 `voo.agent.composerDraft.general`，Hex 的草稿仍在，切到 Hex 后面板仍显示 `draft for Hex`。e2e 连续两次 PASS（`PASS per-bot drafts stay isolated and sending clears only the sender`）。

### 9.11 对话历史跨 Bot：共享而非隔离

复查代码后确认这是**有意共享**，不是遗漏：会话存储是面板级的纯列表（`src/canvas/agent/session_history.js` 注释明确说明“minus its per-Agent-node namespaces”，`createEmptySession` 只有 id/title/messages/history，没有 botId 字段）；`startNewSession` 直接替换当前会话（`canvas_agent_panel.jsx`），`handleSelectBot` 只切换人格（`canvas_agent_panel.jsx`），切换 Bot 不会重新加载会话。

因此断言的是“预期的共享行为”而不是隔离：

- Voo 发送 `message from Voo`（云端模型用路由拦截的 SSE mock，不消耗积分），切到 Hex 后历史里仍能看到这条消息和回复。
- Hex 再发送 `message from Hex`，切回 Voo 后两条消息都在。
- 画布同样共享：Voo 创建 `Shared-layer`，切到 Hex 后 `window.__vooEditor.getDocument()` 里仍有该图层。
- e2e 连续两次 PASS（`PASS conversation history is shared across bots while the canvas is shared too`）。

如果产品想要每个 Bot 独立历史，需要给 session 增加 botId（或按 Bot 命名空间）并在切换时保存/恢复；当前 UI 与存储都没有这一层次。

### 9.12 共享历史中的 Bot 归属

共享会话里的每条助手消息（以及工具调用卡片）现在都显示产生它的 Bot：头像 + codename，并带 `aria-label="由 {bot} 生成"`（英文 “Produced by {bot}”），通过 `data-testid="message-bot-badge"` 和 `data-bot-id` 暴露给测试。历史消息的 `botId` 在写入时记录；旧会话没有归属信息时固定回退到默认 Bot Voo，不再跟随当前激活的 Bot，避免切换 Bot 后作者“变色”。输入框左侧显示将要回答的 Bot（头像 + 名字，`aria-label="{bot} 将回答"`，`data-testid="agent-composer-bot-identity"`）。

测试：
- `tests/unit/agent_message_bot_badge.test.jsx`：消息显示自己的 Bot 名称/头像/aria-label；旧消息回退 Voo；composer 显示 Hex 将回答。
- e2e 共享历史场景：Voo 发消息后切到 Hex，Voo 消息仍标记为 Voo，composer 变为 Hex；Hex 发消息后标记 Hex；切回 Voo 后两种作者标记都保留。
- 相关单测连续两次 40 文件 / 387 用例通过；e2e 连续两次 PASS。

### 9.13 390px 与超长 Bot 名称下的归属显示

用 31 个中文字符的自定义 Bot 名称在 390×844 视口实测：

- 消息归属徽标：头像仍可见，codename 使用 `truncate`（`overflow:hidden`、`text-overflow:ellipsis`、`white-space:nowrap`）并确实被截断；`aria-label` 保留完整名称（“Produced by …”）。
- 输入框指示器：完整落在视口内（left≥0、right≤390），名称同样截断，`aria-label` 保留完整名称。
- 面板没有水平滚动（`scrollWidth === clientWidth`）。首次运行时发现面板横向溢出 237px，原因是 Agent 面板头部的 Bot 切换按钮 `shrink-0` 且 codename 没有截断（按钮宽 417px）；已改为 `min-w-0` + `truncate` 并让 chevron `shrink-0`。

相关单测连续两次 40 文件 / 387 用例通过；e2e 连续两次 PASS（`PASS attribution at 390px: badge and composer truncate "超长名称测试机器人用于验…", aria keeps 31 chars`）。

### 9.14 320px 与欢迎页模型选择器

- Agent 面板在 320×844 下重复 9.13 的全部断言：消息徽标和输入框指示器的 codename 以 ellipsis 截断、头像可见、`aria-label` 保留完整名称、指示器不超出视口、面板无水平滚动。全部通过，无需新的修复。
- 欢迎页模型选择器（`WelcomeModelSelect` → `FlatSelect`）在 320px 下用同一个超长名称作为 mock 模型 label：触发器文本以 ellipsis 截断、保留 `aria-label="Model"` 和 `aria-haspopup="listbox"`；下拉面板（200px 宽，x=85..285）完整落在视口内；选项文本在 DOM 中保留完整名称、视觉上截断；页面无水平滚动（`scrollWidth === innerWidth`）。
- e2e 连续两次 PASS：`PASS welcome model picker at 320px: trigger and option truncate, full name kept, no overflow`。

### 9.15 Agent 面板键盘模型

新增 `src/canvas/components/agent-panel/composer_keyboard.js`（纯函数 `composerKeyAction`）并接入面板：

- **Enter** 发送；**Shift+Enter** 保留换行；输入法组合中（`isComposing`）不发送。
- **Escape**：有进行中的 turn 时取消（abort），空闲时关闭面板；已经 `preventDefault` 的菜单（模型菜单、Bot 菜单、reasoning 下拉）优先处理，不会被面板再关闭一次。
- **Cmd/Ctrl+K** 聚焦输入框。注意 Chrome 把真实快捷键留给地址栏（实测只收到 modifier 的 keydown），该快捷键在桌面 shell 中可用；e2e 用派发的 KeyboardEvent 验证页面处理器。
- 回复结束后（busy true→false）焦点自动回到输入框。

测试：`tests/unit/agent_composer_keyboard.test.js` 覆盖三种按键分支；e2e 新场景验证 Shift+Enter 不发送、Cmd/Ctrl+K 聚焦、Enter 发送并在回复后回焦、Escape 取消进行中的 turn 且不关闭面板、空闲 Escape 关闭面板。相关单测连续两次 41 文件 / 390 用例通过；e2e 连续两次 PASS（`PASS keyboard model: ...`）。

### 9.16 输入框 Up/Down 召回历史提示词

新增 `src/canvas/components/agent-panel/composer_history.js` 并接入 `agent_panel_view.jsx`：

- **Up** 只在光标位于开头（`selectionStart === 0` 且 `selectionEnd === 0`）时召回；从最近的用户提示词开始向更早的提示词走。**Down** 只在光标位于末尾时向更新的方向走，越过最新一条后恢复第一次按 Up 前的草稿。
- 模型菜单 / Bot 菜单 / 对话记录打开时（`modelMenuOpen || botMenuOpen || historyOpen`）不召回，交给菜单自己的键盘导航。
- 召回只改输入框显示（`setInput`），不会覆盖该 Bot 已持久化的草稿；光标在召回后移到末尾。用户手动编辑输入框会重置召回游标。

测试：
- 单测 `agent_composer_history.test.js`：光标边界与菜单打开时不召回、Up/Down 走历史并恢复草稿、从 transcript 提取用户提示词（忽略空内容、合并连续重复）。
- e2e 键盘场景：收到 mock 回复后输入 `my draft`，在末尾按 Up 不召回；移到开头按 Up 召回 `keyboard send`；按 Down 恢复 `my draft`。
- 相关单测连续两次 42 文件 / 393 用例通过；e2e 连续两次 PASS。

### 9.17 助手消息的复制（与重试）操作

检查结果：助手消息已经有 `AssistantMessageCopy`，是一个真正的 `<button>`（可 Tab 聚焦、Enter/Space 触发），带 `aria-label="复制回复"`；旁边的状态区是 `aria-live="polite"`。本轮补齐：状态区加 `aria-atomic="true"` 和 `data-testid="assistant-copy-status"` / `data-status`，按钮加 `data-testid="assistant-message-copy"`，并把状态文案抽成可单测的 `copyStatusText`。

重试：没有“针对某条消息”的重试操作；只有最近一次失败/取消请求上方的“重试上一条提示词 / 继续”按钮（同样是键盘可达的按钮）。本轮没有新增 per-message 重试。

测试：
- 单测 `agent_assistant_message_copy.test.jsx`：按钮存在且有 aria-label、状态区 `aria-live=polite` + `aria-atomic=true`、copied/failed 文案。
- e2e 键盘场景：聚焦复制按钮（`document.activeElement` 为它）→ 按 Enter → 状态变为 `copied`（“已复制”），捕获到写入剪贴板的内容等于 mock 回复 `mock reply`。
- 相关单测连续两次 43 文件 / 395 用例通过；e2e 连续两次 PASS。

### 9.18 最后一条助手消息的重新生成

在最后一条助手回复的复制按钮旁新增“重新生成回复”（`data-testid="assistant-message-retry"`，`aria-label` 来自 `agent.panel.retryReply`，键盘可达；busy 时不显示）。行为：

- 找到最后一条 assistant 文本及其前面的 user 提示词，保留原 user 气泡，移除旧回答和旧工具卡片；同时从对话 history 中弹出最后一对 user/assistant。
- 用同一提示词重新发送（不追加新的 user 气泡、不清空当前草稿），成功后用新回答替换旧回答并持久化；失败或被取消时把旧回答/工具卡片和原 history 恢复。
- 重试走正常的 Agent turn 批处理，画布修改仍然是最多一个 undo 步骤。

测试：
- 单测 `agent_retry_target.test.js`：定位最后一条回答、忽略 tool 项、无配对时返回 null、history 只弹出最后一对。
- 单测 `agent_assistant_message_copy.test.jsx`：传入 onRetry 时才渲染带 aria-label 的重试按钮。
- e2e：mock 模型第一次返回 `mock reply`，点击重试后返回 `mock reply 2`；断言持久化的 session 文本消息恰好是 `[["user","keyboard send"],["assistant","mock reply 2"]]`（回答被替换而非追加）、history 角色仍是一对 user/assistant、画布历史增量 ≤ 1。
- 相关单测连续两次 44 文件 / 399 用例通过；e2e 连续两次 PASS。

### 9.19 编辑最后一条用户提示词并重新发送

最后一条 user 气泡新增内联编辑（铅笔按钮，`data-testid="user-message-edit"`，只在最后一条提示词、非 busy 时出现）。点击后气泡变成 textarea（`user-message-edit-input`，Escape 取消），带“取消/重新发送”两个按钮。保存时：

- 气泡内容替换为编辑后的文本，旧回答和旧工具卡片移除，对话 history 弹出最后一对 user/assistant，然后用同一 send 流程重发（不新增 user 气泡）。
- 失败或取消时恢复原提示词、原回答/工具卡片和原 history；成功则持久化新的 user/assistant 对。
- 与重新生成一样走 Agent turn 批处理，画布修改最多一个 undo 步骤。

测试：
- 单测 `agent_retry_target.test.js`：`promptEditState` 替换最后一条提示词、截断 tail、返回 restoreUser、拒绝空文本、没有配对时返回 null。
- e2e：编辑 `keyboard send` 为 `keyboard send edited` 后重发，持久化 session 恰好是 `[["user","keyboard send edited"],["assistant","mock reply 3"]]`，history 仍为一对，画布历史增量 ≤1；随后再编辑为 `this edit will fail`，mock 返回 500，面板恢复 `keyboard send edited` + `mock reply 3`，不残留失败文本，存储与 history 不变。
- 相关单测连续两次 44 文件 / 400 用例通过；e2e 连续两次 PASS。

### 9.20 Conversations 列表：重命名、删除、搜索

**状态表**

| 功能 | 之前 | 现在 |
| --- | --- | --- |
| 重命名 | 有：铅笔按钮 → 输入框 → 保存/取消 | 保留；增加 Escape 取消、`data-testid` |
| 删除 | 有，但点击垃圾桶立即删除，没有确认 | 先显示 `role="alertdialog"` 确认（删除/取消），确认按钮自动聚焦；Escape 取消 |
| 搜索 | 无 | 新增按标题过滤（大小写不敏感）、无匹配提示、清除按钮；Escape 先清空搜索，再按一次关闭列表 |
| 键盘 | 按钮可 Tab，但没有 Escape 关闭，也没有确认焦点 | 原生 button/input；Escape 优先级为“确认框 → 重命名 → 关闭列表”；确认按钮 `autoFocus` |
| 测试 | 无 | 单测 `filterSessions` + 列表 markup；e2e 覆盖搜索、重命名 Enter/Escape、删除 Escape/取消/确认 |

测试：
- `tests/unit/agent_session_history_management.test.jsx`：过滤（空查询/大小写/无匹配）和初始 markup（搜索框、每条的重命名/删除按钮、无待确认框、`aria-current`）。
- e2e 新场景：3 条预置会话 → 搜索 beta 只剩 1 条、搜索 zzz 显示无匹配、清除；重命名 Beta 并 Enter 生效、Escape 取消；删除 Gamma 时 Escape、取消都不删除，确认后才删除且 localStorage 同步。
- 相关单测连续两次 45 文件 / 402 用例通过；e2e 连续两次 PASS。

### 9.21 Conversations 列表压力测试（390px / 100 条 / 超长标题）

**发现并修复**

1. **横向溢出（根因）**：`editor_mobile_layout.css` 在移动 Bot 分栏下把所有 Agent 面板里的 `ul` 强制成 `flex-direction: row; flex-wrap: nowrap; overflow-x: auto`，Conversations 列表也被命中：100 行排成一行，列表 `scrollWidth` 达到 76621px、标题无法截断、也不能纵向滚动。已用 `:not([data-testid="agent-session-history"])` 限定该规则（含它的 `li` 和 `button` 子规则），保留原有意图。
2. **标题不收缩**：会话标题按钮缺少 `min-w-0`，作为 flex item 仍按内容宽度撑开。已补 `min-w-0`，行宽 340px（列表 356px），标题 244px vs 内容 744px，正常 ellipsis。
3. **移动端子 44px 控件**：搜索框/清除按钮、会话标题行、重命名/删除按钮、重命名输入与保存/取消、删除确认按钮全部加 `max-sm:h-11` / `max-sm:size-11` / `max-sm:min-h-11`；实测 301 个可见控件全部 ≥44px。
4. **删除当前会话会关闭列表**：`removeSession` 自动打开下一条时 `openSession` 会关闭历史面板；现在若删除前列表是打开的，会在切换后重新打开，便于连续管理。

**实测**：100 条会话列表打开 78–102ms，滚动耗时约 0ms，列表可纵向滚动且最后一行可达，页面无水平溢出；搜索 `050` 只剩 1 条、`zzz` 显示无匹配、清除后恢复 100 条；重命名 Enter 生效；删除需确认，确认后剩 99 条。e2e 连续两次 PASS（`PASS conversations at 390px x100: opens in ...ms, scroll 0.0ms, truncation/search/rename/delete ok, 301 controls >= 44px`），相关单测连续两次 45 文件 / 402 用例通过。

### 9.22 Conversations 压力测试复跑：320px

把 9.21 的压力场景参数化，在 390px 和 320px 各跑一次（100 条会话、超长标题、390×844 / 320×844）。320px 结果：

| 检查项 | 320px 结果 |
| --- | --- |
| 水平溢出 | 无：页面 `scrollWidth == innerWidth`，列表面板完整落在视口内 |
| 标题截断 | 正常 ellipsis（`scrollWidth > clientWidth`） |
| 滚动 | 列表可纵向滚动，滚到底后最后一行可见，滚动耗时约 0 ms |
| 100 条打开耗时 | 77–88 ms |
| 44px 控件 | 301 个可见 button/input 全部 ≥44px |
| 搜索 | `050` 只剩 1 条；`zzz` 显示无匹配；清除恢复 100 条 |
| 重命名 | Enter 保存生效 |
| 删除 | 先确认，确认后剩 99 条 |
| 新问题 | 无，320px 不需要额外修复 |

e2e 连续两次在 390px 与 320px 都 PASS；相关单测连续两次 45 文件 / 402 用例通过。
