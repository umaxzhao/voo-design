import assert from "node:assert/strict";

export async function checkRotatedFrameTitle(page) {
  const id = "label-frame-b";
  const label = page.locator(`[data-testid="editor-canvas-frame-label"][data-frame-id="${id}"]`);
  for (const [rotation, zoom] of [[42, 1], [-33, 0.75], [90, 1.5], [0, 1]]) {
    const geometry = await page.evaluate(async ({ id, rotation, zoom }) => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      const editor = window.__vooEditor;
      editor.updateNode(id, { rotation });
      editor.selectExactly([]);
      useDesignStore.setState({ editorCamera: { zoom, panX: 250, panY: 170 } });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { x, y, width, height } = editor.getNode(id);
      const zero = editor.toDocPoint(0, 0);
      return { cx: (x + width / 2 - zero.x) * zoom, cy: (y + height / 2 - zero.y) * zoom,
        width: width * zoom, height: height * zoom };
    }, { id, rotation, zoom });

    const icon = await label.locator("svg").boundingBox();
    const text = await label.locator("span").boundingBox();
    const angle = rotation * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const iconCenter = { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 };
    const textCenter = { x: text.x + text.width / 2, y: text.y + text.height / 2 };
    // The 12px icon begins at the top-left corner, with its centre 14px above the edge.
    const dx = -geometry.width / 2 + 6, dy = -geometry.height / 2 - 14;
    const error = Math.hypot(iconCenter.x - (geometry.cx + dx * cos - dy * sin),
      iconCenter.y - (geometry.cy + dx * sin + dy * cos));
    assert.ok(error < 2, `Frame title anchor at ${rotation}° and ${zoom}× is off by ${error}px`);
    const baseline = Math.atan2(textCenter.y - iconCenter.y, textCenter.x - iconCenter.x);
    assert.ok(Math.abs(baseline - angle) < 0.02, `Frame title baseline follows ${rotation}°`);
    await page.mouse.click(textCenter.x, textCenter.y);
    assert.deepEqual(await page.evaluate(() => window.__vooEditor.getSelectedIds()), [id]);
  }
}
