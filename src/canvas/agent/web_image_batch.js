/** Each prompt gets its own verified turn so the next upload cannot race the composer. */
export async function runWebImageBatch(prompts, generate, { signal, onTurn, canCommit }) {
  const images = [];
  let error;
  let completed = 0;
  for (const prompt of prompts) {
    signal?.throwIfAborted();
    if (!canCommit()) throw Object.assign(new Error("editorChanged"), { code: "editorChanged" });
    onTurn(completed + 1, prompts.length);
    try {
      const result = await generate(prompt);
      const dataUrl = result.images?.[0]?.dataUrl;
      if (!dataUrl) {
        throw Object.assign(new Error(result.error || "noImages"), { code: result.code || "noImages" });
      }
      images.push(dataUrl);
      completed += 1;
    } catch (failure) {
      signal?.throwIfAborted();
      error = failure;
      break;
    }
  }
  return { images, error, remainingPrompts: prompts.slice(completed) };
}

/** Decode first and commit all the generated images in one history entry. */
export async function insertWebImageBatch(editor, images, canCommit) {
  const prepared = [];
  for (const source of images) {
    if (!canCommit()) throw Object.assign(new Error("editorChanged"), { code: "editorChanged" });
    prepared.push(await editor.prepareImageInsertion(source));
  }
  if (!canCommit()) throw Object.assign(new Error("editorChanged"), { code: "editorChanged" });
  const doc = editor.getDocument();
  const gap = 24;
  let x = doc.nodes.reduce((right, node) =>
    node.parentId ? right : Math.max(right, (node.x || 0) + (node.width || 0) + gap), gap);
  const entries = prepared.map((image) => {
    const { width, height } = image.bitmap;
    const scale = Math.min(1, (doc.width * 0.8) / width, (doc.height * 0.8) / height);
    const point = { x: x + width * scale / 2, y: gap + height * scale / 2 };
    x += width * scale + gap;
    return { prepared: image, point };
  });
  return editor.insertPreparedImages(entries, "editor.layer.add", { selectInserted: false });
}
