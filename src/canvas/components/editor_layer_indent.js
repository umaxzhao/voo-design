/**
 * Layer tree indentation shared by visible, inactive and instance-child rows.
 *
 * A root row sits flush with the panel edge (depth 0 adds no padding); each
 * nesting level adds one small step, enough to read the hierarchy without
 * eating the name column. The hierarchy guide line marks the parent's content
 * origin, so it is one step behind the row it belongs to.
 */
export const LAYER_INDENT_STEP = 12;

export function layerIndentPx(depth) {
  return Math.max(0, Number(depth) || 0) * LAYER_INDENT_STEP;
}
