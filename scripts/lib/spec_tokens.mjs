/**
 * Shared spec-token parsers for the catalog index generators.
 *
 * Both the cn style generator and the Stringers importer read the same
 * frontmatter shape:
 *
 *   radius: { chip: 999, card: 20, button: 999, panel: 24 }
 *   type:
 *     hero: "PingFang SC · 30pt · 700"
 *     body: "PingFang SC · 15pt · 400"
 */

export function specRadius(frontmatter) {
  const block = frontmatter.match(/^radius:\s*\{([^}]*)\}/m);
  if (!block) return null;
  const out = {};
  for (const match of block[1].matchAll(/([\w-]+):\s*(\d+)/g)) out[match[1]] = Number(match[2]);
  return Object.keys(out).length ? out : null;
}

/** Type roles in px (1pt = 4/3 px); roles without a numeric size are skipped. */
export function specTypeScale(frontmatter) {
  const block = frontmatter.match(/^type:\n((?:  .*\n?)*)/m);
  if (!block) return null;
  const out = {};
  for (const line of block[1].split("\n")) {
    const match = line.match(/^\s+([\w-]+):\s*"([^"]+)"/);
    const pt = Number(match?.[2].match(/([\d.]+)pt/)?.[1]);
    if (match && Number.isFinite(pt)) out[match[1]] = Math.round((pt * 4) / 3);
  }
  return Object.keys(out).length ? out : null;
}
