/** Case-insensitive property search shared by the panel and its unit test. */
export function normalizePropertyQuery(query) {
  return String(query ?? "").trim().toLowerCase();
}

/**
 * Splits the panel's sections into visible and hidden keys.
 *
 * A section matches on its title plus whatever text the section rendered
 * (field labels, aria-labels), so "opacity" finds Appearance even though the
 * heading is not named after it.
 */
export function filterPropertySections(sections, query) {
  const needle = normalizePropertyQuery(query);
  if (!needle) {
    return { visible: sections, hiddenKeys: new Set(), empty: false };
  }
  const visible = sections.filter((section) =>
    normalizePropertyQuery(`${section.title ?? ""} ${section.text ?? ""}`).includes(needle),
  );
  const visibleKeys = new Set(visible.map((section) => section.key));
  return {
    visible,
    hiddenKeys: new Set(sections.filter((section) => !visibleKeys.has(section.key)).map((section) => section.key)),
    empty: visible.length === 0,
  };
}
