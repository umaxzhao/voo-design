# Skills guide

Where to find it: **Settings → MCP & Skills → Skills** (`agent.skills.title`).
Everything here works in English and Chinese; the UI text comes from the i18n
dictionary, this page is the long form.

## Install, enable, edit

- The list shows three kinds of entries: built-in presets, installed skills and the
  external pack. Each row has a source badge (built-in / installed / installable).
- A preset toggle adds or removes it. Adding is idempotent: if a skill with the same
  name already exists, it is updated in place instead of duplicated.
- A row switch (`agent.skills.enabled`) turns one skill on or off; the change is saved
  immediately and survives a restart.
- Custom rows also offer **Edit** (name, description, instructions) and **Remove**.
  Remove asks for a second click (`agent.mcp.remove`) and can be cancelled with
  `Escape` or the cancel button. After a removal the notice offers **Undo**
  (`agent.skills.undoRemove`) for a few seconds; the row returns to its old position.
- If a write fails (`agent.skills.storageFailed`) the row rolls back to its stored
  value and the error line offers **Retry** (`agent.skills.retry`).

## Groups

- Rows are grouped by source in a fixed order: built-in, installed, external.
  Empty groups are hidden.
- Group headers are buttons with a count badge. `Enter` / `Space` collapses or expands
  a group, `Home` / `End` jumps to the first / last group header.
- The collapse state is remembered across restarts; a search temporarily expands
  matching groups without overwriting the remembered state.
- **Expand all / Collapse all** switches every group at once.

## Search

- Case-insensitive, multi-word: every word must appear somewhere (`swiss grid` matches
  “Swiss International Grid”).
- Chinese text matches as a substring; pinyin is **not** supported (`haibao` does not
  find 海报).
- Matches are highlighted, and results are ranked: exact name, then prefix, then name
  hit, then description-only.
- Settled searches that matched something are remembered (five at most) and shown as
  **Recent searches** (`agent.skills.recentSearches`) under the empty field; click one
  to run it again, or **Clear history** (`agent.skills.clearHistory`) to forget them all.
  Repeats are folded: case, accents, width and word order do not create a second entry.
- No results shows the empty state (`agent.skills.searchEmpty`) with **Clear filters**
  (`agent.skills.clearFilters`) and **Show all sources** (`agent.skills.showAllSources`);
  `Escape` clears the search and returns focus to the field.
- `Cmd/Ctrl+F` focuses the search field (and selects its text) from anywhere in the
  panel; it does nothing while the field is hidden and yields to IME composition.

## Import and export

- **Import .md** (`agent.skills.importMd`) reads a SKILL.md (frontmatter `name` /
  `description` / `version`, then the body). A file that cannot be read shows
  `agent.skills.importInvalid`.
- If the name already exists, you choose **Overwrite** (`agent.skills.overwrite`) or
  **Skip** (`agent.skills.skip`); the prompt is `agent.skills.importDuplicate`.
- After a successful import the new row is scrolled into view and highlighted.
- **Export .md** (`agent.skills.export`) writes the skill back as a SKILL.md with the
  current `version:`. File names are sanitised and disambiguated when two skills share
  a name, and a numbered name never shadows another skill's own file name (`Same`
  next to `same-1` exports as `same-2.md`); the export is confirmed next to the
  buttons (`agent.skills.exported`).
- Older files are migrated on import. A file with an unreadable or newer version is
  still imported, with a notice (`agent.skills.versionUnknown` / `versionFuture`);
  a file that cannot be migrated is rejected (`agent.skills.migrateFailed`).

## External pack

- External packs are installed **manually**: the app shows the official command and
  never runs it for you (`agent.skills.externalNoAuto`).
- **Install** records a pending request (`agent.skills.installPending`) that survives a
  restart; **Cancel** clears it and leaves nothing half-finished.
- Once the pack's skill is installed, the row switches to the installed state and the
  pending request is reconciled away.
- When a newer pack version is known, the row shows the version comparison and a
  **Refresh** button (`agent.skills.refreshPack`). Refresh records the version you just
  installed and reports the outcome (`agent.skills.packCurrent` / `packUpdated` /
  `packUpdateFailed`); it never installs anything itself.

## Known limits

- No pinyin or fuzzy search, no drag-to-reorder or pinning.
- Long lists render 100 rows per page with a **Show more** button.
- The house skill context is 10,165 B, inside the 9-10 KiB target; see
  `voo-design-skill-reference.md` for the budget and the trim evidence.
