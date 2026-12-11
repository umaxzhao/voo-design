---
name: cn-membership
version: alpha
description: 会员中心 · 权益服务。香槟金、深咖、奶白，克制的尊享感。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FBF7F0"
  surface: "#FFFFFF"
  member: "#C9A24B"
  deep: "#2A2118"
  cream: "#F3E7CF"
  ink: "#2A2118"
  ink-2: "#7B6A55"
  hairline: "#EADCC4"
type:
  hero: "PingFang SC · 30pt · 700"
  title: "PingFang SC · 17pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 等级与积分"
radius: { chip: 999, card: 18, button: 12, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "尊享会员"
  subhead: "已连续开通 8 个月"
  level: "黄金会员"
  points: "积分 2,480"
  cta: "查看权益"
---

# 会员中心 · 设计规范

## 底（画布）
奶白 `#FBF7F0` 作底，卡片纯白。香槟金只出现在会员卡和等级，深咖做文字和会员卡底。

## 赞点
- 会员卡：一张深咖到黑的低调渐变卡，左上角香槟金细线框，中间写等级"黄金会员"，右下角一套虚构的卡号"88 •• 1024"。
- 权益是四宫格：每格一个线描图标加两个字标签，不加第三个字。
- 主按钮是香槟金实心块，深咖字，写"查看权益"。

## 亮点
- 积分用大字"2,480"，下方小字"积分"，中间不加冒号。
- 会员卡上一条极细的金色斜线，只做一次光泽暗示。
- 续费状态用一行小字"已连续开通 8 个月"，不用进度条。
- 等级名固定写"黄金会员"四个字，不写"尊金会员"或其他等级名。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FBF7F0` |
| surface | `#FFFFFF` |
| member（金） | `#C9A24B` |
| deep（会员卡底） | `#2A2118` |
| cream（浅底） | `#F3E7CF` |
| ink | `#2A2118` |
| ink-2 | `#7B6A55` |
| hairline | `#EADCC4` |

## 适用场景
会员中心、权益页、积分商城、订阅管理、品牌关怀。

## 禁忌
- 不用真实品牌 logo、会员卡设计或支付标识。
- 不写"最高级""唯一尊享"这类无法验证的等级承诺。
- 金色不大面积铺底，只用线条和小面积。
- 字号不小于 11pt。
