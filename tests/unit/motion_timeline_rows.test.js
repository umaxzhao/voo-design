import { describe, expect, it } from "vitest";
import { buildMotionRows, snapMotionTime, timeAtLaneX } from "../../src/canvas/components/editor_motion_timeline.jsx";

const animated = {
  id: "animated",
  animations: [{ property: "x", keyframes: [{ time: 0, value: 10 }, { time: 1, value: 20 }] }],
};
const quiet = { id: "quiet", x: 40 };

describe("motion timeline rows", () => {
  it("leads with the selected object even before it has a track", () => {
    const rows = buildMotionRows({ nodes: [animated, quiet] }, quiet, "x");
    expect(rows[0]).toMatchObject({ node: quiet, property: "x", keyframes: [] });
    expect(rows.filter((row) => row.node.id === "quiet" && row.property === "x")).toHaveLength(1);
    expect(rows.some((row) => row.node.id === "animated")).toBe(true);
  });

  it("maps a lane pointer to timeline seconds and clamps at the edges", () => {
    const rect = { left: 100, width: 200 };
    expect(timeAtLaneX(rect, 150, 10)).toBe(2.5);
    expect(timeAtLaneX(rect, 0, 10)).toBe(0);
    expect(timeAtLaneX(rect, 400, 10)).toBe(10);
    expect(timeAtLaneX({ left: 0, width: 0 }, 50, 10)).toBe(0);
  });

  it("snaps a dragged time to the nearest target inside the threshold", () => {
    expect(snapMotionTime(1.04, [0, 1, 2], 0.1)).toBe(1);
    expect(snapMotionTime(1.4, [0, 1, 2], 0.1)).toBe(1.4);
    expect(snapMotionTime(2.02, [0, 1], 0.1)).toBe(2.02);
  });

  it("does not duplicate an existing selected track", () => {
    const rows = buildMotionRows({ nodes: [animated, quiet] }, animated, "x");
    expect(rows[0].node.id).toBe("animated");
    expect(rows.filter((row) => row.node.id === "animated" && row.property === "x")).toHaveLength(1);
  });

  it("keeps region layers out of the editable rows", () => {
    const region = { id: "region", kind: "region" };
    const rows = buildMotionRows({ nodes: [animated, region] }, region, "x");
    expect(rows.some((row) => row.node.id === "region")).toBe(false);
  });
});
