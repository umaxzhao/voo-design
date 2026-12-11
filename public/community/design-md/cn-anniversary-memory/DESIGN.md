---
name: cn-anniversary-memory
version: alpha
description: 周年纪念 · 用户回顾。竖向故事线长页、纸质贴片、手写年份，不做商品网格。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FBF6EF"
  surface: "#FFFFFF"
  paper-tape: "#F3D9C7"
  coral: "#E8664F"
  ink: "#2A2320"
  ink-2: "#7B6E66"
  sun: "#F6C453"
  sea: "#5FB3A4"
  hairline: "#E9DED2"

type:
  hero: "宋体(Songti SC) · 48pt · 700（周年数字）"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400 · 行距 1.7"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "宋体数字 · 年份"
radius: { chip: 4, card: 8, button: 999, panel: 24}
spacing: { gutter: 20, row-v: 16, group-gap: 28 }
content:
  anniversary: "5 周年"
  tagline: "和你在一起的这些年"
  sample-timeline: "2020 第一次相遇 / 2021 一起成长 / 2022 风景更美 / 2023 继续出发 / 2024 有你真好"
  sample-note: "以上年份为示例，不是真实成立时间。"
---

# 周年纪念 · 设计规范

## 固定内容（同一风格内只能用这一组）
- 周年数字固定为 **5 周年**，不写 10 周年或其它数字。
- 时间线固定为示例年份 **2020–2024**，每年一句话，见 frontmatter 的 `sample-timeline`。
- 页面上必须标注"示例年份"，见 `sample-note`，不把示例当成真实数据。

## 底（画布）
米白纸 `#FBF6EF` 作底。卡片像贴在纸上的照片，用 `paper-tape` 色的半透明纸胶带固定。这一套**没有渐变、没有圆形图标、没有商品网格**。

## 赞点
- **竖向故事线**：整页是一条竖向的时间线，每一年一个节点，节点是一张纸片，左边写年份（宋体），右边一句回忆。
- **纸胶带贴片**：每张照片或卡片的上方贴一条纸胶带，像手账。
- **一句话祝福**：页面中段一句大字祝福"谢谢你一路陪着我们"，字号 28pt，不超过两行。

## 亮点
- 周年数字 "5" 手写感大字，用 `coral` 色描边一圈，只用于数字本身。
- 底部一个分享卡：竖版纪念卡，中间是"2024"和一句话，可保存为图片。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FBF6EF` |
| surface（卡片底） | `#FFFFFF` |
| paper-tape | `#F3D9C7` |
| coral（周年数字描边、唯一行动） | `#E8664F` |
| ink | `#2A2320` |
| ink-2（次级文字） | `#7B6E66` |
| sun（小光点） | `#F6C453` |
| sea（已完成的年份） | `#5FB3A4` |
| hairline（分割线） | `#E9DED2` |

## 适用场景
品牌周年、用户一周年回顾、年度成长报告、纪念活动、感谢页。

## 禁忌
- 不做商品网格、不做价格和折扣（这是纪念页，不是卖货页）。
- 不用圆形图标按钮，不用渐变 banner。
- 不编造真实年份；示例年份必须标注"示例"。
- 同一风格内数字和时间线只能用上面固定的一组。
- 字号不小于 11pt。
