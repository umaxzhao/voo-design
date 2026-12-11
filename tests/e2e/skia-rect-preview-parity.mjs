/** Compare the GPU picture preview with the authoritative GPU scene painter. */
export async function verifySkiaRectPreview() {
  const {
    createSkiaHost
  } = await import("/src/canvas/editor/skia_host.js");
  const {
    createRectNode
  } = await import("/src/canvas/editor/scene_model.js");
  /** Count channel differences between two PNG data URLs. */
  async function pixelDiff(a, b) {
    const decode = async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scratch = document.createElement("canvas");
      scratch.width = image.width;
      scratch.height = image.height;
      const context = scratch.getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, scratch.width, scratch.height);
    };
    const [first, second] = await Promise.all([decode(a), decode(b)]);
    if (first.width !== second.width || first.height !== second.height) {
      return { sizeMismatch: true, first: [first.width, first.height], second: [second.width, second.height] };
    }
    let diffPixels = 0;
    let maxChannel = 0;
    let sum = 0;
    let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
    const dataA = first.data, dataB = second.data;
    for (let index = 0; index < dataA.length; index += 4) {
      let delta = 0;
      for (let channel = 0; channel < 4; channel += 1) {
        delta = Math.max(delta, Math.abs(dataA[index + channel] - dataB[index + channel]));
      }
      if (!delta) continue;
      diffPixels += 1;
      sum += delta;
      maxChannel = Math.max(maxChannel, delta);
      const pixel = index / 4;
      const x = pixel % first.width;
      const y = Math.floor(pixel / first.width);
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
    const totalPixels = first.width * first.height;
    return {
      diffPixels,
      totalPixels,
      diffPct: +(100 * diffPixels / totalPixels).toFixed(4),
      maxChannel,
      meanDiff: diffPixels ? +(sum / diffPixels).toFixed(2) : 0,
      bbox: diffPixels ? [minX, minY, maxX, maxY] : null,
    };
  }
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  canvas.style.cssText = "position:fixed;left:-10000px;top:0";
  const host = await createSkiaHost(canvas);
  const width = 900;
  const height = 600;
  host.resize(width, height, 1);
  const viewport = {
    x: 21,
    y: 12,
    zoom: 0.77,
    width,
    height,
    devicePixelRatio: 1
  };
  const nodes = Array.from({
    length: 1000
  }, (_, index) => createRectNode({
    x: index % 50 * 20,
    y: Math.floor(index / 50) * 20,
    width: 16,
    height: 16,
    fill: "#3366ff"
  }));
  let doc = {
    id: "preview-test",
    width: 1000,
    height: 500,
    backgroundColor: "#ffffff",
    nodes
  };
  const options = {
    viewport,
    layouts: {
      "preview-test": {
        x: 48,
        y: 48
      }
    },
    backgroundColor: "#525252"
  };
  try {
    for (const isCanvasRoot of [false, true]) {
      doc = {
        ...doc,
        isCanvasRoot,
        nodes: nodes.map((node, index) => isCanvasRoot && index === 0 ? {
          ...node,
          x: -65,
          y: -35
        } : node)
      };
      await host.draw({
        ...options,
        docs: [doc],
        revision: 1
      });
      for (const patch of [{
        x: -10,
        fill: "#ff6633"
      }, {
        x: 100,
        width: 80
      }, {
        x: 30,
        visible: false
      }]) {
        doc = {
          ...doc,
          nodes: doc.nodes.map((node, index) => index === 100 ? {
            ...node,
            ...patch
          } : node)
        };
        const snapshot = await host.draw({
          ...options,
          docs: [doc],
          revision: 2
        });
        const preview = canvas.toDataURL();
        host.instance.render(snapshot, viewport);
        // Skia antialiases the separately recorded below/above pictures and the
        // changed rectangle independently, so edges shared by two passes can
        // differ by a few channel levels even when the geometry is identical.
        // Measured worst case on 1000 rects: max channel 3, ~1% of pixels.
        // Reject size changes, any channel jump above 4, or a wide-area change.
        const full = canvas.toDataURL();
        if (preview !== full) {
          const diff = await pixelDiff(preview, full);
          const tolerated = !diff.sizeMismatch &&
            diff.maxChannel <= 4 &&
            diff.diffPct <= 2;
          if (!tolerated) return {
            cached: preview,
            full,
            error: `GPU preview mismatch: ${JSON.stringify(patch)} ${JSON.stringify(diff)}`
          };
        }
      }
    }
    return true;
  } finally {
    host.dispose();
    canvas.remove();
  }
}
