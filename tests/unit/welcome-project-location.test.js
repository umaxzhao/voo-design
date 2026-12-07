import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addRecentFile, getRecentFiles } from "../../src/canvas/store/recent_files.js";
import { isVooBinary, encodeVooBinary } from "../../src/canvas/store/voo_binary.js";
import { mergeWorkspaceRecents, projectLocationKey, saveAppProjectCopy } from "../../src/canvas/components/welcome_dashboard/project_location.js";

const { readAppProject } = vi.hoisted(() => ({ readAppProject: vi.fn() }));
vi.mock("../../src/canvas/components/welcome_dashboard/open_recent.js", () => ({
  readAppProject,
  DRAFT_MISSING_KEY: "welcome.recent.draftMissing",
}));

beforeEach(() => {
  const entries = new Map();
  vi.stubGlobal("window", { localStorage: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  } });
  readAppProject.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("Mac project locations", () => {
  it("distinguishes same-name disk files and the copy stored in the app", () => {
    const virtual = { id: "Hero.voo", name: "Hero.voo" };
    const disk = { path: "/projects/Hero.voo", name: virtual.name };
    const external = { path: "/downloads/Hero.voo", name: virtual.name };
    expect(mergeWorkspaceRecents([virtual, disk], [
      { ...virtual, id: "recent" }, { ...disk }, external,
    ])).toEqual([virtual, disk, external]);
    expect(projectLocationKey(virtual)).toBe("welcome.location.inApp");
    expect(projectLocationKey({ ...virtual, isDraft: true })).toBe("welcome.location.appDraft");
    expect(projectLocationKey(disk)).toBe("welcome.location.onDisk");
  });

  it("writes the existing draft bytes with a .voo name and keeps its recovery record", async () => {
    const draft = addRecentFile({ name: "From Figma.fig", isDraft: true });
    const bytes = encodeVooBinary({ format: "voo", version: 2, document: { nodes: [] } });
    expect(isVooBinary(bytes)).toBe(true);
    readAppProject.mockResolvedValue(bytes);
    const destination = "/Users/test/Documents/VOO/Projects/From Figma.voo";
    const desktop = { saveFileDialog: vi.fn().mockResolvedValue(destination), writeFileBytes: vi.fn().mockResolvedValue(true) };
    expect(await saveAppProjectCopy(draft, desktop)).toEqual({ filePath: destination });
    expect(desktop.saveFileDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "From Figma.voo" }));
    expect(desktop.writeFileBytes).toHaveBeenCalledTimes(1);
    expect(desktop.writeFileBytes).toHaveBeenCalledWith(destination, bytes);
    expect(getRecentFiles()).toEqual([expect.objectContaining({ path: destination }), expect.objectContaining({ id: draft.id, path: null })]);
  });

  it("does not create a record when the user cancels or the file cannot be written", async () => {
    readAppProject.mockResolvedValue(new Uint8Array([1, 2, 3]));
    const desktop = { saveFileDialog: vi.fn().mockResolvedValue(null), writeFileBytes: vi.fn().mockResolvedValue(false) };
    expect(await saveAppProjectCopy({ name: "Hero.voo" }, desktop)).toEqual({ canceled: true });
    expect(desktop.writeFileBytes).not.toHaveBeenCalled();
    desktop.saveFileDialog.mockResolvedValue("/projects/Hero.voo");
    await expect(saveAppProjectCopy({ name: "Hero.voo" }, desktop)).rejects.toThrow("could not be written");
    expect(getRecentFiles()).toEqual([]);
  });
});
