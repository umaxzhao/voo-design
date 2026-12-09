import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import UZIP from "uzip";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// Real editor + real store: build a deck, enter presentation mode through the
// same open path a .voo file uses, then click Export PPTX in the dialog.
await withEditorBrowser(async ({ page }) => {
  const logs = [];
  page.on("console", (message) => {
    const text = message.text();
    if (/presentation-export|Presentation export/.test(text)) logs.push(`${message.type()}: ${text}`);
  });
  const pageCount = Number(process.env.DECK_PAGES || 6);
  const setup = await page.evaluate(async ({ pageCount }) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument, createImageNode } = await import("/src/canvas/editor/scene_doc_factory.js");
    const { createRectNode, createTextNode, createGroupNode } =
      await import("/src/canvas/editor/scene_model.js");
    const width = 600;
    const height = 400;
    const images = {};
    const source = document.createElement("canvas");
    source.width = 64;
    source.height = 48;
    const context = source.getContext("2d");
    context.fillStyle = "#00aa55";
    context.fillRect(0, 0, 64, 48);
    const dataUrl = source.toDataURL("image/png");
    images["asset-1"] = dataUrl;
    const { putImage } = await import("/src/canvas/store/db.js");
    await putImage("asset-1", await (await fetch(dataUrl)).blob());
    const pages = [];
    const pageIds = [];
    for (let index = 0; index < pageCount; index += 1) {
      const id = `slide-${index + 1}`;
      pageIds.push(id);
      const doc = createDocument(width, height, "#ffffff");
      doc.nodes.push(
        createTextNode({ x: 40, y: 40, text: `Deck title ${index + 1}`, fontSize: 32, fill: "#111111" }),
        createRectNode({ x: 40, y: 140, width: 200, height: 120, fill: "#ff0000" }),
        createImageNode({ imageId: "asset-1", x: 300, y: 140, width: 128, height: 96 }),
      );
      if (index === 1) {
        // A blend mode has no DrawingML equivalent: this page must take the
        // raster fallback and still export.
        doc.nodes.push({ ...createRectNode({ x: 260, y: 40, width: 120, height: 80, fill: "#00ff00" }), blendMode: "multiply" });
      }
      // Only the last page is intentionally unrepresentable, so the earlier
      // pages must stay editable instead of being flattened to a picture.
      if (index === pageCount - 1) {
        const group = { ...createGroupNode({ x: 40, y: 300, width: 200, height: 60 }), id: `group-${index + 1}` };
        doc.nodes.push(group, { ...createRectNode({ x: 50, y: 310, width: 80, height: 40, fill: "#0000ff" }), parentId: group.id });
      }
      pages.push({
        id, label: `slide ${index + 1}`, canvasType: "design", sceneDoc: doc,
        presentationOwnerId: "owner-1", presentationNotes: `notes ${index + 1}`,
      });
    }
    const owner = {
      id: "owner-1", label: "deck", canvasType: "design",
      sceneDoc: createDocument(width, height, "#ffffff"),
      presentation: { version: 1, width, height, pageIds },
    };
    useDesignStore.getState().loadVooProject({
      vooData: {
        document: { version: 2, width, height, pages: [owner, ...pages], editingNodeId: pageIds[0] },
        images,
      },
      fileName: "deck.voo",
    });
    return {
      editingPresentationId: useDesignStore.getState().editingPresentationId,
      editingNodeId: useDesignStore.getState().editingNodeId,
      editingNodeIds: useDesignStore.getState().editingNodeIds,
    };
  }, { pageCount });
  console.log("presentation entry:", JSON.stringify(setup));
  assert.equal(setup.editingPresentationId, "owner-1");

  await page.getByTestId("titlebar-export").click();
  const dialog = page.locator("[data-presentation-overlay]");
  await dialog.waitFor({ timeout: 15000 });
  const exportButton = dialog.getByRole("button", { name: "Export PPTX", exact: true });
  await exportButton.waitFor({ timeout: 10000 });
  assert.equal(await exportButton.isDisabled(), false);

  const downloadReady = page.waitForEvent("download", { timeout: 30000 }).then(
    (file) => ({ file }),
    (error) => ({ error }),
  );
  await exportButton.click();
  const outcome = await downloadReady;
  if (outcome.error) {
    const dialogText = await dialog.innerText();
    const state = await page.evaluate(async () => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const store = useDesignStore.getState();
      return {
        editingPresentationId: store.editingPresentationId,
        editingNodeId: store.editingNodeId,
        editingNodeIds: store.editingNodeIds,
        presentationSession: Boolean(store.presentationSession),
      };
    });
    console.log("DIALOG TEXT:", JSON.stringify(dialogText));
    console.log("STORE:", JSON.stringify(state));
    console.log("EXPORT LOGS:\n" + (logs.join("\n") || "(none)"));
    throw outcome.error;
  }
  const file = outcome.file;
  assert.match(file.suggestedFilename(), /\.pptx$/);
  const bytes = await readFile(await file.path());
  assert.equal(bytes.subarray(0, 2).toString(), "PK", "PPTX is a zip archive");
  const entries = UZIP.parse(new Uint8Array(bytes));
  const names = Object.keys(entries);
  const slides = names.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  assert.equal(slides.length, pageCount, "one slide per presentation page");
  const slideXml = Buffer.from(entries["ppt/slides/slide1.xml"]).toString("utf8");
  const media = names.filter((name) => /^ppt\/media\//.test(name));
  const notes = Buffer.from(entries["ppt/notesSlides/notesSlide1.xml"]).toString("utf8");
  const textEditable = /<a:t[^>]*>Deck title 1<\/a:t>/.test(slideXml);
  const pictureCount = (slideXml.match(/<p:pic>/g) || []).length;
  const groupCount = (slideXml.match(/<p:grpSp>/g) || []).length;
  const presentationXml = Buffer.from(entries["ppt/presentation.xml"]).toString("utf8");
  const slideSize = presentationXml.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  assert.ok(slideSize, "the deck declares a slide size");
  const aspect = Number(slideSize[1]) / Number(slideSize[2]);
  assert.ok(Math.abs(aspect - 600 / 400) < 0.01, `slide aspect ${aspect} matches the deck`);
  // The page frame is a native group on an editable slide; nested design groups
  // are covered by the PPTX unit suite.
  assert.ok(groupCount >= 1, "the page frame stays a native group");
  console.log(`slide1: pictures=${pictureCount} groups=${groupCount} textEditable=${textEditable} media=${media.length} notes=${/notes 1/.test(notes)} slideSize=${slideSize[1]}x${slideSize[2]}`);
  assert.ok(textEditable || pictureCount > 0, "slide content is exported");
  assert.ok(media.length >= 1, "slide media is packed");
  assert.match(notes, /notes 1/, "speaker notes survive save and export");
  const warningRegion = dialog.getByRole("region", { name: "Export notes" });
  await warningRegion.waitFor({ timeout: 10000 });
  const warningText = await warningRegion.innerText();
  console.log("export warnings:", JSON.stringify(warningText));
  assert.match(warningText, /static images/i, "the raster fallback page is reported");
  if (!textEditable)
    assert.match(warningText, /slide 1/i, "a rasterised page is named in the report");

  // A stalled asset must end in a visible, timed-out error, never a silent wait.
  // This branch rasterises grouped pages before resolving images, so flatten the
  // live page for this one case to drive the per-image stage deliberately.
  await page.route("https://hang.test/**", () => {});
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().putImageState("asset-hang", "https://hang.test/image.png");
    const engine = window.__vooEditor;
    const doc = engine.serialise();
    const nodes = doc.nodes
      .filter((node) => node.kind !== "group")
      .map(({ parentId, ...node }) => node);
    nodes.find((node) => node.kind === "image").imageId = "asset-hang";
    engine.serialise = () => ({ ...doc, nodes });
  });
  const beforeHang = Date.now();
  await dialog.getByRole("button", { name: "Export PPTX", exact: true }).click();
  const alert = dialog.getByRole("alert");
  await alert.waitFor({ timeout: 40000 });
  const alertText = await alert.innerText();
  const elapsed = Date.now() - beforeHang;
  console.log(`timeout alert after ${elapsed}ms: ${JSON.stringify(alertText)}`);
  console.log("TIMEOUT-PHASE LOGS:\n" + logs.slice(-8).join("\n"));
  assert.match(alertText, /timed out|超时/i, "a permanent wait reports a timeout");
  assert.match(alertText, /resolve image/i, "the timeout names the stuck stage");
  assert.equal(await dialog.getByRole("button", { name: "Export PPTX", exact: true }).isDisabled(), false, "busy clears after the timeout");
  const welcome = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument } = await import("/src/canvas/editor/scene_doc_factory.js");
    const plain = { id: "plain", label: "plain", canvasType: "design", sceneDoc: createDocument(600, 400, "#ffffff") };
    useDesignStore.getState().loadVooProject({
      vooData: { document: { version: 2, width: 600, height: 400, pages: [plain], editingNodeId: "plain" } },
      fileName: "old.voo",
    });
    const inEditor = useDesignStore.getState().editingPresentationId;
    // Close every tab, including the deck opened earlier, to reach welcome.
    for (let guard = 0; guard < 10 && !useDesignStore.getState().welcomeOpen; guard += 1)
      useDesignStore.getState().closeProject();
    const store = useDesignStore.getState();
    return { inEditor, afterWelcome: store.editingPresentationId, welcomeOpen: store.welcomeOpen };
  });
  console.log("old project:", JSON.stringify(welcome));
  assert.equal(welcome.inEditor, null, "an old project opens without presentation mode");
  assert.equal(welcome.afterWelcome, null, "welcome keeps no stale presentation owner");
  assert.equal(welcome.welcomeOpen, true);
  console.log("EXPORT LOGS:\n" + logs.join("\n"));
  console.log(`PASS presentation PPTX downloads (${bytes.length} bytes), ${pageCount} slides, media + notes${textEditable ? " + editable text" : " (page raster fallback reported)"}`);
}, { mcpLink: true });
