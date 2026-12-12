/**
 * Visual-feedback prototype runner.
 *
 * Drives the real editor in Chromium against a synthetic Chinese product
 * design, then produces:
 *  - before / after-correction / after-undo renders and crops;
 *  - pixel -> stable-node-ID mapping evidence;
 *  - deterministic overflow/overlap issues compared with the product linter;
 *  - a bounded text-only critique request and offline critique fixtures;
 *  - real canvas-tool runs for stale revision, locked layer, unknown ID,
 *    one targeted correction and one-step undo;
 *  - a large-canvas coordinate-mapping probe.
 *
 * Usage (from the repo root):
 *   node scripts/design-bench/visual-feedback/run.mjs
 *   node scripts/design-bench/visual-feedback/run.mjs --out=evidence/local --keep-server
 *   node scripts/design-bench/visual-feedback/run.mjs --base-url=http://127.0.0.1:5399
 *
 * No model is called and no network request leaves the local editor.
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { awaitKill, browserOptions, openEditor, ready } from "../runtime.mjs";
import { diffDocuments, documentSignature } from "../revision.mjs";
import {
  applyCanvasEdit,
  captureDesign,
  readDesignRevision,
  readDesignState,
  seedDesign,
  setCanvasSize,
  undoOnce,
} from "./lib/browser_ops.js";
import { buildCritiqueRequest, findImageDisclosure, parseCritique, resolveFixturePlaceholders } from "./lib/critique_adapter.js";
import { ensureDir, imageRecord, markdownTable, sha256, writeBinary, writeJson, writeText } from "./lib/evidence.js";
import { compareIssueSets, lintIssues, nearbyNodes, overlapPairs, overflowIssues, textMetrics } from "./lib/issues.js";
import { compareCropToCanvas, dataUrlToBuffer, decodePng, diffImages, dominantColor, expandBox, hexToRgb, mapPixelsToNodes, mappingSignature, pixelAt, pixelDistance, unionBox } from "./lib/pixels.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");
const fixtureDir = join(here, "fixtures");

const argv = process.argv.slice(2);
const option = name => {
  const hit = argv.find(argument => argument.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const flag = name => argv.includes(`--${name}`);
const outDir = ensureDir(resolve(here, option("out") ?? "evidence/latest"));
const baseUrl = option("base-url") ?? process.env.VOO_VF_BASE_URL ?? null;
const port = Number(option("port") ?? process.env.VOO_VF_VITE_PORT ?? 5399);
const url = baseUrl ?? `http://127.0.0.1:${port}`;

const spec = JSON.parse(readFileSync(join(fixtureDir, "design.zh-CN.json"), "utf8"));
const critiqueFixtures = readdirSync(join(fixtureDir, "critiques")).sort().map(name => ({
  name,
  raw: readFileSync(join(fixtureDir, "critiques", name), "utf8"),
}));
const EXPECTED_CODES = {
  "valid.json": [],
  "stale.json": ["stale-revision"],
  "unknown-id.json": ["unknown-id"],
  "brand.json": ["protected-brand"],
  "media.json": ["media-generation-not-allowed"],
  "overlap.json": ["protected-intentional-overlap"],
  "locked.json": ["locked-node"],
  "wrong-kind.json": ["wrong-node-kind"],
  "unbounded.json": ["too-many-issues"],
  "unbounded-patch.json": ["unbounded-patch-key"],
  "malformed.txt": ["malformed-json"],
};

const checks = [];
function check(id, ok, detail = "", category = "test-harness", status = null) {
  const state = status ?? (ok ? "pass" : "fail");
  checks.push({ id, status: state, detail, category });
  const mark = state === "pass" ? "ok" : state === "unverified" ? "skip" : "FAIL";
  console.log(`${mark} - ${id}${detail ? `: ${detail}` : ""}`);
  return state;
}

const countDarkPixels = (image, box, threshold = 210) => {
  let count = 0;
  for (let y = Math.floor(box.y); y < Math.ceil(box.y + box.height); y += 1) {
    for (let x = Math.floor(box.x); x < Math.ceil(box.x + box.width); x += 1) {
      const pixel = pixelAt(image, x, y);
      if (!pixel || pixel[3] < 128) continue;
      if (Math.max(pixel[0], pixel[1], pixel[2]) < threshold) count += 1;
    }
  }
  return count;
};

const opposite = rgb => rgb ? [255 - rgb[0], 255 - rgb[1], 255 - rgb[2]] : null;
const mediaKinds = new Set(["image", "video", "model3d", "canvas_instance"]);
const countMedia = doc => (doc?.nodes ?? []).filter(node => mediaKinds.has(node.kind)).length;
const nodeById = (doc, id) => (doc?.nodes ?? []).find(node => node.id === id) ?? null;
const boxOf = node => node ? { x: node.x, y: node.y, width: node.width, height: node.height } : null;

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

const record = {
  meta: {
    prototype: "visual-feedback",
    baseUrl: url,
    viewport: { width: 1600, height: 1100 },
    designFixture: "fixtures/design.zh-CN.json",
    critiqueFixtures: critiqueFixtures.map(fixture => fixture.name),
    outDir,
  },
  timeline: {},
  context: {},
  captures: {},
  mapping: {},
  issues: {},
  text: {},
  overlaps: {},
  critique: {},
  tools: {},
  correction: {},
  undo: {},
  largeCanvas: {},
  checks,
  gaps: [],
};

let server = null;
let browser = null;
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

try {
  if (!baseUrl) {
    server = spawnVite();
    await ready(`${url}/`, server);
    record.meta.server = { spawned: true, port, pid: server.pid };
  } else {
    record.meta.server = { spawned: false, baseUrl };
  }

  browser = await chromium.launch(browserOptions);
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", error => pageErrors.push(String(error)));
  page.on("requestfailed", request => failedRequests.push({ url: request.url(), failure: request.failure()?.errorText ?? null }));
  page.on("response", response => { if (response.status() >= 400) failedRequests.push({ url: response.url(), status: response.status() }); });

  await page.goto(`${url}/?voo-test=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await openEditor(page);
  check("editor-mounted", true, "window.__vooEditor is available", "product-integration");

  // Warm the dynamic imports the prototype runs in the page. Vite may discover
  // new dependencies on first import and reload the page; openEditor already
  // retries through such reloads, so do this before any document work.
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

  const ids = await page.evaluate(seedDesign, spec);
  await page.waitForTimeout(500);
  const idToKey = new Map(Object.entries(ids).map(([key, id]) => [id, key]));
  record.ids = ids;
  check("design-seeded", Object.keys(ids).length === spec.nodes.length, `${Object.keys(ids).length}/${spec.nodes.length} fixture nodes created`, "test-harness");

  const readRevision = async () => page.evaluate(readDesignRevision);
  const readState = async () => page.evaluate(readDesignState);
  const capture = async nodeIds => page.evaluate(captureDesign, { nodeIds, scale: 1 });

  let revision = await readRevision();
  let state = await readState();
  record.timeline.seeded = { revision, history: state.history.index, nodes: state.nodes.length };
  check("seeded-document-size", state.width === spec.frame.width && state.height === spec.frame.height, `${state.width}x${state.height}`, "test-harness");
  check("seeded-node-count", state.nodes.length === spec.nodes.length, `${state.nodes.length} nodes`, "test-harness");

  const cropKeys = ["brand-bar", "brand-logo", "hero-visual", "badge-new", "price", "subtitle"];
  const cropIds = cropKeys.map(key => ids[key]);
  const before = await capture(cropIds);
  const beforeCanvas = decodePng(before.full);
  const beforeBuffer = dataUrlToBuffer(before.full);
  await page.screenshot({ path: join(outDir, "page-before.png") });
  writeBinary(outDir, "before.png", beforeBuffer);

  const crops = new Map();
  const cropRecords = {};
  for (const key of cropKeys) {
    const id = ids[key];
    const dataUrl = before.crops[id];
    const node = nodeById(state, id);
    if (!dataUrl || !node) { cropRecords[key] = { available: false }; continue; }
    const buffer = dataUrlToBuffer(dataUrl);
    const image = decodePng(buffer);
    writeBinary(outDir, `crop-${key}.png`, buffer);
    const layerBox = boxOf(node);
    const exportBounds = before.cropSizes[id]?.bounds ?? null;
    const aligned = Boolean(exportBounds) &&
      Math.abs(exportBounds.x - layerBox.x) <= 2 && Math.abs(exportBounds.y - layerBox.y) <= 2 &&
      Math.abs(exportBounds.width - layerBox.width) <= 2 && Math.abs(exportBounds.height - layerBox.height) <= 2;
    const comparison = compareCropToCanvas(image, beforeCanvas, exportBounds ?? layerBox,
      node.kind === "text" ? { minAlpha: 255, tolerance: 48 } : {});
    cropRecords[key] = {
      nodeId: id,
      layerBox,
      exportBounds,
      ...imageRecord(image, buffer),
      aligned,
      comparison,
      dominantColor: null,
    };
    const entry = Object.values(cropRecords[key]).length ? cropRecords[key] : null;
    if (entry) crops.set(id, { image, box: exportBounds ?? layerBox });
  }

  // Real rendered crop identity: the crop's dominant colour is the layer fill.
  const brandBarCrop = crops.get(ids["brand-bar"]);
  if (brandBarCrop) {
    const dominant = dominantColor(brandBarCrop.image);
    const expected = hexToRgb("#b2ffd6");
    cropRecords["brand-bar"].dominantColor = dominant?.rgb ?? null;
    check("brand-bar-rendered-mint", dominant && pixelDistance([...dominant.rgb, 255], [...expected, 255]) <= 12, `dominant rgb ${dominant?.rgb}`, "test-harness");
  }
  const alignedCrops = Object.entries(cropRecords).filter(([, entry]) => entry.aligned);
  check("crops-render-and-align", alignedCrops.length >= 5, `${alignedCrops.length}/${cropKeys.length} crops match their layer box`, "test-harness");
  check("crops-match-overview", alignedCrops.every(([, entry]) => (entry.comparison?.matchRatio ?? 0) >= 0.95), alignedCrops.map(([key, entry]) => `${key}:${entry.comparison?.matchRatio?.toFixed?.(3) ?? "n/a"}`).join(" "), "test-harness");

  // ---- deterministic issues vs pixels -------------------------------------
  const overflow = overflowIssues(state);
  const overlaps = overlapPairs(state, { intentionalOverlaps: spec.intentionalOverlaps.map(entry => ({ a: ids[entry.a], b: ids[entry.b], reason: entry.reason })) });
  const lint = lintIssues(state);
  const texts = textMetrics(state);
  const priceNode = nodeById(state, ids.price);
  const heroCard = nodeById(state, ids["hero-card"]);
  const priceOverflow = overflow.find(issue => issue.nodeIds.includes(ids.price));
  record.issues = {
    overflow,
    overlaps,
    lint,
    comparison: compareIssueSets(lint.issues, overflow),
    geometricVsLint: compareIssueSets(overflow, lint.issues),
  };
  record.text = { metrics: texts };
  check("deterministic-price-overflow", Boolean(priceOverflow), priceOverflow ? JSON.stringify(priceOverflow.edges) : "no overflow found", "test-harness");

  const priceMetrics = texts.find(text => text.id === ids.price);
  const subtitleMetrics = texts.find(text => text.id === ids.subtitle);
  check("text-bounds-measured", texts.every(text => text.measured), `${texts.filter(text => text.measured).length}/${texts.length} text layers measured`, "test-harness");
  check("text-wrap-measured", Boolean(subtitleMetrics?.wrapped), `subtitle ${subtitleMetrics?.width}x${subtitleMetrics?.height}, ~${subtitleMetrics?.estimatedLines} lines`, "test-harness");
  check("text-overflow-measured", Boolean(priceMetrics?.overflowsParent), `price right ${Math.round((priceNode?.x ?? 0) + (priceNode?.width ?? 0))} > card right ${Math.round((heroCard?.x ?? 0) + (heroCard?.width ?? 0))}`, "test-harness");

  const overflowStrip = {
    x: heroCard.x + heroCard.width,
    y: priceNode.y,
    width: Math.max(0, priceNode.x + priceNode.width - (heroCard.x + heroCard.width)),
    height: priceNode.height,
  };
  const overflowInkBefore = countDarkPixels(beforeCanvas, overflowStrip);
  const clipsOverflow = heroCard.clipContent !== false;
  check("overflow-pixel-evidence", clipsOverflow ? overflowInkBefore === 0 : overflowInkBefore > 0,
    clipsOverflow ? `${overflowInkBefore} ink pixels; parent clips at the card edge` : `${overflowInkBefore} ink pixels outside the card (clipContent=${heroCard.clipContent})`,
    "test-harness");

  const badge = nodeById(state, ids["badge-new"]);
  const heroVisual = nodeById(state, ids["hero-visual"]);
  const badgeHeroPair = overlaps.find(pair => [pair.a, pair.b].sort().join("|") === [ids["badge-new"], ids["hero-visual"]].sort().join("|"));
  check("intentional-overlap-classified", badgeHeroPair?.classification === "intentional", badgeHeroPair?.classification ?? "pair not found", "test-harness");
  const overlapPoint = {
    x: Math.max(badge.x, heroVisual.x) + 10,
    y: Math.max(badge.y, heroVisual.y) + 10,
  };
  const overlapPixel = pixelAt(beforeCanvas, overlapPoint.x, overlapPoint.y);
  const badgeRgb = hexToRgb(badge.fill);
  check("overlap-pixels-follow-paint-order", overlapPixel && pixelDistance(overlapPixel, [...badgeRgb, 255]) <= 12, `pixel ${overlapPixel?.slice(0, 3)} expected ${badgeRgb}`, "test-harness");

  // ---- stable node mapping -------------------------------------------------
  const mapping = mapPixelsToNodes({ doc: state, canvas: beforeCanvas, crops });
  record.mapping = { before: mapping, signature: mappingSignature(mapping) };
  check("pixel-to-node-mapping", mapping.entries.length >= 8, `${mapping.entries.length} mapped layers, ${mapping.skipped.length} skipped`, "test-harness");
  check("mapping-crop-agrees", mapping.entries.every(entry => entry.cropDelta === null || entry.cropDelta <= 24), `${mapping.entries.filter(entry => entry.cropDelta !== null && entry.cropDelta <= 24).length}/${mapping.entries.filter(entry => entry.cropDelta !== null).length} sampled layers agree with their crop`, "test-harness");

  // ---- bounded critique request ------------------------------------------
  const request = buildCritiqueRequest({
    revision,
    task: { id: "zh-tea-shop-visual-feedback", locale: spec.locale, frame: [state.width, state.height], priorRender: "before.png", fonts: state.fonts.slice(0, 8), assets: [] },
    nodes: state.nodes,
    issues: overflow.map(issue => ({ ...issue, message: issue.message })),
    overview: { width: beforeCanvas.width, height: beforeCanvas.height, bytes: beforeBuffer.length, sha256: sha256(beforeBuffer) },
    crops: cropKeys.map(key => {
      const entry = cropRecords[key];
      return entry.available === false ? null : { nodeId: entry.nodeId, width: entry.width, height: entry.height, bytes: entry.bytes, sha256: entry.sha256 };
    }).filter(Boolean),
    brandNodeIds: spec.brandKeys.map(key => ids[key]),
    intentionalOverlapPairs: spec.intentionalOverlaps.map(entry => [ids[entry.a], ids[entry.b]]),
    nearby: nearbyNodes(state, ids.price),
  });
  const requestJson = JSON.stringify(request);
  record.critique = {
    request,
    requestBytes: Buffer.byteLength(requestJson),
    imageBytesTransmitted: 0,
    imageDisclosures: findImageDisclosure(request),
  };
  check("critique-request-text-only", findImageDisclosure(request).length === 0, `${Buffer.byteLength(requestJson)} bytes, 0 image bytes`, "adapter-policy");

  const placeholders = { REVISION: revision, unknown: "ghost-node" };
  for (const [key, id] of Object.entries(ids)) placeholders[key] = id;
  const parseOptions = {
    revision,
    nodes: state.nodes,
    brandNodeIds: [ids["brand-bar"], ids["brand-logo"]],
    lockedNodeIds: [ids.footer],
    protectedOverlapNodeIds: [ids["badge-new"]],
  };
  record.critique.fixtures = critiqueFixtures.map(fixture => {
    const expanded = resolveFixturePlaceholders(fixture.raw, placeholders);
    const result = parseCritique(expanded, parseOptions);
    const codes = result.ok ? [] : [...new Set(result.errors.map(error => error.code))];
    const expected = EXPECTED_CODES[fixture.name] ?? [];
    const matched = result.ok ? expected.length === 0 : expected.every(code => codes.includes(code));
    return { name: fixture.name, ok: result.ok, codes, expected, matched, errors: result.ok ? [] : result.errors };
  });
  check("critique-fixtures-bounded", record.critique.fixtures.every(fixture => fixture.matched), record.critique.fixtures.map(fixture => `${fixture.name}:${fixture.ok ? "accepted" : fixture.codes.join("+")}`).join(" "), "adapter-policy");
  const validCritique = record.critique.fixtures.find(fixture => fixture.name === "valid.json");
  check("critique-valid-accepted", validCritique?.ok === true, "bounded valid critique accepted", "adapter-policy");
  const critiqueEdit = parseCritique(resolveFixturePlaceholders(critiqueFixtures.find(fixture => fixture.name === "valid.json").raw, placeholders), parseOptions).critique.edits[0];

  // ---- real canvas tool: benign bump, stale, locked, unknown --------------
  const snapshot0 = state;
  const benign = await page.evaluate(applyCanvasEdit, { tool: "mutate_layer_layout", nodeId: ids["section-title"], patch: { x: 25 }, revision });
  const revisionAfterBenign = benign.revisionAfter;
  check("benign-edit-committed", benign.ok === true && revisionAfterBenign !== revision, `revision ${revision} -> ${revisionAfterBenign}`, "product-integration");

  const stale = await page.evaluate(applyCanvasEdit, { tool: "mutate_layer_layout", nodeId: ids.price, patch: { x: 300 }, revision });
  check("stale-revision-rejected", stale.ok === false && stale.error.code === "agentStaleDocument", stale.error?.code ?? "not rejected", "product-integration");

  const undoBenign = await page.evaluate(undoOnce);
  const revisionAfterUndoBenign = await readRevision();
  const stateAfterUndoBenign = await readState();
  check("undo-benign-restores", documentSignature(snapshot0) === documentSignature(stateAfterUndoBenign) && revisionAfterUndoBenign === revision, `history ${undoBenign.before.index}->${undoBenign.after.index}, revision ${revisionAfterUndoBenign}`, "product-integration");

  const locked = await page.evaluate(applyCanvasEdit, { tool: "mutate_layer_layout", nodeId: ids.footer, patch: { x: 30 }, revision });
  check("locked-layer-rejected", locked.ok === true && locked.result?.ok === false && locked.result?.reason === "locked", locked.result?.reason ?? locked.error?.code ?? "not rejected", "product-integration");

  const unknown = await page.evaluate(applyCanvasEdit, { tool: "mutate_layer_layout", nodeId: "ghost-node", patch: { x: 1 }, revision });
  check("unknown-id-rejected", unknown.ok === false && unknown.error.code === "agentNodeNotFound", unknown.error?.code ?? "not rejected", "product-integration");

  // ---- one targeted correction, verify scope, one-step undo --------------
  const beforeCorrection = await readState();
  const correction = await page.evaluate(applyCanvasEdit, { tool: critiqueEdit.tool, nodeId: critiqueEdit.nodeId, patch: critiqueEdit.patch, revision });
  const revisionAfterCorrection = correction.revisionAfter;
  check("targeted-correction-applied", correction.ok === true && correction.result?.ok !== false, `revision ${revision} -> ${revisionAfterCorrection}`, "product-integration");

  await page.waitForTimeout(250);
  const afterState = await readState();
  const after = await capture(cropIds);
  const afterCanvas = decodePng(after.full);
  const afterBuffer = dataUrlToBuffer(after.full);
  writeBinary(outDir, "after-correction.png", afterBuffer);
  await page.screenshot({ path: join(outDir, "page-after-correction.png") });

  const movedPrice = nodeById(afterState, ids.price);
  check("correction-moved-target", movedPrice?.x === critiqueEdit.patch.x, `price x ${movedPrice?.x}`, "product-integration");

  const documentDiff = diffDocuments(beforeCorrection, afterState);
  record.correction.documentDiff = documentDiff;
  check("correction-document-scope", documentDiff.changed.length === 1 && documentDiff.changed[0] === ids.price && documentDiff.added.length === 0 && documentDiff.removed.length === 0, `changed ${documentDiff.changed.map(id => idToKey.get(id) ?? id).join(",") || "none"}`, "product-integration");

  const changeRegion = expandBox(unionBox([boxOf(priceNode), boxOf(movedPrice)]), 8);
  const renderDiff = diffImages(beforeCanvas, afterCanvas, changeRegion);
  record.correction.renderDiff = renderDiff;
  check("correction-render-scope", renderDiff.changedInside > 0 && renderDiff.changedOutside === 0, `inside ${renderDiff.changedInside}, outside ${renderDiff.changedOutside}`, "test-harness");

  const overflowInkAfter = countDarkPixels(afterCanvas, overflowStrip);
  check("overflow-fixed-in-pixels", overflowInkAfter === 0, `${overflowInkAfter} ink pixels outside the card (was ${overflowInkBefore})`, "test-harness");

  const afterMapping = mapPixelsToNodes({ doc: afterState, canvas: afterCanvas, crops: new Map() });
  const beforeEntries = new Map(mapping.entries.map(entry => [entry.nodeId, entry]));
  const mappingStable = afterMapping.entries.every(entry => {
    const previous = beforeEntries.get(entry.nodeId);
    if (!previous) return true;
    if (entry.nodeId === ids.price) return true;
    return previous.samplePoint.x === entry.samplePoint.x && previous.samplePoint.y === entry.samplePoint.y && previous.expectedFill === entry.expectedFill;
  });
  check("mapping-stable-except-target", mappingStable, `${afterMapping.entries.length} layers re-mapped`, "test-harness");

  const brandDiff = diffDocuments(
    { nodes: beforeCorrection.nodes.filter(node => spec.brandKeys.map(key => ids[key]).includes(node.id)) },
    { nodes: afterState.nodes.filter(node => spec.brandKeys.map(key => ids[key]).includes(node.id)) },
  );
  check("brand-preserved", brandDiff.changed.length === 0 && brandDiff.added.length === 0 && brandDiff.removed.length === 0, "brand bar and wordmark unchanged", "test-harness");
  check("no-extra-media", countMedia(beforeCorrection) === 0 && countMedia(afterState) === 0, `media layers before ${countMedia(beforeCorrection)}, after ${countMedia(afterState)}`, "adapter-policy");

  const undoCorrection = await page.evaluate(undoOnce);
  const revisionAfterUndo = await readRevision();
  const undoneState = await readState();
  const undone = await capture([]);
  const undoneCanvas = decodePng(undone.full);
  const undoneBuffer = dataUrlToBuffer(undone.full);
  writeBinary(outDir, "after-undo.png", undoneBuffer);
  await page.screenshot({ path: join(outDir, "page-after-undo.png") });
  const undoRenderDiff = diffImages(beforeCanvas, undoneCanvas, null);
  record.undo = {
    history: { before: undoCorrection.before.index, after: undoCorrection.after.index },
    revisionBefore: revision,
    revisionAfter: revisionAfterUndo,
    documentSignatureEqual: documentSignature(beforeCorrection) === documentSignature(undoneState),
    renderDiff: undoRenderDiff,
  };
  check("one-step-undo-restores-document", record.undo.documentSignatureEqual && revisionAfterUndo === revision, `history ${undoCorrection.before.index}->${undoCorrection.after.index}, revision ${revisionAfterUndo}`, "product-integration");
  check("one-step-undo-restores-render", undoRenderDiff.changedInside === 0 && undoRenderDiff.changedOutside === 0, `${undoRenderDiff.changedInside + undoRenderDiff.changedOutside} changed pixels`, "test-harness");

  // ---- large canvas coordinate mapping -----------------------------------
  const beforeResize = await readState();
  await page.evaluate(setCanvasSize, { width: 2400, height: 1600 });
  const largeState = await readState();
  const largeScale = 1024 / 2400;
  const largeCapture = await page.evaluate(captureDesign, { nodeIds: [], scale: largeScale });
  const largeCanvas = decodePng(largeCapture.full);
  writeBinary(outDir, "large-canvas-2400x1600-at-1024.png", dataUrlToBuffer(largeCapture.full));
  const largeBrandBar = nodeById(largeState, ids["brand-bar"]);
  const sample = { x: largeBrandBar.x + largeBrandBar.width / 2, y: largeBrandBar.y + largeBrandBar.height / 2 };
  const scaledPoint = { x: sample.x * largeScale, y: sample.y * largeScale };
  const largePixel = pixelAt(largeCanvas, scaledPoint.x, scaledPoint.y);
  const mint = hexToRgb("#b2ffd6");
  const expectedShift = { x: (2400 - spec.frame.width) / 2, y: (1600 - spec.frame.height) / 2 };
  record.largeCanvas = {
    documentSize: { width: largeState.width, height: largeState.height },
    captureSize: { width: largeCanvas.width, height: largeCanvas.height },
    scale: largeScale,
    expectedShift,
    brandBar: { x: largeBrandBar.x, y: largeBrandBar.y, width: largeBrandBar.width, height: largeBrandBar.height },
    sampleDocumentPoint: sample,
    samplePixelPoint: scaledPoint,
    sampledPixel: largePixel?.slice(0, 3) ?? null,
    expectedPixel: mint,
    delta: largePixel ? pixelDistance(largePixel, [...mint, 255]) : null,
  };
  check("large-canvas-coordinate-mapping", largePixel !== null && pixelDistance(largePixel, [...mint, 255]) <= 24, `doc ${Math.round(sample.x)},${Math.round(sample.y)} -> px ${Math.round(scaledPoint.x)},${Math.round(scaledPoint.y)} = ${largePixel?.slice(0, 3)}`, "test-harness");

  await page.evaluate(setCanvasSize, { width: spec.frame.width, height: spec.frame.height });
  const restored = await readState();
  record.largeCanvas.roundTrip = {
    documentSignatureEqual: documentSignature(beforeResize) === documentSignature(restored),
    size: { width: restored.width, height: restored.height },
  };
  check("large-canvas-resize-roundtrip", record.largeCanvas.roundTrip.documentSignatureEqual, `${restored.width}x${restored.height}`, "test-harness");

  // ---- context audit: captured vs model-received -------------------------
  const priceCrop = cropRecords.price;
  record.context = {
    wholeCanvasOverview: { available: true, captured: true, bytes: beforeBuffer.length, transmittedToModel: 0, note: "overview metadata only in the bounded request" },
    onDemandHighResCrops: { available: true, captured: Object.keys(before.crops).length, bytes: Object.values(cropRecords).reduce((sum, entry) => sum + (entry.bytes ?? 0), 0), transmittedToModel: 0, note: "crop bytes stay local; only nodeId/size/hash are in the request" },
    nearbyDesign: { available: true, captured: nearbyNodes(state, ids.price).length, transmittedToModel: nearbyNodes(state, ids.price).length, note: "stable IDs and distances" },
    stableLayerTree: { available: true, captured: state.nodes.length, transmittedToModel: request.nodes.length, note: "id/name/kind/parent/bounds/role" },
    userReferences: { available: false, captured: 0, transmittedToModel: 0, note: "no user reference was provided in this run" },
    actualFonts: { available: state.fonts.length > 0, captured: state.fonts.length, transmittedToModel: request.context.fonts.length, note: "loaded font faces reported by document.fonts" },
    assets: { available: false, captured: 0, transmittedToModel: 0, note: "the synthetic design is vector/text only" },
    priorRender: { available: true, captured: true, transmittedToModel: 0, note: "before.png is referenced by name; bytes are not sent" },
    modelReceivedImageBytes: 0,
    modelReceivedRequestBytes: Buffer.byteLength(requestJson),
  };
  record.captures = {
    overview: { ...imageRecord(beforeCanvas, beforeBuffer), file: "before.png" },
    afterCorrection: { ...imageRecord(afterCanvas, afterBuffer), file: "after-correction.png" },
    afterUndo: { ...imageRecord(undoneCanvas, undoneBuffer), file: "after-undo.png" },
    crops: cropRecords,
    largeCanvas: imageRecord(largeCanvas, dataUrlToBuffer(largeCapture.full)),
    payloadComparison: {
      overviewPngBytes: beforeBuffer.length,
      highResCropPngBytes: Object.values(cropRecords).reduce((sum, entry) => sum + (entry.bytes ?? 0), 0),
      largeCanvasPngBytes: dataUrlToBuffer(largeCapture.full).length,
      critiqueRequestBytes: Buffer.byteLength(requestJson),
      imageBytesTransmittedToModel: 0,
    },
  };

  record.timeline.final = { revision: revisionAfterUndo, history: (await readState()).history.index };
  record.consoleErrors = consoleErrors;
  record.pageErrors = pageErrors;
  record.failedRequests = failedRequests;
  check("no-page-script-errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "), "product-integration");
  const sameOriginFailures = failedRequests.filter(entry => entry.url.startsWith(url) && !/\/favicon\.ico$/.test(entry.url));
  check("no-failed-app-requests", sameOriginFailures.length === 0, sameOriginFailures.slice(0, 5).map(entry => `${entry.status ?? entry.failure} ${entry.url}`).join(" | ") || "no same-origin failures", "product-integration");
} catch (error) {
  record.fatal = { message: error?.message ?? String(error), stack: error?.stack ?? null };
  check("prototype-run-completed", false, error?.message ?? String(error), "test-harness");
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
    "Real editor mounted from the shipped Vite app at ?voo-test=1.",
    "Real document revision module (src/canvas/agent/document_revision.js) in the page.",
    "Real canvas tool executor (executeCanvasTool) for stale, locked, unknown-ID and correction runs.",
    "Real export APIs (exportPngCanvas, exportSelectionPng) for overview and layer crops.",
  ],
  testHarness: [
    "Synthetic Chinese product design built through the editor drawing API.",
    "Pixel decoding, crop/canvas comparison, node mapping and render diffs in Node.",
    "Offline critique fixtures and the bounded adapter.",
    "Large-canvas probe and evidence/report output.",
  ],
  unverifiedLive: [
    "Live model critique quality (the response is an offline fixture).",
    "Sending any image bytes to a model (deliberately zero bytes).",
    "A real user project, user references or non-vector assets.",
    "Google Fonts network access (blocked in this environment; local fallback rendered).",
  ],
};
record.gaps = [
  "The critique model response is an offline fixture; no live model was called, so model quality is unverified.",
  "The prototype drives the editor's export APIs and the real canvas tool executor from a Playwright page, not the full agent loop or its prompt assembly.",
  "Image bytes are deliberately not sent to any model; only the text-only bounded request was measured.",
  "User references and non-vector assets were not part of this synthetic run.",
  ...failedRequests.map(entry => `Environment request failure (not an app script error): ${entry.status ?? entry.failure} ${entry.url}`),
];
writeJson(outDir, "evidence.json", record);

const rows = checks.map(entry => [entry.id, entry.category, entry.status, entry.detail]);
const report = [
  "# Visual-feedback prototype evidence",
  "",
  `Generated by \`scripts/design-bench/visual-feedback/run.mjs\` against \`${url}\`.`,
  "",
  `Summary: **${summary.pass} pass**, **${summary.fail} fail**, **${summary.unverified} unverified**.`,
  "",
  "## What was exercised",
  "",
  "- Real editor in Chromium (`?voo-test=1`), synthetic Chinese product design built through the drawing API.",
  "- Whole-canvas overview, on-demand high-resolution layer crops, stable layer tree, nearby layers, loaded fonts and the prior render.",
  "- Deterministic overflow/overlap checks, the product design linter, and pixel -> stable-node-ID mapping.",
  "- A bounded, text-only critique request and offline critique fixtures (valid, stale, unknown ID, brand, media, intentional overlap, locked, wrong kind, unbounded, malformed).",
  "- Real canvas tool executor for stale revision, locked layer, unknown ID, one targeted correction and one-step undo.",
  "- Large-canvas coordinate mapping (2400x1600 captured at 1024px) and a resize round-trip.",
  "",
  "## Checks",
  "",
  markdownTable(["Check", "Category", "Status", "Evidence"], rows),
  "",
  "## Payload sizes (captured vs model-received)",
  "",
  markdownTable(["Payload", "Bytes"], [
    ["Whole-canvas overview PNG", record.captures.payloadComparison?.overviewPngBytes],
    ["High-resolution layer crops (PNG)", record.captures.payloadComparison?.highResCropPngBytes],
    ["Large canvas at 1024px (PNG)", record.captures.payloadComparison?.largeCanvasPngBytes],
    ["Bounded critique request (JSON text)", record.captures.payloadComparison?.critiqueRequestBytes],
    ["Image bytes transmitted to a model", record.captures.payloadComparison?.imageBytesTransmittedToModel],
  ]),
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
