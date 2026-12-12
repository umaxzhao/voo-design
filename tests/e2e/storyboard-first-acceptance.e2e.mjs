/**
 * Isolated Storyboard-first acceptance (independent e2e, dispatch
 * ctx_2d1c2ce43557). Owner of this file and its fixture only.
 *
 * Real editor, real Storyboard bridge, real canvas link and project store.
 * Only the media transport is mocked; outbound network is blocked.
 * Synthetic fixture: five-shot NOIR perfume, 15 s, 16:9.
 *
 * It independently checks the integration surface the shared suite does not
 * cover: real Frame links, child-layer selection, sync isolation, extending a
 * shot, save/reopen link persistence, concurrent confirmation and the
 * immutability of an approved frame input.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import {
  CONTRACT, NOIR, createReport, finish, openStoryboard, openStoryboardReview, seedNoirBoard,
  bridgeRead, bridgeEdit, installTransportMock, prepareStoryboardPage,
  approveShotInReview, requestReview,
} from "./storyboard-first-harness.mjs";

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/storyboard-first-acceptance/scenarios.json", import.meta.url), "utf8"),
);
const report = createReport("storyboard-first-acceptance-noir-5-shot-15s-16x9");
const scenario = (id) => fixture.scenarios.find((entry) => entry.id === id);

const readBoard = (page) => bridgeRead(page);

function nodesOf(page) {
  return page.evaluate(() => window.__vooEditor.getDocument().nodes);
}

async function frameIndex(page, boardId) {
  return page.evaluate(async (id) => {
    const link = await import("/src/canvas/storyboard/storyboard_canvas_link.js");
    const nodes = window.__vooEditor.getDocument().nodes;
    const index = link.indexStoryboardFrames(nodes, { boardId: id });
    const byShot = {};
    for (const [shotId, frame] of index.byShot) {
      byShot[shotId] = {
        frameId: frame.id,
        frame: frame.frame === true || frame.isFrame === true,
        role: frame.storyboardRole ?? null,
        version: frame.storyboardVersionHash ?? null,
        content: frame.storyboardContentHash ?? null,
        x: frame.x, y: frame.y, width: frame.width, height: frame.height,
      };
    }
    return { byShot, outputs: index.outputs, duplicates: index.duplicates, sources: index.sources };
  }, boardId);
}

function waitForPosts(transport, count, timeoutMs = 10000) {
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
  const seeded = await seedNoirBoard(page, CONTRACT.modes.video);
  const board = await readBoard(page);
  assert.equal(seeded.adds.every((added) => added.ok), true, "fixture seeds five shots");
  assert.equal(board.shots.length, NOIR.clips.length);
  assert.equal(board.shots.reduce((sum, shot) => sum + (shot.duration ?? 0), 0), 15);

  await report.run(scenario("place-real-frames").id, async () => {
    // A fresh board places itself from the hook; let that settle first so the
    // explicit place() below is measured as an idempotent second pass.
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (Object.keys((await frameIndex(page, board.boardId)).byShot).length >= NOIR.clips.length) break;
      await page.waitForTimeout(100);
    }
    const autoPlaced = await frameIndex(page, board.boardId);
    const plan = await page.evaluate(() => window.__vooStoryboardCanvas?.place() ?? null);
    assert.ok(plan, "place() is exposed by the real canvas link");
    const index = await frameIndex(page, board.boardId);
    assert.equal(Object.keys(index.byShot).length, NOIR.clips.length, "one Frame per shot");
    assert.ok(index.outputs.length >= 1, "a result Frame exists too");
    assert.equal(index.duplicates.length, 0, `no duplicate Frames after an explicit place: auto=${JSON.stringify(autoPlaced.duplicates)} explicit=${JSON.stringify(index.duplicates)}`);
    for (const shot of board.shots) {
      const frame = index.byShot[shot.id];
      assert.ok(frame, `shot ${shot.id} has a Frame`);
      assert.equal(frame.frame, true, "it is a real canvas Frame node");
      assert.equal(frame.role, "shot", "it carries the shot role");
      assert.ok(frame.width > 0 && frame.height > 0, "Frame has real geometry");
      assert.equal(frame.version, shot.versionHash, "Frame metadata follows the board version");
    }
    const nodes = await nodesOf(page);
    assert.equal(nodes.filter((node) => node.storyboardRole === "shot").length, NOIR.clips.length);
    return { frames: Object.keys(index.byShot).length, outputs: index.outputs.length };
  });

  await report.run(scenario("sync-isolated").id, async () => {
    await page.evaluate(() => window.__vooStoryboardCanvas.sync());
    const before = await frameIndex(page, board.boardId);
    const previousVersion = before.byShot[board.shots[1].id].version;
    const edited = await bridgeEdit(page, { op: "caption", index: 1, text: "sync isolation" });
    assert.equal(edited.ok, true, `caption edit: ${edited.code ?? ""}`);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if ((await readBoard(page)).shots[1].versionHash !== previousVersion) break;
      await page.waitForTimeout(50);
    }
    let afterBoard = await readBoard(page);
    // A version change should settle within a pass or two; record the sequence.
    const passes = [];
    let after = null;
    for (let pass = 0; pass < 4; pass += 1) {
      await page.evaluate(() => window.__vooStoryboardCanvas.sync());
      afterBoard = await readBoard(page);
      after = await frameIndex(page, board.boardId);
      passes.push({
        pass: pass + 1,
        frame: after.byShot[afterBoard.shots[1].id]?.version ?? null,
        board: afterBoard.shots[1].versionHash ?? null,
      });
      if (passes.at(-1).frame === passes.at(-1).board) break;
    }
    assert.equal(
      after.byShot[afterBoard.shots[1].id].version,
      afterBoard.shots[1].versionHash,
      `edited shot Frame converges to the board version: passes=${JSON.stringify(passes)} before=${JSON.stringify(before.byShot[board.shots[1].id])}`,
    );
    for (const index of [0, 2, 3, 4]) {
      const shotId = afterBoard.shots[index].id;
      assert.equal(after.byShot[shotId].version, before.byShot[shotId].version, `shot ${index + 1} Frame untouched`);
      assert.equal(after.byShot[shotId].content, before.byShot[shotId].content, `shot ${index + 1} content untouched`);
    }
    await page.evaluate(() => window.__vooStoryboardCanvas.sync());
    const summaryBefore = await page.evaluate(() => window.__vooStoryboardCanvas.summary());
    await page.evaluate(() => window.__vooStoryboardCanvas.sync());
    const summaryAfter = await page.evaluate(() => window.__vooStoryboardCanvas.summary());
    assert.deepEqual(summaryAfter, summaryBefore, "a second sync is a no-op");
    assert.equal(summaryAfter.frames, NOIR.clips.length);
    return { summary: summaryAfter, changed: 2 };
  });

  await report.run(scenario("child-selection").id, async () => {
    const child = await page.evaluate(() => {
      const editor = window.__vooEditor;
      const current = window.__vooStoryboard.read();
      const frame = editor.getDocument().nodes.find(
        (node) => node.storyboardRole === "shot" && node.storyboardShotId === current.shots[0].id,
      );
      if (!frame) return null;
      const rect = editor.addRectAt({ x: frame.x + 20, y: frame.y + 60 }, { intoFrame: true });
      const stored = editor.getDocument().nodes.find((node) => node.id === rect.id);
      return { frameId: frame.id, childId: rect.id, parentId: stored?.parentId ?? null };
    });
    assert.ok(child, "a shot Frame exists");
    assert.equal(child.parentId, child.frameId, "the new layer is a real child of the Frame");
    const resolved = await page.evaluate(async (childId) => {
      const link = await import("/src/canvas/storyboard/storyboard_canvas_link.js");
      const nodes = window.__vooEditor.getDocument().nodes;
      window.__vooEditor.selectExactly([childId]);
      return {
        shotIds: link.shotIdsForSelection(nodes, [childId]),
        nearest: link.nearestShotFrame(nodes, childId)?.storyboardShotId ?? null,
        selected: window.__vooEditor.getSelection?.()?.ids ?? [],
      };
    }, child.childId);
    assert.equal(resolved.shotIds.length, 1, "child selection collapses to one shot");
    assert.equal(resolved.shotIds[0], resolved.nearest, "it resolves to its ancestor shot");
    assert.deepEqual(resolved.selected, [child.childId], "the child itself stays selected");
    // Restore the shot-Frame context the Storyboard bridge binds to.
    await openStoryboard(page);
    return resolved;
  });

  await report.run(scenario("extend-shot-2").id, async () => {
    const before = await readBoard(page);
    const trimmed = await bridgeEdit(page, { op: "trim", index: 1, outPoint: 1 });
    assert.equal(trimmed.ok, true, `trim down: ${trimmed.code ?? ""}`);
    const short = await readBoard(page);
    assert.equal(short.shots[1].playableDuration, 1);
    const extended = await bridgeEdit(page, { op: "trim", index: 1, outPoint: 3 });
    assert.equal(extended.ok, true, `extend by 2 s: ${extended.code ?? ""}`);
    const after = await readBoard(page);
    assert.equal(after.shots[1].playableDuration, 3, "extended back to the 3 s source");
    for (const index of [0, 2, 3, 4]) {
      assert.equal(after.shots[index].versionHash, before.shots[index].versionHash, `shot ${index + 1} untouched`);
      assert.equal(after.shots[index].assetHash, before.shots[index].assetHash, `shot ${index + 1} asset kept`);
    }
    const clamped = await bridgeEdit(page, { op: "trim", index: 1, outPoint: 99 });
    assert.equal(clamped.ok, true);
    assert.equal((await readBoard(page)).shots[1].playableDuration, 3, "never longer than its source");
    return { extendedTo: after.shots[1].playableDuration };
  });

  await report.run(scenario("save-reopen-links").id, async () => {
    const current = await readBoard(page);
    const roundTrip = await page.evaluate(async (boardId) => {
      const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
      const link = await import("/src/canvas/storyboard/storyboard_canvas_link.js");
      const document = window.__vooEditor.getDocument();
      const board = window.__vooStoryboard.read();
      const saved = store.readStoryboardBoard(boardId) ?? null;
      const envelope = store.writeBoardToVooFile({ document }, board);
      const reopened = store.readBoardFromVooFile(envelope);
      const index = link.indexStoryboardFrames(envelope.document.nodes, { boardId });
      const linkedBoardIds = [...new Set(envelope.document.nodes
        .map((node) => node.storyboardBoardId)
        .filter(Boolean))];
      return {
        envelopeKeys: Object.keys(envelope),
        saved: Boolean(saved),
        documentBoardId: reopened?.id ?? null,
        linkedBoardIds,
        shots: reopened?.shots?.length ?? 0,
        frames: index.byShot.size,
        outputs: index.outputs.length,
      };
    }, current.boardId);
    assert.equal(roundTrip.shots, NOIR.clips.length, "all shots survive the .voo round trip");
    assert.deepEqual(roundTrip.linkedBoardIds, [current.boardId], `Frame links keep the board id: ${JSON.stringify(roundTrip)}`);
    assert.equal(roundTrip.frames, NOIR.clips.length, "Frame links survive");
    assert.ok(roundTrip.outputs >= 1, "the result Frame survives");
    const interrupted = await page.evaluate(async () => {
      const state = await import("/src/canvas/storyboard/storyboard_state.js");
      const store = await import("/src/canvas/storyboard/storyboard_project_store.js");
      const id = "storyboard-first-acceptance-reopen";
      store.clearStoryboardBoard(id);
      const pending = {
        id: "receipt-reopen", shotId: "shot-reopen", versionHash: "version-reopen",
        mode: "video_model", kind: "video", submittedAt: Date.now(), settledAt: null,
        outcome: "submitting", providerTaskId: "cgt-reopen", cost: null, authorizationId: "auth-reopen",
      };
      const board = state.normalizeBoard({
        id, mode: "video_model",
        shots: [{ id: "shot-reopen", state: "generating", receiptId: "receipt-reopen" }],
        receipts: [pending], recovery: { pending: [pending] },
      }, { id });
      store.saveStoryboardBoard(id, board);
      const reopened = store.readStoryboardBoard(id);
      store.clearStoryboardBoard(id);
      return {
        savedPending: board.recovery.pending.length,
        outcomes: (reopened?.receipts ?? []).map((receipt) => receipt.outcome),
        states: (reopened?.shots ?? []).map((shot) => shot.state),
        pending: reopened?.recovery?.pending?.length ?? null,
      };
    });
    assert.equal(interrupted.savedPending, 1, "an in-flight receipt was pending at save time");
    assert.deepEqual(interrupted.outcomes, ["failed"], "it reopens as failed, never as authority");
    assert.deepEqual(interrupted.states, ["failed"]);
    assert.equal(interrupted.pending, 0);
    assert.equal((await readBoard(page)).shots.length, NOIR.clips.length, "the live board is unchanged");
    return { roundTrip, interrupted };
  });

  await report.run(scenario("concurrent-confirm").id, async () => {
    await openStoryboardReview(page);
    await approveShotInReview(page, 0);
    const shot = (await readBoard(page)).shots[0];
    assert.equal(shot.approval?.valid, true, "shot 1 is approved by a real click");
    const request = await requestReview(page, shot.id);
    assert.equal(request.gate?.ok, true, `gate: ${JSON.stringify(request.gate)}`);
    const before = transport.stats.posts.length;
    const button = page.getByTestId("storyboard-review-confirm");
    await button.waitFor({ timeout: 5000 });
    // Two trusted clicks at once: the confirm handler is human-only, so a
    // script click cannot stand in for it.
    const clicks = await Promise.allSettled([
      button.click({ force: true, timeout: 3000 }),
      button.click({ force: true, timeout: 3000 }),
    ]);
    await waitForPosts(transport, before + 1).catch(() => {});
    await page.waitForTimeout(1000);
    const posts = transport.stats.posts.length - before;
    const submission = (await readBoard(page)).submission;
    assert.equal(posts, 1, `exactly one provider POST for two concurrent clicks: posts=${posts} clicks=${JSON.stringify(clicks.map((c) => c.status))} submission=${JSON.stringify(submission)}`);
    return { posts, clicks: clicks.map((click) => click.status) };
  });

  await report.run(scenario("immutable-frame-input").id, async () => {
    await openStoryboardReview(page);
    await approveShotInReview(page, 4);
    const approved = (await readBoard(page)).shots[4];
    assert.equal(approved.approval?.valid, true);
    const computed = await page.evaluate(async (shotId) => {
      const state = await import("/src/canvas/storyboard/storyboard_state.js");
      const shot = window.__vooStoryboard.read().shots.find((item) => item.id === shotId);
      return { stillHash: state.stillHashOf(shot), versionHash: shot?.versionHash ?? null };
    }, approved.id);
    assert.equal(approved.approval.stillHash, computed.stillHash, `the approval binds the actual frame input: ${JSON.stringify(computed)} approval=${approved.approval.stillHash}`);
    const frozen = approved.approval.stillHash;
    const edited = await bridgeEdit(page, { op: "caption", index: 4, text: "approved input changed" });
    assert.equal(edited.ok, true, `edit after approval: ${edited.code ?? ""}`);
    await page.waitForTimeout(300);
    const after = (await readBoard(page)).shots[4];
    assert.equal(after.approval?.stillHash, frozen, "approval history keeps the approved frame input");
    assert.equal(after.approval?.valid, false, "the live approval no longer covers the edited shot");
    const stale = await requestReview(page, after.id);
    assert.equal(stale.gate?.ok, false, `the gate refuses the stale approval: ${JSON.stringify(stale.gate)}`);
    return { stillHash: frozen, gate: stale.gate?.reason ?? null };
  });

  finish(report);
}, { preparePage: prepareStoryboardPage });
