import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// P0 export matrix for the two presentation formats that exist (PPTX and PDF):
// page size, native structure where supported, notes, clipping, fonts, and the
// failure/recovery contract. SVG/PNG are covered by the editor export suites.
await withEditorBrowser(async ({ page }) => {
  const logs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.includes("pptx-debug")) console.log(text);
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
      if (index === 1) {
        // A clipping frame: the child extends past its bounds.
        const clip = { ...createGroupNode({ x: 360, y: 260, width: 120, height: 80 }), id: "clip-1", clipContent: true };
        doc.nodes.push(clip, { ...createRectNode({ x: 380, y: 280, width: 180, height: 120, fill: "#ffaa00" }), parentId: clip.id });
      }
      if (index === 2) {
        // A blend mode has no DrawingML equivalent and must be reported when rasterised.
        doc.nodes.push({ ...createRectNode({ x: 260, y: 40, width: 120, height: 80, fill: "#00ff00" }), blendMode: "multiply" });
      }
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
  const exportButton = () => dialog.getByRole("button", { name: /^Export (PPTX|PDF)$/, exact: false });
  const alert = () => dialog.getByRole("alert");
  const openDialog = async () => {
    if (!(await dialog.count())) await page.getByTestId("titlebar-export").click();
    await dialog.waitFor({ timeout: 15000 });
  };
  const chooseFormat = async (format) => {
    await dialog.getByRole("button", { name: format === "pdf" ? "PDF Document (.pdf)" : "PowerPoint (.pptx)", exact: true }).click();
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
  const deckDraft = () =>
    page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const store = useDesignStore.getState();
      const owner = store.nodes.find((node) => node.id === store.editingPresentationId);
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
        pageDocs: (owner?.data?.presentation?.pageIds ?? []).map((id) =>
          store.presentationSession?.getPageDocument(id),
        ),
      });
    });

  await openDialog();
  const draftBeforeFailures = await deckDraft();
  const summary = {};

  for (const format of ["pptx", "pdf"]) {
    await chooseFormat(format);
    const label = format.toUpperCase();
    // 1. Baseline real download.
    const baseline = await waitForDownload();
    assert.ok(baseline.file, `${label} baseline downloads: ${baseline.error ?? ""}`);
    assert.match(baseline.file.suggestedFilename(), new RegExp(`\\.${format}$`));
    const baselinePath = await baseline.file.path();
    const baselineBytes = await readFile(baselinePath);

    if (format === "pptx") {
      const entries = UZIP.parse(new Uint8Array(baseline.bytes));
      const names = Object.keys(entries);
      const slides = names.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
      assert.equal(slides.length, 6, "six slides");
      const presentationXml = Buffer.from(entries["ppt/presentation.xml"]).toString("utf8");
      const slideSize = presentationXml.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
      assert.ok(slideSize);
      assert.ok(Math.abs(Number(slideSize[1]) / Number(slideSize[2]) - 600 / 400) < 0.01, "slide size keeps the deck aspect");
      const first = Buffer.from(entries["ppt/slides/slide1.xml"]).toString("utf8");
      assert.match(first, /<a:t[^>]*>Deck title 1<\/a:t>/, "text is native");
      assert.ok((first.match(/<p:grpSp>/g) || []).length >= 1, "the frame is a native group");
      assert.match(first, /<p:pic>/, "the image is native");
      assert.match(Buffer.from(entries["ppt/notesSlides/notesSlide1.xml"]).toString("utf8"), /notes 1/, "notes are exported");
      const warningRegion = dialog.getByRole("region", { name: "Export notes" });
      const warningText = (await warningRegion.count()) ? await warningRegion.innerText() : "";
      console.log("pptx warnings:", JSON.stringify(warningText));
      console.log("raster logs:", JSON.stringify(logs.filter((line) => line.includes("raster"))));
      // No silent loss: every slide without native text must be reported.
      const pageStats = [];
      let rasterized = 0;
      for (let index = 1; index <= 6; index += 1) {
        const xml = Buffer.from(entries[`ppt/slides/slide${index}.xml`]).toString("utf8");
        const texts = [...xml.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((match) => match[1]);
        const pictures = (xml.match(/<p:pic>/g) || []).length;
        const shapes = (xml.match(/<p:sp>/g) || []).length;
        const groups = (xml.match(/<p:grpSp>/g) || []).length;
        const isRaster = texts.length === 0 && shapes === 0 && pictures > 0;
        const warned = new RegExp(`slide ${index}\\b`).test(warningText);
        if (isRaster) {
          rasterized += 1;
          assert.ok(warned, `slide ${index} is reported when rasterised`);
        } else {
          assert.ok(texts.some((value) => value.includes(`Deck title ${index}`)), `slide ${index} keeps its text editable`);
          assert.ok(pictures >= 1, `slide ${index} keeps its image as a picture`);
        }
        pageStats.push({ slide: index, texts: texts.length, shapes, pictures, groups, raster: isRaster });
      }
      assert.equal(rasterized, 0, "no page needs the whole-page fallback");
      if (rasterized) assert.match(warningText, /static images/i, "a raster fallback is reported");
      const mediaSizes = names.filter((name) => /^ppt\/media\//.test(name)).map((name) => ({ name, bytes: entries[name].length }));
      console.log("media sizes:", JSON.stringify(mediaSizes), "pptx", baseline.bytes.length);
      console.log("editability:", JSON.stringify(pageStats), "rasterRate", rasterized / 6);
      summary.pptx = { bytes: baseline.bytes.length, slideSize: `${slideSize[1]}x${slideSize[2]}`, slides: slides.length };
    } else {
      const text = baseline.bytes.toString("latin1");
      assert.match(text, /^%PDF-1\.4/);
      assert.match(text, /%%EOF\s*$/);
      const pageCount = (text.match(/\/Type\s*\/Page\b/g) || []).length;
      assert.equal(pageCount, 6, "six PDF pages");
      const box = text.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
      assert.ok(box, "the PDF declares a MediaBox");
      assert.ok(Math.abs(Number(box[1]) / Number(box[2]) - 600 / 400) < 0.05, "PDF page size keeps the deck aspect");
      assert.ok((text.match(/\/Subtype\s*\/Image/g) || []).length >= 6, "each page embeds its rendered image");
      // Known limitation recorded instead of silently claimed: the PDF path is
      // a full-page raster and does not carry speaker notes.
      assert.doesNotMatch(text, /notes 1/, "PDF does not embed speaker notes");
      let visual = null;
      if (process.platform === "darwin") {
        const dir = mkdtempSync(join(tmpdir(), "voo-pdf-visual-"));
        try {
          const png = join(dir, "page.png");
          execFileSync("sips", ["-s", "format", "png", baselinePath, "--out", png], { stdio: "ignore" });
          const info = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", png], { encoding: "utf8" });
          visual = { width: Number(info.match(/pixelWidth:\s*(\d+)/)?.[1]), height: Number(info.match(/pixelHeight:\s*(\d+)/)?.[1]), pngBytes: statSync(png).size };
          assert.ok(visual.width > 0 && visual.height > 0, "the PDF rasterises to a real image");
          assert.ok(visual.pngBytes > 1000, "the PDF raster is not blank");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
      summary.pdf = { bytes: baseline.bytes.length, pageCount, mediaBox: `${box[1]}x${box[2]}`, visual };
    }

    // 2. Missing image on the deck: fall back or report visibly, never hang.
    const imageState = await page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const saved = useDesignStore.getState().images;
      useDesignStore.setState({ images: {} });
      return saved;
    });
    const beforeMissing = downloads.length;
    const missing = await waitForDownload(45000);
    if (missing.error) {
      assert.match(await alert().innerText(), /failed|失败/i);
      assert.equal(downloads.length, beforeMissing, "a failed export adds no download");
    }
    await page.evaluate(async (saved) => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      useDesignStore.setState({ images: saved });
    }, imageState);

    // 3. Restricted font must still export.
    const fontNode = await page.evaluate(() => {
      const engine = window.__vooEditor;
      const node = engine.getDocument().nodes.find((candidate) => candidate.kind === "text");
      window.__originalFontFamily = node.fontFamily;
      engine.updateNode(node.id, { fontFamily: "Restricted Sans" });
      return node.id;
    });
    const font = await waitForDownload();
    assert.ok(font.file, `${label} exports with a restricted font`);
    await page.evaluate((id) => {
      window.__vooEditor.updateNode(id, { fontFamily: window.__originalFontFamily });
      delete window.__originalFontFamily;
    }, fontNode);

    // 4. Cancel must settle promptly with no download, error or draft change.
    const hang = await page.evaluate(() => {
      const engine = window.__vooEditor;
      window.__originalFlush = engine.flushTransforms;
      engine.flushTransforms = () => new Promise(() => {});
      return true;
    });
    assert.ok(hang);
    const beforeCancel = downloads.length;
    const cancelStarted = Date.now();
    await exportButton().click();
    await page.waitForFunction(() => document.querySelector("[data-presentation-overlay]")?.getAttribute("aria-busy") === "true");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector("[data-presentation-overlay]"), null, { timeout: 5000 });
    const cancelElapsed = Date.now() - cancelStarted;
    assert.ok(cancelElapsed < 5000, `${label} cancel settles promptly (${cancelElapsed}ms)`);
    assert.equal(downloads.length, beforeCancel, `${label} cancel adds no download`);
    await openDialog();
    assert.equal(await alert().count(), 0, `${label} cancel shows no error`);
    assert.equal(await exportButton().isDisabled(), false, `${label} cancel clears busy`);
    assert.equal(await deckDraft(), draftBeforeFailures, `${label} cancel keeps the draft`);

    // 5. A permanent wait reports its stage instead of hanging.
    const timeoutStarted = Date.now();
    await exportButton().click();
    await alert().waitFor({ timeout: 40000 });
    const timeoutText = await alert().innerText();
    const timeoutElapsed = Date.now() - timeoutStarted;
    assert.match(timeoutText, /timed out|超时/i, `${label} reports a timeout`);
    assert.match(timeoutText, /flush transforms/i, `${label} names the stuck stage: ${timeoutText}`);
    assert.ok(timeoutElapsed < 45000, `${label} timeout fires in ${timeoutElapsed}ms`);
    assert.equal(downloads.length, beforeCancel, `${label} timeout adds no download`);
    assert.equal(await exportButton().isDisabled(), false, `${label} timeout clears busy`);
    assert.equal(await deckDraft(), draftBeforeFailures, `${label} timeout keeps the draft`);

    // 6. Retry after the failure succeeds and leaves the earlier file intact.
    await page.evaluate(() => {
      const engine = window.__vooEditor;
      engine.flushTransforms = window.__originalFlush;
      delete window.__originalFlush;
    });
    const retry = await waitForDownload(30000, { allowError: false });
    assert.ok(retry.file, `${label} retry downloads`);
    assert.deepEqual(await readFile(baselinePath), baselineBytes, `${label} keeps the last successful file`);
    Object.assign(summary[format], { cancelElapsed, timeoutElapsed, retried: true });
    console.log(`${label}: baseline ${baseline.bytes.length} bytes, cancel ${cancelElapsed}ms, timeout ${timeoutElapsed}ms, retry ok, draft kept`);
  }

  assert.equal(await deckDraft(), draftBeforeFailures, "the draft survives every failure");

  // There is no PPTX importer, so layer editability is verified on the import
  // path that exists: save the real presentation to .voo and reopen it.
  const roundTrip = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { buildProjectVooFile } = await import("/src/canvas/store/project_io.js");
    const editable = new Set(["text", "rect", "image", "group"]);
    const summarize = (nodes) => nodes.map((node) => ({
      id: node.id,
      kinds: (node.data?.editorDoc?.nodes ?? []).map((child) => child.kind).filter((kind) => editable.has(kind)),
      notes: node.data?.presentationNotes ?? null,
      owner: node.data?.presentationOwnerId ?? null,
    }));
    const before = summarize(useDesignStore.getState().nodes);
    const { vooFile } = await buildProjectVooFile({
      store: useDesignStore.getState(),
      enginesRef: { current: new Map() },
      snapshotsRef: { current: new Map() },
    });
    useDesignStore.getState().loadVooProject({ vooData: vooFile, fileName: "matrix-roundtrip.voo" });
    const state = useDesignStore.getState();
    return {
      before,
      after: summarize(state.nodes),
      savedPages: vooFile.document.pages.length,
      editingPresentationId: state.editingPresentationId,
      editingNodeId: state.editingNodeId,
    };
  });
  assert.equal(roundTrip.savedPages, 7, "the .voo keeps the owner and six pages");
  assert.equal(roundTrip.editingPresentationId, "owner-1", "the reloaded deck reopens in presentation mode");
  assert.equal(roundTrip.editingNodeId, "slide-1");
  assert.deepEqual(roundTrip.after, roundTrip.before, "text, shapes, images, groups, notes and ownership survive the reload");
  console.log("voo round trip:", JSON.stringify(roundTrip.after.map((page) => ({ id: page.id, kinds: page.kinds, notes: page.notes }))));
  console.log("MATRIX " + JSON.stringify(summary));
  console.log("EXPORT LOGS:\n" + logs.slice(-20).join("\n"));
  console.log("PASS export matrix: PPTX and PDF real downloads, structure, failure recovery; SVG/PNG covered by the editor export suites");
}, { mcpLink: true });
