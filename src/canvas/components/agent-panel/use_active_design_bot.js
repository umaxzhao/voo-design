import { useCallback, useEffect, useState } from "react";
import {
  AGENT_ACTIVE_PERSONA_STORAGE_KEY,
  AGENT_BOT_CHANGED_EVENT,
  getActiveDesignBot,
  setActiveDesignBot,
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
