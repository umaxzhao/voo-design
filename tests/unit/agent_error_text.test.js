import { describe, expect, it } from "vitest";
import { errorText } from "../../src/canvas/error_text.js";
import { t } from "../../src/shared/i18n.js";

describe("agent stream error copy", () => {
  it("maps dropped streams to their own dictionary entries", () => {
    for (const code of ["networkInterrupted", "streamInterrupted", "agentStreamStalled", "agentNetworkError"]) {
      const text = errorText({ code, message: code });
      expect(text).not.toBe(code);
      expect(text).toBe(t(`agent.error.${code}`));
    }
  });
});
