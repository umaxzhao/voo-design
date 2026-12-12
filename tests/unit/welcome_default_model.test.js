import { describe, expect, it } from "vitest";
import { welcomeDefaultModel } from "../../src/canvas/components/welcome_dashboard/welcome_default_model.js";
import { DEFAULT_AGENT_MODEL } from "../../src/shared/agent-defaults.js";
import { VOO_CLOUD_DEFAULT_AGENT_MODEL } from "../../src/canvas/components/onboarding/account_defaults.js";

const HOSTED = { hosted: true };
const GUEST = { signedIn: false };

// A signed-out visitor on the hosted app has no provider for the built-in CLI
// default, while the free trial is listed in the picker under VOO Cloud. The
// agent panel already switches a guest onto it; the welcome screen kept the
// CLI default, so the first Create started a run that could not work and the
// picker showed a model it did not even list.
describe("the model the welcome composer starts on", () => {
  it("starts a hosted guest on the free trial", () => {
    expect(
      welcomeDefaultModel({ storedModel: DEFAULT_AGENT_MODEL, ...GUEST, ...HOSTED }),
    ).toBe(VOO_CLOUD_DEFAULT_AGENT_MODEL);
  });

  it("starts a hosted guest with nothing stored on the free trial", () => {
    expect(welcomeDefaultModel({ storedModel: "", ...GUEST, ...HOSTED })).toBe(
      VOO_CLOUD_DEFAULT_AGENT_MODEL,
    );
  });

  it("keeps a model the guest picked on purpose", () => {
    expect(
      welcomeDefaultModel({
        storedModel: "deepseek::deepseek-v4-pro",
        ...GUEST,
        ...HOSTED,
      }),
    ).toBe("deepseek::deepseek-v4-pro");
  });

  it("leaves a signed-in visitor to the account defaults", () => {
    expect(
      welcomeDefaultModel({
        storedModel: DEFAULT_AGENT_MODEL,
        signedIn: true,
        ...HOSTED,
      }),
    ).toBe(DEFAULT_AGENT_MODEL);
  });

  // The VOO Cloud default moved from deepseek-flash to the trial model. A
  // guest who visited before the move still has the old id stored, and the
  // guest picker only lists the trial under VOO Cloud: without this the
  // composer starts on a model the picker cannot show, and the first Create
  // runs something a signed-out visitor has no provider for. The agent panel
  // already treats the retired default as "unset", so the welcome screen must
  // read it the same way.
  it("starts a hosted guest on the free trial when the retired cloud default is stored", () => {
    expect(
      welcomeDefaultModel({
        storedModel: "credits::deepseek-flash",
        ...GUEST,
        ...HOSTED,
      }),
    ).toBe(VOO_CLOUD_DEFAULT_AGENT_MODEL);
  });

  it("keeps a retired cloud default off the hosted app", () => {
    expect(
      welcomeDefaultModel({
        storedModel: "credits::deepseek-flash",
        ...GUEST,
        hosted: false,
      }),
    ).toBe("credits::deepseek-flash");
  });

  it("keeps the built-in default off the hosted app", () => {
    // The trial gateway is a hosted route; a self-hosted deploy may not serve
    // it, so the welcome screen follows the agent panel's hosted-only rule.
    expect(
      welcomeDefaultModel({
        storedModel: DEFAULT_AGENT_MODEL,
        ...GUEST,
        hosted: false,
      }),
    ).toBe(DEFAULT_AGENT_MODEL);
  });
});
