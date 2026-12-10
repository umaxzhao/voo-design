# VOO Design Skill reference

Reference for `VOO_DESIGN_SKILL_CONTENT` in `src/shared/voo_design_skill.js`, the universal
house aesthetic prompt injected into every agent turn (see `formatEnabledSkillsPrompt` in
`src/shared/agent_skills.js`).

## Current size

11,690 bytes / 134 lines (v4.6). The per-turn prompt (VOO Design + up to 3 selected skills)
is about 14 KB in the default install.

## Section bytes

| Section | Bytes |
|---|---:|
| `# VOO Design Skill v4.6` | 25 |
| 0. Read the brief | 1,515 |
| 0.5 Clarify, or assume out loud | 971 |
| 1. Fonts and colors: only what exists | 790 |
| 2. One art direction, then obey it | 161 |
| 3. Reference → decompose → assign a medium | 1,570 |
| 4. Compose in layers, not framed photos | 1,477 |
| 5. Frame safety (the #1 failure) | 1,013 |
| 6. Skeleton rules | 795 |
| 7. Format playbooks | 1,400 |
| 8. Signature moves (pick 2–3, rotate) | 790 |
| 9. Copy | 418 |
| 10. Self-audit before answering | 766 |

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

The test is prompt-size sensitive: once the pruned base shrinks below a boundary, the retry
produces an identical prompt length. Any removal from the skill moves that boundary, so
shortening the skill is not safe under this check, regardless of how small the removed text is.

A same-prompt A/B on the local Qwen 4 model (2 styles, full vs 10,067 B) showed no visible
quality collapse, but two samples cannot prove no degradation, and the regression test is
the binding criterion. The content therefore stays inline at 11,690 B.
