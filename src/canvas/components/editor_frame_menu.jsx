import PropTypes from "prop-types";
import { IconFrame, IconSection } from "../icons.jsx";
import { TOOL } from "../editor/editor_constants.js";
import { TOOL_SHORTCUTS } from "../editor/editor_shortcuts.js";
import EditorFamilyMenu from "./editor_family_menu.jsx";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";

const FRAME_TOOLS = [TOOL.FRAME, TOOL.SECTION];

const toolButtonClass = (active) =>
  `relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full p-0 transition-all focus-visible:ring-2 focus-visible:ring-[#a7ffd4] focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900 ${
    active
      ? "bg-white text-black font-medium"
      : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
  }`;

export default function EditorFrameMenu({ tool, onTool }) {
  const { t } = useI18n();
  const isActive = FRAME_TOOLS.includes(tool);
  const isSection = tool === TOOL.SECTION;

  const ActiveIcon = isSection ? IconSection : IconFrame;
  const currentLabel = isSection
    ? t("editor.tool.section")
    : t("editor.tool.frame");
  const currentShortcut = isSection
    ? TOOL_SHORTCUTS[TOOL.SECTION] || "⇧S"
    : TOOL_SHORTCUTS[TOOL.FRAME] || "F";

  const items = [
    {
      key: TOOL.FRAME,
      labelKey: "editor.tool.frame",
      Icon: IconFrame,
      active: tool === TOOL.FRAME,
      onChoose: () => onTool(TOOL.FRAME),
    },
    {
      key: TOOL.SECTION,
      labelKey: "editor.tool.section",
      Icon: IconSection,
      active: tool === TOOL.SECTION,
      onChoose: () => onTool(TOOL.SECTION),
    },
  ];

  return (
    <EditorFamilyMenu menuId="frame" items={items}>
      <EditorTooltip title={currentLabel} shortcut={currentShortcut} side="top">
        <button
          type="button"
          onClick={() => onTool(isSection ? TOOL.SECTION : TOOL.FRAME)}
          aria-label={currentLabel}
          aria-pressed={isActive}
          className={toolButtonClass(isActive)}
        >
          <ActiveIcon size={16} />
        </button>
      </EditorTooltip>
    </EditorFamilyMenu>
  );
}

EditorFrameMenu.propTypes = {
  tool: PropTypes.string.isRequired,
  onTool: PropTypes.func.isRequired,
};
