import PropTypes from "prop-types";
import { TOOL } from "../editor/editor_constants.js";
import { marqueeItemForMode, SELECTION_MENU_IDS, TOOL_FAMILIES } from "../editor/tool_families.js";
import { useI18n } from "../use_i18n.js";
import EditorFamilyMenu, { familyMenuItems } from "./editor_family_menu.jsx";
import { toolFamilyIcon } from "./tool_family_icons.jsx";

import EditorTooltip from "./editor_tooltip.jsx";

const toolButtonClass = (active, isAi = false) =>
  `relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full p-0 transition-all focus-visible:ring-2 focus-visible:ring-[#a7ffd4] focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900 ${
    active
      ? isAi
        ? "bg-[#E5B2FF] text-black font-medium"
        : "bg-white text-black font-medium"
      : isAi
        ? "text-[#E5B2FF] hover:bg-white/15"
        : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
  }`;

/**
 * Top-toolbar Marquee entry. The main button keeps selecting the rectangular
 * marquee; the chevron lists the selection family and its related tools.
 */
export default function EditorMarqueeMenu({
  tool,
  onTool,
  marqueeMode = "rect",
  onMarqueeMode,
}) {
  const { t } = useI18n();
  const isLassoTool = tool === TOOL.LASSO;
  const isRegionTool = tool === TOOL.REGION;
  const isWandTool = tool === TOOL.WAND;
  const isActive = tool === TOOL.MARQUEE || isLassoTool || isRegionTool || isWandTool;

  // Show the icon of the current family mode while one is active.
  const currentItem = marqueeItemForMode(
    isRegionTool ? "region" : isWandTool ? "wand" : isLassoTool ? "lasso" : isActive ? marqueeMode : "rect",
  );
  const isAiTool = Boolean(currentItem?.isAi);
  const ActiveIcon = toolFamilyIcon(currentItem?.icon || "selectionRect");

  const handleMainClick = () => {
    // Re-pressing the button keeps the mode already chosen from the menu.
    if (isActive) return;
    onMarqueeMode?.("rect");
    onTool(TOOL.MARQUEE);
  };

  const label = t("editor.tool.marquee") || "选区";

  const context = { tool, onTool, marqueeMode, onMarqueeMode };
  const byKey = new Map(
    [
      ...familyMenuItems(TOOL_FAMILIES.marquee, context),
      ...familyMenuItems(TOOL_FAMILIES.lasso, context),
    ].map((item) => [item.key, item]),
  );
  const items = SELECTION_MENU_IDS.map((id) => byKey.get(id)).filter(Boolean);

  return (
    <EditorFamilyMenu menuId="marquee" items={items}>
      <EditorTooltip title={label} shortcut="M" side="top">
        <button
          type="button"
          onClick={handleMainClick}
          aria-label={label}
          aria-pressed={isActive}
          className={toolButtonClass(isActive, isAiTool)}
        >
          <ActiveIcon size={16} className={isAiTool && !isActive ? "text-[#E5B2FF]" : undefined} />
        </button>
      </EditorTooltip>
    </EditorFamilyMenu>
  );
}

EditorMarqueeMenu.propTypes = {
  tool: PropTypes.string.isRequired,
  onTool: PropTypes.func.isRequired,
  marqueeMode: PropTypes.string,
  onMarqueeMode: PropTypes.func,
};
