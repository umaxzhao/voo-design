# r8 acceptance package: sealing checklist

Status: **not sealed**. This is the gap list for the r8 acceptance owner; it
does not seal anything and does not copy the evidence into the repository.

## Audit (2026-12-11)

Read-only re-audit of `C:\Data\deliverables\tauri-r8-acceptance` (9 files).
Current hashes: `SUMMARY.md d17608f3...`, `storyboard-agent.json 75e5873f...`,
`.mp4 e39542f8...`, `.srt 202a0803...`. The gaps below still apply unchanged:
no MANIFEST, three different installer identities (24,762,274 B
`2F84EDED...` in SUMMARY, `1EEA5FE6...` later, 24,766,276 B `3e71cafa...` on
disk), report hashes differing from the sealed r7 manifest, and mojibake in
`storyboard-agent.json.instruction`.

Source: `C:\Data\deliverables\tauri-r8-acceptance` (Windows host), inspected
read-only on 2026-12-10. The repository has no `reports/r8` directory; the
sealed package is still r7.

## Current inventory (9 files, no manifest)

| File | SHA-256 |
| --- | --- |
| `SUMMARY.md` | `d17608f3…1ce71a` |
| `AGENT-QUEUE-DISCONNECT.md` | `51e83f33…8b3640` |
| `TAURI-PERF.md` | `e3d19af6…e284cf` |
| `TAURI-PERF.b64` | `af92c67f…fd90e0` |
| `_append.b64` | `d8d7c3cf…033a39` |
| `console.log` | `d3132f5e…ae3bd1a` |
| `storyboard-agent.json` | `75e5873f…0549bf` |
| `storyboard-agent.mp4` | `e39542f8…d933c3` |
| `storyboard-agent.srt` | `202a0803…207897e1` |

## Blocking gaps (must be resolved before sealing)

1. **No `MANIFEST.sha256`.** No hash list and no seal record for any of the nine
   files.
2. **Installer identity is inconsistent.** `SUMMARY.md` states the final
   installer as `VOO Create_1.0.0-beta.16_x64-setup.exe`, **24,762,274 B**,
   SHA-256 `2F84EDED…0DB79`, later says a newer one supersedes it with
   `1EEA5FE6…CFBD4`, while the file actually present at
   `C:\Data\voo_r8\src-tauri\target\release\bundle\nsis\` is **24,766,276 B**,
   SHA-256 `3e71cafa…2e154`. Three different identities: the report must name
   one canonical installer and match the bytes on disk.
3. **Report hashes do not match the r7 package manifest.** The same-named
   artifacts differ from the sealed r7 entries:
   `storyboard-agent.json` `75e5873f…` vs r7 `f54fbcf7…`;
   `.mp4` `e39542f8…` vs r7 `0aa8c0ca…`;
   `.srt` `202a0803…` vs r7 `a26f9633…`. Either this is a separate r8 package
   (then it needs its own manifest) or the r7 manifest is stale (then it must
   be resealed); this decision is the owner's.
4. **Corrupted text encoding.** `storyboard-agent.json.instruction` and the
   `console.log` JSON are mojibake (UTF-8 Chinese decoded as GBK), e.g.
   `鎶婄浜岄暅澶寸缉鐭…`. Evidence should be repaired or accompanied by the
   original bytes before sealing.
5. **No revision binding.** `SUMMARY.md` names a portable deployment
   (`C:\Data\tauri_r8_app`) and an installer built from `C:\Data\voo_r8`, but no
   git revision. The r7 package records source revisions; r8 must too.
6. **No verifier.** There is no r8 equivalent of `verify-acceptance-report.mjs`
   or `package-check.mjs`; the report schema is unvalidated.

## Structural gaps

- No `README.md` / `HANDOFF.md` scoping what r8 covers.
- No `status.json`, no `ACCEPTANCE.md` summary.
- No package directory in the repository (`deliverables/…/reports/r8`).
- Auxiliary files are not classified (see below).

## Auxiliary file classification needed

| File | Content observed | Suggested class |
| --- | --- | --- |
| `TAURI-PERF.md` | Tauri r8 Windows performance profile (P0 jank) | human-readable evidence |
| `TAURI-PERF.b64` | base64 of a markdown performance profile | duplicate encoding of evidence |
| `_append.b64` | base64 of a "Performance P0 (153 layers)" section quoting the installer | fragment, not a standalone artifact |
| `console.log` | UTF-16LE JSON console dump of the model session | process log, not acceptance evidence |
| `AGENT-QUEUE-DISCONNECT.md` | queue chip / canvas disconnect notes; "排队 N" never observed | partial evidence |

## Scope that must be carried into any sealed record

From `SUMMARY.md` and `AGENT-QUEUE-DISCONNECT.md`:

- design generation: **NOT COMPLETED** (design-bot composer unavailable);
- install / upgrade / crash recovery: **PARTIAL** (silent install/upgrade not
  re-run with the final build);
- queue chip: `等待中`→`生成中` observed with 0 mismatches over 21 samples, but
  `排队 N` was never observed;
- CDP-attached editor reported 0 nodes for the whole poster run, so layer-count
  and before/after consistency are unmeasured.

## Suggested sealing sequence (for the owner)

1. Choose the canonical installer and copy the exact bytes; update
   `SUMMARY.md` to its size and SHA-256.
2. Fix or annotate the mojibake instruction.
3. Classify/remove the auxiliary files, keep the evidence set minimal.
4. Record the source revision and the build command.
5. Run an r8 verifier (or the r7 verifier if the schema matches).
6. Generate `MANIFEST.sha256` over the final set, then commit the package under
   `deliverables/windows-storyboard-acceptance/reports/r8/` with a
   `status.json` that states the partial scope above.
