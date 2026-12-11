import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { workspaceStorage } = await import("/src/services/workspace_storage.js");
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const stamp = Date.now();
    const name = `Conflict-${stamp}.voo`;
    const other = `Conflict-Other-${stamp}.voo`;

    // Overwrite: writing the same name keeps one entry with the new bytes.
    const first = await workspaceStorage.writeFileBytes(name, enc.encode("one"));
    const second = await workspaceStorage.writeFileBytes(name, enc.encode("two"));
    const overwritten = dec.decode(await workspaceStorage.readFileBytes(second.id));

    // Save as: a different name is a separate entry.
    const savedAs = await workspaceStorage.writeFileBytes(other, enc.encode("other"));
    const saveAsSeparate = savedAs.id !== second.id;

    // Cancel / conflict: renaming onto an existing name must fail and keep both.
    const conflict = await workspaceStorage.renameFile(savedAs.id, name);
    const otherStillThere = dec.decode(await workspaceStorage.readFileBytes(savedAs.id));
    const targetIntact = dec.decode(await workspaceStorage.readFileBytes(second.id));

    // A non-conflicting rename goes through.
    const renamed = await workspaceStorage.renameFile(savedAs.id, `Conflict-Renamed-${stamp}.voo`);

    await workspaceStorage.deletePermanently(second.id);
    await workspaceStorage.deletePermanently(renamed.file?.id ?? savedAs.id);
    return {
      sameId: first.id === second.id,
      overwritten,
      saveAsSeparate,
      conflictOk: conflict.ok,
      conflictError: conflict.error,
      otherStillThere,
      targetIntact,
      renamedOk: renamed.ok,
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.sameId, true, "the same name is one entry");
  assert.equal(result.overwritten, "two", "overwrite stores the new bytes");
  assert.equal(result.saveAsSeparate, true, "a new name is a separate entry");
  assert.equal(result.conflictOk, false, "renaming onto an existing name is refused");
  assert.match(result.conflictError, /already exists/i);
  assert.equal(result.otherStillThere, "other", "the source survives a refused rename");
  assert.equal(result.targetIntact, "two", "the target survives a refused rename");
  assert.equal(result.renamedOk, true, "a free name renames normally");
});
