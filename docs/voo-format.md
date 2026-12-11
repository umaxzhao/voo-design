# `.voo` file format

A `.voo` file is one editor document plus the image bytes its layers reference.
It is written as JSON (legacy) or as the binary container below (current).

## Binary container

| Field | Size | Value |
| --- | --- | --- |
| magic | 8 bytes | `VOOBIN01` |
| header length | u32 LE | byte length of the JSON header |
| header | UTF-8 JSON | the envelope, with the asset map replaced by `assetIndex` (`{ offset, length, mime }`) |
| payload | variable | each asset's raw bytes back to back |

The envelope carries `format: "voo-editor"`, `version`, `kind`
(`design` / `clip` / `model3d`), `document` and `assets`
(v1 files used `images` instead).

## Envelope versions

| Version | Written by | Changes |
| --- | --- | --- |
| 1 | early 1.0 builds (tagged `"voo"`) | `images` asset map; single document. |
| 2 | current default | `kind` is required; `assets` map; multi-page `document.pages`. |
| 3 | builds that share the focused page's node array | Same as 2, but the focused page's `sceneDoc.nodes` is stored **once** at `document.nodes` and restored by the decoder. |

Version 3 exists only to mark the shared-page-node header: a decoder that
knows versions 1–2 rejects it with "Invalid .voo file format" instead of
opening an empty focused page. Decoders that support 3 restore the page's node
reference from the document root when the page has no `nodes` key; old files
that carry their own page node arrays are unchanged. `VOO_FILE_VERSION` stays 2
because the envelope shape did not change; the encoder bumps the header to 3
only when it actually omits the duplicated array. This worktree's build reads
versions 1–2; the shared-page-node decoder reads 1–3.

## Document markers

- `adjustmentsOmitted` (optional, per document): an array of node indices whose
  nodes never had an `adjustments` field. When it is present, every other node
  missing `adjustments` had its neutral default tree omitted by the encoder;
  `decodeVooBinary` restores the shared neutral tree and removes the marker.
  Decoders that do not know it ignore the extra field, and
  `deserialiseDocument` fills the default through `normalizeAdjustments`. The
  envelope version stays 2 because the shape did not change.
- Draft markers (outside the file): recent-file entries for unsaved documents
  have `path: null` and `isDraft: true`. Draft copies live in IndexedDB
  (`voo-unsaved-drafts`), crash drafts in `voo-crash-recovery` (or under
  `voo.crashDraft.<id>` in localStorage). A draft copy is the same `.voo`
  payload, so the same version and `adjustmentsOmitted` rules apply; crash
  drafts are plain JSON documents and carry neither.

## Compatibility matrix

"Old app" means a build before `adjustmentsOmitted` existed (it reads versions
1–2 and normalises the node list on open). "New app" means this build.

| File opened | Project save `.voo` (binary or JSON) | Crash draft (JSON snapshot) |
| --- | --- | --- |
| old app / new file | ✓ marker ignored; `deserialiseDocument` fills the neutral adjustments | ✓ no marker is written to crash drafts |
| new app / old file | ✓ explicit adjustments are left untouched | ✓ |
| new app / new file | ✓ | ✓ |

Notes:

- A version-3 project save is the exception: apps that only know versions 1–2
  (including this build and older apps) reject it, so it needs a v3-capable
  build. This build never writes version 3, so the "new file" rows above are
  version 2.
- The matrix also covers autosave draft copies, which are project-save payloads
  stored in the draft database: the same `adjustmentsOmitted` marker and the
  same old/new app rules apply.
- Saved bytes do change when adjustments are omitted; the decoded document does
  not. Compare documents after decode, not raw file hashes.
