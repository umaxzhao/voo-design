# 失败证据摘要（2026-12-11）

所有运行均在 `https://voo.run/editor/`，Chrome（channel chrome）使用 **复制** 的 Chrome profile；
原始 profile 从未被写入。日志中不包含任何凭据。

| # | 提示词 | 模型（UI 标签） | 结果 | 错误（原文摘录） |
|---|--------|------------------|------|------------------|
| 1 | 咖啡海报 | Gemini 4 Neon (`gemini-4-neon`) | 无输出 | Google API 400：`Invalid value at 'tools[0].function_declarations[7]...any_of[1].enum[8]'` / `Unknown name "type" ... Proto field is not repeating` |
| 2 | 咖啡海报 | Gemini 3.1 Pro (`gemini-3.1-pro-preview`) | 无输出 | 同上（工具 schema 不被 Gemini function calling 接受） |
| 3 | 咖啡海报 | Gemini 2.5 Flash (302.AI) | 无输出 | 提交后编辑器 120s 内未就绪（`page.waitForFunction: Timeout 120000ms exceeded`），重试一次结果相同 |
| 4 | 咖啡海报 | GPT-6 Luna (`gpt-6-luna`) | 无输出 | `400 Function tools with reasoning_effort are not supported for gpt-6-luna in /v1/chat/completions ... set reasoning_effort to 'none'` |
| 5 | 咖啡海报 | GPT-6.2 Sol (`gpt-6.2-sol`) | 无输出 | `403 {"error":"modelNotPriced"}` |
| 6 | 咖啡海报 | Qwen 4 35B A3B (Local) | 无输出 | `504 {"ok":false,"error":"localEngine.runtimeTimeout"}`（31 GB 权重 / 24 GB 内存，llama-server 启动上限 120s） |
| 7 | 咖啡海报 | Test Model (`voo-trial`) | 无输出 | 面板显示 `Queue unavailable`（两次尝试） |
| 8 | 儿童绘本 | DeepSeek V4.1 Flash | 中止 | 生成到一半请求图片生成确认框（Generate image / Cancel / Confirm）；无人确认后超时，工程无图层（0 nodes） |

补充：VOO Cloud 账户在本次评估开始时余额约 442 credits，完成 2 次设计生成后只剩
14 credits（单次请求需预留 19 credits），因此无法继续跑云端矩阵。

截图：`local-qwen-timeout.png`（本地模型 504 的面板状态）。
