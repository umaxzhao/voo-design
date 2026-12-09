import { describe, expect, it } from 'vitest';
import { STRINGERS_BRAND_TYPES, STRINGERS_BRANDS } from '../../src/canvas/stringers_brands_index.js';

describe('Stringers brand index', () => {
  it('keeps every brand unique and backed by a local DESIGN.md', () => {
    expect(Array.isArray(STRINGERS_BRANDS)).toBe(true);
    expect(STRINGERS_BRANDS.length).toBeGreaterThan(0);
    const slugs = STRINGERS_BRANDS.map((brand) => brand.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const brand of STRINGERS_BRANDS) {
      expect(brand.slug).toMatch(/^[a-z0-9-]+$/);
      expect(brand.id).toBe(`brand-${brand.slug}`);
      expect(brand.cardUrl).toBe(`community/design-md/${brand.slug}/DESIGN.md`);
      expect(brand.colors?.brand).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(brand.appTypes?.length).toBeGreaterThan(0);
    }
  });

  it('declares one category per brand app type', () => {
    const typeSlugs = STRINGERS_BRAND_TYPES.map((type) => type.slug);
    expect(new Set(typeSlugs).size).toBe(typeSlugs.length);
    for (const brand of STRINGERS_BRANDS) {
      for (const appType of brand.appTypes) expect(typeSlugs).toContain(appType);
    }
  });
});
