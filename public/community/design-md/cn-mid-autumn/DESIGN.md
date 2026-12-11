---
name: cn-mid-autumn
version: alpha
description: 中秋团圆 · 节日活动。月光金、墨蓝夜空、圆月与礼盒。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FBF6EA"
  surface: "#FFFFFF"
  moon-gold: "#E8B64C"
  night-blue: "#1E2A44"
  osmanthus: "#C97B3D"
  ink: "#1B2233"
  ink-2: "#5E687D"
  hairline: "#EADFCB"
type:
  hero: "PingFang SC · 34pt · 700"
  title: "PingFang SC · 18pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 价格"
radius: { chip: 999, card: 18, button: 12, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "月圆人团圆"
  subhead: "中秋礼盒 · 第二件半价"
  product: "流心奶黄月饼"
  price: "¥168"
  cta: "挑一盒"
---

# 中秋团圆 · 设计规范

## 底（画布）
暖月光纸 `#FBF6EA` 作底，礼盒卡纯白。页面顶部压一块墨蓝夜空，圆月用金色平涂，不加写实光晕。

## 赞点
- 圆月是视觉锚点：一个完整的金色圆形，位置偏右，标题压在左侧留白里。
- 礼盒卡：白卡上一圈细金线，中间放一枚月饼的俯视图形，四瓣分格，不画食物照片。
- 价格用大号数字，旁边小字写"每盒 6 枚"。

## 亮点
- 顶部一句竖排小字"桂子飘香"，只在夜空区域出现一次。
- 礼盒卡右下角一枚"A1"式的烫金小印章，只用于主推款。
- 分隔线一律用 `hairline`，不用灰色阴影。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FBF6EA` |
| surface | `#FFFFFF` |
| moon-gold（圆月、印章） | `#E8B64C` |
| night-blue（顶部夜空） | `#1E2A44` |
| osmanthus（点缀） | `#C97B3D` |
| ink | `#1B2233` |
| ink-2 | `#5E687D` |
| hairline | `#EADFCB` |

## 适用场景
中秋礼盒、节日活动页、伴手礼商城、家庭相册、会员关怀。

## 禁忌
- 不把整屏染成金色，金色只做圆月、印章和小面积点缀。
- 不用真实月饼品牌名、包装或店铺 logo。
- 不写"最正宗""第一"这类无法验证的承诺。
- 中文字号不小于 11pt，不用金色写正文。
