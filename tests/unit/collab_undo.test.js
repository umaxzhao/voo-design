import assert from "node:assert/strict";
import { test } from "vitest";
import { createHistory } from "../../src/canvas/editor/editor_history.js";
import { createEditorDocumentRebase, mergeEditorDocuments } from "../../src/canvas/store/merge.js";

test("three-way editor merge preserves independent layer edits", () => {
  const base = { nodes: [{ id: "layer-a", x: 0, opacity: 1 }], pages: [], settings: {} };
  const local = { ...base, nodes: [{ id: "layer-a", x: 10, opacity: 1 }] };
  const remote = { ...base, nodes: [{ id: "layer-a", x: 0, opacity: 0.5 }] };
  assert.deepEqual(mergeEditorDocuments(base, local, remote).nodes[0], { id: "layer-a", x: 10, opacity: 0.5 });
});

test("a same-field conflict keeps the local editor value", () => {
  const base = { nodes: [{ id: "layer-a", x: 0 }], pages: [], settings: {} };
  const local = { ...base, nodes: [{ id: "layer-a", x: 10 }] };
  const remote = { ...base, nodes: [{ id: "layer-a", x: 20 }] };
  assert.equal(mergeEditorDocuments(base, local, remote).nodes[0].x, 10);
});

test("rebases local undo and redo onto accepted collaborator edits", () => {
  const earlier = { nodes: [{ id: "a", x: 0, opacity: 1 }, { id: "b", x: 0 }] };
  const local = { nodes: [{ id: "b", x: 0 }, { id: "a", x: 10, opacity: 1 }] };
  const remote = { nodes: [{ id: "b", x: 0 }, { id: "a", x: 10, opacity: 0.5 }, { id: "remote", x: 20 }] };
  const history = createHistory();
  history.reset({ doc: earlier, selectedIds: [] });
  history.push({ doc: local, selectedIds: ["a"] });
  history.undo();
  history.rebaseDocuments(createEditorDocumentRebase(local, remote));
  assert.equal(history.getCurrentIndex(), 0);
  assert.deepEqual(history.redo().doc, remote);
  const undone = history.undo();
  assert.deepEqual(undone.doc.nodes, [
    { id: "a", x: 0, opacity: 0.5 }, { id: "b", x: 0 }, { id: "remote", x: 20 },
  ]);
});

test("older undo entries keep accepted remote field values and remote deletions", () => {
  const past = { nodes: [{ id: "a", x: 0 }, { id: "b", x: 20 }] };
  const before = { nodes: [{ id: "a", x: 10 }, { id: "b", x: 25 }] };
  const after = { nodes: [{ id: "a", x: 30 }] };
  const rebase = createEditorDocumentRebase(before, after);
  assert.deepEqual(rebase(past).nodes, [{ id: "a", x: 30 }]);
});
