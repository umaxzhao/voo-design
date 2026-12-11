/**
 * Old-format migration QA: legacy JSON `.voo` documents must open through the
 * current loader without losing nodes, names or text, and must survive a save
 * and reload.
 *
 * Fixtures are the original files from git history (commit e7127e33,
 * deliverables/candidates/double11-editor-acceptance/), gzipped to keep the
 * checkout small. They are `voo-editor` v2 envelopes holding one flat page
 * document (`document.pages` absent), the shape the loader now migrates to a
 * canvas root plus a Frame.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";
import {
  buildProjectVooFile,
  openVooProject,
} from "../../src/canvas/store/project_io.js";
import { encodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const FIXTURES = [
  {
    file: "double11-original.voo.gz",
    name: "double11-original.voo",
    sha256: "457ffcab637ff3742cab99d721d13857e00c1890f793b19cd4fe15a5c186d73b",
  },
  {
    file: "double11-redo.voo.gz",
    name: "double11-redo.voo",
    sha256: "d5e115616758dc2c49cad97c7e3e59d3e3e85d5298f1059b94198aa88c12a930",
  },
];

const initial = useDesignStore.getInitialState();

beforeEach(() => {
  useDesignStore.setState(initial, true);
});

function readFixture(fixture) {
  const bytes = new Uint8Array(
    gunzipSync(
      readFileSync(
        new URL(`../fixtures/old-format/${fixture.file}`, import.meta.url),
      ),
    ),
  );
  const envelope = JSON.parse(new TextDecoder().decode(bytes));
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(
    fixture.sha256,
  );
  return { bytes, envelope };
}

/** Opens bytes through the same entry point the Open command uses. */
async function openBytes(bytes, name) {
  const result = await openVooProject({
    store: useDesignStore.getState(),
    pickedSource: { bytes, name, path: null, handle: null },
  });
  expect(result.success).toBe(true);
  const state = useDesignStore.getState();
  const pageId = state.editingNodeId;
  expect(pageId).toBeTruthy();
  const page = state.nodes.find((node) => node.id === pageId);
  expect(page).toBeDefined();
  return page.data.editorDoc;
}

function nodesById(doc) {
  return new Map((doc.nodes ?? []).map((node) => [node.id, node]));
}

function expectNoNodeLoss(sourceDoc, migratedDoc) {
  const migrated = nodesById(migratedDoc);
  for (const node of sourceDoc.nodes) {
    const next = migrated.get(node.id);
    expect(next, `node ${node.id} missing after load`).toBeDefined();
    expect(next.kind, `kind changed for ${node.id}`).toBe(node.kind);
    expect(next.name, `name changed for ${node.id}`).toBe(node.name);
    if (node.kind === "text") {
      expect(next.text, `text changed for ${node.id}`).toBe(node.text);
    }
  }

  // The legacy fixed page gains exactly one Frame root around its layers;
  // nothing else is added, dropped or duplicated.
  expect(migratedDoc.isCanvasRoot).toBe(true);
  const frame = migratedDoc.nodes.find((node) => node.frame && node.isFrame);
  expect(frame).toBeDefined();
  expect(migratedDoc.nodes.filter((node) => node.id !== frame.id)).toHaveLength(
    sourceDoc.nodes.length,
  );
  expect(migratedDoc.nodes).toHaveLength(sourceDoc.nodes.length + 1);
  expect(new Set(migratedDoc.nodes.map((node) => node.id)).size).toBe(
    migratedDoc.nodes.length,
  );
}

const normalise = (value) => JSON.parse(JSON.stringify(value));

describe.each(FIXTURES)("old-format migration: $name", (fixture) => {
  it("loads every node, name and text without loss", async () => {
    const { bytes, envelope } = readFixture(fixture);
    // Guard the fixture itself: the old JSON envelope with a flat document.
    expect(envelope.format).toBe("voo-editor");
    expect(envelope.version).toBe(2);
    expect(envelope.kind).toBe("design");
    expect(envelope.document.pages).toBeUndefined();
    expect(envelope.document.nodes.length).toBeGreaterThan(0);

    const migratedDoc = await openBytes(bytes, fixture.name);
    expectNoNodeLoss(envelope.document, migratedDoc);
  });

  it("keeps the document intact through a save and reload", async () => {
    const { bytes, envelope } = readFixture(fixture);
    const migratedDoc = await openBytes(bytes, fixture.name);
    expectNoNodeLoss(envelope.document, migratedDoc);

    // Save through the real project envelope builder, in the current binary
    // container, then open the saved bytes again.
    const { vooFile } = await buildProjectVooFile({
      store: useDesignStore.getState(),
    });
    expect(vooFile.document.pages).toHaveLength(1);
    const saved = encodeVooBinary(vooFile);
    const reloadedDoc = await openBytes(saved, `${fixture.name}.roundtrip.voo`);

    expect(reloadedDoc.nodes).toHaveLength(migratedDoc.nodes.length);
    expect(reloadedDoc.nodes.map((node) => node.id)).toEqual(
      migratedDoc.nodes.map((node) => node.id),
    );
    expect(normalise(reloadedDoc)).toEqual(normalise(migratedDoc));
    expectNoNodeLoss(envelope.document, reloadedDoc);
  });
});
