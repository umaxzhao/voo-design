/** Existing text layers share compact typography controls and keep extras behind one entry. */
import PropTypes from "prop-types";
import { RectangleHorizontal } from "lucide-react";
import { commonValue, MIXED } from "../../editor/selection_values.js";
import { CollapsibleSection } from "./property_section.jsx";
import { useI18n } from "../../use_i18n.js";
import TypographyBasics from "./text-typography-basics.jsx";
import TextAdvancedOptions from "./text-advanced-options.jsx";
import { TextField, TextMetricField, TextSegmentedGroup, TextToggleButton } from "./text-typography-controls.jsx";

function AutoWidthIcon() {
  return (
    <svg width="15" height="13" viewBox="0 0 15 13" fill="none" aria-hidden="true">
      <path d="M1.8 6.5h11.4M1.8 6.5 3.8 4.6M1.8 6.5 3.8 8.4M13.2 6.5 11.2 4.6M13.2 6.5 11.2 8.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FixedWidthIcon() {
  return (
    <svg width="15" height="13" viewBox="0 0 15 13" fill="none" aria-hidden="true">
      <path d="M3.2 2.2v8.6M11.8 2.2v8.6M3.2 6.5h8.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export default function TextSection({ object, edit, editAndCommit, commitNow, selectedNodes = [] }) {
  const { t } = useI18n();
  const fixedWidth = object.boxWidth > 0;
  const mixedBaselineShift = selectedNodes.length > 1 && commonValue(selectedNodes, "baselineShift") === MIXED;
  const metricProps = { onCommit: commitNow, scrubHint: t("editor.props.dragToAdjust") };
  return (
    <CollapsibleSection title={t("editor.props.textStyle")} defaultOpen storageKey={`textStyle.${object.kind}`}>
      <div className="flex flex-col gap-1.5" data-testid="text-typography-section">
        <TypographyBasics
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          selectedNodes={selectedNodes}
        />
        <div className={`grid gap-1.5 ${fixedWidth ? "grid-cols-2" : "grid-cols-1"}`}>
          <TextField label={t("editor.props.widthMode")}>
            <TextSegmentedGroup>
              <TextToggleButton
                active={!fixedWidth}
                onClick={() => editAndCommit({ boxWidth: 0 })}
                label={t("editor.props.autoWidth")}
              ><AutoWidthIcon /></TextToggleButton>
              <TextToggleButton
                active={fixedWidth}
                onClick={() => editAndCommit({ boxWidth: Math.max(8, Math.round(object.boxWidth || object.width || 100)) })}
                label={t("editor.props.fixedWidth")}
              ><FixedWidthIcon /></TextToggleButton>
            </TextSegmentedGroup>
          </TextField>
          {fixedWidth ? <TextMetricField
            {...metricProps}
            label={t("editor.props.boxWidth")}
            icon={RectangleHorizontal}
            unit="px"
            min={8}
            max={8192}
            value={Math.round(object.boxWidth)}
            onChange={(value) => edit({ boxWidth: value })}
          /> : null}
        </div>
        <TextAdvancedOptions
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          mixedBaselineShift={mixedBaselineShift}
        />
      </div>
    </CollapsibleSection>
  );
}
TextSection.propTypes = {
  object: PropTypes.object.isRequired,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  selectedNodes: PropTypes.array,
};
