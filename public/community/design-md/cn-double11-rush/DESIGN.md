---
name: cn-double11-rush
version: alpha
description: 双十一大促 · 活动营销。红金撞色、大数字、倒计时徽章。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF4EC"
  surface: "#FFFFFF"
  hot: "#FF3B2F"
  gold: "#FFB800"
  ink: "#1A1A1A"
  ink-2: "#5C5C5C"
  dark: "#2B0A0A"
  hairline: "#F2DED8"

type:
  hero: "PingFang SC · 40pt · 900（大数字）"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "DIN Condensed 或系统数字 · 价格与倒计时"
radius: { chip: 999, card: 16, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "双十一"
  subhead: "狂欢价直降"
  product: "无线降噪耳机"
  price: "¥399"
  original-price: "¥699"
  countdown: "16:59:21"
  cta: "立即领券"
---

# 双十一大促 · 设计规范

## 底（画布）
暖白 `#FFF4EC` 作底，卡片纯白。活动页顶部用一整条红金渐变 banner 收住注意力。

## 赞点
- 大数字是主角：价格、满减金额做到 40pt 以上，字重 900，像海报。
- 倒计时徽章：一个红底金字的小胶囊，写"距结束 16:59:21"，永远贴在标题右侧。
- 强行动按钮：一个红色大胶囊按钮，文字"立即领券"，宽度占满卡片。

## 亮点
- 顶部 banner 的标题是两行口号："双十一 / 狂欢价直降"，第二行字号比第一行大一档。
- 商品卡左上角一个金色"爆款"角标，只用于一件商品。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF4EC` |
| surface | `#FFFFFF` |
| hot（主行动） | `#FF3B2F` |
| gold（角标、倒计时） | `#FFB800` |
| ink | `#1A1A1A` |
| ink-2（次级文字） | `#5C5C5C` |
| dark（banner 底） | `#2B0A0A` |
| hairline（分割线） | `#F2DED8` |

## 适用场景
电商大促、节日活动页、优惠券、限时抢购、会员日。

## 禁忌
- 红金只做 banner 与行动按钮，不把整屏染红。
- 不写"最低价""全网第一"这类无法验证的承诺；价格必须是页面里的数据。
- 中文字号不小于 11pt。
- 不用别家的 logo 或店铺名。
