import { describe, expect, it } from "vitest";
import { collectDraftFiles } from "../../src/canvas/components/welcome_dashboard/welcome_draft_files.js";

describe("workbench draft classification", () => {
  it("keeps saved root-level workspace files out of Drafts", () => {
    const files = collectDraftFiles(
      [
        { id: "root.voo", name: "Root.voo", path: "/workspace/Root.voo", folder: null },
        { id: "Project2/nested.voo", name: "Nested.voo", path: "/workspace/Project2/Nested.voo", folder: "Project2" },
      ],
      [],
    );

    // Root-level files remain in the workspace scan and Recents; they are not
    // unsaved drafts just because they are unfiled.
    expect(files).toEqual([]);
  });

  it("adds only local draft recents and does not duplicate workspace files", () => {
    const files = collectDraftFiles(
      [
        { id: "/workspace/Root.voo", name: "Root.voo", path: "/workspace/Root.voo", folder: null },
        { id: "Project2/Nested.voo", name: "Nested.voo", path: "/workspace/Project2/Nested.voo", folder: "Project2" },
      ],
      [
        { id: "/workspace/Root.voo", name: "Root.voo", path: "/workspace/Root.voo" },
        { id: "/workspace/Project2/Nested.voo", name: "Nested.voo", path: "/workspace/Project2/Nested.voo" },
        { id: "/imports/Imported.voo", name: "Imported.voo", path: "/imports/Imported.voo", isDraft: false },
        { id: "draft-1", name: "Untitled.voo", path: null, isDraft: true },
      ],
    );

    expect(files.map((file) => file.name)).toEqual(["Untitled.voo"]);
    expect(files.every((file) => file.isDraft)).toBe(true);
  });
});
