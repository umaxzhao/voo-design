# FIG 与 PSD 还原度复测附录

配合[换机交接文档](fig-psd-handoff.md)使用。以下数据对应 VOO `ee14c130`。样本由上游公开提供。新机器可以从固定提交下载相同字节，所有命令均从 VOO 仓库根目录运行。

## 取同一批样本

```sh
export VOO_SAMPLES="$(mktemp -d)"
fig_revision=e0defef2298957b7f36f19d6a7847a37f3e8ac44
psd_revision=0008c80f2c663599358814b2f3a984a7f7681c76
fig_lfs="https://media.githubusercontent.com/media/open-pencil/open-pencil/$fig_revision/tests/fixtures"
fig_refs="https://raw.githubusercontent.com/open-pencil/open-pencil/$fig_revision/tests/fixtures"
psd_refs="https://raw.githubusercontent.com/psd-tools/psd-tools/$psd_revision/tests/psd_files"

for name in circle-text.fig gold-preview.fig; do
  curl -fsSL --max-time 60 "$fig_lfs/$name" -o "$VOO_SAMPLES/$name" || exit 1
done
for name in nested-binding-ownership-records.json nested-binding-ownership-figma.png nested-layout-scale.json nested-layout-scale-figma.png; do
  curl -fsSL --max-time 60 "$fig_refs/$name" -o "$VOO_SAMPLES/$name" || exit 1
done
for name in 0layers 1layer 2layers adjustment-mask clip-adjustment group mask-disabled mask semi-transparent-layers text vector-mask; do
  curl -fsSL --max-time 60 "$psd_refs/$name.psd" -o "$VOO_SAMPLES/$name.psd" || exit 1
done
```

两份 FIG 使用 Git LFS，实际文件分别为 155,324 和 550,091 字节。若下载结果只有约 130 字节，得到的是 LFS 指针，请使用上面的 `media` 地址。[OpenPencil 固定样本目录](https://github.com/open-pencil/open-pencil/tree/e0defef2298957b7f36f19d6a7847a37f3e8ac44/tests/fixtures) · [psd-tools 固定样本目录](https://github.com/psd-tools/psd-tools/tree/0008c80f2c663599358814b2f3a984a7f7681c76/tests/psd_files)

| 输入文件 | 文件 SHA-256 |
| --- | --- |
| `gold-preview.fig` | `8e54efe5f1e11a1bf3cce669a4de8e3fa42047f4325472da2d8cd3b152c2da33` |
| `circle-text.fig` | `23fd94a2593021ca996d96ebe33701aca0831936299f2b2da6819f3709f6136a` |
| `vector-mask.psd` | `e0dd21d3325a42cd81c6abc17a4fdc283101eca0ba306f852fe8bc167926d502` |
| `2layers.psd` | `406ddf7cbf5a1065b992b9c0d2a59be6290a371b90f23b9a04c0e6bbc94beb0c` |

## FIG 对照口径

1. 打开原始 FIG，在字体、图片均已加载后，按 1×、透明背景导出命名画板。Gold 取 `Preview Thumbnail`（1270×760）；Circle 取 `DomeSticker`（607×607）。
2. 从原始 FIG 的 ZIP 容器读取 `thumbnail.png`。用同一浏览器的 Canvas 2D 把刚导出的 PNG 缩到此图尺寸，逐像素取 RGBA 四个通道绝对差的最大值，统计大于 2 的数量。历史对照使用 Chrome 158.0.8127.37。不同浏览器的重采样和字体可能改变结果，跨版本先重跑基线。
3. 测“另存重开”时，从原稿另存为新的 FIG，在全新浏览器会话中打开副本。用原画板尺寸比较 VOO 保存前和重开的两个 1× PNG。Gold 的 9,623 个超阈值像素是这两个 1270×760 输出之间的差异。重开图与源缩略图比较则为 16,860 / 95,600。
4. 保留独立几何对照。将上游 JSON 的节点和 blob 写进本仓生成的 FIG 容器，按实例边界 8× 导出，直接与对应的 Figma PNG 比较。第一组用 `nested-binding-ownership-records.json` 的 `nodeChanges`，目标 `293733:8` 为 33.5×7，对应 268×56。第二组用 `nested-layout-scale.json` 的 `edited` 记录与 `blobs`，补上文档根 `0:0`，目标 `293726:2925` 为 37.5×7，对应 300×56。两组在基线均为零差异。[FIG 容器读写](../../src/canvas/figma/fig-file.js) · [实例几何回归](../../tests/unit/figma/figma-instance-derived-geometry.test.js)

## PSD 对照口径

1. 从原始 PSD 读取文件自带的合成图。给 `ag-psd` 单独的字节副本，编辑器始终打开原始字节。32 位 RGB 用 `round(255 × max(0, value)^(1/2.2))` 转为 8 位显示值并限幅，alpha 按线性 8 位换算；16 位取高 8 位。此处测显示还原度，原始通道精度另外比较文件字节。
2. VOO 按文档原尺寸导出 PNG。每个像素先比较 alpha，再把两个像素分别合成到纯黑、纯白底色上。记录全部可见通道的最大绝对差。输出三项指标：有任意可见差异的像素数、超过 2 级的像素数、最大差值。
3. 冷重开时，用新会话打开 VOO 另存的 PSD。与 VOO 保存前的 PNG 使用相同公式比较。11 份的基线都是 0。32 位原件在保持未编辑时另存，另行核对 SHA-256；改动后核对实际位深、原生图层和蒙版描述符。

| 同一批 PSD | 源合成图逐像素匹配 | 每个像素均在 2 级内 | 软件自身另存重开逐像素匹配 |
| --- | ---: | ---: | ---: |
| VOO `ee14c130` | 9/11 | 10/11 | 11/11 |
| PhotoCraft 0.23.1 | 8/11 | 9/11 | 11/11 |

如需复跑外部编辑器，使用 [PhotoCraft 0.23.1](https://github.com/storytold/photocraft/releases/tag/v0.23.1) 的 `photocraft-cli run --no-gpu input.psd --out opened.png`，分别将原件另存为 `saved.psd`，再由该文件输出 `reopened.png`。FIG 参照使用 [FigCraft 0.19.0](https://github.com/storytold/figcraft/releases/tag/v0.19.0) 的同名画板导出。两个工具的结果均按上文 VOO 使用的参考图与阈值计算。

## 可直接复算的浏览器示例

先执行上方下载命令，并在同一终端保留 `VOO_SAMPLES`。以下两段复用仓库已有的浏览器测试环境。每段都是一次性运行的文档示例。

<details>
<summary>复算两份 FIG 与原缩略图的差距，以及 Gold 整页冷重开差距</summary>

需要系统命令 `unzip`。默认使用 Playwright 安装的 Chromium；如需对照指定 Chrome，请把 `VOO_CHROME` 设为浏览器可执行文件的完整路径。在本次复测机器上，两种浏览器都完成了文件选择、另存 FIG 和用全新浏览器进程重开。

| 浏览器 | Circle 对缩略图 | Gold 对缩略图 | Gold 保存前对冷重开 |
| --- | ---: | ---: | ---: |
| Chrome 158.0.8127.37 | 16,893 | 17,450 | 9,623 |
| Playwright Chromium 156.0.8078.4 | 17,919 | 15,472 | 9,994 |

```sh
perl -e 'alarm shift; exec @ARGV' 240 node --input-type=module - <<'JS'
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const { chromium } = createRequire(resolve("package.json"))("playwright");
const { startEditorBrowserServer } = await import(pathToFileURL(resolve("tests/e2e/editor-browser-server.mjs")));
if (!process.env.VOO_SAMPLES) throw Error("Set VOO_SAMPLES to the directory containing both .fig files");
const server = await startEditorBrowserServer();
async function measure(name, bytes, reference, box, save = false, fullPage = false) {
  const browser = await chromium.launch({ executablePath: process.env.VOO_CHROME });
  try {
    const page = await browser.newPage();
    page.on("dialog", dialog => dialog.accept());
    await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await page.goto(server.origin + "/?voo-test=1");
    await page.getByTestId("editor-top-bar").waitFor();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("editor-top-bar").getByRole("button", { name: /⌘O.*Ctrl\+O/ }).click()]);
    await chooser.setFiles({ name, mimeType: "application/octet-stream", buffer: bytes });
    await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.length && document.querySelector("[data-open-guard]")?.getAttribute("data-open-guard") === "off");
    const result = await page.evaluate(async ({ reference, box, fullPage }) => {
      await document.fonts.ready;
      const engine = window.__vooEditor, doc = engine.getDocument();
      if (doc.width !== box.width || doc.height !== box.height || box.x || box.y) throw Error("Reference viewport mismatch");
      const { renderSelectionPng } = await import("/src/canvas/editor/editor_export_selection.js");
      const { dataUrl } = renderSelectionPng(doc, doc.nodes, box, { scale: 1, transparent: true }, { bitmapSourceOf: n => engine.getNodeBitmap(n), maskSourceOf: n => engine.getNodeMask(n) });
      const decode = async url => createImageBitmap(await (await fetch(url)).blob());
      const [ref, actual] = await Promise.all([decode(reference), decode(dataUrl)]);
      if (fullPage && (ref.width !== actual.width || ref.height !== actual.height)) throw Error("Saved size mismatch");
      const { width, height } = ref, ctx = new OffscreenCanvas(width, height).getContext("2d");
      const pixels = image => { ctx.clearRect(0, 0, width, height); ctx.drawImage(image, 0, 0, width, height); return ctx.getImageData(0, 0, width, height).data; };
      const a = pixels(ref), b = pixels(actual);
      let over2 = 0;
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(k => Math.abs(a[i+k] - b[i+k]) > 2)) over2++;
      return { width, height, over2, dataUrl };
    }, { reference, box, fullPage });
    console.log(name, fullPage ? "save/reopen" : "native thumbnail", result.over2, "/", result.width * result.height, browser.version());
    if (save) {
      const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate(async () => {
        const { saveVooProject } = await import("/src/canvas/store/project_io.js"), { useDesignStore } = await import("/src/store/design_store.js");
        const store = useDesignStore.getState(); await saveVooProject({ store, saveAs: true, enginesRef: { current: new Map([[store.editingNodeId, { engine: window.__vooEditor, ready: true }]]) } });
      })]);
      return { bytes: await readFile(await download.path()), png: result.dataUrl };
    }
  } finally { await browser.close(); }
}
try {
  for (const name of ["circle-text.fig", "gold-preview.fig"]) {
    const file = resolve(process.env.VOO_SAMPLES, name), member = key => execFileSync("unzip", ["-p", file, key], { timeout: 5000 });
    const box = JSON.parse(member("meta.json")).client_meta.render_coordinates, ref = "data:image/png;base64," + member("thumbnail.png").toString("base64");
    const saved = await measure(name, await readFile(file), ref, box, name === "gold-preview.fig");
    if (saved) await measure(name, saved.bytes, saved.png, box, false, true);
  }
} finally { await server.close(); }
JS
```

</details>

<details>
<summary>复算 PSD 原稿差异，输出像素数、最大差和第一个峰值坐标</summary>

示例指定了三个文件。移除 `2layers.psd vector-mask.psd clip-adjustment.psd` 三个参数即可测整个样本目录。字段 `exactDiff` 是有任意可见差异的像素数，`over2` 是超过 2 级的像素数。基线的 `(exactDiff, over2, max)` 分别为 `(812, 0, 1)`、`(525, 395, 31)` 和 `(0, 0, 0)`。

```sh
perl -e 'alarm shift; exec @ARGV' 300 node --input-type=module - 2layers.psd vector-mask.psd clip-adjustment.psd <<'JS'
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { readPsd, initializeCanvas } from "ag-psd";
import { withEditorBrowser } from "./tests/e2e/editor-browser-fixture.mjs";
initializeCanvas(() => null, (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }));
const dir = resolve(process.env.VOO_SAMPLES), names = process.argv.slice(2);
await withEditorBrowser(async ({ page: initial, origin }) => {
  for (const name of names.length ? names : readdirSync(dir).filter(n => /\.psd$/i.test(n)).sort()) {
    const bytes = readFileSync(resolve(dir, name));
    const { width, height, data } = readPsd(Buffer.from(bytes), { useImageData: true, skipThumbnail: true }).imageData;
    const display = (v, i) => Math.round(255 * (i % 4 === 3 ? v : Math.max(0, v) ** (1 / 2.2)));
    const rgba = data instanceof Float32Array ? Uint8ClampedArray.from(data, display) : data instanceof Uint16Array ? Uint8ClampedArray.from(data, v => v >>> 8) : data;
    const page = await initial.context().browser().newPage();
    await page.goto(origin + "/?voo-test=1");
    await page.getByTestId("editor-top-bar").waitFor();
    await page.evaluate(async ([filename, base64]) => {
      const { openVooProject } = await import("/src/canvas/store/project_io.js");
      const file = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], filename);
      const status = await openVooProject({ fileOrPath: file });
      if (!status.success) throw Error(JSON.stringify(status));
    }, [name, bytes.toString("base64")]);
    await page.locator('[data-testid="design-editor"] [data-open-guard="off"]').waitFor();
    const result = await page.evaluate(async ([name, width, height, base64]) => {
      await document.fonts.ready;
      const url = await window.__vooEditor.exportFullResPng(), bmp = await createImageBitmap(await (await fetch(url)).blob());
      if (bmp.width !== width || bmp.height !== height) throw Error("PSD dimensions changed");
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      ctx.drawImage(bmp, 0, 0); bmp.close();
      const actual = ctx.getImageData(0, 0, width, height).data, ref = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      let exactDiff = 0, over2 = 0, max = 0, peak = null;
      for (let i = 0; i < ref.length; i += 4) {
        const a = actual[i+3], b = ref[i+3]; let d = Math.abs(a-b);
        for (let c = 0; c < 3; c++) {
          const black = Math.round(actual[i+c]*a/255) - Math.round(ref[i+c]*b/255);
          d = Math.max(d, Math.abs(black), Math.abs(black-a+b));
        }
        if (d) exactDiff++; if (d > 2) over2++;
        if (d > max) { max = d; peak = [(i/4)%width, Math.floor(i/4/width)]; }
      }
      return { name, width, height, exactDiff, over2, max, peak };
    }, [name, width, height, Buffer.from(rgba).toString("base64")]);
    console.log(JSON.stringify(result));
    await page.close();
  }
}, { openDocument: false, mcpLink: false });
JS
```

</details>
