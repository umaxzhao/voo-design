/**
 * Isolated Storyboard-first end-to-end check (owner: independent e2e,
 * dispatch ctx_022c2ea9ba2d).
 *
 * Real editor, real Storyboard bridge, real project store and .voo container.
 * Only the media/text model transport is mocked; outbound network is blocked.
 * Synthetic fixture: five-shot NOIR perfume, 15 s, 16:9.
 *
 * Contract: tmp/storyboard-contract.txt v2. No production code is edited here.
 * Approval and paid submission are human-only: the bridge refuses them, so the
 * authority scenarios click the visible review controls.
 */
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import {
  CONTRACT, NOIR, createReport, finish, openStoryboard, openGenVideoPrompt, openStoryboardReview,
  bridgeRead, bridgeEdit, readContract, seedNoirBoard, approveAll, approveShotInReview,
  requestReview, confirmReview, seedCatalog, waitForIdle,
  installTransportMock, prepareStoryboardPage, decodeMovieFrames,
  assertPricingShape, saveAndReopenBoard, projectIsolation,
} from "./storyboard-first-harness.mjs";

const report = createReport("storyboard-first-noir-5-shot-15s-16x9");
const read = (page) => bridgeRead(page);
const submit = (page, index) => bridgeEdit(page, { op: CONTRACT.ops.submit, index });
const approve = (page, index) => bridgeEdit(page, { op: CONTRACT.ops.approve, index });
const HUMAN_ONLY = "storyboardHumanConfirmationRequired";

function assertSeeded(board) {
  assert.equal(board.shots.length, NOIR.clips.length, `five shots seeded, got ${board.shots.length}`);
}

function waitForPosts(transport, count, timeoutMs = 8000) {
  const started = Date.now();
  return (async () => {
    while (transport.stats.posts.length < count && Date.now() - started < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return transport.stats.posts.length;
  })();
}

await withEditorBrowser(async ({ page }) => {
  const transport = await installTransportMock(page, { clipUrl: NOIR.clips[0].dataUrl });
  await openStoryboard(page);
  const contract = await readContract(page);

  await report.run("contract v2 exposes board, mode, pricing, submission and shot identity", async () => {
    assert.equal(contract.hasBoardId, true, "read().boardId");
    assert.equal(contract.hasMode, true, "read().mode and read().modeChosen");
    assert.equal(contract.hasPricing, true, "read().pricing");
    assert.equal(contract.hasSubmission, true, "read().submission");
    return contract;
  });

  await report.run("five-shot NOIR perfume board seeds as 15 s 16:9 in video_model", async () => {
    assert.equal(NOIR.clips.length, 5);
    assert.equal(NOIR.clips.reduce((sum, clip) => sum + clip.duration, 0), 15);
    const seeded = await seedNoirBoard(page, CONTRACT.modes.video);
    assert.equal(seeded.setMode.ok, true, `set_mode: ${seeded.setMode.code}`);
    seeded.adds.forEach((added, index) => {
      assert.equal(added.ok, true, `shot ${index + 1} add: ${added.code} ${added.message ?? ""}`);
    });
    assertSeeded(seeded.read);
    const firstShot = seeded.read.shots[0];
    const shotFields = ["state", "versionHash", "approval", "quote"].filter((field) => Object.hasOwn(firstShot, field));
    assert.deepEqual(shotFields, ["state", "versionHash", "approval", "quote"], "shot identity fields");
    assert.equal(seeded.read.mode, CONTRACT.modes.video);
    assert.equal(seeded.read.output?.aspect, "16:9");
    const duration = seeded.read.shots.reduce((sum, shot) => sum + (shot.duration ?? 0), 0);
    assert.equal(duration, 15, "timeline is the fixture's 15 s");
    return { mode: seeded.read.mode, shots: seeded.read.shots.length, duration };
  });

  await report.run("the bridge refuses submit before approval and posts nothing", async () => {
    const before = transport.stats.posts.length;
    const attempt = await submit(page, 0);
    assert.equal(transport.stats.posts.length, before, "no provider POST");
    assert.equal(attempt.ok, false, "unapproved submit is refused");
    assert.equal(attempt.code, HUMAN_ONLY, "submission authority is human-only");
    return { code: attempt.code, posts: transport.stats.posts.length };
  });

  await report.run("the bridge refuses approve: only a human click creates approval", async () => {
    const before = transport.stats.posts.length;
    const attempt = await approve(page, 0);
    assert.equal(attempt.ok, false, "bridge approve is refused");
    assert.equal(attempt.code, HUMAN_ONLY, "approval is human-only");
    assert.equal((await read(page)).shots[0].approval, null, "no approval was created");
    assert.equal(transport.stats.posts.length, before, "no POST");
    return { code: attempt.code };
  });

  await report.run("zero video POST before approval through the agent/tool path", async () => {
    const before = transport.stats.posts.length;
    const result = await page.evaluate(async () => {
      const board = window.__vooStoryboard.read();
      const shot = board.shots?.[0] ?? null;
      const mod = await import("/src/canvas/agent/video_generation.js");
      try {
        const value = await mod.generateVideo(
          {
            prompt: "NOIR perfume, five shots",
            generationMode: "video_model",
            shotId: shot?.id ?? null,
            shotVersion: shot?.versionHash ?? null,
            assetHash: shot?.assetHash ?? null,
          },
          {
            videoRoute: { providerId: "volcengine", modelId: "doubao-seedance-2-5-260628" },
            bridge: window.__vooStoryboard,
            confirmAction: async () => true,
          },
        );
        return { ok: true, taskId: value?.taskId ?? null };
      } catch (error) {
        return { ok: false, code: error?.code ?? null, message: error?.message ?? String(error) };
      }
    });
    assert.equal(transport.stats.posts.length, before, "agent path cannot submit without approval");
    return { result, posts: transport.stats.posts.length };
  });

  await report.run("zero video POST before approval through UI and keyboard", async () => {
    await openGenVideoPrompt(page);
    const before = transport.stats.posts.length;
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Enter");
    assert.equal(transport.stats.posts.length, before, "UI/keyboard cannot submit without approval");
    return { posts: transport.stats.posts.length };
  });

  await report.run("image confirmation disabled does not bypass the approval guard", async () => {
    await page.evaluate(() => localStorage.setItem("ui.confirmImageGeneration", "false"));
    const before = transport.stats.posts.length;
    const attempt = await submit(page, 0);
    assert.equal(attempt.ok, false, "still refused");
    assert.equal(transport.stats.posts.length, before, "no POST with image confirm disabled");
    return { code: attempt.code, posts: transport.stats.posts.length };
  });

  await report.run("cancellation before approval leaves zero POST and no receipt", async () => {
    const before = transport.stats.posts.length;
    const cancelled = await bridgeEdit(page, { op: CONTRACT.ops.cancel });
    const board = await read(page);
    assert.equal(transport.stats.posts.length, before, "cancel never posts");
    assert.equal(board.receipts?.some((receipt) => receipt.outcome === "submitting"), false);
    return { cancelled: cancelled.ok, posts: transport.stats.posts.length };
  });

  await report.run("visible review approves all five shots through human clicks", async () => {
    const review = await openStoryboardReview(page);
    assert.equal(await review.isVisible(), true);
    const approved = await approveAll(page);
    assert.equal(approved.read.shots.length, 5, "five shots before approving");
    assert.equal(approved.read.shots.every((shot) => shot.approval?.valid), true, "every approval valid");
    assert.equal(approved.read.shots.every((shot) => shot.approval?.mode === CONTRACT.modes.video), true);
    assertPricingShape(approved.read.pricing);
    const stills = approved.read.shots.map((shot) => shot.approval.stillHash);
    assert.equal(stills.every((still) => typeof still === "string" && still.length > 0), true, "every approval binds an actual still hash");
    const second = await read(page);
    assert.deepEqual(second.shots.map((shot) => shot.approval?.stillHash), stills, "still snapshot is immutable");
    return { stills, pricing: approved.read.pricing };
  });

  await report.run("an expired or unknown price is unavailable, never a silent zero", async () => {
    const quotes = await page.evaluate(async () => {
      const mod = await import("/src/canvas/agent/storyboard_submission.js");
      const model = "doubao-seedance-2-5-260628";
      const items = [{ id: model, priceUnit: "second", priceCredits: 2 }];
      const now = Date.now();
      return {
        fresh: mod.quoteVideoSubmission({ model, durationSeconds: 3, catalog: { items, cachedAt: now }, now }),
        expired: mod.quoteVideoSubmission({ model, durationSeconds: 3, catalog: { items, cachedAt: now - 2 * 86400000 }, now }),
        noTimestamp: mod.quoteVideoSubmission({ model, durationSeconds: 3, catalog: { items }, now }),
        perToken: mod.quoteVideoSubmission({ model, durationSeconds: 3, catalog: { items: [{ id: model, priceUnit: "token", priceCredits: 2 }], cachedAt: now }, now }),
      };
    });
    assert.equal(quotes.fresh.available, true, "a fresh per-second price is a total");
    for (const key of ["expired", "noTimestamp", "perToken"]) {
      assert.equal(quotes[key].available, false, `${key} price is unavailable`);
      assert.equal(quotes[key].amount, null, `${key} is never a zero charge`);
      assert.ok(quotes[key].reason, `${key} carries an explicit reason`);
    }
    return quotes;
  });

  await report.run("a human confirm submits exactly once and a replay does not submit again", async () => {
    await seedCatalog(page, {
      items: [{ id: "doubao-seedance-2-5-260628", priceUnit: "second", priceCredits: 2 }],
      cachedAt: Date.now(),
    });
    const before = transport.stats.posts.length;
    const shot = (await read(page)).shots[0];
    const request = await requestReview(page, shot.id);
    assert.equal(request.gate?.ok, true, `gate: ${JSON.stringify(request.gate)}`);
    assert.equal(request.submitted, false, "the bridge returns no ticket");
    await confirmReview(page);
    await waitForPosts(transport, before + 1);
    assert.equal(transport.stats.posts.length - before, 1, "exactly one provider POST");
    const replay = await requestReview(page, shot.id);
    if (replay.gate?.ok) await confirmReview(page).catch(() => {});
    await page.waitForTimeout(300);
    assert.equal(transport.stats.posts.length - before, 1, "replay never dispatches twice");
    return { gate: request.gate, replay: replay.gate, posts: transport.stats.posts.length - before };
  });

  await report.run("stale selection after an edit is refused without a POST", async () => {
    await approveShotInReview(page, 2);
    const before = transport.stats.posts.length;
    const edited = await bridgeEdit(page, { op: "caption", index: 2, text: "changed after approval" });
    assert.equal(edited.ok, true, `caption edit: ${edited.code}`);
    const shot = (await read(page)).shots[2];
    const request = await requestReview(page, shot.id);
    assert.equal(request.gate?.ok, false, "edited shot needs re-approval");
    assert.equal(transport.stats.posts.length, before, "no POST for stale approval");
    assert.equal(shot.state, "outdated");
    return { gate: request.gate, state: shot.state };
  });

  await report.run("edit during flight plus delayed callback is recorded stale, not applied", async () => {
    await waitForIdle(page);
    await approveShotInReview(page, 3);
    transport.state.delayMs = 1200;
    const before = transport.stats.posts.length;
    const shot = (await read(page)).shots[3];
    const request = await requestReview(page, shot.id);
    assert.equal(request.gate?.ok, true, `gate: ${JSON.stringify(request.gate)}`);
    await confirmReview(page);
    await waitForPosts(transport, before + 1, 5000);
    const edited = await bridgeEdit(page, { op: "caption", index: 3, text: "edited during flight" });
    assert.equal(edited.ok, true, `caption edit: ${edited.code}`);
    await page.waitForTimeout(1800);
    transport.state.delayMs = 0;
    let board = await read(page);
    // The mock delayed the poll response; let the late callback actually arrive
    // before judging its outcome. Waiting longer never turns a stale result
    // into an applied one, so this keeps the assertion strict.
    for (let attempt = 0; attempt < 60 && board.receipts.at(-1)?.outcome === "submitting"; attempt += 1) {
      await page.waitForTimeout(100);
      board = await read(page);
    }
    assert.equal(
      board.shots[3].state,
      "outdated",
      `late result does not re-approve the shot (shot: ${JSON.stringify({ state: board.shots[3].state, versionHash: board.shots[3].versionHash, approval: board.shots[3].approval })}; receipts: ${JSON.stringify((board.receipts ?? []).slice(-2))})`,
    );
    assert.equal(board.receipts.at(-1)?.outcome, "stale", "late receipt is stale");
    return { outcome: board.receipts.at(-1)?.outcome, state: board.shots[3].state };
  });

  await report.run("failed single shot reports failure and never auto-retries", async () => {
    await waitForIdle(page);
    await approveShotInReview(page, 1);
    transport.state.video = "failed";
    const before = transport.stats.posts.length;
    const shot = (await read(page)).shots[1];
    await requestReview(page, shot.id);
    await confirmReview(page);
    for (let attempt = 0; attempt < 80 && !(await read(page)).receipts?.some((receipt) => receipt.outcome === "failed"); attempt += 1) {
      await page.waitForTimeout(100);
    }
    transport.state.video = "success";
    const board = await read(page);
    assert.equal(transport.stats.posts.length - before, 1, "one submit only");
    assert.equal(board.receipts.at(-1)?.outcome, "failed");
    assert.equal(board.shots[1].state, "failed");
    return { posts: transport.stats.posts.length - before, outcome: board.receipts.at(-1)?.outcome };
  });

  await report.run("only an authorized retry after re-approval submits again", async () => {
    const reapproved = await approveShotInReview(page, 1);
    const before = transport.stats.posts.length;
    const shot = (await read(page)).shots[1];
    const request = await requestReview(page, shot.id);
    assert.equal(
      request.gate?.ok,
      true,
      `gate: ${JSON.stringify(request.gate)} shot: ${JSON.stringify({ state: reapproved.shots[1]?.state, approval: reapproved.shots[1]?.approval, versionHash: reapproved.shots[1]?.versionHash })}`,
    );
    await confirmReview(page);
    await waitForPosts(transport, before + 1);
    assert.equal(transport.stats.posts.length - before, 1);
    return { posts: transport.stats.posts.length - before };
  });

  await report.run("editing shot 3 changes only shot 3 and keeps other assets", async () => {
    const before = await read(page);
    assertSeeded(before);
    const edited = await bridgeEdit(page, { op: "caption", index: 2, text: "shot three only" });
    assert.equal(edited.ok, true, `caption edit: ${edited.code}`);
    const after = await read(page);
    assert.notEqual(after.shots[2].versionHash, before.shots[2].versionHash);
    for (const index of [0, 1, 3, 4]) {
      assert.equal(after.shots[index].versionHash, before.shots[index].versionHash, `shot ${index + 1} untouched`);
      assert.equal(after.shots[index].assetHash, before.shots[index].assetHash, `shot ${index + 1} asset kept`);
    }
    return { changed: 3, preserved: [1, 2, 4, 5] };
  });

  await report.run("trimming shot 2 keeps other shots and updates the timeline", async () => {
    const before = await read(page);
    assertSeeded(before);
    const target = Math.max(0.5, before.shots[1].playableDuration - 1);
    const trimmed = await bridgeEdit(page, { op: "trim", index: 1, outPoint: target });
    assert.equal(trimmed.ok, true, `trim: ${trimmed.code}`);
    const after = await read(page);
    const playable = (board) => board.shots.reduce((sum, shot) => sum + shot.playableDuration, 0);
    assert.equal(after.shots[1].playableDuration, target, "trim is clamped to the 3 s source clip");
    assert.equal(after.shots[1].duration, before.shots[1].duration, "the source length is unchanged");
    assert.equal(playable(after), playable(before) - (before.shots[1].playableDuration - target));
    assert.equal(
      after.shots.filter((_, index) => index !== 1).map((shot) => shot.assetHash).join(),
      before.shots.filter((_, index) => index !== 1).map((shot) => shot.assetHash).join(),
    );
    return { before: before.shots[1].duration, after: after.shots[1].duration };
  });

  await report.run("undo and redo restore the board snapshot without new submissions", async () => {
    const before = transport.stats.posts.length;
    const board = await read(page);
    const undone = await bridgeEdit(page, { op: "undo" });
    const redone = await bridgeEdit(page, { op: "redo" });
    assert.equal(undone.ok, true, `undo: ${undone.code}`);
    assert.equal(redone.ok, true, `redo: ${redone.code}`);
    assert.equal(
      (await read(page)).shots.map((shot) => shot.versionHash).join(),
      board.shots.map((shot) => shot.versionHash).join(),
    );
    assert.equal(transport.stats.posts.length, before, "undo/redo never reauthorizes billing");
    return { posts: transport.stats.posts.length };
  });

  await report.run("mode switch back and forth and import never reauthorize", async () => {
    const before = transport.stats.posts.length;
    const toLlm = await bridgeEdit(page, { op: CONTRACT.ops.setMode, mode: CONTRACT.modes.llm });
    const toVideo = await bridgeEdit(page, { op: CONTRACT.ops.setMode, mode: CONTRACT.modes.video });
    assert.equal(toLlm.ok && toVideo.ok, true);
    const board = await read(page);
    assert.equal(board.shots.every((shot) => shot.state !== "approved"), true, "mode switch invalidated approvals");
    const imported = await page.evaluate(async () => {
      const state = await import("/src/canvas/storyboard/storyboard_state.js");
      const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
      const current = window.__vooStoryboard.read();
      const board = state.normalizeBoard({ id: current.boardId, mode: current.mode, shots: current.shots }, { id: current.boardId });
      const envelope = store.writeBoardToVooFile({ document: {} }, board);
      return Boolean(store.readBoardFromVooFile(envelope));
    });
    const attempt = await submit(page, 0);
    assert.equal(attempt.ok, false);
    assert.equal(transport.stats.posts.length, before, "no reauthorization after switching back");
    return { imported, code: attempt.code, posts: transport.stats.posts.length };
  });

  await report.run("interrupted save/reopen turns pending receipts into failed, no auto resubmit", async () => {
    const before = transport.stats.posts.length;
    const reopened = await saveAndReopenBoard(page);
    assert.equal(reopened.saved, true, "board saved");
    assert.equal(reopened.savedPending, 1, "an in-flight receipt was pending at save time");
    assert.equal(reopened.reopenedPending, 0, "pending receipts do not survive as authority");
    assert.deepEqual(reopened.reopenedOutcomes, ["failed"], "in-flight receipt becomes failed");
    assert.deepEqual(reopened.reopenedShotStates, ["failed"], "generating shot becomes failed");
    assert.equal(transport.stats.posts.length, before, "reopen never resubmits");
    return reopened;
  });

  await report.run("two projects keep separate boards, modes and shot lists", async () => {
    const isolation = await projectIsolation(page);
    assert.deepEqual(isolation.ids, ["storyboard-first-project-a", "storyboard-first-project-b"]);
    assert.deepEqual(isolation.modes, ["video_model", "llm_animation"]);
    assert.deepEqual(isolation.shotCounts, [2, 2]);
    return isolation;
  });

  await report.run("tampered modeChosen cannot reauthorize a submission", async () => {
    const before = transport.stats.posts.length;
    const tampered = await page.evaluate(async () => {
      const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
      const current = window.__vooStoryboard.read();
      const saved = store.readStoryboardBoard(current.boardId);
      if (!saved) return { saved: false };
      store.saveStoryboardBoard(current.boardId, { ...saved, modeChosen: true });
      const reloaded = store.readStoryboardBoard(current.boardId);
      return { saved: true, modeChosen: reloaded?.modeChosen, pending: reloaded?.recovery?.pending?.length };
    });
    const attempt = await submit(page, 0);
    assert.equal(attempt.ok, false);
    assert.equal(transport.stats.posts.length, before, "a serialized flag is not spending authority");
    return { tampered, code: attempt.code };
  });

  await report.run("llm_animation path makes no video HTTP and exports actual motion", async () => {
    const before = transport.stats.posts.length;
    const switched = await bridgeEdit(page, { op: CONTRACT.ops.setMode, mode: CONTRACT.modes.llm });
    assert.equal(switched.ok, true, `set_mode: ${switched.code}`);
    const llmBoard = await read(page);
    assert.equal(llmBoard.mode, CONTRACT.modes.llm);
    assert.equal(llmBoard.shots.every((shot) => shot.approval?.mode !== CONTRACT.modes.video), true);
    const approved = await approveAll(page);
    assert.equal(approved.read.shots.every((shot) => shot.approval?.valid), true, "LLM shots approve through clicks");
    const exported = await page.evaluate(async () => {
      const result = await window.__vooStoryboard.edit({ op: "export" });
      const board = await window.__vooStoryboard.read();
      return {
        movie: result?.movie?.mp4Base64 ? result.movie : null,
        exported: result?.exported ?? null,
        shots: (board.shots ?? []).map((shot) => ({
          id: shot.id,
          state: shot.state,
          hasThumbnail: Boolean(shot.thumbnail),
        })),
      };
    });
    const alerts = await page.getByRole("alert").allTextContents().catch(() => []);
    assert.equal(transport.stats.posts.length, before, "no video provider POST in the LLM path");
    assert.equal(
      exported.exported,
      true,
      `bridge export reports a movie (alerts: ${JSON.stringify(alerts)}; shots: ${JSON.stringify(exported.shots)})`,
    );
    assert.ok(exported.movie, "exported movie is playable");
    const decoded = await decodeMovieFrames(page, exported.movie.mp4Base64);
    assert.ok(decoded.distinctFrames >= 2, "exported movie has actual motion");
    return { posts: transport.stats.posts.length, duration: decoded.duration, distinctFrames: decoded.distinctFrames, frames: decoded.frames };
  });

  finish(report);
}, { preparePage: prepareStoryboardPage });
