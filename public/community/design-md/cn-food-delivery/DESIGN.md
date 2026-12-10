---
name: cn-food-delivery
version: alpha
description: 外卖点餐 · 本地生活。食欲橙、辣椒红、清爽绿。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF8F0"
  surface: "#FFFFFF"
  appeti: "#FF7A1A"
  chili: "#E23D28"
  fresh: "#4FAE5A"
  ink: "#2A211B"
  ink-2: "#7A6A5E"
  hairline: "#F1E3D6"
type:
  hero: "PingFang SC · 28pt · 800"
  title: "PingFang SC · 17pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 价格与评分"
radius: { chip: 999, card: 16, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 10, group-gap: 16 }
content:
  headline: "附近好味"
  subhead: "30 分钟送到"
  dish: "番茄牛腩饭"
  price: "¥28"
  rating: "4.8 分 · 月售 2.3k"
  cta: "去下单"
---

# 外卖点餐 · 设计规范

## 底（画布）
奶油白 `#FFF8F0` 作底，菜品卡纯白。食欲橙是主行动色，辣椒红只做价格和角标，清爽绿做"配送快"的提示。

## 赞点
- 菜品卡：左侧一个圆角菜品色块（暖橙到红的纯色渐变，不画食物照片），右侧菜名、评分、月售、价格竖排。
- 分类是一排胶囊，选中项橙底白字，未选中白底描边。
- 底部一个橙色大胶囊"去下单"，旁边小字写配送时长。

## 亮点
- 顶部地址栏一行小字"送到 · 云栖路 88 号"，右侧一个向下的细箭头。
- 评分用一颗实心小星加数字，不用五星堆叠。
- 价格数字比菜名大一号，是卡片里最重的信息。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF8F0` |
| surface | `#FFFFFF` |
| appeti（主行动） | `#FF7A1A` |
| chili（价格、角标） | `#E23D28` |
| fresh（配送提示） | `#4FAE5A` |
| ink | `#2A211B` |
| ink-2 | `#7A6A5E` |
| hairline | `#F1E3D6` |

## 适用场景
外卖点餐、本地生活、餐厅菜单、生鲜配送、团购。

## 禁忌
- 不用真实菜品照片、餐厅 logo 或平台标识。
- 不写"全网最低""绝对好吃"这类无法验证的话。
- 橙色不做整屏背景，只用于行动按钮和选中态。
- 字号不小于 11pt。
