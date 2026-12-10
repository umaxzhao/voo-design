---
name: cn-study-focus
version: alpha
description: 学习专注 · 效率工具。专注蓝、暖黄、纸白，安静的番茄钟。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F6F8FC"
  surface: "#FFFFFF"
  focus: "#3D6BFF"
  warm: "#FFB84D"
  ink: "#1B2340"
  ink-2: "#66708C"
  hairline: "#E2E8F4"
type:
  hero: "PingFang SC · 28pt · 700"
  title: "PingFang SC · 17pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "等宽数字 · 倒计时"
radius: { chip: 12, card: 18, button: 14, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "专注 25 分钟"
  subhead: "今天目标 · 3 个番茄"
  task: "读完第 4 章"
  cta: "开始专注"
---

# 学习专注 · 设计规范

## 底（画布）
纸白偏蓝 `#F6F8FC` 作底，卡片纯白。专注蓝是主色，暖黄只做番茄计时的一圈，不抢主色。

## 赞点
- 计时器是一个大圆盘：外圈细蓝线，内圈暖黄进度弧，圆心是等宽大数字"25:00"。
- 任务卡：一行任务名加一个空心圆勾选，右侧小字"预计 25 分钟"。
- 主按钮是专注蓝实心块，圆角 14，写"开始专注"。

## 亮点
- 顶部一句很轻的问候"下午好，先做一件小事"，字号小于标题。
- 番茄数用三个小方块表示，完成的是实心蓝，未完是描边。
- 整页只有一张任务卡，留白多，不用信息流。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F6F8FC` |
| surface | `#FFFFFF` |
| focus（按钮、进度） | `#3D6BFF` |
| warm（计时弧） | `#FFB84D` |
| ink | `#1B2340` |
| ink-2 | `#66708C` |
| hairline | `#E2E8F4` |

## 适用场景
学习计时、待办清单、专注 App、考研打卡、读书笔记。

## 禁忌
- 不用真人照片或卡通吉祥物。
- 不写排名、倒计时施压或"不学习就落后"这类焦虑文案。
- 暖黄只做计时弧，不做大面积背景。
- 字号不小于 11pt。
