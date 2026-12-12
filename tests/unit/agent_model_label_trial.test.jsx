import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AgentModelLabel from "../../src/canvas/components/agent-panel/agent_model_label.jsx";
import { getModelDisplayParts } from "../../src/canvas/components/agent-panel/model_catalog.js";

const trialGroups = [
  {
    cliId: "credits",
    name: "VOO Cloud",
    models: [{ id: "credits::voo-trial", label: "Test Model" }],
  },
];

// The picker lists the guest trial as "Test Model" under VOO Cloud, but the
// composer pill resolves the id without that group: a stored bare trial id
// read back as the raw "voo-trial" token with no provider mark, and even the
// canonical id only said "Credits voo-trial". One model must not have two
// names on the same screen.
describe("the model label for the free trial", () => {
  it("names the stored bare trial id as the VOO Cloud Test Model", () => {
    expect(getModelDisplayParts("voo-trial", trialGroups)).toMatchObject({
      providerId: "credits",
      platformName: "VOO Cloud",
      modelName: "Test Model",
    });
  });

  it("still names it when no VOO Cloud group is passed in", () => {
    expect(getModelDisplayParts("voo-trial", [])).toMatchObject({
      providerId: "credits",
      platformName: "VOO Cloud",
      modelName: "Test Model",
    });
    expect(getModelDisplayParts("credits::voo-trial", [])).toMatchObject({
      providerId: "credits",
      platformName: "VOO Cloud",
      modelName: "Test Model",
    });
  });

  it("keeps an exact group entry ahead of the trial alias", () => {
    const groups = [
      ...trialGroups,
      {
        cliId: "custom",
        name: "Custom",
        models: [{ id: "voo-trial", label: "Custom trial" }],
      },
    ];
    expect(getModelDisplayParts("voo-trial", groups).modelName).toBe("Custom trial");
  });

  it("does not rename another provider's same-named model", () => {
    expect(getModelDisplayParts("custom::voo-trial", []).modelName).toBe("voo-trial");
  });

  it("renders Test Model in the composer pill for a bare trial id", () => {
    const html = renderToStaticMarkup(<AgentModelLabel modelId="voo-trial" />);
    expect(html).toContain("Test Model");
  });
});
