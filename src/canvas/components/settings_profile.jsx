import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useI18n } from "../use_i18n.js";
import { useUserStore } from "../store/user_store.js";
import {
  createCreditOrder,
  fetchCreditOrderStatus,
  fetchCreditsPackages,
} from "../auth_client.js";
import { fetchCloudModelsCatalog } from "../../shared/cloud_models_catalog.js";
import {
  ACCOUNT_AVATAR_COLORS,
  avatarUrl,
  loadIdentity,
  randomSeed,
  saveIdentity,
} from "../collab/identity.js";
import { initialsFor } from "../collab/presence.js";
import SettingsSection, { SETTINGS_INPUT_CLASS, SettingsField } from "./settings_section.jsx";
import { IconCheck } from "../icons.jsx";
import { TheSvgIcon } from "./thesvg_icon.jsx";

function AlipayIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="24" height="24" rx="5.5" fill="#1677FF" />
      <path
        d="M19.8 15.65c-1.56-.56-3.36-1.26-4.74-1.88a13.4 13.4 0 0 0 1.66-4.17h-3.68V8.14h4.42V6.86h-4.42V4.75h-1.86v2.11H6.68v1.28h4.5V9.6H7.3v1.26h7.24a10.6 10.6 0 0 1-1.15 2.4c-1.76-.68-3.44-1.16-4.64-1.16-2.06 0-3.35 1.18-3.35 2.86 0 1.72 1.32 2.84 3.38 2.84 1.9 0 3.68-.9 5.06-2.38 1.54.78 3.62 1.66 5.96 2.46v-2.23ZM8.86 16.46c-1.18 0-1.9-.54-1.9-1.46 0-.9.78-1.46 1.98-1.46 1.06 0 2.34.38 3.7.98-1.08 1.24-2.42 1.94-3.78 1.94Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function formatModelPrice(item, isZh) {
  const p = item?.priceCredits;
  if (p && typeof p === "object") {
    const inp = Number(p.input ?? 0);
    const out = Number(p.output ?? 0);
    const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
    return isZh
      ? `输入 ${fmt(inp)} / 输出 ${fmt(out)} 积分 (每1k tokens)`
      : `${fmt(inp)} in / ${fmt(out)} out pts (per 1k)`;
  }
  if (typeof p === "number") {
    const unit =
      item?.priceUnit === "image"
        ? isZh ? "/张" : "/img"
        : item?.priceUnit === "second"
          ? isZh ? "/秒" : "/s"
          : item?.priceUnit === "1m_video_tokens"
            ? isZh ? "/1M视频tokens" : "/1M vid tokens"
            : "";
    const fmt = Number.isInteger(p) ? String(p) : p.toFixed(2).replace(/\.?0+$/, "");
    return `${fmt} ${isZh ? "积分" : "pts"}${unit}`;
  }
  return "-";
}

function ProfileCreditsRecharge() {
  const { t, locale } = useI18n();
  const isZh = locale === "zh";
  const creditsBalance = useUserStore((s) => s.creditsBalance);
  const refreshCredits = useUserStore((s) => s.refreshCredits);
  const [packagesData, setPackagesData] = useState(null);
  const [selectedPkg, setSelectedPkg] = useState("p50");
  const [customYuan, setCustomYuan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeOrder, setActiveOrder] = useState(null);
  const [inlineQrUrl, setInlineQrUrl] = useState("");
  const [paidCredits, setPaidCredits] = useState(0);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [cloudModels, setCloudModels] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void refreshCredits();
    fetchCreditsPackages()
      .then((data) => {
        if (!active) return;
        setPackagesData(data);
        const items = Array.isArray(data?.items) ? data.items.filter((i) => i.enabled !== false) : [];
        if (items.length > 0 && !items.some((i) => i.id === "p50")) {
          setSelectedPkg(items[0].id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshCredits]);

  useEffect(() => {
    let active = true;
    if (!activeOrder) {
      setInlineQrUrl("");
      return undefined;
    }
    if (activeOrder.qrImageUrl) {
      setInlineQrUrl(activeOrder.qrImageUrl);
      return undefined;
    }
    if (activeOrder.payUrl) {
      QRCode.toDataURL(activeOrder.payUrl, { width: 220, margin: 1 })
        .then((url) => {
          if (active) setInlineQrUrl(url);
        })
        .catch(() => {
          if (active) setInlineQrUrl("");
        });
    }
    return () => {
      active = false;
    };
  }, [activeOrder]);

  useEffect(() => {
    if (!activeOrder?.outTradeNo || activeOrder.status === "paid") return undefined;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchCreditOrderStatus(activeOrder.outTradeNo);
        if (!active || !next) return;
        if (next.status === "paid") {
          setPaidCredits(Number(next.credits) || Number(activeOrder.credits) || 0);
          setActiveOrder(null);
          void refreshCredits();
        } else if (next.status === "expired" || next.status === "failed") {
          setActiveOrder(null);
          setError(t("credits.rechargeFailed") || "Order expired");
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeOrder, refreshCredits, t]);

  const items = Array.isArray(packagesData?.items)
    ? packagesData.items.filter((i) => i.enabled !== false)
    : [];
  const customRule = packagesData?.customAmount || { minYuan: 1, maxYuan: 200, creditsPerYuan: 100 };
  const paymentAvailable = Boolean(packagesData?.paymentAvailable);

  const handleCheckout = async () => {
    setError("");
    setPaidCredits(0);
    const isCustom = selectedPkg === "custom";
    const parsedYuan = isCustom ? Number.parseInt(customYuan, 10) : undefined;
    if (
      isCustom &&
      (!Number.isInteger(parsedYuan) ||
        parsedYuan < customRule.minYuan ||
        parsedYuan > customRule.maxYuan)
    ) {
      setError(`${customRule.minYuan}-${customRule.maxYuan} 元`);
      return;
    }
    setBusy(true);
    try {
      const order = await createCreditOrder({
        packageId: selectedPkg,
        channel: "alipay",
        amountYuan: parsedYuan,
      });
      setActiveOrder(order);
    } catch (err) {
      setError(err?.message || t("credits.rechargeUnavailable"));
    } finally {
      setBusy(false);
    }
  };

  const togglePricing = () => {
    const next = !pricingOpen;
    setPricingOpen(next);
    if (next && cloudModels.length === 0 && !modelsLoading) {
      setModelsLoading(true);
      void fetchCloudModelsCatalog()
        .then((res) => {
          if (Array.isArray(res?.items)) setCloudModels(res.items);
        })
        .finally(() => setModelsLoading(false));
    }
  };

  return (
    <div
      data-testid="profile-credits-section"
      className="flex flex-col gap-2.5 rounded-xl bg-white/[0.03] p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] text-neutral-400">{t("user.cloudAccount")}</span>
          <span
            data-testid="profile-credits-balance"
            className="font-mono text-xs font-medium text-[#a7ffd4]"
          >
            {typeof creditsBalance === "number" ? `${creditsBalance} pts` : "..."}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="profile-model-pricing-toggle"
            onClick={togglePricing}
            className="rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] text-[#a7ffd4] transition-colors hover:bg-white/[0.12]"
          >
            {isZh ? (pricingOpen ? "收起价格表" : "模型价格列表") : (pricingOpen ? "Hide pricing" : "Model pricing")}
          </button>
          <button
            type="button"
            onClick={() => void refreshCredits()}
            className="rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:bg-white/[0.12]"
          >
            {isZh ? "刷新" : "Refresh"}
          </button>
        </div>
      </div>

      {pricingOpen ? (
        <div
          data-testid="profile-model-pricing-list"
          className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg bg-black/40 p-2.5"
        >
          {modelsLoading ? (
            <span className="text-[11px] text-neutral-400">{t("common.loading")}</span>
          ) : cloudModels.length === 0 ? (
            <span className="text-[11px] text-neutral-400">
              {isZh ? "暂无可用模型价格" : "No model pricing available"}
            </span>
          ) : (
            cloudModels.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 border-b border-white/[0.05] py-1 last:border-b-0"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[9px] uppercase text-neutral-400">
                    {item.kind}
                  </span>
                  <span className="truncate text-[11px] text-neutral-200">
                    {item.label || item.id}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                  {formatModelPrice(item, isZh)}
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      {paymentAvailable && items.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {items.map((pkg) => {
              const yuan = Math.round(Number(pkg.priceFen || 0) / 100);
              const active = selectedPkg === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  data-testid={`credits-pkg-${pkg.id}`}
                  onClick={() => {
                    setSelectedPkg(pkg.id);
                    setError("");
                  }}
                  className={`relative flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? "border-white/30 bg-white/[0.1] text-neutral-100"
                      : "border-transparent bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08]"
                  }`}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-2 top-2 flex size-4 items-center justify-center rounded-full bg-white text-black"
                    >
                      <IconCheck size={10} strokeWidth={3} />
                    </span>
                  ) : null}
                  <span className="font-mono text-xs font-medium">¥{yuan}</span>
                  <span className="text-[10px] text-neutral-400">{pkg.credits} pts</span>
                </button>
              );
            })}
            <button
              type="button"
              data-testid="credits-pkg-custom"
              onClick={() => {
                setSelectedPkg("custom");
                setError("");
              }}
              className={`relative flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-colors ${
                selectedPkg === "custom"
                  ? "border-white/30 bg-white/[0.1] text-neutral-100"
                  : "border-transparent bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08]"
              }`}
            >
              {selectedPkg === "custom" ? (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 flex size-4 items-center justify-center rounded-full bg-white text-black"
                >
                  <IconCheck size={10} strokeWidth={3} />
                </span>
              ) : null}
              <span className="text-xs font-medium">{t("credits.customAmount") || "自定义"}</span>
              <span className="text-[10px] text-neutral-400">
                ¥{customRule.minYuan}-{customRule.maxYuan}
              </span>
            </button>
          </div>

          {selectedPkg === "custom" ? (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={customRule.minYuan}
                max={customRule.maxYuan}
                step={1}
                value={customYuan}
                onChange={(e) => setCustomYuan(e.target.value)}
                placeholder={`¥ ${customRule.minYuan}-${customRule.maxYuan}`}
                data-testid="credits-custom-yuan-input"
                className={SETTINGS_INPUT_CLASS}
              />
              <span className="shrink-0 font-mono text-[11px] text-neutral-400">
                {Number.parseInt(customYuan, 10) > 0
                  ? `${Number.parseInt(customYuan, 10) * customRule.creditsPerYuan} pts`
                  : ""}
              </span>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="credits-recharge-submit"
              disabled={busy}
              onClick={() => void handleCheckout()}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? (
                t("common.loading")
              ) : (
                <>
                  <AlipayIcon size={15} />
                  <span>{isZh ? "Alipay 充值" : "Alipay Recharge"}</span>
                </>
              )}
            </button>
          </div>

          {activeOrder && (inlineQrUrl || activeOrder.payUrl) ? (
            <div
              data-testid="credits-inline-qr"
              className="flex flex-col items-center gap-2 rounded-xl bg-black/40 p-3"
            >
              {inlineQrUrl ? (
                <img
                  src={inlineQrUrl}
                  alt="Alipay QR"
                  className="h-44 w-44 rounded-lg bg-white p-1.5"
                />
              ) : null}
              <span className="text-[11px] text-neutral-200">
                {isZh ? "请使用支付宝扫码支付" : "Scan with Alipay to pay"} · ¥
                {(Number(activeOrder.amountFen || 0) / 100).toFixed(2)} ({activeOrder.credits} pts)
              </span>
              <div className="flex items-center gap-3 text-[10px] text-neutral-400">
                {activeOrder.payUrl ? (
                  <a
                    href={activeOrder.payUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#a7ffd4] hover:underline"
                  >
                    {isZh ? "无法扫码？打开支付页" : "Open payment page"}
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="hover:text-neutral-200"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          ) : null}

          {paidCredits > 0 ? (
            <p className="text-[11px] text-emerald-400">+{paidCredits} pts</p>
          ) : null}
          {error ? <p className="text-[11px] text-rose-400">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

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
  const updateProfile = useUserStore((s) => s.updateProfile);
  const loadOAuthProviders = useUserStore((s) => s.loadOAuthProviders);
  const oauthProvidersList = useUserStore((s) => s.oauthProvidersList);
  const oauthProvidersState = useUserStore((s) => s.oauthProvidersState);
  const authBusy = useUserStore((s) => s.authBusy);
  const oauthBusyProvider = useUserStore((s) => s.oauthBusyProvider);
  const authError = useUserStore((s) => s.authError);
  const isLoggedIn = Boolean(user?.isLoggedIn);
  const [identity, setIdentity] = useState(loadIdentity);
  const [broken, setBroken] = useState(false);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [avatarColor, setAvatarColor] = useState(ACCOUNT_AVATAR_COLORS[1]);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarError, setAvatarError] = useState("");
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

  const currentAvatar =
    (isLoggedIn && user?.avatarUrl) ||
    (identity.avatarSeed ? avatarUrl(identity.avatarSeed, avatarColor) : null);

  const applyAvatar = async (nextSeed, nextColor = avatarColor) => {
    setAvatarError("");
    setBroken(false);
    setAvatarColor(nextColor);
    updateGuestIdentity({ avatarSeed: nextSeed });
    if (!isLoggedIn) return;
    setAvatarSaving(true);
    try {
      await updateProfile({
        name: user?.name || displayName,
        bio: user?.bio || "",
        avatarUrl: avatarUrl(nextSeed, nextColor),
      });
    } catch (error) {
      setAvatarError(error?.code || "requestFailed");
    } finally {
      setAvatarSaving(false);
    }
  };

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
          <button
            type="button"
            data-testid="profile-avatar"
            title={t("collab.shuffleAvatar") || "更换头像"}
            aria-label={t("collab.shuffleAvatar") || "更换头像"}
            aria-expanded={avatarEditorOpen}
            onClick={() => setAvatarEditorOpen((open) => !open)}
            className="relative flex h-10 w-10 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-neutral-800 text-xs font-medium text-neutral-100 outline-none ring-1 ring-white/10 transition-all hover:ring-[#a7ffd4]/60 focus-visible:ring-2 focus-visible:ring-[#a7ffd4]/60"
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
          </button>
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

      {avatarEditorOpen ? (
        <div
          data-testid="profile-avatar-picker"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2"
        >
          <div className="flex items-center gap-2">
            {ACCOUNT_AVATAR_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={avatarSaving}
                aria-label={`#${hex}`}
                onClick={() =>
                  void applyAvatar(identity.avatarSeed || randomSeed(), hex)
                }
                style={{ backgroundColor: `#${hex}` }}
                className={`h-5 w-5 rounded-full transition-transform hover:scale-110 disabled:opacity-50 ${
                  avatarColor === hex ? "ring-2 ring-white ring-offset-1 ring-offset-neutral-900" : ""
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {avatarError ? (
              <span className="text-[10px] text-rose-400">
                {t(`user.error.${avatarError}`)}
              </span>
            ) : null}
            <button
              type="button"
              data-testid="profile-avatar-shuffle"
              disabled={avatarSaving}
              onClick={() => void applyAvatar(randomSeed(), avatarColor)}
              className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] text-neutral-100 transition-colors hover:bg-white/[0.14] disabled:opacity-50"
            >
              {avatarSaving ? t("common.loading") : (t("collab.shuffleAvatar") || "随机换一个")}
            </button>
          </div>
        </div>
      ) : null}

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

      {isLoggedIn ? <ProfileCreditsRecharge /> : null}
    </SettingsSection>
  );
}
