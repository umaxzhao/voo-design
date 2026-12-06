import { useEffect, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { useUserStore } from "../store/user_store.js";
import { avatarUrl, loadIdentity, saveIdentity } from "../collab/identity.js";
import { initialsFor } from "../collab/presence.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { TheSvgIcon } from "./thesvg_icon.jsx";

function matchesOAuthProvider(entry, providerId) {
  if (typeof entry === "string") return entry.toLowerCase() === providerId;
  const candidate = entry?.id ?? entry?.name;
  return typeof candidate === "string" && candidate.toLowerCase() === providerId;
}

/** Display name, avatar and (for guests) the editable nickname. */
export default function ProfileSection() {
  const { t } = useI18n();
  const user = useUserStore((s) => s.user);
  const login = useUserStore((s) => s.login);
  const register = useUserStore((s) => s.register);
  const loginWithOAuth = useUserStore((s) => s.loginWithOAuth);
  const cancelOAuth = useUserStore((s) => s.cancelOAuth);
  const logout = useUserStore((s) => s.logout);
  const loadOAuthProviders = useUserStore((s) => s.loadOAuthProviders);
  const oauthProvidersList = useUserStore((s) => s.oauthProvidersList);
  const oauthProvidersState = useUserStore((s) => s.oauthProvidersState);
  const authBusy = useUserStore((s) => s.authBusy);
  const oauthBusyProvider = useUserStore((s) => s.oauthBusyProvider);
  const authError = useUserStore((s) => s.authError);
  const isLoggedIn = Boolean(user?.isLoggedIn);
  const [identity, setIdentity] = useState(loadIdentity);
  const [broken, setBroken] = useState(false);
  const [mode, setMode] = useState("login");
  const [authOpen, setAuthOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [submitError, setSubmitError] = useState("");
  const showAuthForm = !isLoggedIn && (authOpen || Boolean(submitError || authError));

  useEffect(() => {
    if (showAuthForm && oauthProvidersState === "idle") {
      void loadOAuthProviders();
    }
  }, [showAuthForm, loadOAuthProviders, oauthProvidersState]);

  const updateGuestIdentity = (patch) => {
    setIdentity((curr) => {
      const next = { ...curr, ...patch };
      saveIdentity(next);
      return next;
    });
  };

  const displayName = isLoggedIn
    ? user?.name || user?.email || t("collab.anonymous")
    : identity.name || t("collab.anonymous");

  const currentAvatar = identity.avatarSeed ? avatarUrl(identity.avatarSeed) : null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError("");
    try {
      if (mode === "register") {
        await register({ email, name, password });
      } else {
        await login({ email, password });
      }
      setPassword("");
    } catch (error) {
      setSubmitError(error?.code || "requestFailed");
    }
  };

  const handleOAuth = async (provider) => {
    setSubmitError("");
    try {
      await loginWithOAuth(provider);
    } catch (error) {
      setSubmitError(error?.code || "oauthFailed");
    }
  };

  return (
    <SettingsSection
      testId="settings-profile-section"
      title={t("settings.profile")}
      hint={t("settings.profileHint")}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div
            data-testid="profile-avatar"
            className="relative flex h-10 w-10 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-neutral-800 text-xs font-medium text-neutral-100"
          >
            {initialsFor(displayName)}
            {currentAvatar && !broken ? (
              <img
                src={currentAvatar}
                alt=""
                draggable={false}
                onError={() => setBroken(true)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-xs font-medium text-neutral-100">{displayName}</span>
            <span className="truncate text-[11px] text-neutral-400">
              {isLoggedIn ? user?.email : t("collab.guestBadge")}
            </span>
          </div>
        </div>
        {isLoggedIn ? (
          <button
            type="button"
            onClick={() => void logout()}
            className="shrink-0 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("user.signOut")}
          </button>
        ) : (
          <button
            type="button"
            data-testid="profile-auth-toggle"
            aria-expanded={showAuthForm}
            onClick={() => {
              setSubmitError("");
              if (showAuthForm) cancelOAuth?.();
              setAuthOpen((curr) => !curr);
            }}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              showAuthForm
                ? "bg-white/[0.08] text-neutral-200 hover:bg-white/[0.12]"
                : "bg-white/[0.08] text-neutral-100 hover:bg-white/[0.14]"
            }`}
          >
            {showAuthForm ? t("common.cancel") : t("user.signIn")}
          </button>
        )}
      </div>

      {!isLoggedIn && (
        <SettingsField label={t("collab.nameField")}>
          <input
            type="text"
            value={identity.name || ""}
            onChange={(e) => updateGuestIdentity({ name: e.target.value })}
            placeholder={t("collab.namePlaceholder")}
            className={SETTINGS_INPUT_CLASS}
          />
        </SettingsField>
      )}

      {showAuthForm && (
        <div className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3.5">
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {["google", "github"].map((provider) => {
                const isAvailable = oauthProvidersList.some((entry) =>
                  matchesOAuthProvider(entry, provider),
                );
                return (
                  <button
                    key={provider}
                    type="button"
                    disabled={
                      authBusy ||
                      oauthProvidersState === "loading" ||
                      (oauthProvidersState === "ready" && !isAvailable)
                    }
                    onClick={() => handleOAuth(provider)}
                    className="flex min-h-9 items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-3 text-xs font-medium text-neutral-100 outline-none transition-colors hover:bg-white/[0.14] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                  >
                    <TheSvgIcon brand={provider} size={16} />
                    <span className="truncate">
                      {oauthBusyProvider === provider
                        ? t("user.oauthLoading")
                        : t(
                            provider === "google"
                              ? "user.continueWithGoogle"
                              : "user.continueWithGitHub",
                          )}
                    </span>
                    {!isAvailable && oauthProvidersState === "ready" ? (
                      <span className="sr-only">{t("user.oauthUnavailable")}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {oauthProvidersState === "ready" &&
            oauthProvidersList.length === 0 ? (
              <p className="text-[11px] text-neutral-500">{t("user.oauthSetupRequired")}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-neutral-500">
            <span className="h-px flex-1 bg-white/10" />
            <span>{t("user.oauthOr")}</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <form className="flex flex-col gap-2.5" onSubmit={handleSubmit}>
            {mode === "register" ? (
              <SettingsField label={t("user.nicknameLabel")}>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={SETTINGS_INPUT_CLASS}
                  autoComplete="nickname"
                />
              </SettingsField>
            ) : null}
            <SettingsField label={t("user.emailLabel")}>
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("user.emailPlaceholder")}
                className={SETTINGS_INPUT_CLASS}
                autoComplete="email"
              />
            </SettingsField>
            <SettingsField label={t("user.passwordLabel")}>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("user.passwordPlaceholder")}
                className={SETTINGS_INPUT_CLASS}
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
              />
            </SettingsField>
            {(submitError || authError) ? (
              <p role="alert" className="text-xs text-rose-400">
                {t(`user.error.${submitError || authError}`)}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={authBusy}
              className="mt-0.5 min-h-9 rounded-xl bg-[#a7ffd4] px-3 text-xs font-medium text-black outline-none transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/60"
            >
              {authBusy && !oauthBusyProvider
                ? t("user.authSubmitting")
                : t(mode === "register" ? "user.createAccount" : "user.signIn")}
            </button>
          </form>

          <div className="flex items-center justify-center gap-1 text-xs text-neutral-400">
            <span>
              {t(
                mode === "register"
                  ? "user.haveAccountPrefix"
                  : "user.noAccountPrefix",
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setSubmitError("");
                setMode(mode === "register" ? "login" : "register");
              }}
              className="text-[#a7ffd4] hover:underline"
            >
              {t(
                mode === "register" ? "user.signIn" : "user.createAccount",
              )}
            </button>
          </div>
        </div>
      )}

      {isLoggedIn ? (
        <div className="text-[11px] text-neutral-400">{t("user.cloudAccount")}</div>
      ) : null}
    </SettingsSection>
  );
}
