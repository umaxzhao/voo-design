/** Publish visibility atomically so Browser and Agent never share the side rail. */
export function sidePanelVisibility(panel, open) {
  if (panel !== "agent" && panel !== "browser") throw new Error("Unknown editor side panel");
  const activeKey = panel === "agent" ? "agentPanelOpen" : "browserDrawerOpen";
  const inactiveKey = panel === "agent" ? "browserDrawerOpen" : "agentPanelOpen";
  return open ? { [activeKey]: true, [inactiveKey]: false } : { [activeKey]: false };
}

/** UI, shortcut, legacy Agent aliases and queued requests share one operation. */
export function createEditorPanelActions(set) {
  const updatePanel = (panel, open, changes = {}) => set({ ...sidePanelVisibility(panel, Boolean(open)), ...changes });
  const openAgent = open => updatePanel("agent", open);
  return {
    setAgentPanelOpen: openAgent,
    setAgentOpen: openAgent,
    setBrowserDrawerOpen: open => updatePanel("browser", open),
    setMobileToolsOpen: open => set({ mobileToolsOpen: Boolean(open) }),
    dispatchAgentIntent: ({ prompt = "", action = "custom", node = null } = {}) => {
      updatePanel("agent", true, {
        mobileToolsOpen: false,
        pendingAgentIntent: { prompt: (prompt || "").trim(), action, node, timestamp: Date.now() },
      });
    },
    dispatchToAgent: payload => {
      const intent = {
        prompt: (payload?.prompt || payload?.intent || "").trim(),
        action: payload?.tool || payload?.intent || "custom",
        node: payload?.context || null,
        ...(Array.isArray(payload?.attachments) && payload.attachments.length
          ? { attachments: payload.attachments }
          : {}),
        headless: Boolean(payload?.headless),
        timestamp: Date.now(),
      };
      if (payload?.headless) {
        set({ pendingAgentIntent: intent });
        return;
      }
      updatePanel("agent", true, { mobileToolsOpen: false, pendingAgentIntent: intent });
    },
    clearPendingAgentIntent: () => set({ pendingAgentIntent: null }),
    setPendingGeneration: pendingGeneration => updatePanel("agent", pendingGeneration, { mobileToolsOpen: false, pendingGeneration }),
    clearPendingGeneration: () => set({ pendingGeneration: null }),
  };
}
