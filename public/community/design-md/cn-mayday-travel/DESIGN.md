---
name: cn-mayday-travel
version: alpha
description: 五一出行 · 旅行生活。晴空蓝、向日葵黄、珊瑚橙。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F2F9FF"
  surface: "#FFFFFF"
  sky: "#3FA9F5"
  sun: "#FFC93C"
  coral: "#FF7A59"
  ink: "#182B3A"
  ink-2: "#5B7183"
  hairline: "#DCEAF5"
type:
  hero: "PingFang SC · 32pt · 800"
  title: "PingFang SC · 18pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 日期与价格"
radius: { chip: 999, card: 16, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "五一去哪儿"
  subhead: "小长假 · 说走就走"
  destination: "杭州 · 西湖"
  date: "5.1 - 5.5"
  cta: "查路线"
---

# 五一出行 · 设计规范

## 底（画布）
晴空浅蓝 `#F2F9FF` 作底，卡片纯白。天蓝是主色，向日葵黄做高亮，珊瑚橙只做一次强调。

## 赞点
- 车票卡：白卡左侧一条虚线撕口，右侧竖排写目的地和日期，像一张真正的票根。
- 目的地大标题配一个极简地点针，针尖是珊瑚橙。
- 主按钮是天蓝胶囊，写"查路线"，右侧一个小箭头。

## 亮点
- 一张手绘感的地图折线，用天蓝虚线连接两个小圆点，放在票卡下方。
- 天气是一枚小黄圆加两朵线描云，不用拟物图标。
- 只有一张主推票卡，不做信息过载的列表。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F2F9FF` |
| surface | `#FFFFFF` |
| sky（主行动、路线） | `#3FA9F5` |
| sun（天气、高亮） | `#FFC93C` |
| coral（地点针） | `#FF7A59` |
| ink | `#182B3A` |
| ink-2 | `#5B7183` |
| hairline | `#DCEAF5` |

## 适用场景
出行攻略、车票机票、酒店预订、城市漫游、假期活动。

## 禁忌
- 不用真实景区照片、地图截图或航空公司标识。
- 不写具体票价和班次当作真实信息；示例数字要标明是示例。
- 珊瑚橙只做小面积强调。
- 字号不小于 11pt。
