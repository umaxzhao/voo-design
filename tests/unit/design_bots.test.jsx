if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}

import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AGENT_BOT_CHANGED_EVENT,
  DESIGN_BOT_STAGE_ORDER,
  formatDesignBotPrompt,
  getActiveDesignBot,
  getDesignBotById,
  getDesignBots,
  getDockDesignBotIds,
  setActiveDesignBot,
  setDockDesignBotIds,
  toggleDockDesignBot,
} from "../../src/shared/agent_persona.js";
import { runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";
import CanvasAgentPanel from "../../src/canvas/components/canvas_agent_panel.jsx";
import DesignBotAvatar from "../../src/canvas/components/agent-panel/design_bot_avatar.jsx";
import DesignBotDock from "../../src/canvas/components/agent-panel/design_bot_dock.jsx";
import { promptWithSelection } from "../../src/canvas/components/agent-panel/selection_context.js";
import { dispatchToAgent } from "../../src/canvas/components/dispatch_to_agent.js";
import { useDesignStore } from "../../src/store/design_store.js";
import extendedZh from "../../src/shared/i18n/extended-zh.js";
import extendedEn from "../../src/shared/i18n/extended-en.js";

describe("VOO Design Bots", () => {
  beforeEach(() => {
    setActiveDesignBot("general");
  });

  it("defines 7 distinct roster bots with Voo centered on the stage", () => {
    const stageBots = getDesignBots("stage");
    expect(stageBots).toHaveLength(7);
    expect(stageBots.map((b) => b.id)).toEqual(DESIGN_BOT_STAGE_ORDER);
    expect(stageBots[3].id).toBe("general");
    expect(stageBots[3].bot.codename).toBe("Voo");

    const codenames = new Set(stageBots.map((b) => b.bot.codename));
    const colors = new Set(stageBots.map((b) => b.bot.color));
    expect(codenames.size).toBe(7);
    expect(colors.size).toBe(7);

    for (const bot of stageBots) {
      expect(extendedZh[bot.bot.roleKey]).toBeTruthy();
      expect(extendedEn[bot.bot.roleKey]).toBeTruthy();
      expect(extendedZh[bot.bot.traitKey]).toBeTruthy();
      expect(extendedEn[bot.bot.traitKey]).toBeTruthy();
      expect(extendedZh[bot.bot.greetingKey]).toBeTruthy();
      expect(extendedEn[bot.bot.greetingKey]).toBeTruthy();
      expect(bot.bot.suggestionKeys).toHaveLength(3);
      for (const key of bot.bot.suggestionKeys) {
        expect(extendedZh[key]).toBeTruthy();
        expect(extendedEn[key]).toBeTruthy();
      }
      expect(bot.bot.voice.length).toBeGreaterThan(20);
    }
  });

  it("persists active bot selection and notifies listeners", () => {
    let notifiedId = null;
    const listener = (event) => {
      notifiedId = event.detail?.botId ?? null;
    };
    window.addEventListener(AGENT_BOT_CHANGED_EVENT, listener);
    try {
      setActiveDesignBot("art_director");
      expect(getActiveDesignBot().id).toBe("art_director");
      expect(getActiveDesignBot().bot.codename).toBe("Milo");
      expect(notifiedId).toBe("art_director");
    } finally {
      window.removeEventListener(AGENT_BOT_CHANGED_EVENT, listener);
    }
  });

  it("formats personality voice and design instructions into the bot prompt", () => {
    const vooPrompt = formatDesignBotPrompt(getDesignBotById("general"), "zh");
    expect(vooPrompt).toContain("Design Bot Identity (Voo)");
    expect(vooPrompt).toContain("Agent Persona (Auto)");

    const hexPrompt = formatDesignBotPrompt(getDesignBotById("designer"), "en");
    expect(hexPrompt).toContain("Design Bot Identity (Hex)");
    expect(hexPrompt).toContain("inspect_layer_tree");
  });

  it("injects personaPrompt into the system message of runAgentTurn", async () => {
    let capturedSystem = "";
    const reply = await runAgentTurn({
      config: { model: "test-model" },
      history: [],
      userText: "Hello",
      tools: [],
      executeTool: async () => ({}),
      personaPrompt: formatDesignBotPrompt(getDesignBotById("copywriter"), "en"),
      htmlPipeline: false,
      streamStep: async ({ messages }) => {
        capturedSystem = messages[0]?.content ?? "";
        return { text: "Sharp and clear.", toolCalls: [] };
      },
    });
    expect(reply).toBe("Sharp and clear.");
    expect(capturedSystem).toContain("Design Bot Identity (Mint)");
    expect(capturedSystem).toContain("witty, razor-sharp copywriter");
  });

  it("keeps Voo distinct from Blue by silhouette even at composer size", () => {
    const outline = (name) => {
      const persona = getDesignBots("stage").find(({ bot }) => bot.codename === name);
      const svg = renderToStaticMarkup(<DesignBotAvatar bot={persona} size={18} />);
      return svg.match(/<path d="([^"]+)"/)[1];
    };
    expect(outline("Voo")).not.toBe(outline("Blue"));
  });

  it("renders unique SVG geometry for every bot shape", () => {
    const shapes = new Set();
    for (const bot of getDesignBots("stage")) {
      const markup = renderToStaticMarkup(<DesignBotAvatar bot={bot} size={40} animated />);
      expect(markup).toContain(bot.bot.color);
      expect(markup).toContain("voo-bot-float");
      expect(markup).toContain('fill="#FFFFFF"');
      expect(markup).toContain('fill="#000000"');
      shapes.add(markup.match(/<path d="([^"]+)"/)[1]);
    }
    expect(shapes.size).toBe(7);
  });

  it("renders the hero Design Bot and current-bot composer avatar in CanvasAgentPanel", () => {
    setActiveDesignBot("motion_designer");
    const html = renderToStaticMarkup(<CanvasAgentPanel onClose={() => {}} />);
    expect(html).toContain('data-testid="design-bot-trigger"');
    expect(html).toContain('data-testid="design-bot-hero"');
    expect(html).toContain('data-bot-id="motion_designer"');
    expect(html).not.toContain('data-testid="design-bot-lineup"');
    expect(html).toContain('data-testid="agent-composer-bot-avatar"');
    expect(html).toContain("Pip");
    expect(html.match(/voo-ai-fab-icon/g)).toHaveLength(1);
  });

  it("renders the DesignBotDock in App.jsx and lines up all pinned bots in the bottom-right corner", async () => {
    const fs = await import("node:fs");
    const appSrc = fs.readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
    expect(appSrc).toContain("<DesignBotDock");

    setDockDesignBotIds(["general", "designer", "copywriter"]);
    expect(getDockDesignBotIds()).toEqual(["general", "designer", "copywriter"]);

    const html = renderToStaticMarkup(
      <DesignBotDock
        activeBot={getDesignBotById("general")}
        onOpenPanel={() => {}}
      />,
    );
    expect(html).toContain('data-testid="design-bot-dock"');
    expect(html).toContain('data-testid="design-bot-fab"');
    expect(html).toContain('data-testid="design-bot-dock-item-designer"');
    expect(html).toContain('data-testid="design-bot-dock-item-copywriter"');
    expect(html).toContain('data-testid="design-bot-dock-add"');
    expect(html).toContain("bg-transparent");
  });

  it("toggles bots in the corner squad (keeping at least 1), omits dock quick-prompt input, and opens the right panel on click", async () => {
    setDockDesignBotIds(["general"]);
    // Cannot remove the last remaining bot
    expect(toggleDockDesignBot("general")).toEqual(["general"]);
    // Add Hex and Mint
    expect(toggleDockDesignBot("designer")).toEqual(["general", "designer"]);
    expect(toggleDockDesignBot("copywriter")).toEqual(["general", "designer", "copywriter"]);
    // Remove Hex
    expect(toggleDockDesignBot("designer")).toEqual(["general", "copywriter"]);

    const dockHtml = renderToStaticMarkup(
      <DesignBotDock
        activeBot={getDesignBotById("general")}
        onOpenPanel={() => {}}
      />,
    );
    expect(dockHtml).not.toContain('data-testid="design-bot-quick-prompt"');
    expect(dockHtml).not.toContain('data-testid="design-bot-quick-input"');
    expect(dockHtml).not.toContain('data-testid="design-bot-dock-draw-area"');

    const fs = await import("node:fs");
    const dockSrc = fs.readFileSync(
      new URL("../../src/canvas/components/agent-panel/design_bot_dock.jsx", import.meta.url),
      "utf8",
    );
    expect(dockSrc).toContain("onOpenPanel?.(bot)");
    expect(dockSrc).not.toContain("design-bot-quick-prompt");
  });

  it("formats dropped Bot anchor points and drawn work areas into agent prompt context", () => {
    const areaPrompt = promptWithSelection("设计一张音乐节海报", {
      workArea: { x: 120, y: 80, width: 640, height: 960 },
    });
    expect(areaPrompt).toContain("User-defined canvas work area");
    expect(areaPrompt).toContain('"width":640');
    expect(areaPrompt).toContain('"height":960');
    expect(areaPrompt).toContain("设计一张音乐节海报");

    const pointPrompt = promptWithSelection("在这里放一个标题", {
      workArea: { x: 300, y: 200 },
    });
    expect(pointPrompt).toContain("User-dropped canvas anchor point");
    expect(pointPrompt).toContain('"x":300');
    expect(pointPrompt).toContain('"y":200');
  });

  it("deploys the active Bot from the corner dock onto the canvas headlessly and returns it when done", () => {
    setDockDesignBotIds(["general"]);
    useDesignStore.setState({ agentPanelOpen: false, pendingAgentIntent: null });

    // Headless dispatch queues the prompt without popping open the side panel
    dispatchToAgent({ prompt: "帮我设计一个海报", autoSend: true, headless: true });
    expect(useDesignStore.getState().agentPanelOpen).toBe(false);
    expect(useDesignStore.getState().pendingAgentIntent?.prompt).toBe("帮我设计一个海报");
    expect(useDesignStore.getState().pendingAgentIntent?.headless).toBe(true);

    // While drawing on canvas, the active Bot leaves its corner spot
    const deployedHtml = renderToStaticMarkup(
      <DesignBotDock
        activeBot={getDesignBotById("general")}
        agentGenerating
        onOpenPanel={() => {}}
      />,
    );
    expect(deployedHtml).toContain('data-deployed="true"');
    expect(deployedHtml).toContain('data-testid="design-bot-deployed-slot"');

    // Once finished, the Bot returns to the bottom-right corner
    const returnedHtml = renderToStaticMarkup(
      <DesignBotDock
        activeBot={getDesignBotById("general")}
        agentGenerating={false}
        onOpenPanel={() => {}}
      />,
    );
    expect(returnedHtml).toContain('data-deployed="false"');
    expect(returnedHtml).not.toContain('data-testid="design-bot-deployed-slot"');
  });
});
