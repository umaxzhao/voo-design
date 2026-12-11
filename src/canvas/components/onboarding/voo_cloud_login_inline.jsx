/** Inline VOO Cloud sign-in shown when the first API card is selected. */

import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useUserStore } from "../../store/user_store.js";
import { useI18n } from "../../use_i18n.js";
import { TheSvgIcon } from "../thesvg_icon.jsx";

/**
 * The dictionary entry for an account failure code.
 *
 * Account errors live under `user.error.*`; a `user.*` lookup misses and t()
 * falls back to the raw key, which is not a sentence a visitor can act on.
 */
export function authErrorMessageKey(code) {
  return `user.error.${code || "requestFailed"}`;
}

export default function VooCloudLoginInline({ onSignedIn = null, embedded = false }) {
  const { t } = useI18n();
  const user = useUserStore((state) => state.user);
  const login = useUserStore((state) => state.login);
  const register = useUserStore((state) => state.register);
  const loadOAuthProviders = useUserStore((state) => state.loadOAuthProviders);
  const oauthProvidersState = useUserStore((state) => state.oauthProvidersState);
  const oauthProvidersList = useUserStore((state) => state.oauthProvidersList);
  const loginWithOAuth = useUserStore((state) => state.loginWithOAuth);
  const cancelOAuth = useUserStore((state) => state.cancelOAuth);
  const creditsBalance = useUserStore((state) => state.creditsBalance);
  const openAuthModal = useUserStore((state) => state.openAuthModal);
  const authBusy = useUserStore((state) => state.authBusy);
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const formRef = useRef(null);
  const isLoggedIn = Boolean(user?.isLoggedIn);

  useEffect(() => {
    if (!isLoggedIn && oauthProvidersState === "idle") {
      void loadOAuthProviders();
    }
  }, [isLoggedIn, loadOAuthProviders, oauthProvidersState]);

  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (isLoggedIn) onSignedIn?.();
  }, [isLoggedIn, onSignedIn]);

  useEffect(() => () => cancelOAuth?.(), [cancelOAuth]);

  if (isLoggedIn) {
    return (
      <div
        data-testid="onboarding-voo-cloud-signed-in"
        className={`flex items-center justify-between gap-2 px-4 py-2.5 ${
          embedded ? "bg-white/[0.02]" : "rounded-2xl bg-white/[0.04]"
        }`}
      >
        <div className="min-w-0">
          <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#a7ffd4]">
            {t("user.cloudAccount")}
          </p>
          <p className="truncate text-[11px] text-neutral-200">
            {user?.name || user?.email}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[10px] font-mono text-neutral-400">
            {typeof creditsBalance === "number"
              ? `${creditsBalance} · ${t("firstRun.vooCloud.ready")}`
              : t("firstRun.vooCloud.ready")}
          </span>
          <button
            type="button"
            data-testid="onboarding-voo-cloud-recharge"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(
                  new CustomEvent("voo:open-settings", { detail: { tab: "general" } }),
                );
              } else {
                openAuthModal?.("profile");
              }
            }}
            className="h-7 rounded-lg bg-white px-2.5 text-[10px] font-medium text-black transition-opacity hover:opacity-90"
          >
            {t("credits.rechargeButton")}
          </button>
        </div>
      </div>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      if (mode === "register") await register({ email, name, password });
      else await login({ email, password });
      setPassword("");
    } catch (nextError) {
      setError(nextError?.code || "requestFailed");
    }
  };

  return (
    <form
      ref={formRef}
      data-testid="onboarding-voo-cloud-login"
      onSubmit={submit}
      className={`flex flex-col gap-2 p-3.5 ${
        embedded ? "bg-white/[0.02]" : "rounded-2xl bg-white/[0.03]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium text-neutral-200">
          {t("firstRun.vooCloud.title")}
        </p>
        <span className="text-[10px] text-neutral-400">
          {t("firstRun.vooCloud.hint")}
        </span>
      </div>
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder={t("user.emailPlaceholder")}
        aria-label={t("user.emailLabel")}
        autoComplete="email"
        required
        className="h-8 w-full rounded-xl bg-neutral-800 px-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      />
      {mode === "register" ? (
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("user.nicknameLabel")}
          aria-label={t("user.nicknameLabel")}
          autoComplete="name"
          className="h-8 w-full rounded-xl bg-neutral-800 px-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        />
      ) : null}
      <input
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder={t("user.passwordPlaceholder")}
        aria-label={t("user.passwordLabel")}
        autoComplete={mode === "register" ? "new-password" : "current-password"}
        required
        className="h-8 w-full rounded-xl bg-neutral-800 px-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      />
      {error ? <p className="text-[10px] text-rose-400">{t(authErrorMessageKey(error))}</p> : null}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={authBusy}
          className="h-8 flex-1 rounded-xl bg-white text-[11px] font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {mode === "register" ? t("user.createAccount") : t("user.signIn")}
        </button>
        <button
          type="button"
          onClick={() => setMode((value) => (value === "login" ? "register" : "login"))}
          className="h-8 rounded-xl px-2.5 text-[10px] text-neutral-400 transition-colors hover:text-neutral-200"
        >
          {mode === "register" ? t("user.signIn") : t("user.createAccount")}
        </button>
      </div>
      {oauthProvidersList?.length ? (
        <div className="grid grid-cols-2 gap-2 pt-1">
          {oauthProvidersList.map((provider) => {
            const key = String(provider.id ?? provider.name ?? "").toLowerCase();
            return (
              <button
                key={provider.id ?? provider.name}
                type="button"
                disabled={authBusy}
                onClick={() => {
                  setError("");
                  void loginWithOAuth(provider.id ?? provider.name).catch((err) => {
                    if (err?.code && err.code !== "cancelled") setError(err.code);
                  });
                }}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-3 text-xs font-medium text-neutral-100 transition-colors hover:bg-white/[0.14] disabled:opacity-40"
              >
                <TheSvgIcon brand={key} size={16} />
                <span>{provider.label ?? provider.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </form>
  );
}

VooCloudLoginInline.propTypes = {
  onSignedIn: PropTypes.func,
  embedded: PropTypes.bool,
};
