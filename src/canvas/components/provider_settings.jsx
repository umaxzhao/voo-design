import PropTypes from "prop-types";
import { useEffect, useMemo, useState } from "react";
import {
  PROVIDERS_ORDER_ZH,
  PROVIDERS_ORDER_EN,
  withDefaultProviderFirst,
} from "../../shared/providers.js";
import {
  getStoredCustomProviders,
  deleteStoredCustomProvider,
  saveStoredCustomProvider,
} from "../../shared/custom_providers.js";
import { IconAdd } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import { useProviderConfigs } from "../use_provider_state.js";
import { useAllProviderVerifications } from "./provider_verification_state.js";
import { ProviderLogo } from "./provider_icons.jsx";
import ProviderCard from "./provider_card.jsx";
import ProviderModelList from "./provider_model_list.jsx";
import CustomProviderForm from "./custom_provider_form.jsx";
import {
  ALL_PROVIDERS,
  DEFAULT_ESSENTIAL_PROVIDERS,
  PROVIDER_CATEGORY,
  PROVIDER_CATEGORY_TABS,
  USER_ADDED_PROVIDERS_KEY,
  getStoredUserAddedProviders,
} from "./provider_definitions.js";
import { getProviderStatusInfo } from "./provider_status_helpers.js";

export default function ProviderSettings({ activeProviderId = null }) {
  const { t, locale } = useI18n();
  const isEn = typeof locale === "string" && locale.startsWith("en");
  const orderList = isEn ? PROVIDERS_ORDER_EN : PROVIDERS_ORDER_ZH;

  const provider = useProviderConfigs();
  const verifications = useAllProviderVerifications();
  const [category, setCategory] = useState(PROVIDER_CATEGORY.RECOMMENDED);
  const [customFormMode, setCustomFormMode] = useState(null);
  const [userAddedIds, setUserAddedIds] = useState(getStoredUserAddedProviders);
  const [customProviders, setCustomProviders] = useState(
    getStoredCustomProviders,
  );

  useEffect(() => {
    const onCustomChange = () => {
      setCustomProviders(getStoredCustomProviders());
    };
    window.addEventListener("ciw-custom-providers-changed", onCustomChange);
    return () => {
      window.removeEventListener(
        "ciw-custom-providers-changed",
        onCustomChange,
      );
    };
  }, []);

  const allProvidersList = useMemo(() => {
    const sortedBuiltIns = [...ALL_PROVIDERS].sort((a, b) => {
      const idxA = orderList.indexOf(a.id);
      const idxB = orderList.indexOf(b.id);
      return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
    });
    return [
      ...sortedBuiltIns,
      ...customProviders.map((cp) => ({
        id: cp.id,
        category: PROVIDER_CATEGORY.CUSTOM,
        label: cp.name || cp.label,
        defaultBaseUrl: cp.defaultBaseUrl,
        isCustom: true,
      })),
    ];
  }, [customProviders, orderList]);

  const configuredIds = useMemo(
    () =>
      Object.keys(provider.configs).filter((id) =>
        Boolean(provider.configs[id]?.configured || provider.configs[id]),
      ),
    [provider.configs],
  );

  const recommendedProviders = useMemo(() => {
    const combinedIds = new Set([
      ...configuredIds,
      ...DEFAULT_ESSENTIAL_PROVIDERS,
      ...userAddedIds,
      ...(activeProviderId ? [activeProviderId] : []),
    ]);
    const list = withDefaultProviderFirst(
      allProvidersList.filter((p) => combinedIds.has(p.id)),
    );
    return [...list].sort((a, b) => {
      const aConf = configuredIds.includes(a.id) ? 0 : 1;
      const bConf = configuredIds.includes(b.id) ? 0 : 1;
      return aConf - bConf;
    });
  }, [activeProviderId, allProvidersList, configuredIds, userAddedIds]);

  const displayedProviders = useMemo(() => {
    if (category === PROVIDER_CATEGORY.RECOMMENDED) return recommendedProviders;
    const filtered = allProvidersList.filter((p) => p.category === category);
    return [...filtered].sort((a, b) => {
      const aConf = configuredIds.includes(a.id) ? 0 : 1;
      const bConf = configuredIds.includes(b.id) ? 0 : 1;
      return aConf - bConf;
    });
  }, [allProvidersList, category, configuredIds, recommendedProviders]);

  const defaultInitialId =
    activeProviderId ||
    (recommendedProviders.length > 0 ? recommendedProviders[0].id : null);
  const [activeId, setActiveId] = useState(defaultInitialId);

  useEffect(() => {
    if (activeProviderId) {
      setActiveId(activeProviderId);
      setUserAddedIds((prev) => {
        if (prev.includes(activeProviderId)) return prev;
        const next = [...prev, activeProviderId];
        try {
          localStorage.setItem(USER_ADDED_PROVIDERS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
  }, [activeProviderId]);

  const active =
    (activeId ? allProvidersList.find((p) => p.id === activeId) : null) ||
    displayedProviders[0] ||
    recommendedProviders[0] ||
    null;

  const handleSelectCategory = (nextCategory) => {
    setCategory(nextCategory);
    setCustomFormMode(null);
    const nextList =
      nextCategory === PROVIDER_CATEGORY.RECOMMENDED
        ? recommendedProviders
        : allProvidersList.filter((p) => p.category === nextCategory);
    if (nextList.length > 0 && !nextList.some((p) => p.id === activeId)) {
      setActiveId(nextList[0].id);
    }
  };

  const handleSelectProvider = (providerId) => {
    setCustomFormMode(null);
    setActiveId(providerId);
    setUserAddedIds((prev) => {
      if (prev.includes(providerId)) return prev;
      const next = [...prev, providerId];
      try {
        localStorage.setItem(USER_ADDED_PROVIDERS_KEY, JSON.stringify(next));
      } catch {
        // storage ignored
      }
      return next;
    });
  };

  const handleStartAddCustom = () => {
    setCategory(PROVIDER_CATEGORY.CUSTOM);
    setCustomFormMode({ mode: "create" });
  };

  const handleEditCustom = (providerId) => {
    const found = customProviders.find((p) => p.id === providerId);
    if (found) {
      setCustomFormMode({ mode: "edit", provider: found });
    }
  };

  const handleSaveCustom = (providerData) => {
    const saved = saveStoredCustomProvider(providerData);
    setCustomFormMode(null);
    if (saved?.id) {
      handleSelectProvider(saved.id);
    }
  };

  const handleCancelCustom = () => {
    setCustomFormMode(null);
  };

  const handleDeleteCustom = (providerId) => {
    deleteStoredCustomProvider(providerId);
    if (customFormMode?.provider?.id === providerId) {
      setCustomFormMode(null);
    }
    setUserAddedIds((prev) => {
      const next = prev.filter((id) => id !== providerId);
      try {
        localStorage.setItem(USER_ADDED_PROVIDERS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (activeId === providerId) {
      const remaining = recommendedProviders.filter((p) => p.id !== providerId);
      setActiveId(remaining.length > 0 ? remaining[0].id : null);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Category filter strip + Add Custom button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={t("settings.tabApiModel")}
          className="flex flex-wrap items-center gap-1"
        >
          {PROVIDER_CATEGORY_TABS.map((cat) => {
            const activeCat = category === cat.id;
            const customCount =
              cat.id === PROVIDER_CATEGORY.CUSTOM ? customProviders.length : 0;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCat}
                data-testid={`provider-category-${cat.id}`}
                onClick={() => handleSelectCategory(cat.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  activeCat
                    ? "bg-white/[0.12] font-medium text-neutral-100"
                    : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
                }`}
              >
                {t(cat.labelKey)}
                {customCount > 0 ? ` (${customCount})` : ""}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="add-custom-provider-tile"
          onClick={handleStartAddCustom}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
            customFormMode?.mode === "create"
              ? "bg-white/[0.12] text-neutral-100"
              : "bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08] hover:text-neutral-100"
          }`}
        >
          <IconAdd size={12} strokeWidth={1.5} className="shrink-0" />
          <span>{t("settings.addCustomProvider")}</span>
        </button>
      </div>

      {/* Provider selector grid */}
      {displayedProviders.length > 0 ? (
        <div
          role="listbox"
          aria-label={t("settings.tabApiModel")}
          className="grid w-full grid-cols-2 gap-1.5 sm:grid-cols-3"
        >
          {displayedProviders.map((tab) => {
            const isSelected =
              customFormMode?.mode === "edit"
                ? tab.id === customFormMode.provider?.id
                : !customFormMode && tab.id === active?.id;
            const isConfigured = configuredIds.includes(tab.id);
            const verification = verifications.get(tab.id);
            const { statusText, dotClass, isError } = getProviderStatusInfo(t, {
              configured: isConfigured,
              verification,
            });
            const label = tab.labelKey ? t(tab.labelKey) : tab.label;

            return (
              <button
                key={tab.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`provider-tile-${tab.id}`}
                onClick={() => handleSelectProvider(tab.id)}
                title={isError ? statusText : label}
                className={`group flex h-10 w-full min-w-0 items-center gap-2 rounded-xl px-2.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  isSelected
                    ? "bg-white/[0.12] font-medium text-neutral-100"
                    : isConfigured
                      ? "bg-white/[0.06] text-neutral-200 hover:bg-white/[0.1]"
                      : "bg-white/[0.03] text-neutral-400 hover:bg-white/[0.07] hover:text-neutral-200"
                }`}
              >
                <ProviderLogo providerId={tab.id} size={15} />
                <span className="min-w-0 flex-1 truncate text-[11px]">
                  {label}
                </span>
                {isConfigured && (
                  <span
                    aria-hidden="true"
                    className={`size-1.5 shrink-0 rounded-full ${dotClass}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      ) : !customFormMode ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-neutral-900 px-4 py-8 text-center">
          <p className="text-xs text-neutral-400">
            {t("settings.providers.emptyCustom")}
          </p>
          <button
            type="button"
            onClick={handleStartAddCustom}
            className="flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <IconAdd size={13} strokeWidth={1.5} />
            <span>{t("settings.addCustomProvider")}</span>
          </button>
        </div>
      ) : null}

      {/* Selected Provider Detail Card or Custom Form */}
      {customFormMode ? (
        <CustomProviderForm
          key={customFormMode.provider?.id || "new-custom"}
          initialProvider={customFormMode.provider}
          onSave={handleSaveCustom}
          onCancel={handleCancelCustom}
        />
      ) : active && displayedProviders.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl bg-neutral-900 p-4">
            <ProviderCard
              key={active.id}
              flush
              providerId={active.id}
              label={active.labelKey ? t(active.labelKey) : active.label}
              description={
                active.descriptionKey ? t(active.descriptionKey) : undefined
              }
              defaultBaseUrl={active.defaultBaseUrl}
              isCustom={Boolean(active.isCustom)}
              onDeleteCustom={() => handleDeleteCustom(active.id)}
              onEditCustom={() => handleEditCustom(active.id)}
            />
          </div>

          <div className="rounded-2xl bg-neutral-900 p-4">
            <ProviderModelList
              key={`${active.id}-models`}
              providerId={active.id}
              configured={configuredIds.includes(active.id)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

ProviderSettings.propTypes = {
  activeProviderId: PropTypes.string,
};
