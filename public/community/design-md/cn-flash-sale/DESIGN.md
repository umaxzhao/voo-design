---
name: cn-flash-sale
version: alpha
description: 限时秒杀 · 活动营销。黑底、荧光绿倒计时、大号数字。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#0B0B0F"
  surface: "#17171F"
  neon-green: "#B6FF3B"
  hot: "#FF4D4D"
  ink: "#F5F5F7"
  ink-2: "#9A9AA8"
  hairline: "#26262F"

type:
  hero: "PingFang SC · 40pt · 900（倒计时）"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "DIN Condensed 或系统数字 · 倒计时"
radius: { chip: 999, card: 14, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "限时秒杀"
  subhead: "限时福利"
  countdown: "02:59:48"
  product: "真无线蓝牙耳机"
  price: "¥99"
  original-price: "¥199"
  cta: "立即抢购"
---

# 限时秒杀 · 设计规范

## 底（画布）
纯黑偏冷 `#0B0B0F` 作底，卡片深灰 `#17171F`。荧光绿只做倒计时和行动按钮，其他地方不用。

## 赞点
- 倒计时是头条：40pt 的 "02:59:48"，荧光绿色，数字之间用冒号。
- 库存进度条：一根细的红色进度条，写"仅剩 12 件"。
- 行动按钮：荧光绿底、黑字的大胶囊，写"立即抢购"。

## 亮点
- 价格用红色大字，原价用灰色删除线，折扣用一个红色小角标。
- 秒杀商品的卡片边缘有一条荧光绿细线，只有秒杀中的商品有。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#0B0B0F` |
| surface | `#17171F` |
| neon-green（倒计时、行动） | `#B6FF3B` |
| hot（价格、库存） | `#FF4D4D` |
| ink | `#F5F5F7` |
| ink-2（次级文字） | `#9A9AA8` |
| hairline（分割线） | `#26262F` |

## 适用场景
秒杀、闪购、限时优惠、限量发售、开售提醒。

## 禁忌
- 荧光绿只用在倒计时与行动按钮，不做文字正文色。
- 库存数字必须是页面真实数据，不编造"仅剩 1 件"。
- 不用误导性的倒计时（倒计时结束后要真的变化）。
- 字号不小于 11pt。
