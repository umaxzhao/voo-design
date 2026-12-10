import { describe, expect, it } from "vitest";
import { classifySaveError, saveRecovery } from "../../src/canvas/store/save_error.js";

const error = (fields) => Object.assign(new Error(fields.message ?? ""), fields);

describe("classifySaveError", () => {
  it("names a read-only target", () => {
    expect(classifySaveError(error({ code: "EACCES", message: "permission denied" }))).toBe("editor.saveReadOnly");
    expect(classifySaveError(error({ name: "NotAllowedError" }))).toBe("editor.saveReadOnly");
    expect(classifySaveError("EROFS: read-only file system")).toBe("editor.saveReadOnly");
  });

  it("names a file that disappeared", () => {
    expect(classifySaveError(error({ code: "ENOENT", message: "no such file" }))).toBe("editor.saveMissing");
  });

  it("offers Save As only for a read-only target", () => {
    expect(saveRecovery(error({ code: "EACCES" }))).toEqual({ key: "editor.saveReadOnly", retrySaveAs: true });
    expect(saveRecovery(error({ code: "ENOENT" }))).toEqual({ key: "editor.saveMissing", retrySaveAs: false });
    expect(saveRecovery(error({ code: "EIO" }))).toEqual({ key: "editor.saveFailed", retrySaveAs: false });
  });

  it("falls back to the generic failure", () => {
    expect(classifySaveError(error({ code: "EIO" }))).toBe("editor.saveFailed");
    expect(classifySaveError(null)).toBe("editor.saveFailed");
  });
});
