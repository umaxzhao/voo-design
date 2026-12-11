import { describe, expect, it } from "vitest";
import { errorText } from "../../src/canvas/error_text.js";
import { t } from "../../src/shared/i18n.js";
import extendedEn from "../../src/shared/i18n/extended-en.js";

describe("agent stream error copy", () => {
  it("maps an unavailable local model to actionable settings guidance", () => {
    const text = errorText({ code: "localModelUnavailable", message: "localModelUnavailable" });
    expect(text).not.toBe("localModelUnavailable");
    expect(text).toBe(t("agent.error.localModelUnavailable"));
    expect(extendedEn["agent.error.localModelUnavailable"]).toContain("Local models");
  });

  it("maps dropped streams to their own dictionary entries", () => {
    for (const code of ["networkInterrupted", "streamInterrupted", "agentStreamStalled", "agentNetworkError"]) {
      const text = errorText({ code, message: code });
      expect(text).not.toBe(code);
      expect(text).toBe(t(`agent.error.${code}`));
    }
  });
});
