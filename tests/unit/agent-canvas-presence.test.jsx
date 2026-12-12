import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearAgentCursor,
  clearAgentFocusNode,
  clearAgentGeneratingFrame,
  computeInitialAgentCursorPoint,
  drawAgentCursorOverlay,
  drawAgentFocusOverlay,
  drawAgentGeneratingFrameOverlay,
  getAgentCursor,
  getAgentFocusNode,
  getAgentGeneratingFrame,
  setAgentCursor,
  setAgentFocusNode,
  setAgentGeneratingFrame,
  updateAgentCursorStatus,
} from "../../src/canvas/editor/chrome-agent-feedback.js";
import { drawBotAvatar2d, hexToRgba, resolveBotIdentity } from "../../src/canvas/editor/chrome-bot-avatar.js";
import StreamingLayoutPreview from "../../src/canvas/components/streaming_layout_preview.jsx";
import ToolCallCard from "../../src/canvas/components/tool_call_card.jsx";
import { BUILTIN_PERSONAS, setActiveDesignBot } from "../../src/shared/agent_persona.js";

function createMockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text) => ({ width: String(text).length * 7 })),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
  };
}

afterEach(() => {
  clearAgentCursor();
  clearAgentFocusNode();
  clearAgentGeneratingFrame();
  setActiveDesignBot("general");
  vi.unstubAllGlobals();
});

describe("Agent in-canvas presence & bot avatar cursor", () => {
  it("adopts the active Design Bot codename, color, and avatar shape automatically", () => {
    const hexBot = BUILTIN_PERSONAS.find((p) => p.id === "designer");
    setActiveDesignBot(hexBot.id);
    const editor = { getDocument: () => ({ canvasId: "c1", width: 1200, height: 800, nodes: [] }), requestRender: vi.fn() };

    setAgentCursor({ x: 300, y: 240, status: "Creating frame", mood: "working", editor });
    const cursor = getAgentCursor({ canvasId: "c1" });
    expect(cursor).toMatchObject({
      x: 300,
      y: 240,
      label: "Hex",
      status: "Creating frame",
      accent: hexBot.bot.color,
      mood: "working",
      bot: expect.objectContaining({ codename: "Hex", shape: "hexagon", color: hexBot.bot.color }),
    });
    expect(editor.requestRender).toHaveBeenCalled();
  });

  it("computes initial cursor anchor from selection bounds or document upper-center", () => {
    const emptyEditor = {
      getDocument: () => ({ width: 1000, height: 600, nodes: [] }),
      getSelectedIds: () => [],
    };
    expect(computeInitialAgentCursorPoint(emptyEditor)).toEqual({ x: 480, y: 204 });

    const selectedEditor = {
      getDocument: () => ({
        width: 1000,
        height: 600,
        nodes: [{ id: "n1", x: 100, y: 200, width: 300, height: 120 }],
      }),
      getSelectedIds: () => ["n1"],
    };
    expect(computeInitialAgentCursorPoint(selectedEditor)).toEqual({ x: 250, y: 236 });
  });

  it("updates live cursor status without jumping position", () => {
    const owner = Symbol("turn");
    const editor = { getDocument: () => ({ canvasId: "c2", width: 1000, height: 800, nodes: [] }), requestRender: vi.fn() };
    setAgentCursor({ x: 420, y: 310, status: "Thinking…", mood: "thinking", editor, owner, travelMs: 0 });
    updateAgentCursorStatus("Placing editable elements…", { mood: "working", editor, owner });

    const cursor = getAgentCursor({ canvasId: "c2" });
    expect(cursor.x).toBe(420);
    expect(cursor.y).toBe(310);
    expect(cursor.status).toBe("Placing editable elements…");
    expect(cursor.mood).toBe("working");
  });

  it("draws the bot avatar, frosted pill, status text, thinking halo, and focus corners on 2D canvas", () => {
    const ctx = createMockCtx();
    const editor = { getDocument: () => ({ canvasId: "c3", width: 1200, height: 800, nodes: [] }), requestRender: vi.fn() };
    const viewport = { zoom: 1, panX: 0, panY: 0 };

    for (const persona of BUILTIN_PERSONAS.filter((p) => p.bot?.inRoster)) {
      const bot = resolveBotIdentity(persona);
      drawBotAvatar2d(ctx, bot, { x: 10, y: 10, size: 18, mood: "thinking", timeMs: 320 });
    }

    setAgentFocusNode({ id: "card-1", x: 80, y: 120, width: 260, height: 180 }, "AI: Updating style", {
      editor,
      mood: "thinking",
    });
    const focus = getAgentFocusNode({ canvasId: "c3" });
    const cursor = getAgentCursor({ canvasId: "c3" });

    drawAgentFocusOverlay(ctx, focus, viewport);
    drawAgentCursorOverlay(ctx, cursor, viewport);

    expect(ctx.fillText).toHaveBeenCalledWith("Voo", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith("Updating style", expect.any(Number), expect.any(Number));
    expect(hexToRgba("#9B5CFF", 0.5)).toBe("rgba(155, 92, 255, 0.5)");
  });

  it("renders the active Design Bot avatar and status pill inside StreamingLayoutPreview", () => {
    const mintBot = BUILTIN_PERSONAS.find((p) => p.id === "copywriter");
    setActiveDesignBot(mintBot.id);
    const html = renderToStaticMarkup(
      <StreamingLayoutPreview previewHtml="" width={640} height={720} t={(key) => key} />,
    );
    expect(html).toContain('data-testid="streaming-agent-cursor"');
    expect(html).toContain('data-testid="streaming-generating-border"');
    expect(html).toContain("voo-generating-border");
    expect(html).toContain(mintBot.bot.color);
    expect(html).toContain(mintBot.bot.codename);
    expect(html).toContain("agent.authoring.generation");
  });

  it("draws an animated conic-gradient border on generating canvas frames and skips redundant full-page bounded frames", () => {
    const stops = [];
    const gradient = { addColorStop: vi.fn((offset, color) => stops.push([offset, color])) };
    const ctx = {
      ...createMockCtx(),
      createConicGradient: vi.fn(() => gradient),
    };
    const editor = { getDocument: () => ({ canvasId: "c4", isCanvasRoot: true, width: 1440, height: 900, nodes: [] }), requestRender: vi.fn() };
    const viewport = { zoom: 1, panX: 0, panY: 0 };
    const owner = Symbol("streamer");

    setAgentGeneratingFrame({ id: "f1", x: 40, y: 60, width: 1200, height: 800, cornerRadius: 12 }, { editor, owner });
    const active = getAgentGeneratingFrame({ canvasId: "c4" });
    expect(active).toMatchObject({ layerId: "f1", x: 40, y: 60, width: 1200, height: 800 });

    drawAgentGeneratingFrameOverlay(ctx, active, viewport, { canvasId: "c4", isCanvasRoot: true, width: 1440, height: 900 });
    expect(ctx.createConicGradient).toHaveBeenCalledTimes(1);
    expect(ctx.roundRect).toHaveBeenCalledWith(40, 60, 1200, 800, 12);
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
    expect(stops.map(([, color]) => color)).toEqual(expect.arrayContaining(["#a7ffd4", "#b2ccff", "#E5B2FF"]));

    // Bounded full-page artboards render the DOM .voo-generating-border instead, so Canvas 2D skips doubling.
    const boundedCtx = { ...createMockCtx(), createConicGradient: vi.fn(() => gradient) };
    setAgentGeneratingFrame({ id: "f2", x: 0, y: 0, width: 1440, height: 900 }, { editor, owner });
    drawAgentGeneratingFrameOverlay(boundedCtx, getAgentGeneratingFrame({ canvasId: "c4" }), viewport, { canvasId: "c4", isCanvasRoot: false, width: 1440, height: 900 });
    expect(boundedCtx.createConicGradient).not.toHaveBeenCalled();

    clearAgentGeneratingFrame(owner);
    expect(getAgentGeneratingFrame({ canvasId: "c4" })).toBeNull();
  });

  it("explains a failed tool call to a signed-out visitor", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    useUserStore.setState({ user: { isLoggedIn: false } });
    const signedOut = renderToStaticMarkup(
      <ToolCallCard call={{ name: "generate_image", status: "failed", error: "networkInterrupted" }} />,
    );
    useUserStore.setState({ user: { isLoggedIn: true } });
    const signedIn = renderToStaticMarkup(
      <ToolCallCard call={{ name: "generate_image", status: "failed", error: "networkInterrupted" }} />,
    );
    expect(signedOut).toContain("agent.guestHint.network");
    expect(signedIn).not.toContain("agent.guestHint.network");
  });

  it("renders an animated gradient border on in-progress ToolCallCard only", () => {
    const runningHtml = renderToStaticMarkup(
      <ToolCallCard call={{ name: "generate_image", status: "in_progress" }} />,
    );
    const doneHtml = renderToStaticMarkup(
      <ToolCallCard call={{ name: "generate_image", status: "completed" }} />,
    );
    expect(runningHtml).toContain('data-testid="tool-call-generating-border"');
    expect(runningHtml).toContain("voo-generating-border");
    expect(doneHtml).not.toContain('data-testid="tool-call-generating-border"');
  });

  it("defines reduced-motion-safe animated gradient border CSS primitives in src/index.css", () => {
    const css = readFileSync(new URL("../../src/index.css", import.meta.url), "utf8");
    expect(css).toContain("@property --voo-generating-border-angle");
    expect(css).toContain(".voo-generating-border");
    expect(css).toContain(".node-card.is-running::after");
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
  });
});
