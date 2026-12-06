import { useCallback, useEffect, useState } from "react";
import {
  AGENT_ACTIVE_PERSONA_STORAGE_KEY,
  AGENT_BOT_CHANGED_EVENT,
  AGENT_CUSTOM_PERSONAS_STORAGE_KEY,
  AGENT_DOCK_BOTS_STORAGE_KEY,
  AGENT_DOCK_CHANGED_EVENT,
  getActiveDesignBot,
  getDesignBots,
  getDockDesignBots,
  setActiveDesignBot,
  setDockDesignBotIds,
  toggleDockDesignBot,
} from "../../../shared/agent_persona.js";
import { onSettingChange } from "../../../shared/settings.js";

/** Shared active Design Bot state synchronized across FAB and Agent Panel. */
export function useActiveDesignBot() {
  const [activeBot, setBotState] = useState(() => getActiveDesignBot());

  useEffect(() => {
    const sync = () => setBotState(getActiveDesignBot());
    const unsubSetting = onSettingChange(AGENT_ACTIVE_PERSONA_STORAGE_KEY, sync);
    const onStorage = (event) => {
      if (!event?.key || event.key === AGENT_ACTIVE_PERSONA_STORAGE_KEY) sync();
    };
    window.addEventListener(AGENT_BOT_CHANGED_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      unsubSetting();
      window.removeEventListener(AGENT_BOT_CHANGED_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const selectBot = useCallback((botId) => {
    const next = setActiveDesignBot(botId);
    setBotState(next);
    return next;
  }, []);

  return [activeBot, selectBot];
}

/** Shared pinned Design Bot squad for the bottom-right canvas dock. */
export function useDockDesignBots() {
  const [dockBots, setDockBotsState] = useState(() => getDockDesignBots());

  useEffect(() => {
    const sync = () => setDockBotsState(getDockDesignBots());
    const unsubDock = onSettingChange(AGENT_DOCK_BOTS_STORAGE_KEY, sync);
    const unsubActive = onSettingChange(AGENT_ACTIVE_PERSONA_STORAGE_KEY, sync);
    const onStorage = (event) => {
      if (
        !event?.key ||
        event.key === AGENT_DOCK_BOTS_STORAGE_KEY ||
        event.key === AGENT_ACTIVE_PERSONA_STORAGE_KEY
      ) {
        sync();
      }
    };
    window.addEventListener(AGENT_DOCK_CHANGED_EVENT, sync);
    window.addEventListener(AGENT_BOT_CHANGED_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      unsubDock();
      unsubActive();
      window.removeEventListener(AGENT_DOCK_CHANGED_EVENT, sync);
      window.removeEventListener(AGENT_BOT_CHANGED_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggleBot = useCallback((botId) => {
    toggleDockDesignBot(botId);
    setDockBotsState(getDockDesignBots());
  }, []);

  const setBotIds = useCallback((ids) => {
    setDockDesignBotIds(ids);
    setDockBotsState(getDockDesignBots());
  }, []);

  return [dockBots, toggleBot, setBotIds];
}

/** Shared Design Bot roster (built-in + user custom bots), reactive to edits. */
export function useDesignBotRoster(order = "menu") {
  const [bots, setBots] = useState(() => getDesignBots(order));

  useEffect(() => {
    const sync = () => setBots(getDesignBots(order));
    const unsubCustom = onSettingChange(AGENT_CUSTOM_PERSONAS_STORAGE_KEY, sync);
    const onStorage = (event) => {
      if (!event?.key || event.key === AGENT_CUSTOM_PERSONAS_STORAGE_KEY) sync();
    };
    window.addEventListener(AGENT_BOT_CHANGED_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      unsubCustom();
      window.removeEventListener(AGENT_BOT_CHANGED_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [order]);

  return bots;
}
