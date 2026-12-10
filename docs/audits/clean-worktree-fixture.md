# Clean-worktree browser fixture startup

Date: 2026-12-10
Symptom: `page.waitForFunction` for `__vooStore.activeDocumentId && __vooEditor`
timed out after about 89s in a fresh worktree, four attempts in a row.

## Not the cause

- Not port residue: the fixture binds ephemeral ports for Vite and the CLI bridge.
- Not compile slowness alone: the timeout happens after `new_document`, and the
  same worktree serves the app quickly.

## Actual cause

With page errors surfaced, startup throws:

```
ReferenceError: Cannot access 'importNotice' before initialization
    at ImageEditor (src/canvas/components/image_editor.jsx)
```

`importNotice` is read by an effect dependency (or an earlier render branch)
before its `const [importNotice, setImportNotice] = useState(...)` declaration
executes. It is a render-order TDZ, not a fixture or network problem.

## Fix direction

Hoist the `importNotice` state declaration above every effect that reads it, or
remove it from the dependency array and read it through a ref. The main shared
worktree is being edited concurrently, so this audit did not overwrite
`image_editor.jsx`.

## Retest recipe

Run any `tests/e2e/*.e2e.mjs` in a fresh worktree after the fix; it should pass
the `new_document` wait without a retry.
