# cn 风格候选包 1.1.7 验收矩阵

- 候选包：`tmp/candidates/.dist/cn-design-candidates-1.1.7.zip`，SHA-256
  `3e6b90824061f6f864161bb5061c3ad262e7afd2b578311a128cc2114fe31e27`，52 个文件。
- 应用证据来自分支 `review/cn-styles-v2`（`0033ef7c`）。
- 本轮**没有修改候选包**。

## 设计验收矩阵（应用内实测）

| 项目 | 结果 | 证据 |
|---|---|---|
| 欢迎页 | PASS | axe 仅 `meta-viewport`；31 个可聚焦元素全部有名称 |
| 画廊（22 套 cn 风格） | PASS | 22/22 卡片、详情、Mobile/Web 标签与文件名一致；一致性脚本 0 问题 |
| 详情弹窗 | PASS | 焦点陷阱、Esc 关闭并归还焦点、alt 为标签名、一次只加载一张 |
| 模板区 | PASS | axe 仅 `meta-viewport` |
| 设置页 | PASS | `aria-allowed-role` 已修，仅剩 `meta-viewport`；53 个可聚焦元素 0 个无名称 |
| 搜索 / 空态 | PASS | “520” → 1 张；无结果时 `role=status` 提示；清空后焦点回到输入框；大小写/空格/中文/特殊字符/组合筛选有单测。修复：Light/Dark 模式筛选此前只作用于内置系统，社区系统（含 cn）被跳过 |
| 筛选组合 | PASS | 全部系统 × All/Light/Dark × 15 个分类逐组枚举，结果与声明 mode/appTypes 完全一致（单测） |
| Saved 筛选 | 不适用 | 设计风格画廊没有 Saved 筛选；模板卡片的收藏动作在静止状态下没有匹配的可访问名称，组合无法测试 |
| 深色对比度 | PASS | 文字最低 6.00:1（其余 7.11–17.93:1），焦点环 16.87:1 |
| 键盘路径 | PASS | 搜索→分类→模式→卡片→弹窗内 Close/Mobile/Web/DESIGN.md/Copy/Use→Close；Enter 可执行 Copy |
| 断网降级 | PASS | 不白屏；封面回退彩色占位；CLS 0.0007；在线目录有错误提示 + 重试 |

## 运行时控制台

| 表面 | 应用错误/警告 |
|---|---|
| 欢迎页、社区、画廊、详情、设置 | 0（修复卡片内嵌重试按钮后） |
| 编辑器主界面（临时文档） | 仅无头 WebGL 性能消息；zustand 弃用警告已清理 |
| 网络失败 | 仅在请求失败时出现浏览器消息 |

## 迁移工具

`tmp/candidates/promote.mjs` 的 dry run 正常（默认不写入，`--apply` 才写，带回滚点）。
但 `double11` 候选的 DESIGN.md 有 12 个颜色却**缺少 `canvas` token**，迁移后 `paper`
角色会是 undefined；候选包的官网预览也复用了手机图（单屏候选）。迁移前需先补这两项。

## 中文 locale 复核

- 社区标签页 axe：仅 `meta-viewport`（设计风格 / 提示词）。
- 键盘首站为 “VOO Create” 按钮。
- 提示词页 84 个文本节点中 3 个被截断，均为 `truncate` 的刻意省略，无溢出。
- 详情弹窗在本次自动化中未打开（卡片按钮点击未触发），结论以英文环境下的既有验证为准。

## 首次运行与导出

| 表面 | 结果 |
|---|---|
| Onboarding（`?firstRun=1` 强制） | 3 步：Choose your Agent / Project directory / Recents；控件均有名称（部分靠 `title`）；axe 仅 `meta-viewport` |
| 导出对话框 | 默认 PNG (lossless) + Page/Entire frame；“Selected layers” 在无选中时正确禁用；axe 仅 `meta-viewport` |
| 长文件名 | 导出对话框没有可编辑文件名输入，该项不适用 |

## 候选包内容核对

候选包来源：`tmp/candidates`，用 `node package.mjs` 构建（扫描候选 → a11y 审计 →
预览 → 验收 → zip）。本轮在 `/tmp/candidate-rebuild` 从当前分支重建，未覆盖原包：

- 新包：52 个文件，3.22 MB zip，SHA-256 `353c4102…`，自带验收 **19/19 通过**。
- 文件清单与原包完全一致（diff 为空）。

| 检查 | 原包 | 重建包 | 说明 |
|---|---|---|---|
| AVIF 资产 | 8 个 PNG，0 AVIF | 8 个 PNG，0 AVIF | 该包是设计交付物（候选预览图 + DESIGN.md + 迁移工具），不是应用包 |
| `ui_tokens.css` | 0 | 0 | 应用样式表不属于该包 |

更正上一版结论：这不是“包落后”，而是**包本来就不包含应用资产**。AVIF 参考图与
`ui_tokens.css` 属于应用构建产物（`dist`，已核实含 44+22 张 AVIF），不属于此设计候选包。

## 可访问性基线（应用实测）

| 项目 | 结论 |
|---|---|
| axe（欢迎页、社区各标签页、画廊、详情、设置、编辑器、导出、onboarding、命令面板、重命名弹层） | 无对比度或结构违规；仅剩 `meta-viewport` |
| `meta-viewport` | 已知产品决策：编辑器保持禁用缩放 |
| 深色对比度 | 文字最低 6.00:1，焦点环 3.37:1（浅色主题 3.97:1） |
| 浅色主题 | placeholder 6.73:1、焦点环 3.97:1（修复后） |
| 键盘 | 画廊方向键、弹窗焦点陷阱、Esc 归还焦点、Copy 可回车执行 |
| 深色弹层 | 命令面板、新建文件夹表单、文件重命名弹层均已实测 |

## 剩余已知边界

- `meta-viewport`：编辑器刻意禁用缩放（产品决策）。
- AVIF 在旧版 WebKitGTK（Tauri Linux）上可能不支持；失败时显示提示与重试，不白屏。
- 只有深色版，没有浅色主题。
- DPR 3 下卡片与详情略微软：卡片显示 257 CSS px 需要 771，现有 640（83%）；详情约 580 px 需要 1740，现有 1536（88%）。DPR 2 下均充足。
- 详情里的 Mobile / Web 标签来自参考图数据，未本地化；其余界面文案均走 i18n（中文 locale 实测）。
- 设计候选包与应用包是两类产物；发布应用时使用 `dist`（已含 AVIF 与 ui_tokens.css）。
