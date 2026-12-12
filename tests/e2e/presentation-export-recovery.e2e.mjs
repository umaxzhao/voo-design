import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Real editor + real store: export failures must settle, stay visible, keep the
// draft and never replace the last successful download.
await withEditorBrowser(async ({ page }) => {
  const logs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (/presentation-export|Presentation export/.test(text)) logs.push(`${message.type()}: ${text}`);
  });
  const downloads = [];
  page.on("download", (file) => downloads.push(file));

  const setup = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument, createImageNode } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createRectNode, createTextNode, createGroupNode } = await import("/src/canvas/editor/scene_model.js");
    const { putImage } = await import("/src/canvas/store/db.js");
    const width = 600;
    const height = 400;
    const source = document.createElement("canvas");
    source.width = 64;
    source.height = 48;
    const context = source.getContext("2d");
    context.fillStyle = "#00aa55";
    context.fillRect(0, 0, 64, 48);
    const dataUrl = source.toDataURL("image/png");
    await putImage("asset-1", await (await fetch(dataUrl)).blob());
    const pages = [];
    const pageIds = [];
    for (let index = 0; index < 6; index += 1) {
      const id = `slide-${index + 1}`;
      pageIds.push(id);
      const doc = createDocument(width, height, "#ffffff");
      const group = { ...createGroupNode({ x: 40, y: 300, width: 200, height: 60 }), id: `group-${index + 1}` };
      doc.nodes.push(
        createTextNode({ x: 40, y: 40, text: `Deck title ${index + 1}`, fontSize: 32, fill: "#111111" }),
        createRectNode({ x: 40, y: 140, width: 200, height: 120, fill: "#ff0000" }),
        createImageNode({ imageId: "asset-1", x: 300, y: 140, width: 128, height: 96 }),
        group,
        { ...createRectNode({ x: 50, y: 310, width: 80, height: 40, fill: "#0000ff" }), parentId: group.id },
      );
      pages.push({ id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: doc,
        presentationOwnerId: "owner-1", presentationNotes: `notes ${index + 1}` });
    }
    const owner = { id: "owner-1", label: "deck", canvasType: "design",
      sceneDoc: createDocument(width, height, "#ffffff"),
      presentation: { version: 1, width, height, pageIds } };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width, height, pages: [owner, ...pages], editingNodeId: pageIds[0] }, images: { "asset-1": dataUrl } },
      fileName: "deck.voo",
    });
    return { editingPresentationId: useDesignStore.getState().editingPresentationId };
  });
  assert.equal(setup.editingPresentationId, "owner-1");

  const dialog = page.locator("[data-presentation-overlay]");
  const exportButton = () => dialog.getByRole("button", { name: "Export PPTX", exact: true });
  const alert = () => dialog.getByRole("alert");
  const openDialog = async () => {
    if (!(await dialog.count())) await page.getByTestId("titlebar-export").click();
    await dialog.waitFor({ timeout: 15000 });
  };
  const settled = () =>
    page.waitForFunction(
      () => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "false",
      null,
      { timeout: 90000 },
    );
  const waitForDownload = async (timeout = 30000, { allowError = true } = {}) => {
    const before = downloads.length;
    const ready = (allowError
      ? Promise.race([
          page.waitForEvent("download", { timeout }),
          alert().waitFor({ timeout }).then(() => new Error("visible error")),
        ])
      : page.waitForEvent("download", { timeout })
    ).then((value) => value, (error) => error);
    await exportButton().click();
    const outcome = await ready;
    if (outcome instanceof Error) {
      await settled();
      return { error: outcome };
    }
    await settled();
    assert.equal(downloads.length, before + 1, "exactly one download per successful export");
    return { file: outcome, bytes: await readFile(await outcome.path()) };
  };
  const pptxOf = (bytes) => {
    const entries = UZIP.parse(new Uint8Array(bytes));
    return { entries, names: Object.keys(entries) };
  };
  const deckDraft = () =>
    page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const store = useDesignStore.getState();
      return JSON.stringify({
        editingPresentationId: store.editingPresentationId,
        editingNodeId: store.editingNodeId,
        editingNodeIds: store.editingNodeIds,
        nodes: store.nodes.map((node) => ({
          id: node.id,
          owner: node.data?.presentationOwnerId ?? null,
          notes: node.data?.presentationNotes ?? null,
          presentation: node.data?.presentation ?? null,
        })),
      });
    });

  await openDialog();

  // 1. Baseline: one real PPTX.
  const baseline = await waitForDownload();
  assert.ok(baseline.file, "baseline export downloads");
  assert.match(baseline.file.suggestedFilename(), /\.pptx$/);
  const baselineEntries = pptxOf(baseline.bytes);
  assert.equal(baselineEntries.names.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length, 6);
  const baselinePath = await baseline.file.path();
  const baselineBytes = await readFile(baselinePath);

  // 2. Missing image on one page: it must fall back or report, never hang.
  const imageState = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const saved = useDesignStore.getState().images;
    useDesignStore.setState({ images: {} });
    return saved;
  });
  const missing = await waitForDownload(45000);
  if (missing.file) {
    const warningRegion = dialog.getByRole("region", { name: "Export notes" });
    await warningRegion.waitFor({ timeout: 10000 });
    assert.match(await warningRegion.innerText(), /slide 1/i, "the affected page is named");
  } else {
    assert.match(await alert().innerText(), /failed|失败/i, "a failed fallback is visible");
    assert.equal(downloads.length, 1, "a failed export adds no download");
  }
  await page.evaluate(async (saved) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.setState({ images: saved });
  }, imageState);

  // 3. Restricted font: falls back to a safe typeface instead of hanging.
  const fontNode = await page.evaluate(() => {
    const engine = window.__vooEditor;
    const node = engine.getDocument().nodes.find((candidate) => candidate.kind === "text");
    window.__originalFontFamily = node.fontFamily;
    engine.updateNode(node.id, { fontFamily: "Restricted Sans" });
    return node.id;
  });
  const font = await waitForDownload();
  assert.ok(font.file, "restricted font still exports");
  const fontEntries = pptxOf(font.bytes);
  const fontXml = Buffer.from(fontEntries.entries["ppt/slides/slide1.xml"]).toString("utf8");
  assert.match(fontXml, /typeface="[^"]+"/, "an unavailable font still writes a typeface");
  console.log(`restricted font exported as ${fontXml.match(/typeface="([^"]+)"/)?.[1]}`);
  await page.evaluate((id) => {
    window.__vooEditor.updateNode(id, { fontFamily: window.__originalFontFamily });
    delete window.__originalFontFamily;
  }, fontNode);

  // 4. Cancel a stalled export: settles at once, no error, no download.
  await page.route("https://hang.test/**", () => {});
  const restore = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().putImageState("asset-hang", "https://hang.test/image.png");
    const engine = window.__vooEditor;
    const original = engine.serialise;
    window.__originalSerialise = original;
    const doc = original.call(engine);
    const nodes = doc.nodes.filter((node) => node.kind !== "group").map(({ parentId, ...node }) => node);
    nodes.find((node) => node.kind === "image").imageId = "asset-hang";
    engine.serialise = () => ({ ...doc, nodes });
    return true;
  });
  assert.ok(restore);
  const draftBeforeStalls = await deckDraft();
  const downloadCount = downloads.length;
  const cancelStarted = Date.now();
  await exportButton().click();
  await page.waitForFunction(() => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "true");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector("[data-presentation-overlay]"), null, { timeout: 5000 });
  const cancelElapsed = Date.now() - cancelStarted;
  assert.ok(cancelElapsed < 5000, `cancel settles promptly (${cancelElapsed}ms)`);
  assert.equal(downloads.length, downloadCount, "cancel adds no download");
  await openDialog();
  assert.equal(await alert().count(), 0, "cancel shows no error");
  assert.equal(await exportButton().isDisabled(), false, "cancel clears busy");
  assert.equal(await deckDraft(), draftBeforeStalls, "cancel keeps the draft");

  // 5. Timeout the same stall: visible error, no download, draft kept.
  const timeoutStarted = Date.now();
  await exportButton().click();
  let timeoutText;
  try {
    await alert().waitFor({ timeout: 40000 });
    timeoutText = await alert().innerText();
  } catch (error) {
    console.log("TIMEOUT SCENARIO LOGS:\n" + logs.slice(-15).join("\n"));
    console.log("DIALOG:\n" + (await dialog.innerText()));
    throw error;
  }
  const timeoutElapsed = Date.now() - timeoutStarted;
  assert.match(timeoutText, /timed out|超时/i, "a permanent wait reports a timeout");
  assert.match(timeoutText, /resolve image/i, "the timeout names the stuck stage");
  assert.ok(timeoutElapsed < 45000, `timeout fires within its budget (${timeoutElapsed}ms)`);
  assert.equal(downloads.length, downloadCount, "timeout adds no download");
  assert.equal(await exportButton().isDisabled(), false, "timeout clears busy");
  assert.equal(await deckDraft(), draftBeforeStalls, "timeout keeps the draft");

  // 6. Retry after the timeout succeeds and leaves the earlier file intact.
  await page.unroute("https://hang.test/**");
  await page.evaluate(() => {
    const engine = window.__vooEditor;
    engine.serialise = window.__originalSerialise;
    delete window.__originalSerialise;
    const image = engine.getDocument().nodes.find((node) => node.kind === "image");
    if (image) engine.updateNode(image.id, { imageId: "asset-1" });
  });
  const retry = await waitForDownload(30000, { allowError: false });
  assert.ok(retry.file, "retry after timeout downloads");
  assert.equal((await readFile(await retry.file.path())).subarray(0, 2).toString(), "PK");
  assert.deepEqual(await readFile(baselinePath), baselineBytes, "the last successful file is unchanged");

  console.log("EXPORT LOGS:\n" + logs.join("\n"));
  console.log(`PASS recovery: baseline 6 slides, missing image handled, restricted font safe, cancel ${cancelElapsed}ms, timeout ${timeoutElapsed}ms, retry downloaded, draft kept`);
}, { mcpLink: true });
