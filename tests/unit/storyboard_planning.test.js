import { describe, expect, it } from "vitest";
import { NOIR_PERFUME_EXAMPLE } from "../fixtures/storyboard_planning_noir.js";
import {
  STORYBOARD_MODES,
  STORYBOARD_PLAN_STAGES,
  STORYBOARD_POSTCHECK_DIMENSIONS,
  STORYBOARD_POSTCHECK_STATUS,
  buildStoryboardPlan,
  compareGeneratedShots,
  continuityImpact,
  normalizeAspectRatio,
  reviseStoryboardPlan,
} from "../../src/canvas/agent/storyboard_planning.js";

const noirPlan = () => buildStoryboardPlan({ ...NOIR_PERFUME_EXAMPLE });

const matchingObservations = (plan, kind = "video") =>
  Object.fromEntries(
    plan.shots.map((shot) => [
      shot.id,
      {
        [kind]: {
          subject: shot.expect.subject,
          framing: shot.expect.framing,
          brand: shot.expect.brand,
          motion: shot.expect.motion,
          objects: shot.expect.objects,
          continuity: shot.expect.continuity,
        },
      },
    ]),
  );

const matchingVideoObservations = (plan) => matchingObservations(plan, "video");
const matchingFrameObservations = (plan) => matchingObservations(plan, "frame");

describe("storyboard planning", () => {
  it("plans the NOIR perfume brief as five stable 16:9 shots totalling 15s", () => {
    const plan = noirPlan();
    expect(plan.aspectRatio).toBe("16:9");
    expect(plan.totalSeconds).toBe(15);
    expect(plan.shots).toHaveLength(5);
    expect(plan.shots.map((shot) => shot.id)).toEqual([
      "noir-01",
      "noir-02",
      "noir-03",
      "noir-04",
      "noir-05",
    ]);
    expect(plan.shots.reduce((sum, shot) => sum + shot.duration, 0)).toBe(15);
    expect(new Set(plan.shots.map((shot) => shot.id)).size).toBe(5);
    expect(plan.continuity).toContain("marble");
  });

  it("orders script, composition, references, stills and approval, stopping before paid work", () => {
    const plan = noirPlan();
    expect(plan.stages.map((stage) => stage.id)).toEqual([...STORYBOARD_PLAN_STAGES]);
    expect(plan.requiresUserApproval).toBe(true);
    expect(plan.imageCostApproval).toBe("separate");
    expect(plan.autoGenerate).toBe(false);
    expect(plan.stopAfter).toBe("approval");
    expect(plan.stages.find((stage) => stage.id === "stills").status).toBe(
      "requires-image-cost-approval",
    );
    expect(plan.stages.find((stage) => stage.id === "approval").status).toBe(
      "stop-for-user-approval",
    );
  });

  it("starts at the script stage for a brief with no shots", () => {
    const plan = buildStoryboardPlan({ brief: "A 10 second product film", totalSeconds: 10 });
    expect(plan.nextStage).toBe("script");
    expect(plan.shots).toEqual([]);
    expect(plan.stages.find((stage) => stage.id === "script").status).toBe("ready");
  });

  it("asks for reference assets once the shot composition exists", () => {
    const plan = buildStoryboardPlan({
      brief: "One shot",
      shots: [{ id: "a", duration: 5 }],
    });
    expect(plan.nextStage).toBe("references");
  });

  it("keeps the mode unset until the user chooses one", () => {
    const plan = buildStoryboardPlan({
      brief: "One shot",
      shots: [{ id: "a", duration: 5 }],
      references: ["bottle"],
    });
    expect(plan.mode).toBeNull();
    expect(plan.modeChosen).toBe(false);
    expect(plan.modeChoices).toEqual([...STORYBOARD_MODES]);
  });

  it("normalizes unknown aspect ratios instead of accepting them", () => {
    expect(normalizeAspectRatio("9:16")).toBe("9:16");
    expect(normalizeAspectRatio("2:1")).toBe("16:9");
    expect(normalizeAspectRatio(undefined)).toBe("16:9");
  });
});

describe("targeted plan edits", () => {
  it("edits one shot by stable id and reports continuity impact", () => {
    const before = noirPlan();
    const result = reviseStoryboardPlan(before, {
      targetId: "noir-04",
      duration: 5,
      references: ["NOIR bottle", "hand model", "smoke"],
      continuity: ["black glass bottle", "gold cap", "marble"],
    });
    const shot = result.plan.shots.find((item) => item.id === "noir-04");
    expect(shot.duration).toBe(5);
    expect(shot.references).toContain("smoke");
    expect(shot.expect.continuity).not.toContain("smoke");
    expect(result.continuityImpact.removed).toContain("smoke");
    expect(result.continuityImpact.changed).toBe(true);
    expect(result.durationImpact).toMatchObject({ before: 15, after: 17, changed: true });
    expect(result.invalidatedShotIds).toEqual(["noir-04"]);
    expect(result.requiresUserApproval).toBe(true);
    expect(result.resubmit).toBe(false);
  });

  it("changes aspect ratio for the whole board and invalidates every shot", () => {
    const result = reviseStoryboardPlan(noirPlan(), { aspectRatio: "9:16" });
    expect(result.plan.aspectRatio).toBe("9:16");
    expect(result.invalidatedShotIds).toHaveLength(5);
    expect(result.changes).toContainEqual({
      field: "aspectRatio",
      from: "16:9",
      to: "9:16",
    });
  });

  it("requires an explicit mode change and never switches silently", () => {
    const before = buildStoryboardPlan({ ...NOIR_PERFUME_EXAMPLE, mode: undefined });
    const result = reviseStoryboardPlan(before, { mode: "llm_animation" });
    expect(result.plan.mode).toBe("llm_animation");
    expect(result.plan.modeChosen).toBe(true);
    expect(result.changes).toContainEqual({
      field: "mode",
      from: null,
      to: "llm_animation",
    });
  });

  it("rejects an unknown stable id", () => {
    expect(() => reviseStoryboardPlan(noirPlan(), { targetId: "noir-99" })).toThrow(
      /SHOT_NOT_FOUND/,
    );
  });

  it("diffs continuity anchors case-insensitively", () => {
    expect(continuityImpact(["Bottle", "smoke"], ["bottle", "marble"])).toEqual({
      added: ["marble"],
      removed: ["smoke"],
      changed: true,
    });
  });
});

describe("post-generation comparison", () => {
  it("checks actual video evidence when the video capability is available", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
    }));
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { video: true },
      observations: matchingVideoObservations(plan),
    });
    expect(result.shots.every((shot) => shot.flagged)).toBe(false);
    for (const shot of result.shots) {
      expect(shot.checks.subject).toBe(STORYBOARD_POSTCHECK_STATUS.VIDEO);
      expect(shot.checks.motion).toBe(STORYBOARD_POSTCHECK_STATUS.VIDEO);
      expect(shot.checks.duration).toBe(STORYBOARD_POSTCHECK_STATUS.VIDEO);
    }
    expect(result.summary.videoChecks).toBeGreaterThan(0);
    expect(result.resubmit).toBe(false);
    expect(result.autoResubmit).toBe(false);
  });

  it("never claims a video check from frame-only capability", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
      thumbnail: true,
    }));
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { frames: true },
      observations: matchingFrameObservations(plan),
    });
    for (const shot of result.shots) {
      expect(shot.checks.subject).toBe(STORYBOARD_POSTCHECK_STATUS.FRAME);
      expect(shot.checks.motion).toBe(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE);
      expect(shot.unchecked.motion).toMatch(/video/i);
    }
  });

  it("marks every visual check unavailable without media capability", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
      thumbnail: true,
    }));
    const result = compareGeneratedShots({ plan, generated });
    expect(result.capabilities).toEqual({ video: false, frames: false });
    const visualDimensions = STORYBOARD_POSTCHECK_DIMENSIONS.filter(
      (dimension) => dimension !== "duration",
    );
    for (const shot of result.shots) {
      for (const dimension of visualDimensions) {
        expect(shot.checks[dimension]).toBe(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE);
      }
      // Duration is clip metadata, not a visual check: it stays checkable.
      expect(shot.checks.duration).toBe(STORYBOARD_POSTCHECK_STATUS.VIDEO);
    }
    expect(result.summary.unavailableChecks).toBe(5 * visualDimensions.length);
  });

  it("flags only the mismatched shot with subject, extra object and duration findings", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
    }));
    generated[1] = { ...generated[1], duration: generated[1].duration + 2 };
    const observations = matchingVideoObservations(plan);
    observations["noir-02"] = {
      video: {
        ...observations["noir-02"].video,
        subject: "gold cap",
        objects: ["gold cap", "water bottle"],
      },
    };
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { video: true },
      observations,
    });
    expect(result.shots.map((shot) => shot.flagged)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    const dimensions = result.shots[1].findings.map((item) => item.dimension);
    expect(dimensions).toEqual(expect.arrayContaining(["subject", "extraObjects", "duration"]));
    expect(result.shots[1].findings.find((item) => item.dimension === "extraObjects").detail)
      .toMatch(/water bottle/);
  });

  it("flags a missing generated shot instead of skipping it", () => {
    const plan = noirPlan();
    const generated = plan.shots.slice(0, 4).map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
    }));
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { video: true },
      observations: matchingVideoObservations(plan),
    });
    expect(result.shots[4].flagged).toBe(true);
    expect(result.shots[4].findings[0]).toMatchObject({ dimension: "clip" });
    expect(result.resubmit).toBe(false);
  });

  it("treats an approval receipt as evidence, never spending authority", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
      versionHash: "current",
      approval: { valid: false, versionHash: "old" },
    }));
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { video: true },
      observations: matchingVideoObservations(plan),
    });
    expect(result.spendingAuthority).toBe(false);
    expect(result.receiptsAreEvidenceOnly).toBe(true);
    expect(result.resubmit).toBe(false);
    for (const shot of result.shots) {
      expect(shot.findings.map((item) => item.dimension)).toContain("approval");
    }
  });

  it("marks a check unavailable when the observation omits its field", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: true,
    }));
    const observations = matchingVideoObservations(plan);
    delete observations["noir-01"].video.subject;
    const result = compareGeneratedShots({
      plan,
      generated,
      capabilities: { video: true },
      observations,
    });
    expect(result.shots[0].checks.subject).toBe(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE);
    expect(result.shots[0].unchecked.subject).toMatch(/observation/i);
  });

  it("does not treat a planned duration as actual clip duration", () => {
    const plan = noirPlan();
    const generated = plan.shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hasVideo: false,
      durationSource: "plan",
    }));
    const result = compareGeneratedShots({ plan, generated, capabilities: { frames: true } });
    for (const shot of result.shots) {
      expect(shot.checks.duration).toBe(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE);
    }
  });
});
