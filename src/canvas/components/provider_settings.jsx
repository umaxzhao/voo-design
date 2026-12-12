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
import ProviderCategoryTabs from "./provider_category_tabs.jsx";
import ProviderModelList from "./provider_model_list.jsx";
import CustomProviderForm from "./custom_provider_form.jsx";
import {
  ALL_PROVIDERS,
  DEFAULT_ESSENTIAL_PROVIDERS,
  PROVIDER_CATEGORY,
  USER_ADDED_PROVIDERS_KEY,
  getStoredUserAddedProviders,
} from "./provider_definitions.js";
import { getProviderStatusInfo } from "./provider_status_helpers.js";
import { nextTabIndex } from "./tab_roving.js";

/**
 * Roving index for the provider listbox: arrows move along both axes
 * (wrapping), Home and End jump to the ends. A selected provider that is not
 * listed starts from the first tile, matching the rendered tab stop.
 */
export function providerOptionIndex(ids, selectedId, key) {
  const normalized =
    key === "ArrowDown" ? "ArrowRight" : key === "ArrowUp" ? "ArrowLeft" : key;
  const index = ids.indexOf(selectedId);
  const target = nextTabIndex(normalized, index < 0 ? 0 : index, ids.length);
  return target === null ? null : ids[target];
}

/**
 * Provider selector as an ARIA listbox: one tab stop on the selected tile,
 * arrows move the selection (wrapping), Home/End jump to the ends, and focus
 * follows the selection.
 */
export function ProviderSelectorGrid({
  providers,
  selectedId,
  configuredIds = [],
  verifications = new Map(),
  onSelect,
  t,
}) {
  const ids = providers.map((provider) => provider.id);
  const hasSelection = ids.includes(selectedId);
  const handleKeyDown = (event) => {
    const targetId = providerOptionIndex(ids, selectedId, event.key);
    if (targetId === null) return;
    event.preventDefault();
    onSelect?.(targetId);
    // The tiles are siblings inside the listbox, so focus follows selection.
    event.currentTarget
      .querySelectorAll('[role="option"]')
      [ids.indexOf(targetId)]?.focus();
  };

  return (
    <div
      role="listbox"
      aria-label={t("settings.tabApiModel")}
      onKeyDown={handleKeyDown}
      className="grid w-full grid-cols-2 gap-1.5 sm:grid-cols-3"
    >
      {providers.map((tab, index) => {
        const isSelected = tab.id === selectedId;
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
            tabIndex={isSelected || (!hasSelection && index === 0) ? 0 : -1}
            data-testid={`provider-tile-${tab.id}`}
            onClick={() => onSelect?.(tab.id)}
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
  );
}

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
        <ProviderCategoryTabs
          activeId={category}
          onSelect={handleSelectCategory}
          label={t("settings.tabApiModel")}
          counts={{ [PROVIDER_CATEGORY.CUSTOM]: customProviders.length }}
          t={t}
        />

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
        <ProviderSelectorGrid
          providers={displayedProviders}
          selectedId={
            customFormMode?.mode === "edit"
              ? customFormMode.provider?.id
              : customFormMode
                ? null
                : active?.id
          }
          configuredIds={configuredIds}
          verifications={verifications}
          onSelect={handleSelectProvider}
          t={t}
        />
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

ProviderSelectorGrid.propTypes = {
  providers: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      label: PropTypes.string,
      labelKey: PropTypes.string,
    }),
  ).isRequired,
  selectedId: PropTypes.string,
  configuredIds: PropTypes.arrayOf(PropTypes.string),
  verifications: PropTypes.instanceOf(Map),
  onSelect: PropTypes.func,
  t: PropTypes.func.isRequired,
};

ProviderSettings.propTypes = {
  activeProviderId: PropTypes.string,
};
