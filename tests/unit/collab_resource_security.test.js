import assert from "node:assert/strict";
import { test } from "vitest";
import { createDocumentBridge } from "../../src/canvas/collab/document_bridge.js";
import { MSG } from "../../src/canvas/collab/protocol.js";

test("only the shared document's images are announced and served", async () => {
  const asset = "data:image/png;base64,AA==";
  const state = { images: { shared: asset, unrelated: asset } };
  const document = { nodes: [{ id: "visible", imageId: "shared" }] };
  let handlers;
  const sent = [];
  const lookups = [];
  const stop = createDocumentBridge({
    session: {
      setHandlers: (value) => { handlers = value; },
      getSnapshot: () => ({ readOnly: false }),
      broadcast: (type, payload) => { sent.push({ type, payload }); },
      sendTo: (_, type, payload) => { sent.push({ type, payload }); },
      peerSupports: () => false,
    },
    engine: { getDocument: () => document },
    store: { getState: () => state },
    db: {
      getImageDataUrls: async (ids) => {
        lookups.push(ids);
        return Object.fromEntries(ids.map((id) => [id, state.images[id]]));
      },
    },
  });
  try {
    handlers.onDocRequest("peer");
    assert.deepEqual(sent.find((entry) => entry.type === MSG.BLOB_HAVE)?.payload.ids, ["shared"]);
    await handlers.onBlobWant(["unrelated", "shared"], "peer");
    assert.deepEqual(lookups, [["shared"]]);
    assert.deepEqual(sent.filter((entry) => entry.type === MSG.BLOB_DATA).map((entry) => entry.payload.id), ["shared"]);
  } finally {
    stop();
  }
});

test("stops an in-flight image response when the image leaves the document", async () => {
  let document = { nodes: [{ id: "visible", imageId: "shared" }] };
  let completeLookup;
  let handlers;
  const sent = [];
  const stop = createDocumentBridge({
    session: {
      setHandlers: (value) => { handlers = value; },
      sendTo: (_, type) => { sent.push(type); },
    },
    engine: { getDocument: () => document },
    store: { getState: () => ({ images: {} }) },
    db: {
      getImageDataUrls: () => new Promise((resolve) => { completeLookup = resolve; }),
    },
  });
  try {
    const transfer = handlers.onBlobWant(["shared"], "peer");
    document = { nodes: [] };
    completeLookup({ shared: "data:image/png;base64,AA==" });
    await transfer;
    assert.deepEqual(sent, []);
  } finally {
    stop();
  }
});
