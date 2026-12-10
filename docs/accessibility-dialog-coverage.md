# Accessibility dialog coverage

Dialogs that were listed as unreachable in the audit table, with their real
entries and what was measured (1440x1000, dark theme, axe 4.10.2).

| Dialog | Entry in source | Reachable | axe | Keyboard |
|---|---|---|---|---|
| Design System delete confirmation | `settings_design_systems.jsx:359` (`confirmDelete`) -> `design_system_actions.jsx:82`; needs a non-built-in system, so Duplicate a built-in first | Yes | `color-contrast` 2 nodes on the confirm buttons + `meta-viewport` | Tab reaches "Confirm delete" and "Cancel"; Escape closes it but focus lands on `body` |
| Reset settings confirmation | Not found in `src`: the only reset is the inline `editor.props.resetAllOverrides` button (`instance_section.jsx:178`), with no confirmation | No (does not exist) | - | - |

Notes:

- `meta-viewport` is the known product decision (the editor keeps zoom disabled).
- The "In use" badge contrast (`design_system_cards.jsx` `BADGE_CLASS`, 4.24:1)
  was raised from `neutral-400` to `neutral-300` in the same pass.
- Remaining: the two confirm-button contrast nodes and the focus return after
  Escape in the delete confirmation.
