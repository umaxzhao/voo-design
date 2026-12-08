import { expect, it, vi } from 'vitest';
import { CanvasStreamer } from '../../../src/canvas/agent/html_pipeline/incremental.js';
import { createHistory } from '../../../src/canvas/editor/editor_history.js';
it('diffs create/update/remove by key and commits one undo entry', async () => {
  let doc = { nodes: [] }; const history = createHistory(); history.reset({ doc: JSON.stringify(doc) });
  const push = () => history.push({ doc: JSON.stringify(doc) });
  const editor = { beginBatch: () => history.beginBatch(), endBatch: () => history.endBatch(), commit: vi.fn(push), commitEditorDocument: vi.fn(push), updateNode: vi.fn((id, patch) => { doc = { nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }; push(); }), removeNode: vi.fn(id => { doc = { nodes: doc.nodes.filter(n => n.id !== id) }; push(); }) };
  let count = 0;
  const create = vi.fn((editor, node, parentId) => { const id = String(++count); doc = { nodes: [...doc.nodes, { ...node, id, parentId }] }; editor.commitEditorDocument(); return id; });
  const renderer = { render: vi.fn(async html => html), dispose: vi.fn() };
  const streamer = new CanvasStreamer({ editor, frame: { width: 800, height: 600 }, renderer, convert: nodes => nodes, create });
  streamer.start();
  const a = { key: 'a', type: 'rect', fill: 'red' }, b = { key: 'b', type: 'text', text: 'Hi' };
  await streamer.snapshot([a, b]); await streamer.snapshot([{ ...a, fill: 'blue' }, { key: 'c', type: 'rect' }]); await streamer.flush();
  expect(create).toHaveBeenCalledTimes(4); // frame + a + b + c
  expect(editor.updateNode).toHaveBeenCalledWith('2', expect.objectContaining({ fill: 'blue' }));
  expect(editor.removeNode).toHaveBeenCalledWith('3');
  streamer.finish(); expect(editor.commit).toHaveBeenCalledOnce();
  expect(history.undo()).not.toBeNull(); expect(history.undo()).toBeNull();
});
it('recreates changed native kinds and vector geometry while retaining stable HTML keys', () => {
  const editor = { removeNode: vi.fn(), updateNode: vi.fn() };
  let id = 0; const create = vi.fn(() => String(++id));
  const streamer = new CanvasStreamer({ editor, frame: {}, create, renderer: {} }); streamer.frameId = 'frame';
  streamer.apply([{ key: 'logo', type: 'rect' }]);
  streamer.apply([{ key: 'logo', type: 'path', d: 'M0 0 L10 10' }]);
  streamer.apply([{ key: 'logo', type: 'path', d: 'M0 0 L20 20' }]);
  expect(create).toHaveBeenCalledTimes(3); expect(editor.removeNode).toHaveBeenCalledTimes(2);
  expect(streamer.previous.get('logo').id).toBe('3');
});
it('preserves explicit auto-width and multiline wrapping on creation and updates', () => {
  const editor = { updateNode: vi.fn() };
  const streamer = new CanvasStreamer({ editor, frame: {}, create: () => 'text', renderer: {} });
  const node = { key: 'label', type: 'text', text: 'Product', width: 54, boxWidth: 0 };
  streamer.apply([node]);
  expect(editor.updateNode).toHaveBeenLastCalledWith('text', { boxWidth: 0 });
  streamer.apply([{ ...node, text: 'Log in' }]);
  expect(editor.updateNode).toHaveBeenLastCalledWith('text', expect.objectContaining({ boxWidth: 0 }));
  streamer.apply([{ ...node, boxWidth: 124, width: 124 }]);
  expect(editor.updateNode).toHaveBeenLastCalledWith('text', expect.objectContaining({ boxWidth: 124 }));
});

it("discards aborted preview layers and bounds without adding an undo entry", () => {
  let doc = { canvasId: "canvas", width: 200, height: 120, nodes: [{ id: "original" }] };
  const before = doc;
  const editor = {
    getDocument: () => doc,
    setDoc: next => { doc = next; },
    removeNode: id => { doc = { ...doc, nodes: doc.nodes.filter(node => node.id !== id) }; },
    commit: vi.fn(),
  };
  const create = (_, node, parentId) => {
    const id = node.key || "generated";
    doc = { ...doc, nodes: [...doc.nodes, { id, parentId }] };
    return id;
  };
  const streamer = new CanvasStreamer({
    editor, frame: { width: 400, height: 300 }, renderer: { dispose() {} }, create,
  });
  streamer.start();
  streamer.apply([{ key: "text", type: "text" }]);
  expect(doc.nodes.map(node => node.id)).toEqual(["original", "generated", "text"]);
  streamer.finish({ discard: true });
  expect(doc).toEqual(before);
  expect(editor.commit).not.toHaveBeenCalled();
});

it('expands tall multi-section pages beyond 4800px without snapping back and hugs shorter flowing pages on final pass', async () => {
  let doc = { width: 1440, height: 2400, nodes: [] };
  const editor = {
    getDocument: () => doc,
    setDoc: (next) => { doc = next; },
    updateNode: vi.fn((id, patch) => { doc = { ...doc, nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }; }),
    removeNode: vi.fn(),
  };
  const create = vi.fn((_, node, parentId) => {
    const id = node.key || 'root-frame';
    doc = { ...doc, nodes: [...doc.nodes, { ...node, id, parentId }] };
    return id;
  });
  let mockScrollH = 5063;
  const renderer = { render: vi.fn(async () => ({ body: { scrollHeight: mockScrollH }, documentElement: { scrollHeight: mockScrollH } })), dispose: vi.fn() };
  const seenFrames = [];
  const convert = (_d, effFrame) => {
    seenFrames.push(effFrame.height);
    return [{ key: 'footer', type: 'rect', x: 0, y: Math.max(0, effFrame.height - 100), width: 1440, height: 100 }];
  };
  const streamer = new CanvasStreamer({ editor, frame: { width: 1440, height: 2400 }, renderer, convert, create });
  streamer.start();
  await streamer.snapshot('<html>tall</html>');
  await streamer.flush();
  expect(seenFrames.at(-1)).toBe(5063);
  expect(doc.nodes.find(n => n.id === 'footer').y).toBe(4963);
  expect(doc.height).toBe(5063);

  // On final pass, a shorter flowing page hugs its natural content height instead of keeping empty trailing canvas.
  mockScrollH = 1920;
  await streamer.snapshot('<html>compact</html>', { final: true });
  await streamer.flush();
  expect(seenFrames.at(-1)).toBe(1920);
  expect(doc.height).toBe(1920);
  streamer.finish({ commit: false });
});

it('recreates descendant layers deleted when a parent container changes type mid-stream', () => {
  let doc = { nodes: [] };
  let seq = 0;
  const editor = {
    getDocument: () => doc,
    // Mirror real editor.removeNode: removing a container deletes its whole subtree.
    removeNode: vi.fn((id) => {
      const gone = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const n of doc.nodes) {
          if (!gone.has(n.id) && gone.has(n.parentId)) { gone.add(n.id); grew = true; }
        }
      }
      doc = { nodes: doc.nodes.filter((n) => !gone.has(n.id)) };
    }),
    updateNode: vi.fn((id, patch) => {
      doc = { nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
    }),
  };
  const create = vi.fn((_, node, parentId) => {
    const id = `n${++seq}`;
    doc = { nodes: [...doc.nodes, { ...node, id, parentId }] };
    return id;
  });
  const streamer = new CanvasStreamer({ editor, frame: { width: 800, height: 600 }, create, renderer: {} });
  streamer.frameId = 'root';
  // Snapshot 1: box starts as rect, child text lives inside it
  streamer.apply([
    { key: 'card', type: 'rect', x: 0, y: 0, width: 300, height: 80 },
    { key: 'title', type: 'text', parentKey: 'card', x: 16, y: 16, width: 120, height: 24, text: '山田确司三重奏' },
  ]);
  expect(doc.nodes.some((n) => n.text === '山田确司三重奏')).toBe(true);
  // Snapshot 2: card promotes from rect -> frame (removeNode deletes old subtree), title must be recreated under new frame
  streamer.apply([
    { key: 'card', type: 'frame', x: 0, y: 0, width: 300, height: 120 },
    { key: 'title', type: 'text', parentKey: 'card', x: 16, y: 16, width: 120, height: 24, text: '山田确司三重奏' },
    { key: 'sub', type: 'text', parentKey: 'card', x: 16, y: 48, width: 140, height: 20, text: 'Contemporary Jazz' },
  ]);
  const newCard = doc.nodes.find((n) => n.key === 'card');
  const title = doc.nodes.find((n) => n.text === '山田确司三重奏');
  expect(newCard?.type).toBe('frame');
  expect(title).toBeDefined();
  expect(title.parentId).toBe(newCard.id);
});

it('expands tall pages beyond 4800px without snapping back to 2400px and hugs shorter final flowing pages', async () => {
  let doc = { canvasId: 'c1', width: 1440, height: 2400, nodes: [] };
  const editor = {
    getDocument: () => doc,
    setDoc: next => { doc = next; },
    updateNode: vi.fn((id, patch) => { doc = { ...doc, nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }; }),
    removeNode: vi.fn(),
    commit: vi.fn(),
  };
  let seq = 0;
  const create = vi.fn((_, node, parentId) => {
    const id = node.key || `n${++seq}`;
    doc = { ...doc, nodes: [...doc.nodes, { ...node, id, parentId }] };
    return id;
  });
  let mockScrollH = 5200;
  const renderer = { render: vi.fn(async () => ({ body: { scrollHeight: mockScrollH }, documentElement: { scrollHeight: mockScrollH } })), dispose: vi.fn() };
  const convert = vi.fn((_, effFrame) => [{ key: 'footer', type: 'frame', x: 0, y: effFrame.height - 100, width: 1440, height: 100 }]);
  const streamer = new CanvasStreamer({ editor, frame: { width: 1440, height: 2400 }, renderer, convert, create });
  streamer.start();
  await streamer.snapshot('<html>tall</html>');
  await streamer.flush();
  const rootFrame = doc.nodes.find(n => n.htmlKey === '__html_frame__');
  const footer = doc.nodes.find(n => n.key === 'footer');
  expect(rootFrame.height).toBe(5200);
  expect(footer.y).toBe(5100);
  // Final shorter Auto Layout page hugs content cleanly instead of leaving trailing blank space.
  mockScrollH = 1920;
  await streamer.snapshot('<html>compact</html>', { final: true });
  await streamer.flush();
  expect(doc.nodes.find(n => n.htmlKey === '__html_frame__').height).toBe(1920);
  expect(doc.height).toBe(1920);
  streamer.finish();
});

it('reconciles non-AutoLayout children back to their parent frame after ancestor Auto Layout reflows mid-stream', async () => {
  let doc = { canvasId: 'c1', width: 1440, height: 2400, nodes: [] };
  const editor = {
    getDocument: () => doc,
    setDoc: next => { doc = next; },
    updateNode: vi.fn((id, patch) => { doc = { ...doc, nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }; }),
    removeNode: vi.fn(),
    commit: vi.fn(),
  };
  let seq = 0;
  // Simulate intermediate Auto Layout reflow dragging child image 223px off its non-AutoLayout parent frame
  const create = vi.fn((_, node, parentId) => {
    const id = node.key || `n${++seq}`;
    const shifted = node.key === 'img-2' ? { ...node, x: 286 } : node;
    doc = { ...doc, nodes: [...doc.nodes, { ...shifted, id, parentId }] };
    return id;
  });
  const renderer = { render: vi.fn(async () => ({ body: { scrollHeight: 2400 }, documentElement: { scrollHeight: 2400 } })), dispose: vi.fn() };
  const convert = vi.fn(() => [
    { key: 'product-img-2', type: 'frame', x: 509, y: 1729, width: 422, height: 380 },
    { key: 'img-2', type: 'rect', parentKey: 'product-img-2', x: 509, y: 1729, width: 422, height: 380, imagePrompt: 'Tea bowl' },
  ]);
  const streamer = new CanvasStreamer({ editor, frame: { width: 1440, height: 2400 }, renderer, convert, create });
  streamer.start();
  await streamer.snapshot('<html>cards</html>', { final: true });
  await streamer.flush();
  const img2 = doc.nodes.find(n => n.key === 'img-2');
  expect(img2.x).toBe(509);
  expect(img2.y).toBe(1729);
  streamer.finish();
});

it('explicitly clears autoLayout: null when a streamed container transitions from Auto Layout to a fixed 2D grid frame', async () => {
  let doc = { canvasId: 'c1', width: 1440, height: 960, nodes: [] };
  const editor = {
    getDocument: () => doc,
    setDoc: next => { doc = next; },
    updateNode: vi.fn((id, patch) => { doc = { ...doc, nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) }; }),
    removeNode: vi.fn(),
    commit: vi.fn(),
  };
  const create = vi.fn((_, node, parentId) => {
    const id = node.key;
    doc = { ...doc, nodes: [...doc.nodes, { ...node, id, parentId }] };
    return id;
  });
  const renderer = { render: vi.fn(async () => ({ body: { scrollHeight: 960 }, documentElement: { scrollHeight: 960 } })), dispose: vi.fn() };
  let pass = 0;
  const convert = vi.fn(() => {
    pass += 1;
    if (pass === 1) {
      return [{ key: 'grid-row', type: 'frame', x: 0, y: 0, width: 1120, height: 400, autoLayout: { direction: 'vertical', gap: 16 } }];
    }
    return [{ key: 'grid-row', type: 'frame', x: 0, y: 0, width: 1120, height: 400 }];
  });
  const streamer = new CanvasStreamer({ editor, frame: { width: 1440, height: 960 }, renderer, convert, create });
  streamer.start();
  await streamer.snapshot('<html>pass1</html>');
  await streamer.flush();
  expect(doc.nodes.find(n => n.key === 'grid-row')?.autoLayout).toBeTruthy();

  await streamer.snapshot('<html>pass2</html>', { final: true });
  await streamer.flush();
  expect(doc.nodes.find(n => n.key === 'grid-row')?.autoLayout).toBeNull();
  streamer.finish();
});
