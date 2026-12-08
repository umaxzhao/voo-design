import { describe, expect, it } from "vitest";
import { nodeOutlinePath } from "../../src/canvas/editor/node_effects_shadow.js";

class RecordingPath {
  constructor() { this.ops = []; }
  rect(...args) { this.ops.push(["rect", ...args]); }
  roundRect(...args) { this.ops.push(["roundRect", ...args]); }
  ellipse() {}
  moveTo() {}
  lineTo() {}
  arcTo() {}
  closePath() {}
  addPath() {}
}

describe("frame drop shadows", () => {
  it("uses the frame box as the shadow silhouette instead of the opaque body", () => {
    globalThis.Path2D = RecordingPath;
    const path = nodeOutlinePath(null, {
      kind: "group", isFrame: true, x: 4, y: 6, width: 20, height: 12, cornerRadius: 0,
    });
    expect(path.ops).toEqual([["rect", 4, 6, 20, 12]]);
    const plain = nodeOutlinePath(null, { kind: "group", x: 0, y: 0, width: 10, height: 10 });
    expect(plain).toBeNull();
  });
});
