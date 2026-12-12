# Accessibility dialog coverage

Audited dialogs and overlays. `axe` means axe-core WCAG 2A/2AA on the dialog element.

| Dialog / overlay | Entry | Reachable | axe | Keyboard |
| --- | --- | --- | --- | --- |
| `community-style-dialog` | VOO Create → Community → Design Styles → style card | Yes | 0 violations | Escape closes; focus returns to the card |
| Settings drawer | Settings button | Yes | Not run | Focus trap held (0 escapes); Escape returns to `Settings` |
| Import | Import button | Yes (native chooser) | n/a | The button opens the OS file chooser, not an in-app dialog; axe cannot audit native chrome |
| Export dialog | Export button | Yes | Not run | Focus trap held; Escape returns to `Export` |
| Command palette | Cmd/Ctrl+K | Yes | Not run | Focus trap held; exact return verified from the stable `editor-pages` trigger; a transient opener falls back to the stage |
| Skill removal confirmation (inline) | Settings → MCP & Skills → Skills → Remove | Yes | 0 violations | First click focuses Cancel; Cancel returns to Remove; Confirm moves focus to the next item/panel and announces via `aria-live` |
| Design-system delete confirmation | Settings → Design Systems → a non-built-in system | No | Not run | Needs a non-built-in design system; a fresh profile has none |
| Empty Trash confirmation | Trash → Empty trash | No | Not run | Needs a file in the trash; the workspace API that seeds it exists only in the Tauri shell |
| Unsaved-changes exit prompt | Close a dirty document | No | Not run | Dead UI: `setExitPrompt(true)` is never called |
| Folder delete | Welcome folder menu | Yes | n/a | Native `window.confirm`, not audit-able with axe |

## Known gaps

- Experimental, unverified changes are stashed as `wip dialog audits`: a Design System delete-confirm axe draft and an Empty Trash axe draft.

- `afterFirstClick` in the skill removal test focuses Cancel by design; the delete button itself is gone at that point.
- The design-system and trash confirmations need a seeded workspace, which the browser harness does not provide.
- The unsaved-changes prompt needs a product decision: reconnect it or remove it.

## Dialog reachability follow-up

Dialogs that were listed as unreachable in the audit table, with their real
entries and what was measured (1440x1000, dark theme, axe 4.10.2).

| Dialog | Entry in source | Reachable | axe | Keyboard |
|---|---|---|---|---|
| Design System delete confirmation | `settings_design_systems.jsx:359` (`confirmDelete`) -> `design_system_actions.jsx:82`; needs a non-built-in system, so Duplicate a built-in first | Yes | `color-contrast` 2 nodes on the confirm buttons + `meta-viewport` | Opening the row focuses Cancel; Escape cancels only the confirmation and returns focus to Delete; confirming moves focus to the selected system tab (verified by `design-system-delete-focus`) |
| Reset settings confirmation | Not found in `src`: the only reset is the inline `editor.props.resetAllOverrides` button (`instance_section.jsx:178`), with no confirmation | No (does not exist) | - | - |

Notes:

- `meta-viewport` is the known product decision (the editor keeps zoom disabled).
- The inline rename row in the Design systems tab returns focus to Rename on cancel and on submit (`design-system-delete-focus`).
- The "In use" badge contrast (`design_system_cards.jsx` `BADGE_CLASS`, 4.24:1)
  was raised from `neutral-400` to `neutral-300` in the same pass.
- The two confirm-button contrast nodes were fixed in
  `design_system_actions.jsx`: the action buttons keep the system's own text
  colour only when it clears AA, otherwise they fall back to black or white
  (`readableActionText`, covered by
  `tests/unit/design_system_actions_contrast.test.jsx`). The axe re-run in
  `tests/e2e/design-system-delete-focus.e2e.mjs` now reports 0 `color-contrast`
  violations in the actions row.
