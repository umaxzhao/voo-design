/** Native geometry snapshots are stored in their owner's space. Master fields
 * and literal overrides need the owner's uniform scale, with no change to the
 * direction vectors, percentages or normalized gradient coordinates. */
const DISTANCES = [
  "stackPadding", "stackHorizontalPadding", "stackVerticalPadding", "stackPaddingRight", "stackPaddingBottom",
  "stackSpacing", "stackCounterSpacing", "cornerRadius", "rectangleTopLeftCornerRadius", "rectangleTopRightCornerRadius",
  "rectangleBottomLeftCornerRadius", "rectangleBottomRightCornerRadius", "strokeWeight",
  "borderTopWeight", "borderBottomWeight", "borderLeftWeight", "borderRightWeight", "fontSize",
  "paragraphIndent", "paragraphSpacing",
];
const BOUND_DISTANCES = {
  STACK_PADDING_LEFT: "stackHorizontalPadding", STACK_PADDING_TOP: "stackVerticalPadding",
  STACK_PADDING_RIGHT: "stackPaddingRight", STACK_PADDING_BOTTOM: "stackPaddingBottom",
  STACK_SPACING: "stackSpacing", STACK_COUNTER_SPACING: "stackCounterSpacing",
};
const vector = (v, scale) => ({ x: v.x * scale, y: v.y * scale });

export function scaledInstanceFields(record, scale) {
  if (scale === 1) return record;
  const result = { ...record };
  if (record.size) result.size = vector(record.size, scale);
  if (record.transform) result.transform = { ...record.transform,
    m02: (record.transform.m02 ?? 0) * scale, m12: (record.transform.m12 ?? 0) * scale };
  for (const field of DISTANCES) if (Number.isFinite(record[field])) result[field] = record[field] * scale;
  for (const field of ["lineHeight", "letterSpacing"]) {
    const distance = record[field];
    if (distance?.units === "PIXELS") result[field] = { ...distance, value: distance.value * scale };
  }
  if (record.dashPattern) result.dashPattern = record.dashPattern.map(d => d * scale);
  for (const field of ["fillGeometry", "strokeGeometry"]) {
    if (Array.isArray(record[field])) result[field] = record[field].map(g => ({ ...g, coordinateScale: scale }));
  }
  if (Array.isArray(record.effects)) result.effects = record.effects.map(effect => ({
    ...effect, ...(effect.offset && { offset: vector(effect.offset, scale) }),
    ...(Number.isFinite(effect.radius) && { radius: effect.radius * scale }),
    ...(Number.isFinite(effect.spread) && { spread: effect.spread * scale }),
  }));
  if (record.derivedTextData?.glyphs) result.derivedTextData = {
    ...record.derivedTextData,
    glyphs: record.derivedTextData.glyphs.map(glyph => ({
      ...glyph, ...(Number.isFinite(glyph.fontSize) && { fontSize: glyph.fontSize * scale }),
      ...(glyph.position && { position: vector(glyph.position, scale) }),
    })),
  };
  return result;
}

/** A newly declared nested layout alias belongs to its declaring instance.
 * Reuse a local literal only when its value is unambiguous across source modes. */
export function resolvedLayoutOverrides(record, scale, variableOf) {
  const result = { ...scaledInstanceFields(record, scale) };
  for (const entry of record.parameterConsumptionMap?.entries ?? []) {
    const field = BOUND_DISTANCES[entry.variableField];
    const alias = entry.variableData?.value?.alias?.guid;
    if (!field || !alias) continue;
    const values = variableOf(alias)?.variableDataValues?.entries?.map(mode => mode.variableData?.value?.floatValue);
    if (values?.length && Number.isFinite(values[0]) && values.every(value => value === values[0])) {
      result[field] = values[0] * scale;
    }
  }
  return result;
}
