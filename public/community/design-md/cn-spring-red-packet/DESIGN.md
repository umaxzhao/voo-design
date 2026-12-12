---
name: cn-spring-red-packet
version: alpha
description: 春节红包 · 节日活动。中国红、金色纹样、福字徽章。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF3EE"
  surface: "#FFFFFF"
  red: "#D7262E"
  gold: "#F2B134"
  deep-red: "#8E1B1F"
  ink: "#2A1B12"
  ink-2: "#7A5C4B"
  hairline: "#F0DCD2"

type:
  hero: "宋体(Songti SC) · 36pt · 700"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "宋体数字 · 金额"
radius: { chip: 999, card: 16, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "春节红包"
  subhead: "集福迎新春"
  amount: "8.88 元"
  badge: "福"
  cta: "去做任务"
---

# 春节红包 · 设计规范

## 底（画布）
米白底 `#FFF3EE`，顶部一整块中国红 `#D7262E` 的 banner，四角是金色回纹（矢量，不用拍摄素材）。

## 赞点
- 福字徽章：一个红底金边的圆形徽章，中间是"福"字（宋体），用在"领取"按钮前。
- 红包卡：金额区是一个红色竖长卡，金色细线勾边，金额用宋体大字。
- 倒计时写"距离除夕 3 天"，口语、有节日感。

## 亮点
- 标题竖排一小行做装饰（只做装饰，不放正文）。
- 金色只用在边线和徽章上，不铺满。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF3EE` |
| surface（卡片底） | `#FFFFFF` |
| red（banner、主行动） | `#D7262E` |
| gold（边线、徽章） | `#F2B134` |
| deep-red（按下态） | `#8E1B1F` |
| ink | `#2A1B12` |
| ink-2（次级文字） | `#7A5C4B` |
| hairline（分割线） | `#F0DCD2` |

## 适用场景
春节、元宵、年货节、红包活动、节日礼盒、拜年活动页。

## 禁忌
- 中国红只用于 banner 与一个主行动按钮。
- 不用真实的品牌 logo，不用别人的吉祥物。
- 金色面积 ≤ 15%。
- 字号不小于 11pt。
