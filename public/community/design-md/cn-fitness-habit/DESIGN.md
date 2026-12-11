---
name: cn-fitness-habit
version: alpha
description: 健身打卡 · 运动健康。荧光青柠、炭黑、能量橙，环形进度。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#101410"
  surface: "#1A211A"
  lime: "#C8FF2E"
  orange: "#FF7A2E"
  ink: "#F2FFF0"
  ink-2: "#9DAF9A"
  hairline: "#263026"
type:
  hero: "PingFang SC · 32pt · 900"
  title: "PingFang SC · 17pt · 700"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 时长与次数"
radius: { chip: 999, card: 18, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "今日训练"
  subhead: "连续打卡 12 天"
  stat: "20 分钟 · 168 千卡"
  cta: "开始 20 分钟"
---

# 健身打卡 · 设计规范

## 底（画布）
炭绿黑 `#101410` 作底，卡片 `#1A211A`。荧光青柠是唯一的强色，能量橙只做一次热力提示。

## 赞点
- 环形进度是主角：一条粗的青柠色圆环，缺口留 30%，圆心写大号"12"和"天"。
- 训练按钮是青柠胶囊，黑字，写"开始 20 分钟"。
- 下方一排三格小数据：时长、消耗、组数，用等宽数字。

## 亮点
- 打卡日历是七个圆点，完成的是实心青柠，未完成的是描边，不用表情。
- 一条橙色的小火苗线描图标，只出现在"连续打卡"旁边。
- 深色底上的分割线用 `hairline`，保持低对比但不消失。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#101410` |
| surface | `#1A211A` |
| lime（进度、按钮） | `#C8FF2E` |
| orange（热力提示） | `#FF7A2E` |
| ink | `#F2FFF0` |
| ink-2 | `#9DAF9A` |
| hairline | `#263026` |

## 适用场景
健身打卡、跑步记录、瑜伽课程、运动社区、健康数据。

## 禁忌
- 不用真人健身照片或器械实拍。
- 不写"一周瘦十斤""包瘦"这类健康承诺。
- 青柠色不做整屏背景，只做进度和按钮。
- 字号不小于 11pt，深色底正文要够亮。
