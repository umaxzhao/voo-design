import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  buildCritiqueRequest,
  findImageDisclosure,
  parseCritique,
  resolveFixturePlaceholders,
} from "../lib/critique_adapter.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = name => readFileSync(join(here, "..", "fixtures", "critiques", name), "utf8");

const nodes = [
  { id: "screen", kind: "frame", parentId: null, x: 0, y: 0, width: 390, height: 844, name: "中文产品页" },
  { id: "hero-card", kind: "frame", parentId: "screen", x: 24, y: 160, width: 342, height: 196, name: "主推商品卡" },
  { id: "price", kind: "text", parentId: "hero-card", x: 336, y: 292, width: 45, height: 22, name: "价格", text: "¥128" },
  { id: "brand-logo", kind: "text", parentId: "screen", x: 24, y: 18, width: 50, height: 30, name: "品牌字标", role: "brand" },
  { id: "badge-new", kind: "frame", parentId: "hero-card", x: 300, y: 168, width: 64, height: 24, name: "新品徽章" },
  { id: "hero-visual", kind: "rect", parentId: "hero-card", x: 40, y: 176, width: 310, height: 104, name: "主推商品图" },
  { id: "footer", kind: "text", parentId: "screen", x: 24, y: 780, width: 80, height: 16, name: "页脚", locked: true },
];

const options = {
  revision: "rev-1",
  nodes,
  brandNodeIds: ["brand-logo"],
  lockedNodeIds: ["footer"],
  protectedOverlapNodeIds: ["badge-new"],
};

const placeholders = Object.fromEntries(nodes.map(node => [node.id, node.id]));
const withIds = raw => resolveFixturePlaceholders(raw, { ...placeholders, REVISION: "rev-1", unknown: "ghost-node" });

export default {
  name: "critique adapter",
  async run() {
    const valid = parseCritique(withIds(fixture("valid.json")), options);
    assert.equal(valid.ok, true, JSON.stringify(valid.errors));
    assert.equal(valid.critique.edits.length, 1);
    assert.deepEqual(valid.critique.edits[0].patch, { x: 300 });
    assert.equal(valid.critique.issues[0].nodeId, "price");

    const codes = (name, overrides = {}) => {
      const result = parseCritique(withIds(fixture(name)), { ...options, ...overrides });
      assert.equal(result.ok, false, `${name} should be rejected`);
      return result.errors.map(error => error.code);
    };
    assert.ok(codes("stale.json").includes("stale-revision"));
    assert.ok(codes("unknown-id.json").includes("unknown-id"));
    assert.ok(codes("brand.json").includes("protected-brand"));
    assert.ok(codes("media.json").includes("media-generation-not-allowed"));
    assert.ok(codes("overlap.json").includes("protected-intentional-overlap"));
    assert.ok(codes("locked.json").includes("locked-node"));
    assert.ok(codes("wrong-kind.json").includes("wrong-node-kind"));
    assert.ok(codes("unbounded.json").includes("too-many-issues"));
    assert.ok(codes("unbounded-patch.json").includes("unbounded-patch-key"));
    assert.deepEqual(codes("malformed.txt"), ["malformed-json"]);

    const validOverlap = parseCritique(withIds(fixture("overlap.json")), { ...options, protectedOverlapNodeIds: [] });
    assert.equal(validOverlap.ok, true, JSON.stringify(validOverlap.errors));

    const request = buildCritiqueRequest({
      revision: "rev-1",
      task: { id: "task", locale: "zh-CN", frame: [390, 844] },
      nodes,
      issues: [{ rule: "overflow", severity: "error", nodeIds: ["price", "hero-card"], message: "越界" }],
      overview: { width: 390, height: 844, bytes: 4096, sha256: "abc" },
      crops: [{ nodeId: "price", width: 45, height: 22, bytes: 512, sha256: "def" }],
      brandNodeIds: ["brand-logo"],
      intentionalOverlapPairs: [["badge-new", "hero-visual"]],
    });
    assert.equal(request.images.length, 0);
    assert.equal(request.mediaPolicy, "no-media-generation");
    assert.equal(findImageDisclosure(request).length, 0);
    assert.equal(request.nodes.find(node => node.id === "price").bounds[0], 336);

    assert.throws(() => buildCritiqueRequest({
      revision: "rev-1",
      overview: { width: 1, height: 1, data: "data:image/png;base64,AAAA" },
    }), /leaked image data/);
  },
};
