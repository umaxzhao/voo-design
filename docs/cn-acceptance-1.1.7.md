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
| 搜索 / 空态 | PASS | “520” → 1 张；无结果时 `role=status` 提示；清空后焦点回到输入框 |
| 深色对比度 | PASS | 文字最低 6.00:1（其余 7.11–17.93:1），焦点环 16.87:1 |
| 键盘路径 | PASS | 搜索→分类→模式→卡片→弹窗内 Close/Mobile/Web/DESIGN.md/Copy/Use→Close；Enter 可执行 Copy |
| 断网降级 | PASS | 不白屏；封面回退彩色占位；CLS 0.0007；在线目录有错误提示 + 重试 |

## 候选包内容核对

| 检查 | 结果 | 说明 |
|---|---|---|
| 包含全部 AVIF 资产 | **FAIL** | 包内只有 8 个 PNG，0 个 AVIF；该包生成于 AVIF 转换之前 |
| 包含 `ui_tokens.css` | **FAIL** | 0 个；这是设计候选包，不打包应用 CSS |

即：应用侧已验收通过，但**候选包本身已落后于分支**，发布前需要重新打包。

## 剩余已知边界

- `meta-viewport`：编辑器刻意禁用缩放（产品决策）。
- AVIF 在旧版 WebKitGTK（Tauri Linux）上可能不支持；失败时显示提示与重试，不白屏。
- 只有深色版，没有浅色主题。
- 候选包需重建后才能与当前分支（AVIF + 搜索 + 焦点/a11y 修复）一致。
