---
name: cn-blind-box
version: alpha
description: 盲盒抽抽 · 活动营销。糖果色、盲盒卡、摇一摇抽取动效。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F7F4FF"
  surface: "#FFFFFF"
  candy-pink: "#FF9EC7"
  candy-mint: "#8EE3C4"
  candy-yellow: "#FFE27A"
  candy-blue: "#8EC5FF"
  ink: "#24203A"
  ink-2: "#6E6790"
  hairline: "#E4DEF2"

type:
  hero: "PingFang SC · 32pt · 800"
  title: "PingFang SC · 18pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 500（不小于 11pt）"
  numeral: "系统数字 · 抽取次数"
radius: { chip: 999, card: 22, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "盲盒抽抽"
  subhead: "惊喜不设限"
  prize: "隐藏款"
  remaining: "剩 3 次"
  cta: "摇一摇"
---

# 盲盒抽抽 · 设计规范

## 底（画布）
淡紫白 `#F7F4FF` 作底，卡片白色。盲盒卡用糖果色（粉、薄荷、柠黄、天蓝）四选一，不混用。

## 赞点
- 盲盒卡：每一张是一个圆角 22 的糖果色方盒，顶部一条小折角，中间一个问号。
- 摇一摇：主按钮写"摇一摇"，旁边一个小字"剩 3 次"。
- 开盒后用一个大字："恭喜抽中隐藏款！"

## 亮点
- 盒子排成两列，错落一点，不是严格的网格。
- 隐藏款用金色描边标出，只用于隐藏款一件。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F7F4FF` |
| surface（卡片底） | `#FFFFFF` |
| candy-pink | `#FF9EC7` |
| candy-mint | `#8EE3C4` |
| candy-yellow | `#FFE27A` |
| candy-blue | `#8EC5FF` |
| ink | `#24203A` |
| ink-2（次级文字） | `#6E6790` |
| hairline（分割线） | `#E4DEF2` |

## 适用场景
盲盒、抽奖、随机福利、潮玩社区、新品预告、抽卡类活动。

## 禁忌
- 糖果色每张卡只用一种，不在一张卡里混色。
- 不用真实盲盒 IP 的形象和名称。
- 抽奖页不写"百分百中奖""保底必得"等误导文字。
- 字号不小于 11pt。
