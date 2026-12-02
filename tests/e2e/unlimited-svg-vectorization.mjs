import assert from "node:assert/strict";

// A vLLM protocol fixture, with synthetic geometry; no live model or API credentials.
export async function verifyUnlimitedSvgVectorization(page, tool) {
  const endpoint = new URL("/vectorization-fixture/v1/chat/completions", page.url()).href;
  const calls = [];
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 400 400">
    <rect x="10" y="120" width="400" height="200" fill="#abcdef"/>
    <rect x="110" y="170" width="200" height="50" fill="#12ab67"/>
  </svg>`;
  const intercept = async route => {
    calls.push(route.request().postDataJSON());
    const mid = Math.floor(svg.length / 2);
    const stream = [svg.slice(0, mid), svg.slice(mid)].map((content, index) =>
      "data: " + JSON.stringify({ choices: [{ delta: { content }, finish_reason: index ? "stop" : null }] }) + "\n\n"
    ).join("") + "data: [DONE]\n\n";
    await route.fulfill({ contentType: "text/event-stream", body: stream });
  };
  await page.route(endpoint, intercept);
  try {
    const source = await page.evaluate(async endpoint => {
      const { saveStoredCustomProvider } = await import("/src/shared/custom_providers.js");
      saveStoredCustomProvider({
        id: "custom:unlimited-svg-fixture", name: "Unlimited SVG fixture", protocol: "openai",
        defaultBaseUrl: endpoint.slice(0, -"/chat/completions".length),
        models: [{ id: "Unlimited-SVG", label: "Unlimited-SVG" }],
      });
      const canvas = document.createElement("canvas");
      canvas.width = 80; canvas.height = 40;
      const context = canvas.getContext("2d");
      context.fillStyle = "#df2345";
      context.fillRect(40, 0, 40, 40);
      const editor = window.__vooEditor;
      const image = await editor.insertImage(canvas.toDataURL(), { x: 150, y: 120 });
      editor.selectExactly([image.id]);
      return editor.getNode(image.id);
    }, endpoint);
    const snapshot = () => page.evaluate(() => window.__vooEditor.serialise());
    const before = await snapshot();
    const invoke = args => tool("vectorize_image", { layerId: source.id, ...args });
    await invoke({ colors: 2, minArea: 4 });
    assert.equal(calls.length, 0, "Default local tracing must remain offline with a configured model");
    await tool("undo");
    assert.deepEqual(await snapshot(), before);

    await page.evaluate(id => window.__vooEditor.selectExactly([id]), source.id);
    await page.keyboard.press("Control+k");
    const palette = page.getByTestId("command-palette");
    await palette.getByRole("combobox").fill("Unlimited-SVG");
    await palette.getByRole("option").filter({ hasText: /Unlimited-SVG/i }).click();
    await page.waitForFunction(count => window.__vooEditor.getDocument().nodes.length > count, before.nodes.length);
    assert.equal(calls.length, 1, "The model method must POST to the configured v1 endpoint");
    const [request] = calls;
    assert.equal(request.model, "Unlimited-SVG");
    assert.equal(request.stream, true);
    assert.equal(request.max_tokens, 30000);
    const content = request.messages.find(message => message.role === "user").content;
    assert.equal(content.find(part => part.type === "text").text, "<image> SVG:");
    const data = content.find(part => part.type === "image_url").image_url.url;
    assert.match(data, /^data:image\/png;base64,/);
    const input = await page.evaluate(async data => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const pixel = (x, y) => [...context.getImageData(x, y, 1, 1).data];
      return [image.width, image.height, pixel(256, 511), pixel(256, 512), pixel(1792, 1535), pixel(1792, 1536)];
    }, data);
    const gray = [127, 127, 127, 255];
    assert.deepEqual(input, [2048, 2048, gray, [255, 255, 255, 255], [223, 35, 69, 255], gray]);

    const after = await snapshot();
    assert.deepEqual(after.nodes.find(node => node.id === source.id), before.nodes.find(node => node.id === source.id));
    const added = after.nodes.filter(node => !before.nodes.some(existing => existing.id === node.id));
    const { x, y, width, height } = source;
    const left = x + width + 40;
    const expected = [
      ["#abcdef", [left, y, width, height]],
      ["#12ab67", [left + width / 4, y + height / 4, width / 2, height / 4]],
    ];
    for (const [fill, bounds] of expected) {
      const rect = added.find(node => node.kind === "rect" && node.fill.toLowerCase() === fill);
      assert.ok(rect, `Editable rectangle with fill ${fill}`);
      assert.deepEqual([rect.x, rect.y, rect.width, rect.height], bounds);
    }
    await tool("undo");
    assert.deepEqual(await snapshot(), before, "One undo restores the complete document");

    svg = '<svg viewBox="0 0 10 10"><rect width="5" height="5"/><image href="/external-fixture.png"/></svg>';
    await assert.rejects(invoke({ method: "unlimited-svg" }));
    assert.equal(calls.length, 2);
    assert.deepEqual(await snapshot(), before, "Rejected model output cannot leave partial layers");
  } finally {
    await page.unroute(endpoint, intercept);
    await page.evaluate(async () => {
      const { deleteStoredCustomProvider } = await import("/src/shared/custom_providers.js");
      deleteStoredCustomProvider("custom:unlimited-svg-fixture");
    });
  }
}
