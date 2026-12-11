import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createIndexedDbEncodedCache } = await import("/src/canvas/storyboard/storyboard_encoded_cache.js");
    const chunk = new EncodedVideoChunk({
      type: "key", timestamp: 0, duration: 1000, data: new Uint8Array([1, 2, 3]),
    });
    const meta = { decoderConfig: { codec: "vp09.00.10.08", codedWidth: 2, codedHeight: 2 } };

    // A fresh instance (as after an app restart) reads the interrupted export's segments.
    const first = createIndexedDbEncodedCache("resume-project");
    await first.set("shot-1", [{ chunk, meta }]);
    const second = createIndexedDbEncodedCache("resume-project");
    const resumedHas = await second.has("shot-1");
    const resumedChunks = await second.get("shot-1");
    const resumedBytes = resumedChunks?.[0]?.chunk?.byteLength ?? 0;

    // Clearing one project's cache must not delete another project's segments.
    const a = createIndexedDbEncodedCache("scope-a");
    const b = createIndexedDbEncodedCache("scope-b");
    await a.set("k", [{ chunk, meta }]);
    await b.set("k", [{ chunk, meta }]);
    await a.clear();
    const bSurvivedClear = await b.has("k");
    const aCleared = (await a.has("k")) === false;
    const bCount = await b.count();
    await b.delete("k");
    const bEmpty = (await b.count()) === 0;
    return { resumedHas, resumedBytes, bSurvivedClear, aCleared, bCount, bEmpty };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.resumedHas, true, "a new cache instance sees the interrupted export");
  assert.equal(result.resumedBytes, 3, "the encoded chunk is restored");
  assert.equal(result.aCleared, true);
  assert.equal(result.bSurvivedClear, true, "clearing one scope keeps the others");
  assert.equal(result.bCount, 1, "count is scoped");
  assert.equal(result.bEmpty, true);
});
