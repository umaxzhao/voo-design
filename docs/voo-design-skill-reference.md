# VOO Design Skill reference

Reference for `VOO_DESIGN_SKILL_CONTENT` in `src/shared/voo_design_skill.js`, the universal
house aesthetic prompt injected into every agent turn (see `formatEnabledSkillsPrompt` in
`src/shared/agent_skills.js`).

## Current size

10,165 bytes / 105 lines (v4.6). The per-turn prompt (VOO Design + up to 3 selected skills)
is about 12.4 KB in the default install.

## Section bytes

| Section | Bytes |
|---|---:|
| `# VOO Design Skill v4.6` | 25 |
| 0. Read the brief | 1,558 |
| 0.5 Clarify, or assume out loud | 972 |
| 1. Fonts and colors: only what exists | 792 |
| 2. One art direction, then obey it | 161 |
| 3. Reference → decompose → assign a medium | 1,582 |
| 4. Compose in layers, not framed photos | 1,489 |
| 5. Frame safety (the #1 failure) | 614 |
| 6. Skeleton rules | 795 |
| 7. Format playbooks | 1,274 |
| 8. Signature moves (pick 2–3, rotate) | 483 |
| 9. Copy | 420 |

Each row counts UTF-8 bytes including the section's trailing newline (the last section has
none), so the rows sum to the 10,165-byte total.

## Redundancy notes

- Cross-check against every other default skill and every `docs/*.md` file (normalised,
  line by line): **0 duplicated lines**. The skill is not restating existing documentation.
- The trim below removed the two internal repeats the earlier version carried: the HTML
  skeleton example in section 5 (its rules stay in prose) and section 10, which restated
  sections 4–9 as a checklist. Every remaining section states its rules once.

## Trim history

The current content is the trim from `0bdd533cd` (10,165 B), re-applied after the
local-context retry was fixed. The original revert (`af68b9128`) was caused by the retry,
not by the content:

| Variant | Size | `canvas_agent_local_context` |
|---|---:|---|
| Full content | 11,810 B | passes |
| Section 10 self-audit + HTML example + compressed sections 7–8 | 10,165 B | failed before `aae1eb74c` (`seenLengths[2] < seenLengths[1]`, both 12135); passes now |
| HTML skeleton example only | 11,287 B | failed before `aae1eb74c` |

`trimMessagesForLocalContext` used to cap the system prompt at a fixed 10K, so a pruned base
below that boundary made the retry repeat an identical prompt length. `aae1eb74c` caps the
system prompt to the remaining retry budget instead, so the retry shrinks any base and the
test now expresses the real contract (a smaller prompt on retry) rather than a fixed size.

A same-prompt A/B on the local Qwen 4 model (2 styles, full vs the trimmed text) showed no
visible quality collapse. Two samples cannot prove no degradation, so the regression test
and the full suite remain the binding evidence.

## Decision: within the 9-10KB target

The context is 10,165 B against a 9-10 KiB target (9,216-10,240 B), inside the budget with
75 B of headroom. Keeping it there is now enforced: `scripts/check-skills-list.mjs` fails
when `deltaToTarget` is non-zero, and `tests/unit/check_skills_list_cli.test.js` asserts the
same budget.

Reproduce the numbers: `node scripts/check-skills-list.mjs --context-size` prints the current
size and gap; `node scripts/check-skills-list.mjs --diff` prints what changed since the last
run (state in `node_modules/.cache/skills-check-last.json`, override with `SKILLS_CHECK_STATE`).

## `check-skills-list` JSON fields

`node scripts/check-skills-list.mjs --json` prints one object:

| Field | Meaning |
|---|---|
| `ok` | `true` when every check passed |
| `context.houseSkillBytes` | `VOO_DESIGN_SKILL_CONTENT` UTF-8 byte length (not JavaScript string length) |
| `context.houseSkillLines` | Line count of the house skill |
| `context.targetMin` / `targetMax` | 9-10 KiB bounds (9,216 / 10,240 bytes) |
| `context.deltaToTarget` | Bytes over the upper bound (positive) or under the lower bound (negative); `0` inside |
| `context.assembledChars` | Characters of the assembled per-turn prompt (house skill + up to 3 selected skills) for a sample query |
| `checks[]` | `{ name, ok, detail }` per check; `detail` is a short string or `null` |
| `failures[]` | Names of the failed checks |

Variants:

- `--context-size --json` → `{ "contextSize": <context object> }`.
- `--diff --json` → `{ "baseline": bool, "changes": [{ "name", "from", "to" }] }`; `from`/`to` are numbers for context fields, or `pass` / `fail` / `absent` / `removed` for checks. `baseline: true` means there was no previous run.
- The diff state lives in `node_modules/.cache/skills-check-last.json`; override with `SKILLS_CHECK_STATE`.

## Skills list: open requirements

- **Drag to reorder / pin** (not implemented): the list order is the source group
  (builtin → installed → external), then the catalog or stored order, then search
  relevance. Letting the user reorder or pin frequent skills needs a persisted order
  field, a drag handle and a keyboard alternative; it is a product decision, recorded
  here rather than built.
- **Recently used** (not implemented): there is no usage timestamp on stored skills.
- **Search history / recent searches** (implemented): a settled search that matched is
  stored in `agent.skillSearchHistory` (five at most, folded by the same word identity the
  filter uses) and shown under the empty field as Recent searches, with Clear history. The
  query itself stays component state; the list is what persists.
- **Search shortcut** (implemented): while the panel is open, Cmd/Ctrl+F stops the
  browser/global find, focuses the search field and selects its text; it yields while an IME
  is composing. The field is also reachable with Tab, and Escape clears it (the panel stays
  open).
- **Undo after removal** (implemented): removing a skill is immediate, but the notice
  keeps the removed entry, its index and the external pack state for a few seconds
  (`UNDO_REMOVE_MS`) and offers **Undo** (`agent.skills.undoRemove`). Restoring puts the
  row back at its old position and announces `agent.skills.removeUndone`.
- **Custom group order** (implemented): the order is stored in `agent.skillGroupOrder` and
  changed with the up/down buttons on each group header. Dragging the headers is an optional
  alternative only; the buttons already work from the keyboard.
- **External pack update** (implemented): each catalog pack has a `version`, the version the
  user last confirmed is stored beside the pack state, and the row compares them and offers a
  manual **Refresh** that records the installed version and reports the outcome (current /
  updated / failed). It never installs anything; the official command stays manual.

## Skill error codes

The UI never renders a raw code: every error is an i18n key passed to `t()`, so the
dictionary is the single source of the wording. The doc table maps a stable code to that key.

| Code | i18n key | When it happens |
|---|---|---|
| `storage_failed` | `agent.skills.storageFailed` | A write rejects (quota full or storage unavailable); the UI rolls back and offers retry |
| `duplicate_id` | `agent.skills.duplicateId` | Two stored skills share an id |
| `duplicate_name` | `agent.skills.duplicateName` | An edit renames a skill to another one's name |
| `invalid_skill` | `agent.skills.invalid` | Empty name/content or a malformed stored value |
| `invalid_frontmatter` | `agent.skills.importInvalid` | An imported SKILL.md cannot be parsed |
| `migrate_failed` | `agent.skills.migrateFailed` | A migration produced no body |
| `unknown_version` | `agent.skills.versionUnknown` | A SKILL.md version is unreadable |
| `unsupported_version` | `agent.skills.versionFuture` | A SKILL.md version is newer than this app |
| `name_too_long` | `agent.skills.nameTooLong` | A name is longer than 60 characters |
| `description_too_long` | `agent.skills.descriptionTooLong` | A description is longer than 160 characters |
| `pack_invalid_url` | `agent.skills.pack.invalidUrl` | A pack URL is not http(s) |
| `pack_unavailable` | `agent.skills.pack.unavailable` | No fetch implementation exists |
| `pack_timeout` | `agent.skills.pack.timeout` | A pack request timed out |
| `pack_not_found` | `agent.skills.pack.notFound` | A pack URL returned 404 |
| `pack_not_json` | `agent.skills.pack.notJson` | A pack URL did not return a JSON manifest |
| `pack_request_failed` | `agent.skills.pack.requestFailed` | Any other pack request failure |
