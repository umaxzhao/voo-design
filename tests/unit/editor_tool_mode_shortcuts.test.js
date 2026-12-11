import { describe, expect, it, vi } from "vitest";
import { handleModifierShortcut } from "../../src/canvas/editor-shortcut-modifiers.js";
import { handleToolShortcut } from "../../src/canvas/editor-shortcut-tools.js";
import { TOOL } from "../../src/canvas/editor/tool_ids.js";

function keyEvent(code, overrides = {}) {
  return {
    code,
    key: code.replace("Digit", ""),
    metaKey: true,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

function modifierContext(tool = TOOL.MARQUEE) {
  return {
    engine: {
      zoomToHundred: vi.fn(),
      zoomToFit: vi.fn(),
      zoomToSelection: vi.fn(),
    },
    toolRef: { current: tool },
    targetNodeIdRef: { current: null },
    onZoomToHundred: vi.fn(),
    onZoomToFit: vi.fn(),
    onZoomStep: vi.fn(),
  };
}

function toolContext(tool = TOOL.MARQUEE) {
  const setMarqueeMode = vi.fn();
  return {
    engine: { setMarqueeMode, setBrushMode: vi.fn(), getSelected: () => null },
    toolRef: { current: tool },
    opacityDigitTimerRef: { current: { time: 0, firstDigit: null } },
    pressedFamilyCodeRef: { current: null },
    mousePosRef: { current: { x: 0, y: 0 } },
    lastToolRef: { current: null },
    onTool: vi.fn(),
    currentCanvasType: "design",
    isTimelineTarget: false,
    isThreeD: false,
  };
}

describe("Cmd+1..7 tool sub-modes", () => {
  it("leaves Cmd+1 and Cmd+2 to the tool stage instead of zooming", () => {
    const context = modifierContext();
    const cmd1 = keyEvent("Digit1");
    const cmd2 = keyEvent("Digit2");

    expect(handleModifierShortcut(cmd1, context)).toBe(false);
    expect(handleModifierShortcut(cmd2, context)).toBe(false);
    expect(context.onZoomToHundred).not.toHaveBeenCalled();
    expect(context.engine.zoomToHundred).not.toHaveBeenCalled();
    expect(context.engine.zoomToSelection).not.toHaveBeenCalled();
  });

  it("switches the marquee sub-mode with Cmd+1 and Cmd+2", () => {
    const context = toolContext();
    const cmd1 = keyEvent("Digit1");
    const cmd2 = keyEvent("Digit2");

    expect(handleToolShortcut(cmd1, context)).toBe(true);
    expect(context.engine.setMarqueeMode).toHaveBeenLastCalledWith("rect");
    expect(context.onTool).toHaveBeenLastCalledWith(TOOL.MARQUEE);

    expect(handleToolShortcut(cmd2, context)).toBe(true);
    expect(context.engine.setMarqueeMode).toHaveBeenLastCalledWith("ellipse");
    expect(context.onTool).toHaveBeenLastCalledWith(TOOL.MARQUEE);
  });

  it("keeps Cmd+0 as zoom 100%", () => {
    const context = modifierContext();
    const cmd0 = keyEvent("Digit0");

    expect(handleModifierShortcut(cmd0, context)).toBe(true);
    expect(context.onZoomToHundred).toHaveBeenCalledTimes(1);
  });
});

describe("digit opacity", () => {
  function opacityContext(nodes) {
    return {
      engine: {
        getSelected: () => nodes[0] ?? null,
        getSelectedNodes: () => nodes,
        updateNode: vi.fn(),
        updateNodes: vi.fn(),
        setBrushOpacity: vi.fn(),
      },
      toolRef: { current: TOOL.SELECT },
      opacityDigitTimerRef: { current: { time: 0, firstDigit: null } },
      pressedFamilyCodeRef: { current: null },
      mousePosRef: { current: { x: 0, y: 0 } },
      lastToolRef: { current: null },
      onTool: vi.fn(),
      currentCanvasType: "design",
      isTimelineTarget: false,
      isThreeD: false,
    };
  }

  it("applies one opacity to every selected layer, not just the primary", () => {
    const context = opacityContext([
      { id: "a", locked: false },
      { id: "b", locked: false },
    ]);
    const event = keyEvent("Digit5", { metaKey: false, ctrlKey: false });

    expect(handleToolShortcut(event, context)).toBe(true);
    expect(context.engine.updateNodes).toHaveBeenCalledWith([
      { id: "a", opacity: 0.5 },
      { id: "b", opacity: 0.5 },
    ]);
    expect(context.engine.updateNode).not.toHaveBeenCalled();
  });

  it("skips a locked layer but still edits the unlocked ones", () => {
    const context = opacityContext([
      { id: "locked", locked: true },
      { id: "free", locked: false },
    ]);
    const event = keyEvent("Digit7", { metaKey: false, ctrlKey: false });

    expect(handleToolShortcut(event, context)).toBe(true);
    expect(context.engine.updateNode).toHaveBeenCalledWith("free", { opacity: 0.7 });
    expect(context.engine.updateNode).not.toHaveBeenCalledWith("locked", expect.anything());
  });
});
