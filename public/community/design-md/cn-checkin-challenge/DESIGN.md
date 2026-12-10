---
name: cn-checkin-challenge
version: alpha
description: 打卡挑战 · 活动营销。橙黄底、进度徽章、连续天数。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF6E8"
  surface: "#FFFFFF"
  orange: "#FF7A1A"
  amber: "#FFC53D"
  ink: "#2B1F14"
  ink-2: "#7A6A58"
  done: "#34C77B"
  hairline: "#F0E2CC"

type:
  hero: "PingFang SC · 34pt · 800（连续天数）"
  title: "PingFang SC · 20pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 天数"
radius: { chip: 999, card: 18, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 20 }
content:
  headline: "打卡挑战"
  subhead: "每天一点点 让改变发生"
  streak: "连续打卡 · 第 5 天"
  reward: "轻量保温杯"
  cta: "今日打卡"
---

# 打卡挑战 · 设计规范

## 底（画布）
暖橙白 `#FFF6E8` 作底，卡片白色。进度相关的颜色统一用橙黄渐变，完成用绿色。

## 赞点
- 连续天数：一个大数字"第 5 天"，下面 7 个圆点，已完成的点亮。
- 徽章：完成一阶段给一个小徽章，写"坚持 7 天"，像游戏里的成就。
- 打卡按钮：橙色大胶囊，写"今日打卡"，按下后变绿色"已打卡"。

## 亮点
- 进度用圆点，不用进度条。
- 每天一句鼓励语，短、口语，比如"今天也很棒"。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF6E8` |
| surface（卡片底） | `#FFFFFF` |
| orange（主行动、进度） | `#FF7A1A` |
| amber（进度渐变端） | `#FFC53D` |
| ink | `#2B1F14` |
| ink-2（次级文字） | `#7A6A58` |
| done（已完成） | `#34C77B` |
| hairline（分割线） | `#F0E2CC` |

## 适用场景
打卡、习惯养成、运动挑战、阅读计划、学习计划、减脂与早起。

## 禁忌
- 连续天数必须是真实的记录，不做假的"已坚持 100 天"。
- 不用"必须""一定"等压迫性文案。
- 绿色只表示"已完成"，不做装饰。
- 字号不小于 11pt。
