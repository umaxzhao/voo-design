/**
 * Seeded randomization of the synthetic Chinese product page.
 *
 * The point is that the reviewer (live model or human) cannot recognize a
 * memorized fixture: text, palette, the overflowing layer and the overflow
 * amount all change per seed. The truth stays local and is never put into the
 * model prompt.
 */

const TEXT_POOLS = {
  title: ["今日好物", "山间小集", "暮色茶席", "春日限定", "手作日常"],
  subtitle: ["手作青瓷 · 温润日常", "一盏清茶 · 半日闲光", "山泉煮茶 · 慢火细焙", "器物有灵 · 日常有光"],
  brand: ["青禾", "山岚", "拾光", "半野"],
  place: ["杭州", "苏州", "成都", "厦门"],
  heroName: ["春山乌龙", "陈皮普洱", "桂花龙井", "高山白茶"],
  section: ["本周精选", "新到好物", "茶席推荐", "山野风味"],
  productA: ["白瓷盖碗", "竹节茶杯", "手作茶则", "粗陶公道杯"],
  productB: ["素烧急须", "藤编茶垫", "草木染巾", "手捏小杯"],
  price: ["¥1280", "¥980", "¥1680", "¥760", "¥1180"],
  priceA: ["¥168", "¥128", "¥198", "¥88"],
  priceB: ["¥228", "¥188", "¥258", "¥148"],
  cta: ["立即选购", "加入茶席", "查看详情", "带走一份"],
  footer: ["杭州 · 青禾茶事", "苏州 · 山岚小铺", "成都 · 拾光茶室", "厦门 · 半野茶集"],
  badge: ["新品", "限定", "手作", "当季"],
};

const CARD_FILLS = ["#f4faf6", "#f7f3ea", "#eef6f4", "#fbf1ec", "#f2f0fa"];
const VISUAL_FILLS = ["#2f7d5b", "#7a5c3e", "#3e5c7a", "#8a4f6d", "#5f7d3a"];
const BADGE_FILLS = ["#ff7a45", "#ff9f45", "#e86a5c", "#f2a541"];
const TARGETS = [
  { key: "price", parent: "hero-card", kind: "horizontal-overflow" },
  { key: "name-b", parent: "card-b", kind: "horizontal-overflow" },
  { key: "price-a", parent: "card-a", kind: "horizontal-overflow" },
];

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
const int = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

export function randomizeSpec(baseSpec, seed = int(Math.random, 1, 2 ** 31 - 1)) {
  const rng = mulberry32(seed);
  const spec = JSON.parse(JSON.stringify(baseSpec));
  const byKey = new Map(spec.nodes.map(node => [node.key, node]));

  const assign = (key, field, value) => {
    const node = byKey.get(key);
    if (node) node[field] = value;
  };

  assign("title", "text", pick(rng, TEXT_POOLS.title));
  assign("subtitle", "text", pick(rng, TEXT_POOLS.subtitle));
  assign("brand-logo", "text", pick(rng, TEXT_POOLS.brand));
  assign("brand-tag", "text", pick(rng, TEXT_POOLS.place));
  assign("hero-name", "text", pick(rng, TEXT_POOLS.heroName));
  assign("section-title", "text", pick(rng, TEXT_POOLS.section));
  assign("name-a", "text", pick(rng, TEXT_POOLS.productA));
  assign("name-b", "text", pick(rng, TEXT_POOLS.productB));
  assign("price", "text", pick(rng, TEXT_POOLS.price));
  assign("price-a", "text", pick(rng, TEXT_POOLS.priceA));
  assign("price-b", "text", pick(rng, TEXT_POOLS.priceB));
  assign("cta-text", "text", pick(rng, TEXT_POOLS.cta));
  assign("footer", "text", pick(rng, TEXT_POOLS.footer));
  assign("badge-text", "text", pick(rng, TEXT_POOLS.badge));

  assign("hero-card", "fill", pick(rng, CARD_FILLS));
  assign("card-a", "fill", pick(rng, CARD_FILLS));
  assign("card-b", "fill", pick(rng, CARD_FILLS));
  assign("hero-visual", "fill", pick(rng, VISUAL_FILLS));
  assign("visual-a", "fill", pick(rng, VISUAL_FILLS));
  assign("visual-b", "fill", pick(rng, VISUAL_FILLS));
  assign("badge-new", "fill", pick(rng, BADGE_FILLS));

  const target = pick(rng, TARGETS);
  const overflowPx = int(rng, 6, 26);
  const truth = {
    seed,
    targetKey: target.key,
    parentKey: target.parent,
    kind: target.kind,
    overflowPx,
    targetText: byKey.get(target.key)?.text ?? null,
    note: "Local truth only; never included in the model prompt.",
  };
  return { spec, truth };
}
