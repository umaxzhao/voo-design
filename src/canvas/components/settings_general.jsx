import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { getSetting, setSetting } from "../../shared/settings.js";
import {
  IconFolderOpen,
  IconRefresh,
  IconExternalLink,
} from "../icons.jsx";
import {
  workspaceStorage,
  ElectronWorkspaceDriver,
} from "../../services/workspace_storage.js";
import { useShowRulers } from "../use_show_rulers.js";
import {
  isLinuxPlatform,
  isWindowsPlatform,
} from "../use_window_controls.js";
import { t as defaultTranslate } from "../../shared/i18n.js";
import SettingsSection from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";
import ProfileSection from "./settings_profile.jsx";
import { LanguageRow } from "./settings_language.jsx";
import { Switch } from "./ui/switch.jsx";
import { useEditorTheme } from "../use_editor_theme.js";
import {
  EDITOR_AUTOSAVE_SETTING,
  setAgentEnabled,
  updateEditorSetting,
  useAgentEnabled,
  useEditorSetting,
} from "../use_editor_setting.js";

export function getWorkspacePlatformBadge(type, t = defaultTranslate) {
  if (type === "electron") {
    if (isLinuxPlatform()) {
      const val = t("settings.workspace.badgeDesktopLinux");
      return val && val !== "settings.workspace.badgeDesktopLinux" ? val : "[Linux原生]";
    }
    if (isWindowsPlatform()) {
      const val = t("settings.workspace.badgeDesktopWin");
      return val && val !== "settings.workspace.badgeDesktopWin" ? val : "[Windows原生]";
    }
    const valMac = t("settings.workspace.badgeDesktopMac");
    if (valMac && valMac !== "settings.workspace.badgeDesktopMac") {
      return valMac;
    }
    const val = t("settings.workspace.badgeDesktop");
    return val && val !== "settings.workspace.badgeDesktop" ? val : "[macOS原生]";
  }
  if (type === "web-fsa") {
    const val = t("settings.workspace.badgeFsa");
    return val && val !== "settings.workspace.badgeFsa" ? val : "[浏览器挂载]";
  }
  const val = t("settings.workspace.badgeVirtual");
  return val && val !== "settings.workspace.badgeVirtual" ? val : "[虚拟工作区]";
}

export function getPlatformBadge(type, t) {
  return getWorkspacePlatformBadge(type, t);
}

export function WorkspaceSettingsSection() {
  const { t } = useI18n();
  const [config, setConfig] = useState(() => {
    const isElectron = ElectronWorkspaceDriver.isAvailable();
    const path = getSetting("voo.workspace.path");
    const type = getSetting("voo.workspace.type");
    return {
      path: path || (isElectron ? "~/Documents/VOO/Projects" : "Virtual Workspace"),
      type: type || (isElectron ? "electron" : "web-idb"),
      name: getSetting("voo.workspace.name") || "VOO Projects",
    };
  });
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await workspaceStorage.getConfig();
      if (cfg) {
        setConfig((curr) => ({
          ...curr,
          path: cfg.path || curr.path,
          type: cfg.type || curr.type,
        }));
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshConfig();

    const handleWorkspaceChanged = (e) => {
      if (e?.detail) {
        setConfig((curr) => ({
          ...curr,
          ...e.detail,
        }));
      } else {
        refreshConfig();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("voo:workspace-changed", handleWorkspaceChanged);
      return () => {
        window.removeEventListener("voo:workspace-changed", handleWorkspaceChanged);
      };
    }
  }, [refreshConfig]);

  const handleChangeDirectory = async () => {
    setErrorMsg("");
    try {
      const res = await workspaceStorage.chooseDirectory();
      if (res.ok && res.config) {
        const next = {
          path: res.config.path,
          type: res.config.type,
          name: res.config.name || "VOO Projects",
        };
        setConfig(next);
        setSetting("voo.workspace.path", next.path);
        setSetting("voo.workspace.type", next.type);
        setSetting("voo.workspace.name", next.name);
        setSetting("voo.workspace.lastScannedAt", Date.now());
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("voo:workspace-changed", { detail: next }));
        }
      } else if (!res.canceled && res.error) {
        setErrorMsg(res.error);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to change directory");
    }
  };

  const handleRescan = async () => {
    setErrorMsg("");
    setScanning(true);
    setScanStatus(t("settings.workspace.scanning") || "正在扫描...");
    try {
      const files = await workspaceStorage.scanFiles();
      setSetting("voo.workspace.lastScannedAt", Date.now());
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("voo:workspace-rescan", {
            detail: { path: config.path, count: files.length },
          })
        );
      }
      setScanStatus(`${t("settings.workspace.rescanSuccess") || "扫描完成"} (${files.length})`);
      setTimeout(() => setScanStatus(""), 3000);
    } catch (err) {
      setErrorMsg(err.message || "Failed to scan workspace");
      setScanStatus("");
    } finally {
      setScanning(false);
    }
  };

  const handleReveal = async () => {
    setErrorMsg("");
    try {
      await workspaceStorage.revealInFinder(config.path);
    } catch (err) {
      setErrorMsg(err.message || "Failed to reveal in Finder");
    }
  };

  const isElectron = config.type === "electron" || ElectronWorkspaceDriver.isAvailable();

  const getPlatformBadge = (type) => getWorkspacePlatformBadge(type, t);

  return (
    <SettingsSection
      title={t("settings.workspace.title") || "项目工作区"}
      hint={t("settings.workspace.hint") || "管理设计工程文件（.voo、.fig、.psd、.svg）存储与同步的本地物理目录。"}
    >
      <div data-testid="settings-workspace-section" className="flex flex-col gap-3">
        {/* Active Path Box */}
        <div className="flex flex-col gap-1.5 rounded-xl bg-white/[0.04] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-medium text-neutral-400">
                {t("settings.workspace.activePath") || "当前工作区"}
              </span>
            </div>
            <span
              data-testid="workspace-platform-badge"
              className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-neutral-300"
            >
              {getPlatformBadge(config.type)}
            </span>
          </div>

          <div
            data-testid="workspace-current-path"
            title={config.path}
            className="select-all break-all font-mono text-xs leading-relaxed text-neutral-200"
          >
            {config.path}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {errorMsg}
          </div>
        )}

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="workspace-change-dir-btn"
            onClick={handleChangeDirectory}
            className="flex min-h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <IconFolderOpen size={14} />
            <span>{t("settings.workspace.changeDir") || "更换目录"}</span>
          </button>

          <button
            type="button"
            data-testid="workspace-rescan-btn"
            disabled={scanning}
            onClick={handleRescan}
            className="flex min-h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <IconRefresh size={14} className={scanning ? "animate-spin" : ""} />
            <span>{scanStatus || t("settings.workspace.rescan") || "重新扫描"}</span>
          </button>

          {isElectron && (
            <button
              type="button"
              data-testid="workspace-reveal-btn"
              onClick={handleReveal}
              className="flex min-h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <IconExternalLink size={14} />
              <span>{t("settings.workspace.revealInFinder") || "在访达中显示"}</span>
            </button>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

export function CanvasSettingsSection() {
  const { t } = useI18n();
  const { showRulers, setShowRulers } = useShowRulers();
  const label = t("settings.canvas.showRulers");
  return (
    <SettingsSection title={t("settings.canvas.title")} hint={t("settings.canvas.rulersHint")}>
      <SettingsRow label={label} hint={t("settings.canvas.rulersHint")}>
        <Switch
          testId="settings-show-rulers"
          checked={showRulers}
          onChange={setShowRulers}
          label={label}
        />
      </SettingsRow>
    </SettingsSection>
  );
}

function EditingSettingsSection() {
  const { t } = useI18n();
  const { showRulers, setShowRulers } = useShowRulers();
  const rulersLabel = t("settings.canvas.showRulers");
  return (
    <SettingsSection title={t("settings.canvas.title")} hint={t("settings.canvas.rulersHint")}>
      <div className="flex flex-col divide-y divide-white/[0.06]">
        <div className="pb-2">
          <SettingsRow label={rulersLabel} hint={t("settings.canvas.rulersHint")}>
            <Switch
              testId="settings-show-rulers"
              checked={showRulers}
              onChange={setShowRulers}
              label={rulersLabel}
            />
          </SettingsRow>
        </div>
        <div className="pt-2">
          <AutoSaveRow />
        </div>
        <div className="pt-2">
          <AgentToggleRow />
        </div>
      </div>
    </SettingsSection>
  );
}

export function AppearanceSettingsSection() {
  const { t } = useI18n();
  const { theme, setTheme } = useEditorTheme();
  const label = t("settings.appearance.lightTheme");
  return (
    <SettingsSection
      title={t("settings.appearance.title")}
      hint={t("settings.appearance.hint")}
    >
      <div className="flex flex-col divide-y divide-white/[0.06]">
        <div className="pb-2">
          <LanguageRow />
        </div>
        <div className="pt-2">
          <SettingsRow
            label={label}
            hint={t("settings.appearance.lightThemeHint")}
          >
            <Switch
              testId="settings-light-theme"
              checked={theme === "light"}
              onChange={(next) => setTheme(next ? "light" : "dark")}
              label={label}
            />
          </SettingsRow>
        </div>
      </div>
    </SettingsSection>
  );
}

function AutoSaveRow() {
  const { t } = useI18n();
  const enabled = useEditorSetting(EDITOR_AUTOSAVE_SETTING, true) !== false;
  const label = t("settings.appearance.autoSaveDrafts");
  return (
    <SettingsRow
      label={label}
      hint={t("settings.appearance.autoSaveDraftsHint")}
    >
      <Switch
        testId="settings-auto-save-drafts"
        checked={enabled}
        onChange={(next) => updateEditorSetting(EDITOR_AUTOSAVE_SETTING, next)}
        label={label}
      />
    </SettingsRow>
  );
}

function AgentToggleRow() {
  const { t } = useI18n();
  const enabled = useAgentEnabled();
  const label = t("settings.canvas.enableAgent");
  return (
    <SettingsRow
      label={label}
      hint={t("settings.canvas.enableAgentHint")}
    >
      <Switch
        testId="settings-enable-agent"
        checked={enabled}
        onChange={(next) => setAgentEnabled(next)}
        label={label}
      />
    </SettingsRow>
  );
}

export default function SettingsGeneral() {
  return (
    <div className="flex flex-col gap-4">
      <ProfileSection />
      <AppearanceSettingsSection />
      <EditingSettingsSection />
      <WorkspaceSettingsSection />
    </div>
  );
}
