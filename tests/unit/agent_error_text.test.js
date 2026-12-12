import { describe, expect, it } from "vitest";
import { errorText, resolvedErrorCode } from "../../src/canvas/error_text.js";
import { guestHintKey } from "../../src/canvas/components/agent-panel/guest_hints.js";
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

describe("the guest hint follows the code the copy resolved to", () => {
  it.each([
    ["agentHttpError: 429 - insufficient quota", "error.providerQuota", "agent.guestHint.credits"],
    ["agentHttpError: 400 - content policy violation", "error.providerModerationBlocked", "agent.guestHint.blocked"],
  ])("does not hint the raw HTTP code for %s", (message, textKey, hintKey) => {
    const error = { code: "agentHttpError", message };
    // The banner already names the real failure...
    expect(errorText(error)).toContain(t(textKey));
    // ...so the next step must not be the generic "service unavailable" line.
    expect(guestHintKey("agentHttpError")).toBe("agent.guestHint.unavailable");
    expect(guestHintKey(resolvedErrorCode(error))).toBe(hintKey);
  });
});
