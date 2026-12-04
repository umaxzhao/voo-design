/**
 * Fill and stroke colour section: Figma-style split where shapes get both,
 * strokes/lines get the stroke alone, and text gets the fill alone.
 */

import PropTypes from "prop-types";
import { Swatch, HexField, HEX_COLOUR, parseHex } from "./colour_swatch.jsx";
import { FillSection } from "./colour_fill_section.jsx";
import { StrokeSection } from "./colour_stroke_section.jsx";

export { Swatch, HexField, FillSection, StrokeSection, HEX_COLOUR, parseHex };

/**
 * Fill and stroke, the Figma split: shapes get both, brush/arrow strokes get
 * the stroke alone, text gets the fill alone.
 */
export default function ColourSection({
  object,
  engine = null,
  showFill = true,
  showStroke = true,
  edit,
  editAndCommit,
  commitNow = undefined,
  selectedNodes = [],
  getBitmap = null,
  bindings = null,
  frameFallbackFill = null,
  replaceBitmap = null,
}) {
  return (
    <>
      {showFill && <FillSection
        object={object}
        engine={engine}
        fallbackFill={frameFallbackFill}
        edit={edit}
        editAndCommit={editAndCommit}
        commitNow={commitNow}
        selectedNodes={selectedNodes}
        getBitmap={getBitmap}
        bindings={bindings}
        replaceBitmap={replaceBitmap}
      />}
      {showStroke && <StrokeSection
        object={object}
        edit={edit}
        editAndCommit={editAndCommit}
        commitNow={commitNow}
        selectedNodes={selectedNodes}
        bindings={bindings}
      />}
    </>
  );
}

ColourSection.propTypes = {
  object: PropTypes.object.isRequired,
  engine: PropTypes.object,
  showFill: PropTypes.bool,
  showStroke: PropTypes.bool,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  /** Selected node objects when several are picked (plan 1.9). */
  selectedNodes: PropTypes.array,
  getBitmap: PropTypes.func,
  bindings: PropTypes.object,
  /** A frame with no explicit fill shows the page backdrop until edited. */
  frameFallbackFill: PropTypes.string,
  replaceBitmap: PropTypes.func,
};
