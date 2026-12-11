---
name: cn-live-commerce
version: alpha
description: 直播带货 · 电商娱乐。玫红、曜石黑、荧光薄荷，强节奏直播卡。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#140D12"
  surface: "#22151D"
  hot: "#FF2E63"
  gold: "#FFC93C"
  mint: "#4FFFB0"
  ink: "#FFF3F7"
  ink-2: "#B99AA8"
  hairline: "#382028"
type:
  hero: "PingFang SC · 30pt · 900"
  title: "PingFang SC · 17pt · 700"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 倒计时与价格"
radius: { chip: 999, card: 16, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "正在直播"
  subhead: "今晚 8 点 · 限量秒杀"
  product: "轻感保温杯"
  price: "¥69"
  viewers: "2.8 万人在看"
  cta: "马上抢"
---

# 直播带货 · 设计规范

## 底（画布）
曜石黑紫 `#140D12` 作底，卡片 `#22151D`。玫红是主行动色，荧光薄荷只做"在线/库存"状态，金色做价格。

## 赞点
- 直播角标：左上角一个玫红小胶囊，里面一个白点加"正在直播"，白点做呼吸动效。
- 商品卡：商品图形（一个扁平保温杯轮廓），右侧商品名、金色价格、一行"库存 120 件"。
- "马上抢"按钮是玫红胶囊，占满卡宽，字重 700。

## 亮点
- 右上角一行小字"2.8 万人在看"，配一个薄荷色小圆点。
- 倒计时用等宽数字"00:59"，放在按钮上方，数字之间留窄间距。
- 底部一条细的进度条，薄荷色，表示库存，旁边小字"已抢 68%"。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#140D12` |
| surface | `#22151D` |
| hot（按钮、角标） | `#FF2E63` |
| gold（价格） | `#FFC93C` |
| mint（在线、库存） | `#4FFFB0` |
| ink | `#FFF3F7` |
| ink-2 | `#B99AA8` |
| hairline | `#382028` |

## 适用场景
直播带货、限时抢购、品牌直播间、电商促销、内容电商。

## 禁忌
- 不用真人主播照片、平台 logo 或商品实拍。
- 不写"全网最低价""抢不到就没了"这类施压和虚假承诺。
- 倒计时和库存必须标为示例数据。
- 深色底上的正文对比度要够，字号不小于 11pt。
