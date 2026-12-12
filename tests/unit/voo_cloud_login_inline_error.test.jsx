// Polyfill window for the Node test environment.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import { describe, expect, it } from "vitest";
import { authErrorMessageKey } from "../../src/canvas/components/onboarding/voo_cloud_login_inline.jsx";
import { t } from "../../src/shared/i18n.js";

// The inline VOO Cloud form is the sign-in a guest meets inside onboarding.
// Account failures reach it as codes, and the dictionary keeps them under
// `user.error.*`; a `user.*` lookup misses and t() falls back to the key, so a
// wrong password printed "user.invalidCredentials" instead of a sentence.
describe("the inline VOO Cloud sign-in error", () => {
  it("reads the account error entry for a server code", () => {
    expect(authErrorMessageKey("invalidCredentials")).toBe(
      "user.error.invalidCredentials",
    );
    expect(t(authErrorMessageKey("invalidCredentials"))).not.toBe(
      "user.invalidCredentials",
    );
  });

  it("keeps a translated fallback when no code came back", () => {
    expect(authErrorMessageKey("")).toBe("user.error.requestFailed");
  });
});
