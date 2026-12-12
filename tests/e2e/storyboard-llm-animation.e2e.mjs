/**
 * Isolated browser proof for the `llm_animation` render path.
 *
 * Synthetic project only: one still, one declarative pan, one real local MP4.
 * No media provider is contacted; every request is recorded and checked.
 * Proves: the plan animation lands in the editable Motion timeline, the local
 * renderer exports real motion (frames at several timestamps decode to
 * different pictures), the board survives save/reopen, and one `localOnly`
 * ticket reaches the renderer exactly once.
 *
 * Run: node tests/e2e/storyboard-llm-animation.e2e.mjs
 */
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  // Everything after startup: my imports and the real render. Any request to
  // a host other than the fixture origin would be a provider submission.
  const requests = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/^(data|blob|ws):/.test(url) || !/^https?:/.test(url)) return;
    if (url.startsWith(new URL(page.url()).origin)) return;
    requests.push(url);
  });
  const result = await page.evaluate(async () => {
    const state = await import("/src/canvas/storyboard/storyboard_state.js");
    const model = await import("/src/canvas/storyboard/storyboard_model.js");
    const animation = await import("/src/canvas/storyboard/storyboard_animation.js");
    const llm = await import("/src/canvas/storyboard/storyboard_llm_animation.js");
    const submit = await import("/src/canvas/storyboard/storyboard_submit.js");
    const store = await import("/src/canvas/storyboard/storyboard_project_store.js");

    // A synthetic still: a gold cap over a dark bottle on a slate ground.
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext("2d");
    context.fillStyle = "#1b1b22";
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = "#0b0b10";
    context.fillRect(260, 120, 120, 200);
    context.fillStyle = "#d8b25a";
    context.fillRect(285, 80, 70, 45);
    context.fillStyle = "#f6f2e8";
    context.font = "28px sans-serif";
    context.fillText("NOIR", 262, 350);
    const still = canvas.toDataURL("image/png");

    // The Agent plan's declarative keyframes.
    const planned = animation.normalizeDeclarativeAnimation(
      {
        tracks: [
          {
            property: "x",
            keyframes: [
              { time: 0, value: -140 },
              { time: 3, value: 140, easing: "ease-in-out" },
            ],
          },
          {
            property: "opacity",
            keyframes: [
              { time: 0, value: 0.25 },
              { time: 1.5, value: 1 },
            ],
          },
        ],
      },
      { duration: 3 },
    );

    // Editable Motion timeline: the editor's own keyframe API.
    const nodeId = "still-node";
    const baseDoc = {
      nodes: [{ id: nodeId, kind: "image", x: 0, y: 0, width: 640, height: 360 }],
      timeline: { duration: 3, fps: 30 },
    };
    const { doc: animatedDoc, applied } = animation.applyAnimationToTimeline(baseDoc, {
      nodeId,
      animation: planned,
    });
    const readBack = animation.readAnimationFromTimeline(animatedDoc, nodeId);
    const timelineSignature = animation.animationSignature(readBack);
    const samples = [0, 0.75, 1.5, 2.25, 3].map((time) => animation.sampleAnimation(readBack, time));

    // Shot + board with an explicit human approval.
    const bound = animation.bindAnimationToShot(
      model.normalizeShot({
        id: "llm-01",
        duration: 3,
        thumbnail: still,
        keyframeId: nodeId,
        state: "ready",
        action: "Synthetic pan across the still",
      }),
      planned,
    );
    let board = state.createBoard({
      id: "synthetic-llm-animation",
      mode: "llm_animation",
      output: { aspect: "16:9", quality: "720p" },
      shots: [bound],
    });
    board = state.boardReducer(board, { type: "approve", index: 0 });
    const approvedShot = board.shots[0];
    const approvalValid = state.isApprovalValid(board, approvedShot);

    // llm_animation must never accept a provider or model.
    let providerRefusal = null;
    try {
      submit.confirmShot({ board, shotId: approvedShot.id, providerId: "volcengine", modelId: "doubao" });
    } catch (error) {
      providerRefusal = error.code;
    }
    const ticket = submit.confirmShot({ board, shotId: approvedShot.id });
    const consumed = llm.consumeLocalAnimationTicket({
      board,
      shotId: approvedShot.id,
      ticket,
    });
    let replayRefusal = null;
    try {
      llm.consumeLocalAnimationTicket({ board: consumed.board, shotId: approvedShot.id, ticket });
    } catch (error) {
      replayRefusal = error.code;
    }

    // Real local export through the existing assembly, frames drawn from the
    // same timeline values.
    const movie = await llm.renderLlmAnimationMovie({
      board: consumed.board,
      output: { aspect: "16:9", quality: "720p" },
      fps: 24,
      resolveAnimation: (shot) =>
        shot.keyframeId ? animation.readAnimationFromTimeline(animatedDoc, shot.keyframeId) : null,
    });

    // Decode the exported MP4 at several timestamps and hash each frame.
    const bytes = new Uint8Array(await movie.blob.arrayBuffer());
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    let decoded;
    try {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.src = url;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("exported movie does not decode"));
      });
      const probe = document.createElement("canvas");
      probe.width = 160;
      probe.height = 90;
      const probeContext = probe.getContext("2d", { willReadFrequently: true });
      const frames = [];
      for (const requested of [0.1, 0.9, 1.7, 2.5, 2.9]) {
        const time = Math.max(0, Math.min(requested, (video.duration || 0) - 0.05));
        await new Promise((resolve) => {
          video.onseeked = resolve;
          video.currentTime = time;
        });
        probeContext.drawImage(video, 0, 0, probe.width, probe.height);
        const data = probeContext.getImageData(0, 0, probe.width, probe.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 4) {
          hash ^= data[index];
          hash = Math.imul(hash, 16777619);
        }
        frames.push({ time, hash: hash >>> 0 });
      }
      decoded = { duration: video.duration, frames, distinct: new Set(frames.map((frame) => frame.hash)).size };
    } finally {
      URL.revokeObjectURL(url);
    }

    // Save/reopen through the v2 board store.
    const settled = llm.settleLocalAnimationRender({
      board: consumed.board,
      receiptId: consumed.receipt.id,
      movie,
      assetUrl: "blob:local-animation",
      assetHash: "synthetic",
    });
    store.saveStoryboardBoard("synthetic-llm-animation", settled);
    const reopened = store.readStoryboardBoard("synthetic-llm-animation");

    return {
      applied,
      timelineSignature,
      plannedSignature: animation.animationSignature(planned),
      samples,
      approvalValid,
      providerRefusal,
      ticket: { localOnly: ticket.localOnly, authorizationId: ticket.authorizationId },
      replayRefusal,
      mediaSubmissions: movie.mediaSubmissions,
      provider: movie.provider,
      model: movie.model,
      frames: movie.frames,
      duration: movie.duration,
      videoCodec: movie.videoCodec,
      decoded,
      reopened: {
        mode: reopened?.mode ?? null,
        approvals: Object.keys(reopened?.approvals ?? {}).length,
        receipts: (reopened?.receipts ?? []).map((receipt) => receipt.outcome),
        shotState: reopened?.shots?.[0]?.state ?? null,
      },
    };
  });

  // Timeline: the plan became ordinary, editable Motion keyframes.
  assert.equal(result.timelineSignature, result.plannedSignature, "timeline reads back the plan animation");
  assert.ok(result.applied.keyframes === 4, `four keyframes applied, got ${result.applied.keyframes}`);
  assert.ok(new Set(result.samples.map((sample) => sample.x)).size > 1, "x changes over time");
  assert.ok(result.samples.at(-1).x > result.samples[0].x, "pan moves right");

  // Approval and ticket: local only, no provider, exactly once.
  assert.equal(result.approvalValid, true, "explicit approval is valid");
  assert.equal(result.providerRefusal, "storyboardLlmMustNotSubmitVideo");
  assert.deepEqual(result.ticket, { localOnly: true, authorizationId: null });
  assert.equal(result.replayRefusal, "storyboardLlmTicketUsed");

  // Real export: real frames, real motion, zero provider submissions.
  assert.equal(result.mediaSubmissions, 0);
  assert.equal(result.provider, null);
  assert.equal(result.model, null);
  assert.equal(result.frames, 72, `3 s at 24 fps, got ${result.frames}`);
  assert.ok(Math.abs(result.duration - 3) < 0.25, `duration ${result.duration}`);
  assert.ok(result.decoded.duration > 2, "movie decodes");
  assert.ok(result.decoded.distinct >= 4, `distinct decoded frames ${result.decoded.distinct}`);

  // Save/reopen keeps the approval history and the settled receipt.
  assert.equal(result.reopened.mode, "llm_animation");
  assert.equal(result.reopened.approvals, 1);
  assert.ok(result.reopened.receipts.includes("completed"), `receipts ${result.reopened.receipts}`);
  assert.equal(result.reopened.shotState, "completed");

  assert.deepEqual(requests, [], `no external requests, got ${requests.join(", ")}`);
  console.log(
    JSON.stringify(
      {
        ok: true,
        timelineKeyframes: result.applied.keyframes,
        samples: result.samples,
        exported: { frames: result.frames, duration: result.duration, codec: result.videoCodec },
        decodedFrames: result.decoded.frames,
        distinctDecodedFrames: result.decoded.distinct,
        reopened: result.reopened,
        externalRequests: requests.length,
      },
      null,
      2,
    ),
  );
});
