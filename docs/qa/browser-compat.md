# Browser compatibility smoke

`tests/e2e/browser-compat.e2e.mjs` (npm: `test:e2e:browsers`) runs one minimal
real-interaction flow in Chromium, WebKit and Firefox through the shared
`withEditorBrowser` fixture:

1. **open** — the fixture opens a 600×400 document over the MCP link;
2. **draw** — press `R` and drag a 200×140 rectangle on the artboard;
3. **select** — press `V` and click the rectangle;
4. **move** — drag it by +60/+40 and flush the transform;
5. **undo** — `Cmd+Z` (`Ctrl+Z` elsewhere) restores the original position;
6. **export** — title-bar Export, then the primary Export button, saving the
   downloaded PNG.

Run it with:

```sh
npx playwright install chromium firefox webkit   # first time only
npm run test:e2e:browsers
```

## Matrix

Playwright 1.64.1 on macOS (arm64), headless, 1440×900:

| Browser | Engine | Flow | Steps | Console/page errors | Screenshots |
| --- | --- | --- | --- | --- | --- |
| Chromium | 156.0.8078.4 | pass | 6/6 | 0 | 4 |
| WebKit | 27.2 | pass | 6/6 | 0 | 4 |
| Firefox | 157.0 | pass | 6/6 | 0 | 4 |

The flow result is driven by the six steps above; console errors and page
errors are collected separately for the whole session. No compatibility bug
was found in this run, so no fix or failing test was needed.

## Evidence and limits

Each run writes `<browser>-drawn.png`, `<browser>-moved.png`,
`<browser>-export-dialog.png` and `<browser>-export.png` to
`visual-report/browser-compat/` (gitignored; override with
`VOO_BROWSER_COMPAT_OUTPUT_DIR`). The script exits 1 if any engine fails a
step, printing the failing step and the collected errors.

This is a smoke, not a certification: it covers one pointer-driven flow in
headless Playwright browser builds, not the native Electron/Tauri hosts, real
Safari/Firefox installs, touch input, or every editor tool.
