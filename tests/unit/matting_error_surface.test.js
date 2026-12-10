import { describe, expect, it } from "vitest";
import { maskErrorCode } from "../../src/canvas/editor/mask_error.js";
import { errorText } from "../../src/canvas/error_text.js";
import { t } from "../../src/shared/i18n.js";

describe("matting failure surface", () => {
  it("keeps a specific code for a matting backend failure", () => {
    expect(maskErrorCode(new Error("matting:localUnsupported"))).toBe("mattingRunFailed");
    expect(maskErrorCode(Object.assign(new Error("x"), { code: "mattingNoBackend" }))).toBe("mattingRunFailed");
  });

  it("shows the matting copy instead of a generic failure", () => {
    expect(errorText({ code: "mattingRunFailed" })).toBe(t("editor.matting.runFailed"));
  });
});

describe("upscale failure surface", () => {
  it("keeps a specific code for an upscale failure", () => {
    expect(maskErrorCode(new Error("upscaleFailed"))).toBe("upscaleRunFailed");
    expect(maskErrorCode(Object.assign(new Error("x"), { code: "upscaleTileGeometryMismatch" }))).toBe("upscaleRunFailed");
  });

  it("shows the upscale copy instead of a generic failure", () => {
    expect(errorText({ code: "upscaleRunFailed" })).toBe(t("editor.upscale.runFailed"));
  });
});
