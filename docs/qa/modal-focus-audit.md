# Modal focus audit

Every true modal/dialog in `src/canvas` (native `<dialog>.showModal()`,
`aria-modal="true"`, or a full-screen overlay) checked for Tab containment and
focus restore. Non-modal `role="dialog"` popovers, menus and floating panels
(anchored popovers, font picker, comment thread/draft, design-bot dock, prompt
settings, outpaint overlay, image-editor floating panels) are excluded.

| # | Dialog component | File | Mechanism | Uses `useModalFocus` | Tab stays inside | Focus returns |
|---|---|---|---|---|---|---|
| 1 | SvgEditModal | `SvgEditModal.jsx` | custom overlay | **fixed: no -> yes** | yes | yes |
| 2 | ChromeExtensionGuideModal | `chrome_extension_guide_modal.jsx` | custom overlay | **fixed: no -> yes** | yes | yes |
| 3 | CrashRecoveryDialog | `crash_recovery_prompt.jsx` | custom overlay | **fixed: manual -> yes** | yes | yes |
| 4 | EditorIconPickerModal | `editor_icon_picker_modal.jsx` | custom overlay | **fixed: no -> yes** | yes | yes |
| 5 | ShortcutReferenceModal | `shortcut_reference_modal.jsx` | custom overlay | **fixed: no -> yes** | yes | yes |
| 6 | VariablesPanel | `editor_properties/variables_panel.jsx` | custom portal | **fixed: no -> yes** | yes | yes |
| 7 | OnboardingGuide | `onboarding/OnboardingGuide.jsx` | custom overlay | **fixed: no -> yes** | yes | yes |
| 8 | AiRepairDownloadDialog | `ai_repair_download_dialog.jsx` | custom overlay | yes | yes | yes |
| 9 | EditorCommandPalette | `editor_command_palette.jsx` | custom overlay | yes | yes | yes |
| 10 | EditorCodeExportDialog | `editor_code_export_dialog.jsx` | custom overlay | via `useExportDialogKeyboard` | yes | yes |
| 11 | EditorExportDialog | `editor_export_dialog.jsx` | custom overlay | via `useExportDialogKeyboard` | yes | yes |
| 12 | ImageTo3DModal | `image_to_3d_modal.jsx` | custom overlay | yes | yes | yes |
| 13 | Model3dPreviewModal | `model3d_preview_modal.jsx` | custom overlay | yes | yes | yes |
| 14 | SettingsDrawer | `settings_drawer.jsx` | custom drawer | yes | yes | yes |
| 15 | PresentationExportDialog | `presentation/presentation_export_dialog.jsx` | custom overlay | no (manual trap/restore) | yes | yes |
| 16 | PresentationViewer | `presentation/presentation_viewer.jsx` | custom overlay | no (manual trap/restore) | yes | yes |
| 17 | PresentationPageMenu edit dialog | `presentation/presentation_page_menu.jsx` | custom dialog | no (manual trap/restore) | yes | yes |
| 18 | EditorCommentsPanel (narrow) | `editor_comments_panel.jsx` | custom panel | no (`useDialogA11y`) | yes | yes |
| 19 | CommunityPostComposer | `community_post_composer.jsx` | native `<dialog>` | no (native) | yes | yes |
| 20 | StyleDialog | `community_styles_gallery.jsx` | native `<dialog>` + explicit return | no (native) | yes | yes |
| 21 | TemplateDialog | `community_templates_view.jsx` | native `<dialog>` | no (native) | yes | yes |
| 22 | FirstRunOnboarding | `first_run_onboarding.jsx` | native `<dialog>` | no (native) | yes | yes |
| 23 | WelcomeRenameModal | `welcome_dashboard/welcome_dialogs_and_shortcuts.jsx` | native + hook | yes | yes | yes |
| 24 | WelcomeEmptyTrashModal | `welcome_dashboard/welcome_dialogs_and_shortcuts.jsx` | native + hook | yes | yes | yes |

## Result

- 24 modal dialogs audited, **7 fixed** (#1-#7), 17 already had native or
  explicit trapping/restore.
- Tests: `tests/unit/modal_focus_coverage.test.js` asserts the hook and dialog
  ref for each fixed component; `tests/e2e/modal-focus.e2e.mjs` exercises the
  hook itself (initial focus, Tab wrap, Shift+Tab wrap, Escape, focus restore).
  Both suites passed twice.
