# VOO Design Skill reference

Reference for `VOO_DESIGN_SKILL_CONTENT` in `src/shared/voo_design_skill.js`, the universal
house aesthetic prompt injected into every agent turn (see `formatEnabledSkillsPrompt` in
`src/shared/agent_skills.js`).

## Current size

11,810 bytes / 134 lines (v4.6). The per-turn prompt (VOO Design + up to 3 selected skills)
is about 14 KB in the default install.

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
| 5. Frame safety (the #1 failure) | 1,017 |
| 6. Skeleton rules | 795 |
| 7. Format playbooks | 1,422 |
| 8. Signature moves (pick 2–3, rotate) | 802 |
| 9. Copy | 420 |
| 10. Self-audit before answering | 775 |

Each row counts UTF-8 bytes including the section's trailing newline, so the rows sum to
the 11,810-byte total.

## Redundancy notes

- Cross-check against every other default skill and every `docs/*.md` file (normalised,
  line by line): **0 duplicated lines**. The skill is not restating existing documentation.
- Remaining redundancy is internal: section 10 restates rules from sections 4–9, and the
  section 5 HTML skeleton repeats rules already given in prose.

## Externalisation / trim attempts (all reverted)

Candidates and measured outcome, using `tests/unit/canvas_agent_local_context.test.js`
(32K local-context compaction retry) as the regression check:

| Removed | New size | Regression test |
|---|---:|---|
| Section 10 self-audit + HTML example + compressed sections 7–8 | 10,067 B | fails (`seenLengths[2] < seenLengths[1]`, both 12135) |
| HTML skeleton example only | 11,287 B | fails |

The candidate sizes were recorded as JavaScript string lengths before the byte fix; they are
indicative sizes of the trimmed variants, not UTF-8 byte counts of the shipped skill.

The test is prompt-size sensitive: once the pruned base shrinks below a boundary, the retry
produces an identical prompt length. Any removal from the skill moves that boundary, so
shortening the skill is not safe under this check, regardless of how small the removed text is.

A same-prompt A/B on the local Qwen 4 model (2 styles, full vs 10,067 B) showed no visible
quality collapse, but two samples cannot prove no degradation, and the regression test is
the binding criterion. The content therefore stays inline at 11,810 B.

## Decision: how to reach the 9-10KB target

The context is 11,810 B against a 9-10 KiB target (9,216-10,240 B), i.e. 1,570 B over the
upper bound. Three options, with their cost and evidence:

| Option | Size | Cost | Evidence |
|---|---:|---|---|
| A. Keep 11,810 B | 11,810 B | Stays over target by 1,570 B; no functional risk. | Full suite green apart from unrelated upstream failures; no prompt change. |
| B. Externalise part of the content | 10,067 B candidate | The model no longer sees the removed guidance at generation time (docs are not injected). Every removal, even the 416 B HTML example, breaks the local-context regression. | Trim to 10,067 B: `canvas_agent_local_context` fails with `expected 12135 to be less than 12135`. Remove only the HTML example (11,287 B): same failure. Exact line duplication against docs/other skills: 0. |
| C. Accept the regression for a smaller context | 10,067 B (or less) | `trimMessagesForLocalContext` retry no longer shrinks an overflowing prompt; the test must be updated or the behaviour fixed. | A/B on Qwen 4, 2 styles, full vs 10,067 B: no visible quality collapse, but 2 samples cannot prove no degradation. |

Recommendation: A until the compaction retry is understood or fixed. B is the least
attractive: it loses guidance without fixing the underlying retry behaviour, and the only
measured effect is a regression. C becomes reasonable once the retry boundary is fixed and
the test can express the real contract (a smaller prompt on retry) instead of a fixed size.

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
- **Undo after removal** (not implemented): removing a skill is immediate and only announced;
  an undo would need to keep the removed entry and its external pack state for a few seconds
  and offer an Undo action in the notice.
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
