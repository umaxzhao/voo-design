/**
 * One source of truth for the mobile/tablet layout cutoff.
 *
 * The JS layout state (App's split view) and the mobile CSS media queries both
 * use this width, inclusive: a viewport of exactly 768px is mobile. CSS cannot
 * import this module, so editor_mobile_layout.css repeats the number and
 * tests/unit/editor_mobile_layout.test.jsx asserts the two stay in sync.
 */
export const MOBILE_LAYOUT_MAX_WIDTH = 768;
export const MOBILE_LAYOUT_QUERY = `(max-width: ${MOBILE_LAYOUT_MAX_WIDTH}px)`;
