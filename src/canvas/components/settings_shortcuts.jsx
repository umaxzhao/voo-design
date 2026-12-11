import PropTypes from "prop-types";
import { useMemo, useState } from "react";
import { DESIGN_SHORTCUT_GROUPS } from "../../shared/editor-shortcut-catalog.js";
import { IconClose, IconSearch, ICON_STROKE_WIDTH } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import SettingsSection from "./settings_section.jsx";
import EditorTooltip from "./editor_tooltip.jsx";

function Kbd({ children }) {
  return (
    <kbd className="min-w-5 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-center font-mono text-[10px] font-medium text-neutral-200">
      {children}
    </kbd>
  );
}

Kbd.propTypes = {
  children: PropTypes.node.isRequired,
};

// Augmented design shortcuts including boolean ops and vector paths
const ENRICHED_DESIGN_GROUPS = [
  ...DESIGN_SHORTCUT_GROUPS,
  {
    id: "vector-boolean",
    titleKey: "settings.shortcuts.booleanTitle",
    shortcuts: [
      { key: "⌥⌘U", labelKey: "settings.shortcuts.union" },
      { key: "⌥⌘S", labelKey: "settings.shortcuts.subtract" },
      { key: "⌥⌘I", labelKey: "settings.shortcuts.intersect" },
      { key: "⌥⌘X", labelKey: "settings.shortcuts.exclude" },
      { key: "⇧⌥⌘O", labelKey: "settings.shortcuts.expandStroke" },
      { key: "⇧⌘;'", labelKey: "settings.shortcuts.toggleSnapping" },
    ],
  },
];

export default function SettingsShortcuts({ asSection = true }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");

  const filteredGroups = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return ENRICHED_DESIGN_GROUPS;

    return ENRICHED_DESIGN_GROUPS.map((group) => {
      const matchingShortcuts = (group.shortcuts ?? []).filter((item) => {
        const localizedLabel = t(item.labelKey);
        if (localizedLabel.toLowerCase().includes(trimmed)) return true;
        if (item.key && item.key.toLowerCase().includes(trimmed)) return true;
        return false;
      });
      return {
        ...group,
        shortcuts: matchingShortcuts,
      };
    }).filter((group) => group.shortcuts.length > 0);
    // The translator is stable across locale changes; filtered labels are not.
  }, [query, t, locale]);

  const content = (
    <div className="flex flex-col gap-4" data-testid="settings-shortcuts">
      {/* Search Input */}
      <div className="relative flex items-center">
        <IconSearch
          size={14}
          strokeWidth={ICON_STROKE_WIDTH}
          className="pointer-events-none absolute left-3 text-neutral-500"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
          }}
          placeholder={t("settings.shortcuts.search")}
          aria-label={t("editor.shortcuts.title")}
          className="h-9 w-full rounded-xl bg-white/[0.06] pl-9 pr-9 text-xs text-neutral-200 placeholder-neutral-400 outline-none transition-colors focus:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        />
        {query ? (
          <EditorTooltip title={t("settings.shortcuts.clear")}>
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("settings.shortcuts.clear")}
              title={t("settings.shortcuts.clear")}
              className="absolute right-2.5 flex size-5 items-center justify-center rounded-full text-neutral-400 transition-colors hover:text-white"
            >
              <IconClose size={12} strokeWidth={ICON_STROKE_WIDTH} />
            </button>
          </EditorTooltip>
        ) : null}
      </div>

      {/* Groups */}
      <div className="flex flex-col gap-3">
        {filteredGroups.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.04] py-10 text-center text-xs text-neutral-400">
            {t("settings.shortcuts.noMatching")}
          </div>
        ) : (
          filteredGroups.map((group) => {
            const groupTitle = t(group.titleKey);

            return (
              <section key={group.id} className="overflow-hidden rounded-2xl bg-white/[0.04]">
                <h3 className="bg-white/[0.02] px-4 py-2 text-[11px] font-medium text-neutral-300">
                  {groupTitle}
                </h3>
                <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-3 py-2.5 sm:grid-cols-2">
                  {group.shortcuts.map((item) => {
                    const label = t(item.labelKey);

                    return (
                      <div
                        key={`${item.labelKey}:${item.key}`}
                        className="flex min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-white/[0.04]"
                      >
                        <span className="truncate font-normal text-neutral-200">{label}</span>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.key.split(" / ").map((kPart, i, arr) => (
                            <span key={kPart} className="flex items-center gap-1">
                              <Kbd>{kPart}</Kbd>
                              {i < arr.length - 1 && (
                                <span className="text-[10px] text-neutral-500">/</span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );

  if (!asSection) return content;

  return (
    <SettingsSection
      title={t("settings.shortcuts.title")}
      hint={t("settings.shortcuts.description")}
    >
      {content}
    </SettingsSection>
  );
}

SettingsShortcuts.propTypes = {
  asSection: PropTypes.bool,
};
