---
name: cn-wallet-payment
version: alpha
description: 钱包账单 · 金融工具。支付绿、纸白、清晰的收支列表。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F4F8F5"
  surface: "#FFFFFF"
  pay: "#1FBF75"
  warning: "#E8A33D"
  ink: "#17251D"
  ink-2: "#5F7267"
  hairline: "#E0EBE3"
type:
  hero: "PingFang SC · 26pt · 700"
  title: "PingFang SC · 16pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "等宽数字 · 金额"
radius: { chip: 999, card: 16, button: 12, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 16 }
content:
  headline: "我的钱包"
  subhead: "本月支出 ¥1,280"
  balance: "余额 ¥3,642.50"
  item: "咖啡 · -¥28"
  cta: "收付款"
---

# 钱包账单 · 设计规范

## 底（画布）
雾绿纸白 `#F4F8F5` 作底，卡片纯白。支付绿是主色，警示琥珀只做出账提醒，不用于金额。

## 赞点
- 余额卡：白卡上大字"¥3,642.50"，下方小字"余额"，右上角一个绿色盾形线描图标。
- 收支列表：每行左侧一枚灰色圆底图标，中间写"咖啡"，右侧等宽数字"-¥28"，负数用墨色不用红色。
- 主按钮是支付绿实心块，写"收付款"，旁边一个"扫一扫"的描边块。

## 亮点
- 本月支出是一行中等字号，配一条极细的绿色横向比例条，只做示意。
- 收入用绿色加号前缀，支出用墨色减号前缀，不用红绿对立造成误读。
- 列表分组之间用 `hairline` 分隔，不给每行加阴影。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F4F8F5` |
| surface | `#FFFFFF` |
| pay（主行动、收入） | `#1FBF75` |
| warning（提醒） | `#E8A33D` |
| ink | `#17251D` |
| ink-2 | `#5F7267` |
| hairline | `#E0EBE3` |

## 适用场景
钱包、账单、记账、转账、理财概览。

## 禁忌
- 不用真实银行、支付平台 logo 或银行卡样。
- 示例金额必须标明是示例，不能当作真实余额。
- 不用红绿对立表示收支，避免色盲误读。
- 字号不小于 11pt，金额用等宽数字对齐。
