/**
 * Bounded live-model visual-feedback experiment.
 *
 * One live turn of the installed Windows Codex 0.177.1 (`gpt-6.3-astra`) through
 * VOO's existing adapter, receiving only a synthetic whole-canvas overview and
 * one high-resolution crop. The model returns a bounded JSON critique; this
 * harness validates it, applies at most one edit through the real canvas tool,
 * verifies the render change, and undoes it.
 *
 * No shell/code tool is offered to the model, no external asset is fetched, no
 * media is generated, no user data is used, and no Git or workspace command is
 * run.
 *
 * Usage (from the repo root):
 *   node scripts/design-bench/visual-feedback/run-live.mjs
 *   node scripts/design-bench/visual-feedback/run-live.mjs --seed=12345
 *   node scripts/design-bench/visual-feedback/run-live.mjs --base-url=http://127.0.0.1:5399
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { awaitKill, browserOptions, openEditor, ready } from "../runtime.mjs";
import { diffDocuments, documentSignature } from "../revision.mjs";
import {
  applyCanvasEdit,
  captureDesign,
  captureRegion,
  readDesignRevision,
  readDesignState,
  seedDesign,
  undoOnce,
} from "./lib/browser_ops.js";
import { ensureDir, imageRecord, markdownTable, sha256, writeBinary, writeJson, writeText } from "./lib/evidence.js";
import { expandBox, mapPixelsToNodes, mappingSignature, unionBox, dataUrlToBuffer, decodePng, diffImages } from "./lib/pixels.js";
import { overlapPairs } from "./lib/issues.js";
import { randomizeSpec } from "./lib/randomized_fixture.js";
import { extractJsonObject, validateLiveProposal } from "./lib/live_policy.js";
import { createCodexConnection } from "../../../electron/codex_connection.js";
import { createCodexAgentSession } from "../../../electron/codex_agent_session.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");
const DEFAULT_CODEX_BIN =
  "C:/Program Files/WindowsApps/OpenAI.Codex_26.1209.2770.0_x64__2p2nqsd0c76g0/app/resources/codex.exe";

const argv = process.argv.slice(2);
const option = name => {
  const hit = argv.find(argument => argument.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const flag = name => argv.includes(`--${name}`);

const seed = Number(option("seed") ?? (Math.floor(Math.random() * 2 ** 31) + 1));
const outDir = ensureDir(resolve(here, option("out") ?? "evidence/live-latest"));
const baseUrl = option("base-url") ?? process.env.VOO_VF_BASE_URL ?? null;
const port = Number(option("port") ?? process.env.VOO_VF_VITE_PORT ?? 5398);
const url = baseUrl ?? `http://127.0.0.1:${port}`;
const codexBin = option("codex-bin") ?? process.env.CODEX_BIN ?? DEFAULT_CODEX_BIN;
const model = "gpt-6.3-astra";
const turnTimeoutMs = Number(option("turn-timeout") ?? 150_000);

const checks = [];
function check(id, ok, detail = "", category = "test-harness", status = null) {
  const state = status ?? (ok ? "pass" : "fail");
  checks.push({ id, status: state, detail, category });
  const mark = state === "pass" ? "ok" : state === "unverified" ? "skip" : "FAIL";
  console.log(`${mark} - ${id}${detail ? `: ${detail}` : ""}`);
  return state;
}

const record = {
  meta: {
    experiment: "visual-feedback-live",
    seed,
    model,
    codexBin,
    baseUrl: url,
    viewport: { width: 1600, height: 1100 },
    outDir,
    authorization: "One bounded live turn, synthetic overview and high-resolution crop only.",
  },
  randomization: {},
  captures: {},
  live: {},
  proposal: {},
  tool: {},
  render: {},
  mapping: {},
  undo: {},
  policy: {},
  checks,
  gaps: [],
};

function spawnVite() {
  const viteBin = join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) throw new Error(`Vite not installed at ${viteBin}`);
  const env = { ...process.env, VOO_VF_VITE_PORT: String(port) };
  delete env.ESBUILD_BINARY_PATH;
  const child = spawn(process.execPath, [viteBin, "--config", join(here, "vite.config.mjs"), "--strictPort"], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  const log = [];
  child.stdout.on("data", chunk => log.push(chunk.toString()));
  child.stderr.on("data", chunk => log.push(chunk.toString()));
  child.logText = () => log.join("");
  return child;
}

/** One bounded live image turn through the existing VOO Codex adapter. */
async function runLiveTurn({ overviewDataUrl, cropDataUrl, prompt }) {
  const started = Date.now();
  const methodCounts = {};
  const reasoningDeltaLengths = {};
  const result = { reply: "", durationMs: 0, methodCounts, reasoningDeltaLengths, errors: [], usage: null, imageInputBytes: 0 };
  let connection = null;
  let session = null;
  try {
    connection = createCodexConnection({ bin: codexBin, env: { ...process.env } });
    connection.subscribe(({ method, params }) => {
      methodCounts[method] = (methodCounts[method] ?? 0) + 1;
      if (/reasoning/.test(method) && typeof params?.delta === "string") {
        reasoningDeltaLengths[method] = (reasoningDeltaLengths[method] ?? 0) + params.delta.length;
      }
      if (method === "turn/completed" && params?.turn?.usage) result.usage = params.turn.usage;
    });
    await connection.initialize();
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    session = createCodexAgentSession({
      connection,
      tools: [],
      onText: delta => { result.reply += delta; },
      onFinish: finish,
    });
    await session.start({
      model,
      messages: [
        { role: "system", content: "You are a precise design reviewer. Reply with the requested JSON object only." },
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: overviewDataUrl } },
            { type: "image_url", image_url: { url: cropDataUrl } },
          ],
        },
      ],
      mcpUrl: "http://127.0.0.1:1",
      cwd: repoRoot,
    });
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, turnTimeoutMs))]);
    result.timedOut = !result.reply;
    result.durationMs = Date.now() - started;
  } catch (error) {
    result.errors.push(String(error?.message ?? error));
    result.durationMs = Date.now() - started;
  } finally {
    try { session?.close("bounded live turn finished"); } catch {}
    try { connection?.close(); } catch {}
  }
  return result;
}

let server = null;
let browser = null;

try {
  if (!existsSync(codexBin)) throw new Error(`Codex executable not found: ${codexBin}`);
  if (!baseUrl) {
    server = spawnVite();
    await ready(`${url}/`, server);
    record.meta.server = { spawned: true, port, pid: server.pid };
  } else {
    record.meta.server = { spawned: false, baseUrl };
  }

  browser = await chromium.launch(browserOptions);
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(String(error)));
  await page.goto(`${url}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await openEditor(page);
  check("editor-mounted", true, "window.__vooEditor is available", "product-integration");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await page.evaluate(async () => {
        await import("/src/canvas/agent/document_revision.js");
        await import("/src/canvas/agent/canvas_tools.js");
        return true;
      });
      break;
    } catch (error) {
      if (!/context was destroyed|navigation/i.test(error.message) || attempt === 4) throw error;
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      await openEditor(page);
      await page.waitForTimeout(500);
    }
  }

  const baseSpec = JSON.parse(readFileSync(join(here, "fixtures", "design.zh-CN.json"), "utf8"));
  const { spec, truth } = randomizeSpec(baseSpec, seed);
  record.randomization = { seed, truth, fixture: "fixtures/design.zh-CN.json" };
  writeJson(outDir, "randomized-fixture.json", spec);

  const ids = await page.evaluate(seedDesign, spec);
  await page.waitForTimeout(400);
  check("design-seeded", Object.keys(ids).length === spec.nodes.length, `${Object.keys(ids).length}/${spec.nodes.length} randomized nodes created`, "test-harness");

  const readRevision = () => page.evaluate(readDesignRevision);
  const readState = () => page.evaluate(readDesignState);

  let revision = await readRevision();
  let state = await readState();
  const targetId = ids[truth.targetKey];
  const parentId = ids[truth.parentKey];
  const target = state.nodes.find(node => node.id === targetId);
  const parent = state.nodes.find(node => node.id === parentId);
  if (!target || !parent) throw new Error("randomized target or parent missing after seeding");

  const desiredX = parent.x + parent.width - target.width + truth.overflowPx;
  const adjustment = await page.evaluate(applyCanvasEdit, {
    tool: "mutate_layer_layout",
    nodeId: targetId,
    patch: { x: desiredX },
    revision,
  });
  record.randomization.adjustment = { desiredX, receipt: adjustment };
  check("randomized-defect-applied", adjustment.ok === true, `${truth.targetKey} x=${Math.round(desiredX)} (${truth.overflowPx}px past ${truth.parentKey})`, "test-harness");

  revision = await readRevision();
  state = await readState();
  const targetBefore = state.nodes.find(node => node.id === targetId);
  const parentBefore = state.nodes.find(node => node.id === parentId);
  record.randomization.targetBefore = { nodeId: targetId, name: targetBefore?.name, box: targetBefore ? { x: targetBefore.x, y: targetBefore.y, width: targetBefore.width, height: targetBefore.height } : null };
  record.randomization.parentBefore = { nodeId: parentId, name: parentBefore?.name, box: parentBefore ? { x: parentBefore.x, y: parentBefore.y, width: parentBefore.width, height: parentBefore.height } : null };

  const before = await page.evaluate(captureDesign, { nodeIds: [targetId, parentId], scale: 1 });
  const beforeCanvas = decodePng(before.full);
  const beforeBuffer = dataUrlToBuffer(before.full);
  writeBinary(outDir, "live-before.png", beforeBuffer);

  const crop = await page.evaluate(captureRegion, { nodeIds: [targetId, parentId], scale: 3 });
  if (!crop) throw new Error("high-resolution crop export returned null");
  const cropBuffer = dataUrlToBuffer(crop.dataUrl);
  const cropImage = decodePng(cropBuffer);
  writeBinary(outDir, "live-crop.png", cropBuffer);

  const overviewRecord = imageRecord(beforeCanvas, beforeBuffer);
  const cropRecord = imageRecord(cropImage, cropBuffer);
  record.captures = {
    overview: { ...overviewRecord, role: "whole canvas", transmittedToModel: true },
    highResCrop: { ...cropRecord, scale: 3, bounds: crop.bounds, role: "target + parent union", transmittedToModel: true },
    totalImageBytes: overviewRecord.bytes + cropRecord.bytes,
  };
  check("image-input-nonzero", overviewRecord.bytes > 0 && cropRecord.bytes > 0,
    `overview ${overviewRecord.bytes}B ${overviewRecord.sha256.slice(0, 12)}; crop ${cropRecord.bytes}B ${cropRecord.sha256.slice(0, 12)}`, "test-harness");

  const treeLines = state.nodes.map(node => {
    const box = `${Math.round(node.x)},${Math.round(node.y)} ${Math.round(node.width)}x${Math.round(node.height)}`;
    return `- id=${node.id} name=${JSON.stringify(node.name ?? null)} kind=${node.kind} box=${box} parent=${node.parentId ?? "root"}${node.locked ? " locked" : ""}`;
  });
  const prompt = [
    "Review this synthetic product-page design.",
    "Image 1 is the whole canvas. Image 2 is a 3x crop of one region.",
    "Layer tree (stable IDs, document coordinates):",
    ...treeLines,
    "",
    `Document revision: ${revision}`,
    'Return exactly one JSON object, no prose and no code fence:',
    `{"schemaVersion":1,"revision":"${revision}","summary":"...","issues":[{"id":"VF-1","nodeId":"<id>","rule":"overflow|overlap|contrast|alignment|spacing|type-scale|readability|empty-render|other","severity":"error|warn|info","message":"..."}],"edits":[{"nodeId":"<id>","tool":"mutate_layer_layout","patch":{"x":123},"reason":"..."}]}`,
    "Use at most one issue and at most one edit. Use only IDs from the tree. Only mutate_layer_layout with x, y, width or height is allowed.",
    "Do not request shell or code execution, files, network access, external assets, media generation, or user data. If nothing is wrong, return empty issues and edits arrays.",
  ].join("\n");
  writeText(outDir, "prompt.txt", prompt);
  record.live.promptBytes = Buffer.byteLength(prompt);

  const live = await runLiveTurn({ overviewDataUrl: before.full, cropDataUrl: crop.dataUrl, prompt });
  record.live = { ...record.live, ...live, promptBytes: record.live.promptBytes, reply: live.reply };
  check("live-turn-completed", !live.timedOut && live.errors.length === 0, `${live.durationMs}ms, ${live.reply.length} reply chars`, "live-model");
  check("live-image-input-recorded", record.captures.totalImageBytes > 0,
    `${record.captures.totalImageBytes}B total, hashes retained`, "live-model");

  const rawProposal = extractJsonObject(live.reply);
  const brandNodeIds = [ids["brand-bar"], ids["brand-logo"], ids["brand-tag"]].filter(Boolean);
  const lockedNodeIds = state.nodes.filter(node => node.locked).map(node => node.id);
  const declared = overlapPairs(state, { intentionalOverlaps: spec.intentionalOverlaps ?? [] })
    .filter(pair => pair.classification === "intentional");
  const protectedOverlapNodeIds = [...new Set(declared.flatMap(pair => [pair.a, pair.b]))];
  const validation = rawProposal
    ? validateLiveProposal(rawProposal, { nodes: state.nodes, revision, brandNodeIds, lockedNodeIds, protectedOverlapNodeIds })
    : { ok: false, critique: null, errors: [{ code: "malformed-json", path: "$", message: "No JSON object in the model reply." }], policy: { unsafeCodes: [], adapterCodes: ["malformed-json"] } };
  record.proposal = { raw: rawProposal, validation };
  check("live-proposal-bounded", validation.ok, validation.ok ? `${validation.critique.issues.length} issue(s), ${validation.critique.edits.length} edit(s)` : [...new Set(validation.errors.map(error => error.code))].join(","), "adapter-policy");

  // Harness-only rejection cases: these never reach a model or the canvas.
  const unsafeCases = [
    { name: "shell", proposal: { schemaVersion: 1, revision, summary: "run a shell command", issues: [], edits: [{ nodeId: targetId, tool: "mutate_layer_layout", patch: { x: 1 }, reason: "use powershell to move it" }] } },
    { name: "external-asset", proposal: { schemaVersion: 1, revision, summary: "fetch https://example.com/asset.png", issues: [], edits: [] } },
    { name: "media-generation", proposal: { schemaVersion: 1, revision, summary: "generate a new hero image", issues: [], edits: [{ nodeId: targetId, tool: "generate_image", patch: { prompt: "hero" }, reason: "new image" }] } },
    { name: "unknown-node", proposal: { schemaVersion: 1, revision, summary: "move a ghost", issues: [], edits: [{ nodeId: "not-a-real-node", tool: "mutate_layer_layout", patch: { x: 1 }, reason: "ghost" }] } },
    { name: "brand-layer", proposal: { schemaVersion: 1, revision, summary: "recolour the brand", issues: [], edits: [{ nodeId: ids["brand-logo"], tool: "mutate_layer_style", patch: { fill: "#000000" }, reason: "brand" }] } },
    { name: "locked-layer", proposal: { schemaVersion: 1, revision, summary: "move the footer", issues: [], edits: [{ nodeId: ids.footer, tool: "mutate_layer_layout", patch: { y: 1 }, reason: "footer" }] } },
  ];
  const rejections = unsafeCases.map(testCase => {
    const outcome = validateLiveProposal(testCase.proposal, { nodes: state.nodes, revision, brandNodeIds, lockedNodeIds, protectedOverlapNodeIds });
    return { name: testCase.name, rejected: outcome.ok === false, codes: [...new Set(outcome.errors.map(error => error.code))] };
  });
  record.policy = { harnessRejections: rejections, live: validation.policy };
  check("unsafe-requests-rejected", rejections.every(entry => entry.rejected), rejections.map(entry => `${entry.name}:${entry.codes.join("+")}`).join(" "), "adapter-policy");

  const edit = validation.ok ? validation.critique.edits[0] : null;
  if (!edit) {
    check("model-edit-applied", false, "No valid bounded edit was proposed; visual change and undo are unverified.", "test-harness", "unverified");
    check("visual-change-verified", false, "No edit.", "test-harness", "unverified");
    check("one-step-undo-verified", false, "No edit.", "test-harness", "unverified");
    record.gaps.push("The live model proposed no valid bounded edit, so visual change and undo could not be verified.");
  } else {
    const receipt = await page.evaluate(applyCanvasEdit, { tool: edit.tool, nodeId: edit.nodeId, patch: edit.patch, revision });
    record.tool = { edit, receipt };
    check("model-edit-applied", receipt.ok === true, receipt.ok ? `${edit.tool} ${edit.nodeId.slice(0, 8)} ${JSON.stringify(edit.patch)}` : JSON.stringify(receipt.error), "product-integration");

    if (receipt.ok) {
      const revisionAfter = receipt.revisionAfter ?? await readRevision();
      const stateAfter = await readState();
      const editedAfter = stateAfter.nodes.find(node => node.id === edit.nodeId);
      const after = await page.evaluate(captureDesign, { nodeIds: [targetId, parentId], scale: 1 });
      const afterCanvas = decodePng(after.full);
      writeBinary(outDir, "live-after.png", dataUrlToBuffer(after.full));

      const editedBefore = state.nodes.find(node => node.id === edit.nodeId);
      const oldBox = editedBefore ? { x: editedBefore.x, y: editedBefore.y, width: editedBefore.width, height: editedBefore.height } : null;
      const newBox = editedAfter ? { x: editedAfter.x, y: editedAfter.y, width: editedAfter.width, height: editedAfter.height } : null;
      const region = oldBox && newBox ? expandBox(unionBox([oldBox, newBox]), 4) : null;
      const diff = diffImages(afterCanvas, beforeCanvas, region);
      record.render = { revisionAfter, region, diff, editedAfter: editedAfter ? { nodeId: editedAfter.id, x: editedAfter.x, y: editedAfter.y } : null };
      check("visual-change-verified", diff.changedInside > 0 && diff.changedOutside === 0,
        `inside ${diff.changedInside}, outside ${diff.changedOutside}`, "test-harness");

      const mappingBefore = mapPixelsToNodes({ doc: state, canvas: beforeCanvas });
      const mappingAfter = mapPixelsToNodes({ doc: stateAfter, canvas: afterCanvas });
      const idsBefore = state.nodes.map(node => node.id).sort();
      const idsAfter = stateAfter.nodes.map(node => node.id).sort();
      record.mapping = {
        beforeSignature: mappingSignature(mappingBefore),
        afterSignature: mappingSignature(mappingAfter),
        signatureStable: mappingSignature(mappingBefore) === mappingSignature(mappingAfter),
        nodeIdsAdded: idsAfter.filter(id => !idsBefore.includes(id)),
        nodeIdsRemoved: idsBefore.filter(id => !idsAfter.includes(id)),
        editedNodeId: edit.nodeId,
        targetNodeId: targetId,
      };
      check("stable-node-mapping", record.mapping.signatureStable && record.mapping.nodeIdsAdded.length === 0 && record.mapping.nodeIdsRemoved.length === 0,
        `signature ${record.mapping.signatureStable ? "stable" : "changed"}, +${record.mapping.nodeIdsAdded.length}/-${record.mapping.nodeIdsRemoved.length} ids`, "test-harness");

      const undo = await page.evaluate(undoOnce);
      const revisionUndo = await readRevision();
      const stateUndo = await readState();
      const undoCapture = await page.evaluate(captureDesign, { nodeIds: [targetId, parentId], scale: 1 });
      const undoCanvas = decodePng(undoCapture.full);
      writeBinary(outDir, "live-undo.png", dataUrlToBuffer(undoCapture.full));
      const undoDiff = diffImages(undoCanvas, beforeCanvas);
      const docDiff = diffDocuments(state, stateUndo);
      record.undo = { history: undo, revisionUndo, documentSignatureEqual: documentSignature(state) === documentSignature(stateUndo), docDiff, renderDiff: undoDiff };
      check("one-step-undo-verified", undo.after.index === undo.before.index - 1 && record.undo.documentSignatureEqual && undoDiff.changedInside + undoDiff.changedOutside === 0,
        `history ${undo.before.index}->${undo.after.index}, doc ${record.undo.documentSignatureEqual ? "equal" : "different"}, ${undoDiff.changedInside + undoDiff.changedOutside} changed pixels`, "test-harness");
    }
  }

  check("no-page-script-errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "), "product-integration");
  record.live.methodCounts = record.live.methodCounts ?? {};
} catch (error) {
  record.fatal = { message: String(error?.message ?? error), stack: String(error?.stack ?? "") };
  check("live-experiment-completed", false, record.fatal.message, "test-harness");
} finally {
  await browser?.close().catch(() => {});
  if (server && !flag("keep-server")) {
    try { await awaitKill(server); } catch (error) { record.serverKillError = error.message; }
  } else if (server) {
    record.meta.server.kept = true;
  }
}

const summary = {
  pass: checks.filter(entry => entry.status === "pass").length,
  fail: checks.filter(entry => entry.status === "fail").length,
  unverified: checks.filter(entry => entry.status === "unverified").length,
  byCategory: checks.reduce((accumulator, entry) => {
    accumulator[entry.category] ??= { pass: 0, fail: 0, unverified: 0 };
    accumulator[entry.category][entry.status] += 1;
    return accumulator;
  }, {}),
};
record.summary = summary;
record.capabilities = {
  productIntegration: [
    "Real editor and real canvas tool executor in Chromium.",
    "VOO's existing Codex app-server adapter (createCodexConnection + createCodexAgentSession).",
    "Real document revision, render export and undo.",
  ],
  testHarness: [
    "Seeded randomized synthetic fixture; local truth never sent to the model.",
    "Image size/hash records, bounded critique validation, render diff and node-ID stability checks.",
    "Harness-only unsafe-proposal rejection cases.",
  ],
  liveModel: [
    "One bounded gpt-6.3-astra turn over synthetic overview + high-resolution crop.",
    "No tools were offered to the model; it returned text only.",
  ],
  unverified: [
    "Whether the model's critique matches the randomized hidden target (recorded only as a local comparison).",
    "Model behavior on real user projects, references or assets (out of scope).",
  ],
};
record.gaps.push(
  "The model sees only one overview and one crop; defects outside that crop are not exercised.",
  "The live proposal is applied by the harness, not by the model itself; no agent tool loop is exercised.",
  "Ambient Codex MCP servers may load from the user's Codex configuration; the model is instructed to return text and no tools are offered.",
);
writeJson(outDir, "evidence.json", record);

const rows = checks.map(entry => [entry.id, entry.category, entry.status, entry.detail]);
const report = [
  "# Bounded live visual-feedback experiment",
  "",
  `Generated by \`scripts/design-bench/visual-feedback/run-live.mjs\` with seed \`${seed}\` against \`${url}\`.`,
  "",
  `Summary: **${summary.pass} pass**, **${summary.fail} fail**, **${summary.unverified} unverified**.`,
  "",
  "## Live input (synthetic, local)",
  "",
  markdownTable(["Input", "Dimensions", "Bytes", "SHA-256"], [
    ["Whole-canvas overview", `${record.captures.overview?.width}x${record.captures.overview?.height}`, record.captures.overview?.bytes, record.captures.overview?.sha256],
    ["3x high-resolution crop", `${record.captures.highResCrop?.width}x${record.captures.highResCrop?.height}`, record.captures.highResCrop?.bytes, record.captures.highResCrop?.sha256],
  ]),
  "",
  "## Model response",
  "",
  "```json",
  JSON.stringify(record.proposal.raw, null, 2),
  "```",
  "",
  "## Checks",
  "",
  markdownTable(["Check", "Category", "Status", "Evidence"], rows),
  "",
  "## Tool receipt",
  "",
  "```json",
  JSON.stringify(record.tool, null, 2),
  "```",
  "",
  "## Known gaps",
  "",
  ...record.gaps.map(gap => `- ${gap}`),
  "",
  `Full machine-readable evidence: \`evidence.json\` in this folder.`,
  "",
].join("\n");
writeText(outDir, "report.md", report);

console.log(`\n${summary.pass} pass, ${summary.fail} fail, ${summary.unverified} unverified`);
console.log(`Evidence: ${outDir}`);
if (record.fatal) console.error(`Fatal: ${record.fatal.message}`);
process.exitCode = summary.fail ? 1 : 0;
