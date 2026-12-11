import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { IconChevronDown, IconEdit, IconRefresh, IconTrash } from "../icons.jsx";
import { CANVAS_MODE } from "../environment.js";
import {
  clearProviderConfig,
  getProviderConfig,
  saveProviderConfig,
} from "../provider_client.js";
import { getEnvironment } from "../rpc.js";
import { useI18n } from "../use_i18n.js";
import InfoHint from "./info_hint.jsx";
import { ProviderLogo } from "./provider_icons.jsx";
import Toggle from "./toggle.jsx";
import { PROVIDER_ID } from "../../shared/providers.js";
import { useUserStore } from "../store/user_store.js";
import {
  getProviderVerification,
  invalidateProviderVerification,
  VERIFICATION_STATUS,
  verifyProviderConnection,
} from "./provider_verification_state.js";
import EditorTooltip from "./editor_tooltip.jsx";

const INITIAL_CONFIG = {
  configured: false,
  persistence: "session",
  maskedKey: "",
  baseUrl: "",
};

/**
 * Asks for access to a gateway host the manifest could not know in advance.
 */
async function ensureHostAccess(baseUrl) {
  const permissions = globalThis.chrome?.permissions;
  if (!permissions) return;
  let origin;
  try {
    origin = `${new URL(baseUrl).origin}/*`;
  } catch {
    const error = new Error("providerInvalidBaseUrl");
    error.code = "providerInvalidBaseUrl";
    throw error;
  }
  if (await permissions.contains({ origins: [origin] })) return;
  if (await permissions.request({ origins: [origin] })) return;
  const error = new Error("providerHostDenied");
  error.code = "providerHostDenied";
  throw error;
}

/**
 * Credential form for one provider.
 */
export default function ProviderCard({
  providerId,
  label,
  description,
  defaultBaseUrl = undefined,
  isCustom = false,
  onDeleteCustom = undefined,
  onEditCustom = undefined,
  flush = false,
}) {
  const { t } = useI18n();
  const isDesktop = getEnvironment().mode === CANVAS_MODE.DESKTOP;
  const [config, setConfig] = useState(INITIAL_CONFIG);
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl ?? "");
  const [remember, setRemember] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState("loading");
  const [errorCode, setErrorCode] = useState(null);

  useEffect(() => {
    let active = true;
    getProviderConfig({ providerId })
      .then((result) => {
        if (!active) return;
        setConfig(result ?? INITIAL_CONFIG);
        setRemember(result.configured ? result.persistence === "local" : true);
        if (result.baseUrl) setBaseUrl(result.baseUrl);
        if (result.configured) {
          if (
            getProviderVerification(providerId).status ===
            VERIFICATION_STATUS.VERIFIED
          ) {
            setStatus("connected");
          } else {
            setStatus("testing");
            void verifyProviderConnection(providerId)
              .then((verification) => {
                if (active && verification.connected) setStatus("connected");
              })
              .catch((error) => {
                if (!active) return;
                setErrorCode(error.code ?? "providerRequestFailed");
                setStatus("error");
              });
          }
        } else {
          setStatus("idle");
        }
      })
      .catch((error) => {
        if (!active) return;
        setErrorCode(error.code ?? "providerStorageUnavailable");
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [providerId]);

  const announce = () => {
    window.dispatchEvent(new Event("ciw-provider-config-changed"));
  };

  const save = async () => {
    setStatus("saving");
    setErrorCode(null);
    try {
      const trimmedBase = baseUrl.trim();
      if (defaultBaseUrl && trimmedBase && trimmedBase !== defaultBaseUrl) {
        await ensureHostAccess(trimmedBase);
      }
      const result = await saveProviderConfig({
        providerId,
        apiKey,
        remember,
        ...(defaultBaseUrl || isCustom || baseUrl ? { baseUrl } : {}),
      });
      invalidateProviderVerification(providerId);
      setConfig(result ?? INITIAL_CONFIG);
      setApiKey("");
      setStatus("saved");
      announce();
      if (result.configured) {
        await test();
      }
    } catch (error) {
      setErrorCode(error.code ?? "providerRequestFailed");
      setStatus("error");
    }
  };

  const test = async () => {
    setStatus("testing");
    setErrorCode(null);
    try {
      const verification = await verifyProviderConnection(providerId, {
        force: true,
      });
      if (verification.connected) setStatus("connected");
    } catch (error) {
      const code = error.code ?? "providerRequestFailed";
      setErrorCode(code);
      setStatus("error");
    }
  };

  const clear = async () => {
    setStatus("saving");
    setErrorCode(null);
    try {
      setConfig((await clearProviderConfig({ providerId })) ?? INITIAL_CONFIG);
      invalidateProviderVerification(providerId);
      setApiKey("");
      setBaseUrl(defaultBaseUrl ?? "");
      setRemember(false);
      setStatus("idle");
      announce();
    } catch (error) {
      setErrorCode(error.code ?? "providerStorageUnavailable");
      setStatus("error");
    }
  };

  const statusLabel = errorCode
    ? t(`error.${errorCode}`)
    : t(`provider.status.${status}`);
  const canSave = (apiKey.trim() || config.configured) && status !== "saving";
  const showBaseUrl =
    isCustom ||
    (defaultBaseUrl && getEnvironment().mode !== CANVAS_MODE.STANDALONE);
  const creditsAvailable = useUserStore((state) => state.creditsAvailable);
  const supportsCredits =
    Boolean(creditsAvailable) &&
    [PROVIDER_ID.AI_302, PROVIDER_ID.DEEPSEEK].includes(providerId);

  return (
    <section
      className={flush ? "flex flex-col gap-3" : "flex flex-col gap-3 rounded-2xl bg-neutral-900 p-4"}
    >
      <div className="flex items-center gap-2.5">
        <ProviderLogo providerId={providerId} size={18} />
        <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-neutral-100">
            {description ? (
              <InfoHint label={label} text={description} />
            ) : (
              label
            )}
          </h3>
          <div className="flex items-center gap-1.5">
            <span
              className={`text-[11px] leading-4 ${
                errorCode
                  ? "text-rose-400"
                  : status === "connected"
                    ? "text-emerald-400"
                    : "text-neutral-400"
              }`}
            >
              {statusLabel}
            </span>
            {config.configured ? (
              <>
                <EditorTooltip title={t("provider.test")}>
                  <button
                    type="button"
                    onClick={test}
                    disabled={status === "testing"}
                    aria-label={t("provider.test")}
                    title={t("provider.test")}
                    className="flex size-7 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-neutral-100 disabled:opacity-30"
                  >
                    <IconRefresh
                      size={13}
                      className={status === "testing" ? "animate-spin" : undefined}
                    />
                  </button>
                </EditorTooltip>
                <EditorTooltip title={t("provider.remove")}>
                  <button
                    type="button"
                    onClick={clear}
                    aria-label={t("provider.remove")}
                    title={t("provider.remove")}
                    className="flex size-7 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <IconTrash size={13} />
                  </button>
                </EditorTooltip>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {config.configured ? (
        <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
          <span className="shrink-0 text-[10px] text-neutral-400">
            {t("provider.apiKey")}
          </span>
          <code className="ml-auto min-w-0 flex-1 truncate text-right text-[11px] text-neutral-300">
            {config.maskedKey}
          </code>
        </div>
      ) : null}

      {supportsCredits ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
          <span className="text-[10px] text-neutral-400">
            {t("provider.route")}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-[#a7ffd4]">
              {config.authMode === "own-key"
                ? t("provider.routeOwnKey")
                : config.authMode === "credits"
                  ? t("provider.routeCredits")
                  : t("provider.routeSignIn")}
            </span>
            {config.authMode === "own-key" ? (
              <button
                type="button"
                onClick={clear}
                className="rounded-lg bg-white/[0.06] px-2 py-1 text-[9px] text-neutral-300 hover:bg-white/[0.12]"
              >
                {t("provider.useCredits")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Primary API Key input + Save button on one row */}
      <div className="flex items-center gap-2">
        <input
          type="password"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && canSave) {
              event.preventDefault();
              void save();
            }
          }}
          placeholder={
            config.configured ? t("provider.replaceKey") : t("provider.apiKeyHint")
          }
          aria-label={t("provider.apiKey")}
          autoComplete="off"
          spellCheck={false}
          className="h-9 min-w-0 flex-1 rounded-xl bg-neutral-800 px-3 text-xs text-neutral-100 outline-none transition-colors placeholder:text-neutral-400 hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        />
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="h-9 shrink-0 rounded-xl bg-white px-4 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-neutral-400"
        >
          {t("provider.saveKey")}
        </button>
      </div>

      {/* Progressive disclosure: Base URL & Remember Key */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] text-neutral-400 outline-none transition-colors hover:text-neutral-200"
          >
            <IconChevronDown
              size={12}
              className={`transition-transform ${showAdvanced ? "rotate-180" : ""}`}
            />
            <span>{t("settings.providers.advanced")}</span>
          </button>

          {isCustom && (onEditCustom || onDeleteCustom) ? (
            <div className="flex items-center gap-3">
              {onEditCustom ? (
                <button
                  type="button"
                  data-testid="edit-custom-provider-btn"
                  onClick={onEditCustom}
                  className="flex items-center gap-1 text-[11px] text-neutral-400 transition-colors hover:text-neutral-200"
                >
                  <IconEdit size={11} strokeWidth={1.5} />
                  <span>{t("settings.editCustomProvider")}</span>
                </button>
              ) : null}
              {onDeleteCustom ? (
                <button
                  type="button"
                  data-testid="delete-custom-provider-btn"
                  onClick={onDeleteCustom}
                  className="flex items-center gap-1 text-[11px] text-rose-400/80 transition-colors hover:text-rose-300"
                >
                  <IconTrash size={11} strokeWidth={1.5} />
                  <span>{t("settings.deleteCustomProvider")}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {showAdvanced ? (
          <div className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3">
            {showBaseUrl ? (
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] text-neutral-400">
                  {t("provider.baseUrl")}
                </span>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder={defaultBaseUrl || "https://api.openai.com/v1"}
                  aria-label={t("provider.baseUrl")}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-8 w-full rounded-xl bg-neutral-800 px-2.5 text-xs text-neutral-100 outline-none transition-colors placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                />
              </label>
            ) : null}

            <div className="flex flex-col gap-1">
              <Toggle
                checked={remember}
                onChange={setRemember}
                label={t(
                  isDesktop ? "provider.rememberDesktop" : "provider.remember",
                )}
              />
              <p className="text-[11px] leading-4 text-neutral-400">
                {t(
                  remember
                    ? isDesktop
                      ? "provider.localWarningDesktop"
                      : "provider.localWarning"
                    : isDesktop
                      ? "provider.sessionHintDesktop"
                      : "provider.sessionHint",
                )}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

ProviderCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  description: PropTypes.string,
  defaultBaseUrl: PropTypes.string,
  isCustom: PropTypes.bool,
  onDeleteCustom: PropTypes.func,
  onEditCustom: PropTypes.func,
  flush: PropTypes.bool,
};
