/**
 * Presentation image decoding, drawing and PNG encoding off the main thread.
 *
 * The export path only needs pixels: fetch the source, decode it, draw it at
 * natural size and encode PNG. All of that is available in a dedicated worker
 * (createImageBitmap + OffscreenCanvas), so a 100MB asset no longer freezes the
 * canvas while the deck is being prepared.
 */
self.onmessage = async (event) => {
  const { id, src } = event.data || {};
  try {
    const response = await fetch(src);
    if (!response.ok) throw new Error("Presentation image could not be loaded");
    const image = await createImageBitmap(await response.blob());
    try {
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      self.postMessage(
        { id, bytes, width: image.width, height: image.height, mimeType: "image/png" },
        [bytes.buffer],
      );
    } finally {
      image.close();
    }
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
