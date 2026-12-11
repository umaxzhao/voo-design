# Requirement: edit your own discussion reply

Status: not implemented. The discussion reply flow currently supports posting
and deleting only; there is no edit affordance, so this records the requirement
and the minimal design instead of shipping it inside an audit task.

## Current behaviour

- Replies are stored as comments under `voo.community.templateComments.v1`
  (`src/canvas/components/community_template_comments.js`).
- `addTemplateComment(templateId, { author, text })` appends and
  `deleteTemplateComment(templateId, commentId)` removes.
- Each rendered reply has a delete action with an inline confirmation, busy
  state, readable error and retry; nothing can change the reply text.

## Minimal design

1. Data: add `editTemplateComment(templateId, commentId, text)` next to the
   add/delete helpers. Keep `id`, `author` and `createdAt`, clamp to the
   existing 500-character limit, and set `editedAt: Date.now()`.
2. UI: on a reply authored by the current user, show an Edit button next to
   Delete. Clicking it replaces the reply paragraph with a labelled textarea
   (prefilled, `maxLength=500`) and Save / Cancel buttons.
3. Keys: `Ctrl/Cmd+Enter` saves, `Escape` cancels. Save also works by click.
4. States: Save is `aria-busy` and disabled while saving (`Saving…`); a failed
   save keeps the draft and shows `role="alert"` with Retry; a successful save
   restores the read view.
5. Focus: focus the textarea when editing opens; on save or cancel return focus
   to that reply's Edit button (on success the reply re-renders with the same
   id, so the button can be looked up again).
6. Parent wiring: pass `onEditComment(threadId, replyId, text)` from
   `CommunityTemplatesView`, updating `commentsByTemplate` like the delete
   handler does.

## Acceptance tests for the future change

- Unit: `editTemplateComment` keeps id/author/createdAt, trims/clamps text,
  records `editedAt`, and leaves other replies untouched.
- Unit/SSR: only own replies expose Edit; the textarea is labelled.
- E2E harness (390px): Escape cancels with focus return, a rejected save shows
  the alert with Retry and keeps the draft, a successful retry updates the text
  and returns focus, and axe reports no violations in edit, busy and error
  states.
