# Browser compatibility smoke

`tests/e2e/browser-compat.e2e.mjs` (npm: `test:e2e:browsers`) runs one minimal
real-interaction flow in every configured browser profile through the shared
`withEditorBrowser` fixture:

1. **open** — the fixture opens a 600×400 document over the MCP link;
2. **draw** — press `R` and drag a 200×140 rectangle on the artboard;
3. **select** — press `V` and click the rectangle;
4. **move** — drag it by +60/+40 and flush the transform;
5. **undo** — `Cmd+Z` (`Ctrl+Z` elsewhere) restores the original position;
6. **export** — title-bar Export (or the narrow-layout overflow menu), then
   the primary Export button, saving the downloaded PNG.

Profiles:

- **desktop** — 1440×900 in Chromium, WebKit and Firefox;
- **mobile-390** — 390×844 with `isMobile` and `hasTouch` in Chromium and
  WebKit (mobile Safari emulation).

Run it with:

```sh
npx playwright install chromium firefox webkit   # first time only
npm run test:e2e:browsers
```

## Matrix

Playwright 1.64.1 on macOS (arm64), headless:

### Desktop (1440×900)

| Browser | Engine | Flow | Console/page errors | Screenshots |
| --- | --- | --- | --- | --- |
| Chromium | 156.0.8078.4 | pass | 0 | 4 |
| WebKit | 27.2 | pass | 0 | 4 |
| Firefox | 157.0 | pass | 0 | 4 |

### Mobile (390×844, touch)

| Browser | Engine | open | draw | select | move | undo | export | Console errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chromium | 156.0.8078.4 | pass | pass | pass | pass | pass | pass | 0 |
| WebKit | 27.2 | pass | pass | pass | pass | pass | pass | 0 |

No compatibility bug was found in either profile, so no fix or failing test
was needed. The flow result is driven by the six steps; console errors and
page errors are collected separately for the whole session.

## Evidence and limits

Each run writes `<profile>-<browser>-drawn.png`,
`<profile>-<browser>-moved.png`, `<profile>-<browser>-export-dialog.png` and
`<profile>-<browser>-export.png` to `visual-report/browser-compat/`
(gitignored; override with `VOO_BROWSER_COMPAT_OUTPUT_DIR`). The script exits
1 if any engine fails a step, printing the failing step and the collected
errors.

This is a smoke, not a certification: it covers one pointer-driven flow in
headless Playwright browser builds, not the native Electron/Tauri hosts, real
Safari/Firefox installs, real touch gestures (Playwright has no cross-browser
touch swipe), or every editor tool.
