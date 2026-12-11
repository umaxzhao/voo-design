---
name: cn-music-festival
version: alpha
description: 音乐节 · 娱乐活动。深夜紫、荧光绿、霓虹粉，海报式排版。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#0E0A1A"
  surface: "#1A1430"
  electric: "#B6FF3C"
  purple: "#8B5CF6"
  pink: "#FF4D9D"
  ink: "#F4F1FF"
  ink-2: "#A79FC4"
  hairline: "#2A2344"
type:
  hero: "PingFang SC · 40pt · 900"
  title: "PingFang SC · 18pt · 700"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  lineup: "PingFang SC · 14pt · 500"
radius: { chip: 999, card: 14, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "夏日电音夜"
  subhead: "7.19 - 7.20 · 河岸公园"
  lineup: "霓虹机械 / 月面漫步 / 潮汐乐队"
  cta: "抢票"
---

# 音乐节 · 设计规范

## 底（画布）
深夜紫黑 `#0E0A1A` 作底，卡片用略亮的 `#1A1430`。荧光绿只做标题和按钮，霓虹粉做副线，紫色做光斑。

## 赞点
- 标题像海报：超大字重 900，两行错位，第二行向右缩进，制造节奏。
- 阵容名单是一列名字，每个名字之间用细斜线分隔，不用头像。
- 抢票按钮是荧光绿胶囊，黑字，放在页面底部最显眼的位置。

## 亮点
- 背景两团柔和的紫色光斑，低透明度，不遮挡文字。
- 时间地点一行用等宽数字，写成"7.19 - 7.20 · 河岸公园"。
- 一条细的荧光绿横线穿过标题下方，作为视觉节拍。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#0E0A1A` |
| surface | `#1A1430` |
| electric（标题、按钮） | `#B6FF3C` |
| purple（光斑） | `#8B5CF6` |
| pink（副线） | `#FF4D9D` |
| ink | `#F4F1FF` |
| ink-2 | `#A79FC4` |
| hairline | `#2A2344` |

## 适用场景
音乐节海报、演出票务、乐队主页、livehouse 活动、潮流品牌快闪。

## 禁忌
- 不用真实乐队名、艺人照片或唱片封面。
- 荧光绿不做大面积背景，只做文字和按钮。
- 深色底上的正文对比度要够，不用低对比灰字。
- 字号不小于 11pt。
