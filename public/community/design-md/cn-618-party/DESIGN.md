---
name: cn-618-party
version: alpha
description: 618 狂欢 · 活动营销。粉紫渐变、爆款标签、大字口号。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF0F6"
  surface: "#FFFFFF"
  pink: "#FF5FA2"
  purple: "#8B5CF6"
  lilac: "#F1E6FF"
  ink: "#1F1B2E"
  ink-2: "#6B6480"
  hairline: "#EBDDEA"

type:
  hero: "PingFang SC · 36pt · 900"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 500（不小于 11pt）"
  numeral: "系统数字 · 价格与折扣"
radius: { chip: 999, card: 20, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "618 为你省下一整个月"
  subhead: "多种福利 轻松拿"
  product: "无线蓝牙耳机"
  price: "¥129 / ¥299"
  cta: "立即抢购"
---

# 618 狂欢 · 设计规范

## 底（画布）
浅粉白 `#FFF0F6` 作底，卡片白色。顶部一条粉紫渐变的 banner，只用在 banner 与一个行动按钮上。

## 赞点
- 爆款标签：商品右上角一个粉色胶囊，写"爆款""限量"，两个字，不长。
- 口号式标题：一行 36pt 的大字，比如"618 为你省下一整个月"，句末一个感叹号。
- 紫色小圆点表示"已选"，像一颗糖。

## 亮点
- 商品网格两列，每张卡片的价格用粉色大数字，原价用灰色删除线。
- 底部一个悬浮胶囊行动栏：左边"加入清单"，右边粉紫渐变的"立即抢"。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF0F6` |
| surface（卡片底） | `#FFFFFF` |
| pink（爆款、价格） | `#FF5FA2` |
| purple（已选、行动） | `#8B5CF6` |
| lilac（底色块） | `#F1E6FF` |
| ink | `#1F1B2E` |
| ink-2（次级文字） | `#6B6480` |
| hairline（分割线） | `#EBDDEA` |

## 适用场景
年中大促、美妆、服饰、零食、礼物清单、清单类活动页。

## 禁忌
- 渐变只用在 banner 和一个行动按钮。
- 不把原价写成没有依据的数字；删除线的价格必须是页面数据。
- 不用别人的商品图和商标。
- 字号不小于 11pt。
