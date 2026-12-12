import React from "react";
const hooks = vi.hoisted(() => ({ active: false, values: [], refs: [], refIndex: 0, index: 0 }));
// Run the guide's hooks against a plain array so its handlers can be driven in Node (no DOM).
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useState: (initial) => {
      if (!hooks.active) return actual.useState(initial);
      const index = hooks.index++;
      if (!(index in hooks.values)) hooks.values[index] = typeof initial === "function" ? initial() : initial;
      return [hooks.values[index], (value) => { hooks.values[index] = typeof value === "function" ? value(hooks.values[index]) : value; }];
    },
    useRef: (value) => {
      if (!hooks.active) return actual.useRef(value);
      const index = hooks.refIndex++;
      return hooks.refs[index] ??= { current: value };
    },
    useCallback: (fn, deps) => (hooks.active ? fn : actual.useCallback(fn, deps)),
    useEffect: (...args) => { if (!hooks.active) actual.useEffect(...args); },
  };
});
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import OnboardingGuide from "../../src/canvas/components/onboarding/OnboardingGuide.jsx";
import StepModeSelect from "../../src/canvas/components/onboarding/step_mode_select.jsx";
import StepAgentModeConfig from "../../src/canvas/components/onboarding/step_agent_mode_config.jsx";
import StepLightweightConfig from "../../src/canvas/components/onboarding/step_lightweight_config.jsx";
import StepWorkspace from "../../src/canvas/components/onboarding/step_workspace.jsx";
import AgentModelsSettings from "../../src/canvas/components/agent_models_settings.jsx";
import { setSetting } from "../../src/shared/settings.js";
import { ONBOARDING_MODE, ONBOARDING_MODE_KEY, resetOnboarding } from "../../src/canvas/components/onboarding/onboarding_state.js";

function elements(node) {
  if (!node || typeof node !== "object") return [];
  return [node, ...React.Children.toArray(node.props?.children).flatMap(elements)];
}

describe("onboarding guide agent selection flow", () => {
  let tree;
  const draw = () => { hooks.index = 0; hooks.refIndex = 0; tree = OnboardingGuide({ open: true, onClose: () => {} }); };
  const find = (type) => elements(tree).find((el) => el.type === type);
  const next = () => {
    elements(tree).find((el) => el.props?.["data-testid"] === "onboarding-next-btn").props.onClick();
    draw();
  };
  beforeEach(() => {
    resetOnboarding();
    setSetting(ONBOARDING_MODE_KEY, null);
    hooks.active = true; hooks.values = []; hooks.refs = [];
    draw();
  });
  afterEach(() => { hooks.active = false; setSetting(ONBOARDING_MODE_KEY, null); });

  it("selects Lightweight by default and restores a saved mode", () => {
    expect(find(StepModeSelect).props.selectedMode).toBe(ONBOARDING_MODE.LIGHTWEIGHT);
    setSetting(ONBOARDING_MODE_KEY, ONBOARDING_MODE.LIGHTWEIGHT);
    hooks.values = [];
    draw();
    expect(find(StepModeSelect).props.selectedMode).toBe(ONBOARDING_MODE.LIGHTWEIGHT);
  });

  it("defaults Agent mode to Codex on a fresh config", () => {
    setSetting("voo.agent.llmProvider", null);
    hooks.values = []; hooks.refs = [];
    draw();
    find(StepModeSelect).props.onSelectMode(ONBOARDING_MODE.AGENT);
    draw();
    expect(find(StepAgentModeConfig).props.selectedAgent).toBe("codex");
  });

  it("restores a saved agent selection instead of the Codex default", () => {
    setSetting("voo.agent.llmProvider", "claude");
    hooks.values = []; hooks.refs = [];
    draw();
    find(StepModeSelect).props.onSelectMode(ONBOARDING_MODE.AGENT);
    draw();
    expect(find(StepAgentModeConfig).props.selectedAgent).toBe("claude");
    setSetting("voo.agent.llmProvider", null);
  });

  it("shows mode + AI service on step 1, model settings on step 2 in Agent mode, and workspace on final step", () => {
    expect(find(StepModeSelect).props.selectedMode).toBe(ONBOARDING_MODE.LIGHTWEIGHT);
    expect(find(StepModeSelect).props.compact).toBeFalsy();

    find(StepModeSelect).props.onSelectMode(ONBOARDING_MODE.AGENT);
    draw();
    expect(find(StepModeSelect).props.selectedMode).toBe(ONBOARDING_MODE.AGENT);
    expect(find(StepAgentModeConfig).props.selectedAgent).toBe("codex");

    find(StepAgentModeConfig).props.onSelectAgent("codex");
    draw();
    expect(find(StepAgentModeConfig).props.selectedAgent).toBe("codex");

    next(); // step 1 -> step 2 (model settings in Agent mode)
    expect(find(AgentModelsSettings)).toBeTruthy();

    next(); // step 2 -> step 3 (workspace)
    expect(find(StepWorkspace)).toBeTruthy();

    // Lightweight mode skips the model settings step (2 steps total)
    hooks.values = [];
    hooks.refs = [];
    draw();
    find(StepModeSelect).props.onSelectMode(ONBOARDING_MODE.LIGHTWEIGHT);
    draw();
    expect(find(StepLightweightConfig)).toBeTruthy();
    next();
    expect(find(StepWorkspace)).toBeTruthy();
  });

  it("keeps one frame size on every step", () => {
    const frame = () => elements(tree).find((el) => /h-\[min\(656px,90dvh\)\]/.test(el.props?.className ?? "")).props.className;
    const sizes = new Set([frame()]);
    next();
    sizes.add(frame());
    expect(sizes.size).toBe(1);
  });
});
