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

Summary: no cold-start offline support (plain evidence above), local file
opening works offline while the app is running.
