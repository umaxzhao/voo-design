# IndexedDB Blob/File audit

WebKit rejects `Blob`/`File` values in IndexedDB with
`UnknownError: Error preparing Blob/File data to be stored in object store`.
This audit covers every IndexedDB object store in the app and records what
each one writes. Structured-clone-safe payloads (strings, numbers, plain
objects, `ArrayBuffer` and typed arrays) are not affected; `FileSystemHandle`
is a separate feature that WebKit does not implement at all.

| Store | Module | What is written | Blob/File today | Result |
| --- | --- | --- | --- | --- |
| `assets` | `src/storage/db.js` (`putImage`) | Image `Blob`/`File`/data URL, now `ArrayBuffer` + MIME type; `Blob` rebuilt on read | **was yes** | **Fixed** (e84f7d04): bytes + type, legacy `blob` records still read |
| `documents` | `src/storage/db.js` (`saveDocument`) | Arbitrary document JSON | no Blob/File writer exists; the API has no callers | Audited, unused; would need the same codec if a caller ever stores binary |
| `drafts` | `src/canvas/store/draft_store.js` | `bytes` from `encodeVooBinary` (`Uint8Array`), name, timestamp | no | Safe: typed arrays clone in WebKit |
| `document_versions` | `src/canvas/store/version_store.js` | `vooFile` envelope (asset data URLs), preview data URL, counters | no | Safe: strings and plain JSON |
| `drafts` (crash recovery) | `src/shared/crash_recovery.js` | Structure-only document JSON serialized to text | no (explicitly never image bytes) | Safe |
| `models` | `src/canvas/editor/model_asset_loader.js` | Model `ArrayBuffer` bytes + metadata | no | Safe: already `ArrayBuffer`, read back as `Uint8Array` |
| `files` | `src/services/drivers/web_idb_driver.js` | Workspace record: `bytes` coerced to `Uint8Array`, preview data URL or null | no | Safe: typed arrays clone in WebKit |
| `trash` | `src/services/drivers/web_idb_driver.js` | Copies of the same workspace record on trash/restore/empty | no | Safe: same `Uint8Array` payload |
| `handles` | `src/services/drivers/fsa-handle-store.js` | `FileSystemDirectoryHandle` | no | Not applicable: handles are not Blob/File, and the File System Access API is unavailable in WebKit |
| Thumbnails | `src/canvas/store/image_thumbs.js` | In-memory thumbnail `Blob` | no IndexedDB write | Not applicable: thumbnails persist as data-URL strings inside the draft/version/workspace records above |

## Evidence

- `tests/unit/idb_asset_storage.test.js` runs the `assets` store against a
  minimal IndexedDB double that rejects `Blob` records exactly like WebKit.
  It proves a `Blob` is stored as an `ArrayBuffer` + MIME type, that reading
  rebuilds an equivalent `Blob`, and that a legacy record containing a raw
  `Blob` still loads.
- The WebKit rows in
  [browser-compat.md](browser-compat.md) import a real PSD and read its image
  assets back from IndexedDB in desktop and mobile WebKit, which is the
  end-to-end proof against the real engine.

No other store writes `Blob`/`File`, so no further conversion was needed. If
one starts to, reuse the bytes + metadata pattern from `src/storage/db.js`
and keep a reader for the legacy shape.
