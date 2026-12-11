# Offline behaviour

Question: with the network disabled, can the web editor reload and still open
a local document?

**No offline app shell exists.** The editor registers **no service worker**
(`navigator.serviceWorker.getRegistrations()` is empty in Chromium, WebKit and
Firefox) and has **no Cache Storage entries** (`caches.keys()` is `[]`), and
the repository contains no service-worker or web-manifest file. A cold reload
with the network disabled therefore has nothing to serve the app from.

Recorded by `tests/e2e/offline-behaviour.e2e.mjs` (`offline-behaviour` suite),
Playwright 1.64.1 on macOS, two identical runs:

| Browser | Service workers | App-shell caches | Offline reload | Local document while offline |
| --- | --- | --- | --- | --- |
| Chromium | 0 | none | blocked: `net::ERR_INTERNET_DISCONNECTED` | pass (PSD, 5 nodes) |
| WebKit | 0 | none | blocked: "WebKit encountered an internal error" | pass (PSD, 5 nodes) |
| Firefox | 0 | none | booted: true | pass (PSD, 5 nodes) |

Firefox reloaded from its ordinary HTTP cache in this harness and the editor
booted; that is browser cache behaviour, not application offline support, and
it is not something the app can rely on (there is no service worker to control
it, and Chromium/WebKit both failed). The error messages above are the
readable failures the browser reports; there is no app-level offline screen.

Opening a **local document** works while offline once the editor is already
loaded: the file chooser reads the PSD from disk, and the import completes
with no network. The test warms the lazy import graph online first, because in
the Vite dev harness a never-requested module chunk cannot be fetched offline
- a harness artifact, not an app limitation. In a deployed build, the same
caveat applies to chunks that were not loaded before going offline.

Summary: the default build has no cold-start offline support (plain evidence
above), while local file opening works offline once the app is running. An
opt-in app shell exists behind `VITE_OFFLINE_SHELL=1` (below).

## Opt-in offline app shell

A minimal app shell is available behind a build flag, off by default:
`VITE_OFFLINE_SHELL=1`. It is deliberately small and reversible (delete the
plugin registration or unset the flag and the worker is not emitted or
registered).

- `scripts/offline-shell.mjs` runs after the build output is complete and
  emits `sw.js` from the final asset manifest (Vite chunks plus copied public
  fonts/WASM/icons; optional community/template/model content is excluded).
- The version is a hash of the manifest plus `index.html` (and an optional
  `VOO_OFFLINE_BUILD_ID` salt used by tests). The cache is
  `voo-shell-<version>`: a new build gets a new cache and `activate` deletes
  every older `voo-shell-*` cache, so there is no stale-forever deploy.
- Hashed assets are cache-first; navigations (`index.html`) are network-first
  with a cache fallback.
- `skipWaiting()` + `clients.claim()` take over immediately, and the page
  (`src/shared/offline_shell.js` + `offline_shell_prompt.js`) shows a reload
  prompt on `controllerchange` when it had a controller at load, instead of
  silently running old code.

`tests/e2e/offline-shell.e2e.mjs` (`npm run test:e2e:offline-shell`) builds the
real editor twice, serves the output, visits once online, cold-reloads
offline, publishes the second build on the same origin, and verifies the
update prompt plus cache replacement. Two consecutive runs passed in both
Chromium and WebKit:

| Browser | SW controller | Cold offline reload | Update prompt | Cache replaced |
| --- | --- | --- | --- | --- |
| Chromium | yes | pass | pass | pass |
| WebKit | yes | pass | pass | pass |
