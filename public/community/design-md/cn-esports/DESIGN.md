---
name: cn-esports
version: alpha
description: 电竞开黑 · 游戏娱乐。霓虹青、品红、深海军蓝，赛博对战卡。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#0B1220"
  surface: "#131C2E"
  neon: "#2DE2FF"
  magenta: "#FF3CAC"
  gold: "#FFD166"
  ink: "#EAF2FF"
  ink-2: "#8FA3BF"
  hairline: "#1F2C44"
type:
  hero: "PingFang SC · 36pt · 900"
  title: "PingFang SC · 17pt · 700"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "等宽数字 · 比分与人数"
radius: { chip: 6, card: 14, button: 8, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "今晚开黑"
  subhead: "排位五缺一"
  score: "2 : 1"
  players: "在线 4 / 5"
  cta: "组队"
---

# 电竞开黑 · 设计规范

## 底（画布）
深海军蓝 `#0B1220` 作底，卡片 `#131C2E`。霓虹青是主色，品红只做对手方和强调，金色只做比分。

## 赞点
- 对战卡：左右两块阵营色，左侧霓虹青、右侧品红，中间一个巨大的金色比分"2 : 1"。
- 队伍席位是五个方块，已在线的是实心，空缺的是描边加一个加号。
- "组队"按钮是霓虹青描边块，圆角 8，不做胶囊，保持硬朗。

## 亮点
- 标题用切角排版：大字"今晚开黑"，右下角被斜切一刀。
- 一条细的扫描线横过对战卡，低透明度，像屏幕。
- 在线人数用等宽数字"在线 4 / 5"，放在席位下方。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#0B1220` |
| surface | `#131C2E` |
| neon（我方、按钮） | `#2DE2FF` |
| magenta（对手） | `#FF3CAC` |
| gold（比分） | `#FFD166` |
| ink | `#EAF2FF` |
| ink-2 | `#8FA3BF` |
| hairline | `#1F2C44` |

## 适用场景
电竞战队页、开黑组队、赛事直播、游戏社区、排行榜。

## 禁忌
- 不用真实游戏角色、战队 logo 或赛事标识。
- 不写"稳赢""上分保证"这类承诺。
- 霓虹青和品红各占一侧，不混成紫色。
- 深色底正文对比度要够，字号不小于 11pt。
