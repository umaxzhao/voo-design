---
name: cn-dragon-boat
version: alpha
description: 端午龙舟 · 节日活动。朱砂红、竹叶绿、米黄粽身。原创风格，不复制任何第三方配色、版式或素材。
colors:
  canvas: "#F3F7EE"
  surface: "#FFFFFF"
  cinnabar: "#D9482B"
  bamboo: "#3E7B4F"
  rice: "#F2E6C9"
  ink: "#1F2A22"
  ink-2: "#5C6B5F"
  hairline: "#DCE6D6"
type:
  hero: "PingFang SC · 32pt · 800"
  title: "PingFang SC · 18pt · 600"
  body: "PingFang SC · 15pt · 400"
  caption: "PingFang SC · 12pt · 400（不小于 11pt）"
  numeral: "系统数字 · 价格"
radius: { chip: 8, card: 14, button: 10, panel: 24}
spacing: { gutter: 16, row-v: 12, group-gap: 18 }
content:
  headline: "端午安康"
  subhead: "龙舟竞渡 · 粽香四溢"
  product: "咸蛋黄肉粽"
  price: "¥19"
  cta: "领粽子"
---

# 端午龙舟 · 设计规范

## 底（画布）
艾草纸白 `#F3F7EE` 作底，卡片纯白。朱砂红做主行动和标题点，竹叶绿做辅助，米黄只出现在粽身。

## 赞点
- 粽子是几何图形：一个米黄色三角，外包两笔竹叶绿折线，不画写实粽叶纹理。
- 页面顶部一条朱砂红旗幡横带，写四个大字"端午安康"。
- 主按钮是朱砂红实心块，圆角 10，不做胶囊，和节日的硬朗感一致。

## 亮点
- 龙舟用一条简洁的船形线条，船头一点红，放在页尾，不抢主体。
- 商品卡右侧竖排三枚小圆点（豆沙、鲜肉、蛋黄），只表示口味，不带文字。
- 所有分割线用 `hairline`。

## 配色 token
| 角色 | 值 |
|---|---|
| canvas | `#F3F7EE` |
| surface | `#FFFFFF` |
| cinnabar（旗幡、按钮） | `#D9482B` |
| bamboo（粽叶） | `#3E7B4F` |
| rice（粽身） | `#F2E6C9` |
| ink | `#1F2A22` |
| ink-2 | `#5C6B5F` |
| hairline | `#DCE6D6` |

## 适用场景
端午活动、粽子商城、非遗文化页、社区节日话题、礼品预订。

## 禁忌
- 不用真实粽子的照片，也不用任何品牌的粽子包装。
- 朱砂红不做整屏背景，只在旗幡和按钮出现。
- 不写"最好吃""非遗正宗"这类无法验证的说法。
- 字号不小于 11pt。
