/**
 * Settings panels that load when their tab first opens. Keep every loader at
 * module scope: LazyModule compares the loader identity to decide when to
 * rebuild its retry boundary.
 */
export const SETTINGS_LAZY_TABS = {
  assistant: () => import("./agent_settings.jsx"),
  providers: () => import("./settings_ai_models.jsx"),
  "remote-server": () => import("./settings_remote_server.jsx"),
  "mcp-skills": () => import("./settings_mcp_skills.jsx"),
  "design-systems": () => import("./settings_design_systems.jsx"),
};

export const SETTINGS_LAZY_TAB_IDS = Object.keys(SETTINGS_LAZY_TABS);
