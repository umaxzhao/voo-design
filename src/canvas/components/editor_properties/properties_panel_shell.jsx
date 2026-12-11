/**
 * The docked panel shell every properties panel shares: Design's own, and the
 * 3D and Motion inspectors. One container, header and scroll area, so the
 * three modes read as the same editor.
 */
import PropTypes from "prop-types";
import { useI18n } from "../../use_i18n.js";
import PropertiesPanelHeader from "./properties_panel_header.jsx";
import { DOCKED_PANEL_MAX_HEIGHT_CLASS } from "../editor_panel_clearance.js";
import { useRailA11y } from "../editor_hooks/use_rail_a11y.js";

export default function PropertiesPanelShell({
  showHeader = true,
  ariaLabel = null,
  swapSide = false,
  bottomInset = 0,
  onToggleSide = null,
  onClosePanels = null,
  mobileExpanded = false,
  onMobileToggleExpanded = null,
  testId = undefined,
  railStatic = false,
  onPointerEnter = undefined,
  onPointerLeave = undefined,
  children = null,
}) {
  const { t } = useI18n();
  const rail = useRailA11y(testId ? `${testId}-content` : undefined);
  const sideClass = swapSide ? "left-4" : "right-4";
  // The canvas-local timeline owns the reserved bottom area: keep the
  // horizontal placement and centre within the height that is left.
  const panelClass = `flex flex-col ${showHeader ? "[&>div:first-child]:shrink-0" : ""} ${DOCKED_PANEL_MAX_HEIGHT_CLASS} absolute ${sideClass} top-1/2 z-30 w-72 -translate-y-1/2 rounded-3xl bg-black/95 ${showHeader ? "p-3" : "pointer-events-auto"} shadow-panel backdrop-blur-md font-mono text-neutral-200 transition-[top,max-height,transform] duration-200 ease-out`;
  const panelStyle =
    bottomInset > 0
      ? {
          top: `calc(50% - ${bottomInset / 2}px)`,
          maxHeight: `calc(100% - ${bottomInset + 80}px)`,
        }
      : undefined;
  // The scrollbar stays hidden in both states so opening the timeline never
  // changes the panel's inner width.
  const contentClass = `no-scrollbar overflow-x-hidden overflow-y-auto ${
    bottomInset > 0 ? "min-h-0" : "min-h-0 max-h-[75vh]"
  }`;
  return (
    <aside
      data-testid={testId}
      data-rail-static={railStatic ? "true" : undefined}
      tabIndex={0}
      {...rail.railProps}
      data-rail-label={ariaLabel ?? t("editor.properties")}
      aria-label={ariaLabel ?? t("editor.properties")}
      className={panelClass}
      style={panelStyle}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {showHeader ? (
        <PropertiesPanelHeader
        onToggleSide={onToggleSide}
        onClosePanels={onClosePanels}
        mobileExpanded={mobileExpanded}
        onMobileToggleExpanded={onMobileToggleExpanded}
        t={t}
        />
      ) : null}
      <div id={testId ? `${testId}-content` : undefined} className={contentClass}>{children}</div>
    </aside>
  );
}

PropertiesPanelShell.propTypes = {
  showHeader: PropTypes.bool,
  ariaLabel: PropTypes.string,
  swapSide: PropTypes.bool,
  bottomInset: PropTypes.number,
  onToggleSide: PropTypes.func,
  onClosePanels: PropTypes.func,
  mobileExpanded: PropTypes.bool,
  onMobileToggleExpanded: PropTypes.func,
  testId: PropTypes.string,
  railStatic: PropTypes.bool,
  onPointerEnter: PropTypes.func,
  onPointerLeave: PropTypes.func,
  children: PropTypes.node,
};
