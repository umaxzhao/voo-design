---
name: cn-pet-care
version: alpha
description: 宠物生活 · 生活方式。蜜桃橘、薄荷绿、奶油白，柔软的宠物档案。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#FFF7F2"
  surface: "#FFFFFF"
  peach: "#FFB59B"
  mint: "#9FE3C8"
  ink: "#33261F"
  ink-2: "#80695C"
  hairline: "#F3E2D9"
type:
  hero: "PingFang SC · 28pt · 800"
  title: "PingFang SC · 17pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 年龄与体重"
radius: { chip: 999, card: 22, button: 999, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "毛孩子的日常"
  subhead: "今天也要好好吃饭"
  pet: "布丁 · 英短 · 2 岁"
  stat: "4.2 kg · 已驱虫"
  cta: "记录一下"
---

# 宠物生活 · 设计规范

## 底（画布）
奶油橘白 `#FFF7F2` 作底，卡片纯白。蜜桃橘是主色，薄荷绿做健康状态，两色都保持低饱和。

## 赞点
- 宠物档案卡：顶部一个圆形占位（无脸，只有耳朵和胡须的线条），下面写名字、品种、年龄。
- 一排三枚圆形快捷入口：喂食、散步、疫苗，用线条图标，不用彩色插图。
- 主按钮是蜜桃橘胶囊，写"记录一下"。

## 亮点
- 体重和驱虫状态用薄荷绿小胶囊表示，像一枚健康徽章。
- 今天的时间轴是三个小圆点连一条虚线，记录喂食、散步、喝水。
- 圆角统一偏大，整体柔软，但不堆叠贴纸。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#FFF7F2` |
| surface | `#FFFFFF` |
| peach（主行动） | `#FFB59B` |
| mint（健康状态） | `#9FE3C8` |
| ink | `#33261F` |
| ink-2 | `#80695C` |
| hairline | `#F3E2D9` |

## 适用场景
宠物档案、喂养记录、宠物社区、医院预约、领养页。

## 禁忌
- 不用真实宠物照片或品种官方图。
- 不写医疗诊断，疫苗和用药提示只做记录位。
- 蜜桃橘和薄荷绿不在同一大块区域硬拼。
- 字号不小于 11pt。
