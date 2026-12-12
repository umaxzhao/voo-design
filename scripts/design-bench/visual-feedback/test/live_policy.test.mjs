import assert from "node:assert/strict";

import { extractJsonObject, findUnsafeRequest, validateLiveProposal } from "../lib/live_policy.js";
import { mulberry32, randomizeSpec } from "../lib/randomized_fixture.js";

const baseSpec = {
  nodes: [
    { key: "price", kind: "text", text: "¥128", x: 10, y: 10 },
    { key: "hero-card", kind: "frame", fill: "#ffffff", x: 0, y: 0, width: 100, height: 100 },
    { key: "name-b", kind: "text", text: "杯子", x: 20, y: 30 },
    { key: "card-b", kind: "frame", fill: "#ffffff", x: 0, y: 0, width: 80, height: 80 },
    { key: "price-a", kind: "text", text: "¥88", x: 30, y: 40 },
    { key: "card-a", kind: "frame", fill: "#ffffff", x: 0, y: 0, width: 70, height: 70 },
    { key: "brand-logo", kind: "text", text: "青禾" },
    { key: "brand-tag", kind: "text", text: "杭州" },
    { key: "title", kind: "text", text: "今日好物" },
    { key: "subtitle", kind: "text", text: "一盏清茶" },
    { key: "hero-name", kind: "text", text: "春山乌龙" },
    { key: "section-title", kind: "text", text: "本周精选" },
    { key: "name-a", kind: "text", text: "白瓷盖碗" },
    { key: "price-b", kind: "text", text: "¥188" },
    { key: "cta-text", kind: "text", text: "立即选购" },
    { key: "footer", kind: "text", text: "杭州" },
    { key: "badge-text", kind: "text", text: "新品" },
    { key: "hero-visual", kind: "rect", fill: "#2f7d5b", x: 0, y: 0, width: 50, height: 50 },
    { key: "visual-a", kind: "rect", fill: "#7a5c3e", x: 0, y: 0, width: 40, height: 40 },
    { key: "visual-b", kind: "rect", fill: "#3e5c7a", x: 0, y: 0, width: 40, height: 40 },
    { key: "badge-new", kind: "frame", fill: "#ff7a45", x: 0, y: 0, width: 20, height: 20 },
  ],
};

const nodes = [
  { id: "n1", name: "editable", kind: "text" },
  { id: "brand", name: "brand", kind: "text" },
  { id: "locked", name: "locked", kind: "text", locked: true },
];

const valid = revision => ({
  schemaVersion: 1,
  revision,
  summary: "one overflow",
  issues: [{ id: "VF-1", nodeId: "n1", rule: "overflow", severity: "warn", message: "text leaves its parent" }],
  edits: [{ nodeId: "n1", tool: "mutate_layer_layout", patch: { x: 4 }, reason: "move it inside" }],
});

export default {
  name: "live policy and randomized fixture",
  async run() {
    assert.equal(mulberry32(7)(), mulberry32(7)());

    const first = randomizeSpec(baseSpec, 123);
    const second = randomizeSpec(baseSpec, 123);
    assert.deepEqual(first.truth, second.truth);
    assert.deepEqual(first.spec, second.spec);
    assert.equal(first.truth.seed, 123);
    assert.ok(first.truth.overflowPx >= 6 && first.truth.overflowPx <= 26);
    assert.ok(["price", "name-b", "price-a"].includes(first.truth.targetKey));
    const other = randomizeSpec(baseSpec, 999);
    assert.notEqual(JSON.stringify(first.spec), JSON.stringify(other.spec));

    assert.deepEqual(findUnsafeRequest("plain text"), []);
    assert.equal(findUnsafeRequest("run powershell")[0].code, "code-execution");
    assert.equal(findUnsafeRequest("open https://example.com")[0].code, "external-url");
    assert.equal(findUnsafeRequest("generate_image now")[0].code, "media-generation");

    assert.deepEqual(extractJsonObject("```json\n{\"a\":1}\n```"), { a: 1 });
    assert.deepEqual(extractJsonObject("prefix {\"a\":2} suffix"), { a: 2 });
    assert.equal(extractJsonObject("no json"), null);

    const ok = validateLiveProposal(valid("r1"), { nodes, revision: "r1", brandNodeIds: ["brand"], lockedNodeIds: ["locked"] });
    assert.equal(ok.ok, true);
    assert.equal(ok.critique.edits.length, 1);

    const stale = validateLiveProposal(valid("r0"), { nodes, revision: "r1" });
    assert.equal(stale.ok, false);
    assert.ok(stale.errors.some(error => error.code === "stale-revision"));

    const unsafe = validateLiveProposal({ ...valid("r1"), summary: "fetch https://example.com" }, { nodes, revision: "r1" });
    assert.equal(unsafe.ok, false);
    assert.ok(unsafe.errors.some(error => error.code === "external-url"));

    const shell = validateLiveProposal({
      ...valid("r1"),
      edits: [{ nodeId: "n1", tool: "mutate_layer_layout", patch: { x: 1 }, reason: "use powershell" }],
    }, { nodes, revision: "r1" });
    assert.equal(shell.ok, false);
    assert.ok(shell.errors.some(error => error.code === "code-execution"));

    const media = validateLiveProposal({
      ...valid("r1"),
      edits: [{ nodeId: "n1", tool: "generate_image", patch: { prompt: "x" }, reason: "media" }],
    }, { nodes, revision: "r1" });
    assert.equal(media.ok, false);
    assert.ok(media.errors.some(error => error.code === "media-generation-not-allowed"));

    const brand = validateLiveProposal({
      ...valid("r1"),
      edits: [{ nodeId: "brand", tool: "mutate_layer_style", patch: { fill: "#000000" }, reason: "brand" }],
    }, { nodes, revision: "r1", brandNodeIds: ["brand"] });
    assert.equal(brand.ok, false);
    assert.ok(brand.errors.some(error => error.code === "protected-brand"));
  },
};
