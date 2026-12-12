# Offline app shell

The web editor can ship with a generated service worker that keeps the
application shell available after the first online visit. It is opt-in:

```bash
npm run build:offline   # VOO_OFFLINE_SHELL=1 npm run build
npm run preview        # serve the built app
```

A normal `npm run build` does not emit a worker and does not inject the
registration script into `index.html`. The implementation is
[scripts/offline-shell.mjs](../scripts/offline-shell.mjs), wired from
`vite.config.js`; the browser check is `tests/e2e/offline-app-shell.e2e.mjs`
(Chromium, WebKit and Firefox).

## What it caches

The build emits `sw.js` from the Vite asset manifest. On install it precaches
the complete built app manifest (every emitted JS/CSS chunk, `index.html` and
other hashed build assets) plus the public-directory files referenced by the
built HTML/CSS. Today those public boot files are the CSS `@font-face` fonts
and `voo-app-icon.png`; their contents are part of the build hash.

The cache is named `voo-shell-<build hash>`. The hash is deterministic over
the manifest and the precached public files, so a content change produces a
new cache name. On activation the worker deletes every older `voo-shell-*`
cache; unrelated Cache Storage buckets (for example downloaded model weights)
are left alone.

| Request | Strategy |
| :--- | :--- |
| Navigation or `index.html` | Network-first, bypassing the HTTP cache; falls back to the cached `index.html` when offline. |
| Hashed build assets | Cache-first from the precache. |
| Other same-origin `GET`s | Cache-first, filled on first use (runtime cache). |

Cross-origin requests and non-`GET` requests are not intercepted.

## Remaining runtime-cached assets

Files that are not referenced by the built HTML/CSS are not precached. They
are stored the first time the running app fetches them, in the same versioned
cache:

- CanvasKit and ONNX Runtime WASM/JS loaded lazily by the canvas and local AI.
- Model weights fetched by the model loader (they keep their own storage
  policy and are not part of the web build manifest).
- Community/template artwork, onboarding images, downloadable extension
  files and other `public/` assets reached only from a later UI path.
- Fonts or images first requested by a panel that has not been opened yet.

That means a cold offline start is guaranteed for the shell, but a feature
whose assets were never fetched online is not. Because the runtime rule is
generic for same-origin `GET`s, API-style responses without a static-file
path (for example `/health`) are cached on first use too; use a cross-origin
endpoint or a non-`GET` method for data that must stay live.

## Update prompt

A new build installs a new worker, which calls `skipWaiting()` and
`clientsClaim()` so it takes over immediately. The page listens for
`controllerchange` and, only when it was already controlled by an older
worker (not the first install), shows a bottom banner: **"A new version is
available."** with a **Reload** button. Nothing reloads automatically, so
unsaved work is not discarded; click Reload to load the new build. The old
cache has already been deleted when the banner appears, so reload promptly.

## Disabling it

- **Future builds:** use `npm run build` (or `VOO_OFFLINE_SHELL=0 npm run build`).
  No worker is emitted and no registration is injected.
- **An already-installed client:** redeploying without `sw.js` does not
  reliably remove a worker that is already registered. Unregister it and clear
  its caches from the page (or DevTools → Application → Service Workers and
  Cache Storage), then reload:

  ```js
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith("voo-shell-")).map((key) => caches.delete(key)));
  ```

## Scope and limits

- Service workers require a secure context: HTTPS or `localhost`.
- This is an app shell, not a full installable PWA: there is no web app
  manifest or install UI.
- The automated e2e covers the shell/update mechanics on a fixture in three
  engines; a Chromium smoke against the real built editor verifies that the
  editor top bar boots offline. Other engines, native desktop packaging and
  network/permission edge cases are not certified by that matrix.
