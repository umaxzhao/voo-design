import { describe, expect, it } from "vitest";
import { VOO_ALL_CATALOG_MODELS } from "../../src/shared/local_engine_contract.js";
import {
  LOCAL_MODEL_STATE,
  LOCAL_MODEL_STATE_LABEL_KEY,
  localModelStateOf,
} from "../../src/shared/local_model_states.js";
import localEngineEn from "../../src/shared/i18n/local-engine-en.js";
import localEngineZh from "../../src/shared/i18n/local-engine-zh.js";

/** Every model entry under each availability shape that changes its state. */
function stateSamples() {
  const base = VOO_ALL_CATALOG_MODELS.map((model) => ({
    ...model,
    installed: false,
    runtimeReady: false,
    download: null,
  }));
  return [
    ...base,
    ...base.map((model) => ({ ...model, installed: true, runtimeReady: true })),
    ...base.map((model) => ({ ...model, installed: true, runtimeReady: false })),
    ...base.map((model) => ({ ...model, download: { status: "downloading", percent: 12 } })),
    ...base.map((model) => ({ ...model, download: { status: "failed", error: "checksum_mismatch" } })),
    { id: "custom-source", configurableSource: true },
  ];
}

describe("local model state copy", () => {
  it("walks every model entry and finds en and zh copy for each state", () => {
    const states = new Set(stateSamples().map(localModelStateOf));
    expect(states).toEqual(new Set(Object.values(LOCAL_MODEL_STATE)));

    for (const state of Object.values(LOCAL_MODEL_STATE)) {
      const key = LOCAL_MODEL_STATE_LABEL_KEY[state];
      expect(key, state).toBeTruthy();
      expect(localEngineEn[key]?.trim(), `en ${state}`).toBeTruthy();
      expect(localEngineZh[key]?.trim(), `zh ${state}`).toBeTruthy();
    }
  });

  it("uses one distinct key per state and keeps en/zh key parity", () => {
    const keys = Object.values(LOCAL_MODEL_STATE_LABEL_KEY);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.keys(localEngineEn).sort()).toEqual(Object.keys(localEngineZh).sort());
    // The old near-miss failure key is gone; FAILED uses installFailedReason.
    expect(localEngineEn["localEngine.panel.installFailed"]).toBeUndefined();
    expect(localEngineZh["localEngine.panel.installFailed"]).toBeUndefined();
  });
});
