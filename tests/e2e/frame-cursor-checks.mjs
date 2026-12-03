import assert from "node:assert/strict";

async function readCursor(page, point) {
  return page.evaluate(async ({ x, y }) => {
    const cursor = getComputedStyle(document.elementFromPoint(x, y)).cursor;
    const svg = decodeURIComponent(cursor);
    const angle = Number(svg.match(/rotate\(([-\d.]+)/)?.[1] ?? 0);
    const source = cursor.match(/url\("([^"]+)"\)/)?.[1];
    if (!source) return { fallback: cursor, angle, diameter: 0 };
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    const ink = [];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] >= 128) ink.push({ x: (i / 4) % image.width, y: Math.floor(i / 4 / image.width) });
    }
    let diameter = 0;
    for (const a of ink) for (const b of ink) diameter = Math.max(diameter, Math.hypot(a.x - b.x, a.y - b.y));
    return { angle, fallback: cursor.split(",").at(-1).trim(), diameter };
  }, point);
}

async function pointerCursor(page, point) {
  await page.mouse.move(point.x, point.y);
  return readCursor(page, point);
}

export async function checkFrameCursors(page) {
  const angles = [];
  const spans = [];
  for (const [width, height, rotation] of [[220, 72, 0], [72, 220, 42], [220, 72, -33]]) {
    const corners = await page.evaluate(async ({ width, height, rotation }) => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const editor = window.__vooEditor;
      // Negative world coordinates exercise the free canvas outside the page element.
      const left = -350, top = 140;
      editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, nodes: [{
        id: "cursor-frame", name: "Frame", kind: "group", frame: true, isFrame: true,
        x: left, y: top, width, height, rotation, fill: "#ffffff", visible: true,
      }] });
      editor.setTool("select");
      editor.selectExactly(["cursor-frame"]);
      useDesignStore.setState({ editorCamera: { zoom: 1, panX: 850, panY: 220 }, pendingArtboardFitId: null });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const zero = editor.toDocPoint(0, 0), zoom = editor.getViewport().zoom;
      const radians = rotation * Math.PI / 180;
      return [[1,-1], [1,1], [-1,1], [-1,-1]].map(([sx, sy]) => {
        const point = pad => {
          const dx = sx * (width * zoom / 2 + pad), dy = sy * (height * zoom / 2 + pad);
          return { x: Math.round((left + width / 2 - zero.x) * zoom + Math.cos(radians)*dx - Math.sin(radians)*dy),
            y: Math.round((top + height / 2 - zero.y) * zoom + Math.sin(radians)*dx + Math.cos(radians)*dy) };
        };
        return { handle: point(0), outside: point(14) };
      });
    }, { width, height, rotation });
    for (const [i, corner] of corners.entries()) {
      const resize = await pointerCursor(page, corner.handle);
      assert.ok(resize.diameter > 0 && resize.fallback.endsWith("-resize"), "corner uses a resize cursor");
      const turn = await pointerCursor(page, corner.outside);
      assert.ok(turn.diameter > 0 && turn.fallback === "crosshair", "outside uses the curved cursor");
      const expected = (rotation + 360 + i * 90) % 360;
      assert.equal(turn.angle, expected, `rotation at corner ${i}, ${width}×${height} turned ${rotation}°`);
      assert.equal(resize.angle, (expected + 135) % 180, "diagonal resize follows the same corner");
      const pair = [turn.diameter, resize.diameter].map(span => Number(span.toFixed(2)));
      assert.ok(Math.abs(turn.diameter - resize.diameter) <= 1.5,
        `rotate / resize spans ${pair.join(" / ")} px at ${expected}°`);
      spans.push(pair);
      angles.push(turn.angle);
    }
    if (rotation === 0) {
      await page.evaluate(() => window.__vooEditor.selectExactly([]));
      const outside = corners[0].outside;
      await page.waitForFunction(({ x, y }) => !document.elementFromPoint(x, y)?.closest("[data-free-canvas-hits]"), outside);
      const cursor = await pointerCursor(page, outside);
      assert.equal(cursor.diameter, 0, "deselection releases the corner to the free canvas");
    }
    if (rotation === 42) {
      const start = corners[0].outside;
      const center = { x: (start.x + corners[2].outside.x) / 2, y: (start.y + corners[2].outside.y) / 2 };
      const radians = 21 * Math.PI / 180, dx = start.x - center.x, dy = start.y - center.y;
      const end = { x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians),
        y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians) };
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.keyboard.down("Shift");
      await page.mouse.move(end.x, end.y, { steps: 6 });
      const actual = await page.evaluate(() => window.__vooEditor.getNode("cursor-frame").rotation);
      assert.equal(actual, 60, "Shift snaps the dragged Frame");
      assert.equal((await readCursor(page, end)).angle, actual, "cursor follows the snapped Frame during the drag");
      await page.mouse.up();
      await page.keyboard.up("Shift");
    }
  }
  console.log("Frame corner rotation angles (NE, SE, SW, NW):", JSON.stringify(angles));
  console.log("Painted rotate / resize diameters (CSS px):", JSON.stringify(spans));
}
