# Browser compatibility smoke

`tests/e2e/browser-compat.e2e.mjs` (npm: `test:e2e:browsers`) runs one minimal
real-interaction flow in every configured browser profile through the shared
`withEditorBrowser` fixture:

1. **open** — the fixture opens a 600×400 document over the MCP link;
2. **draw** — press `R` and drag a 200×140 rectangle on the artboard;
3. **select** — press `V` and click the rectangle;
4. **move** — drag it by +60/+40 and flush the transform;
5. **undo** — `Cmd+Z` (`Ctrl+Z` elsewhere) restores the original position;
6. **export-png** — title-bar Export (or the narrow-layout overflow menu),
   then the primary Export button, saving the downloaded PNG;
7. **import-fig** — title-bar Import, feeding
   `tests/fixtures/roundtrip/layout-1.fig` through the file chooser and
   waiting for its `Card` frame;
8. **export-svg** — reopen the export dialog, choose SVG, export and check
   the downloaded file has an `<svg>` root.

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

Playwright 1.64.1 on macOS (arm64), headless. `pass` means the step completed
with its real pointer/download assertions; errors are console and page errors
collected for the whole session.

| Profile | Browser | Engine | open | draw | select | move | undo | export PNG | import FIG | export SVG | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| desktop | Chromium | 156.0.8078.4 | pass | pass | pass | pass | pass | pass | pass | pass | 0 |
| desktop | WebKit | 27.2 | pass | pass | pass | pass | pass | pass | pass | pass | 0 |
| desktop | Firefox | 157.0 | pass | pass | pass | pass | pass | pass | pass | pass | 0 |
| mobile-390 | Chromium | 156.0.8078.4 | pass | pass | pass | pass | pass | pass | pass | pass | 0 |
| mobile-390 | WebKit | 27.2 | pass | pass | pass | pass | pass | pass | pass | pass | 0 |

No compatibility bug was found in either profile. One trivial gap was fixed:
SVG downloads start with an XML declaration, so the smoke matches the
`<svg>` root instead of requiring the file to start with it.

## Evidence and limits

Each run writes `<profile>-<browser>-drawn.png`,
`<profile>-<browser>-moved.png`, `<profile>-<browser>-export-dialog.png`,
`<profile>-<browser>-imported.png`, `<profile>-<browser>-export.png` and
`<profile>-<browser>-export.svg` to `visual-report/browser-compat/`
(gitignored; override with `VOO_BROWSER_COMPAT_OUTPUT_DIR`). The script exits
1 if any engine fails a step, printing the failing step and the collected
errors.

This is a smoke, not a certification: it covers one pointer-driven flow in
headless Playwright browser builds, not the native Electron/Tauri hosts, real
Safari/Firefox installs, real touch gestures (Playwright has no cross-browser
touch swipe), or every editor tool.
