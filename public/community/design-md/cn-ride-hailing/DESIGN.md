---
name: cn-ride-hailing
version: alpha
description: 打车出行 · 城市服务。路线青、柏油灰、警示琥珀。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F2F7F6"
  surface: "#FFFFFF"
  route: "#0FA98D"
  asphalt: "#24302E"
  amber: "#FFB020"
  ink: "#16201E"
  ink-2: "#5C6B67"
  hairline: "#DDE9E5"
type:
  hero: "PingFang SC · 30pt · 800"
  title: "PingFang SC · 17pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 价格与时间"
radius: { chip: 999, card: 18, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "去哪儿？"
  subhead: "预计 3 分钟接驾"
  price: "约 ¥23"
  driver: "王师傅 · 京A·7F3K8"
  cta: "呼叫快车"
---

# 打车出行 · 设计规范

## 底（画布）
雾青白 `#F2F7F6` 作底，卡片纯白。路线青是主色，柏油灰做地图底块，琥珀只做等待提示。

## 赞点
- 地图卡：一块柏油灰的圆角矩形，上面一条青色的路线折线，起点小圆、终点小方，不用真实地图。
- 叫车按钮是青色大胶囊，写"呼叫快车"，下方一行小字"预计 3 分钟接驾"。
- 价格"约 ¥23"放在按钮上方，中等字号，不抢按钮。

## 亮点
- 司机卡：一个灰色圆头像占位（无脸），右侧司机昵称和车牌，车牌是虚构的示例。
- 等待提示用一枚琥珀色小圆点加"正在为你找车"，圆点做呼吸动效。
- 地址输入是一行大字加一条细下划线，不用重边框。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F2F7F6` |
| surface | `#FFFFFF` |
| route（路线、按钮） | `#0FA98D` |
| asphalt（地图底） | `#24302E` |
| amber（等待提示） | `#FFB020` |
| ink | `#16201E` |
| ink-2 | `#5C6B67` |
| hairline | `#DDE9E5` |

## 适用场景
打车、租车、公交地铁、骑行、城市导航、行程分享。

## 禁忌
- 不用真实地图截图、车牌或司机照片。
- 示例价格和时间必须标为示例，不能当作实时信息。
- 地图底块只做一张，不铺满整屏。
- 字号不小于 11pt。
