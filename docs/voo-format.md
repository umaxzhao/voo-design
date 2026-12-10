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
| 3 | this build, when a page shares the root node array | Same as 2, but the focused page's `sceneDoc.nodes` is stored **once** at `document.nodes` and restored by the decoder. |

Version 3 exists only to mark the shared-page-node header: a decoder that
knows versions 1–2 rejects it with “Invalid .voo file format” instead of
opening an empty focused page. Decoders that support 3 restore the page's
node reference from the document root when the page has no `nodes` key; old
files that carry their own page node arrays are unchanged. `VOO_FILE_VERSION`
stays 2 because the envelope shape did not change; `encodeVooBinary` bumps the
header to 3 only when it actually omits the duplicated array.
