import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { svgBytesToVooFile } from "../../src/canvas/store/svg_document_io.js";
import { loadLocale } from "../../src/shared/i18n.js";
import { importInlineSvg } from "../../src/canvas/editor/html_import_svg.js";

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">';

/** The first imported rect, in document coordinates. */
function firstRect(svg) {
  const { nodes } = parseSvgStringToNodes(svg);
  expect(nodes.length).toBeGreaterThan(0);
  const node = nodes.find((candidate) => !candidate.maskBase);
  expect(node).toBeTruthy();
  return { x: node.x, y: node.y, width: node.width, height: node.height };
}

describe("nested <svg> viewport", () => {
  it("keeps the content of a nested svg instead of dropping it", () => {
    const rect = firstRect(
      `${SVG_OPEN}<svg x="10" y="20" width="50" height="50" viewBox="0 0 10 10">` +
        '<rect x="1" y="1" width="2" height="2"/></svg></svg>',
    );
    expect(rect).toEqual({ x: 15, y: 25, width: 10, height: 10 });
  });

  it("offsets a nested svg without a viewBox by its x/y only", () => {
    const rect = firstRect(
      `${SVG_OPEN}<svg x="10" y="20"><rect x="1" y="1" width="2" height="2"/></svg></svg>`,
    );
    expect(rect).toEqual({ x: 11, y: 21, width: 2, height: 2 });
  });

  it("letterboxes with the default xMidYMid meet", () => {
    const rect = firstRect(
      `${SVG_OPEN}<svg width="100" height="50" viewBox="0 0 10 10">` +
        '<rect x="1" y="1" width="2" height="2"/></svg></svg>',
    );
    // scale = min(10, 5) = 5, content 50x50 centred: x offset 25, y offset 0.
    expect(rect).toEqual({ x: 30, y: 5, width: 10, height: 10 });
  });

  it("stretches with preserveAspectRatio=\"none\"", () => {
    const rect = firstRect(
      `${SVG_OPEN}<svg width="100" height="50" viewBox="0 0 10 10" preserveAspectRatio="none">` +
        '<rect x="1" y="1" width="2" height="2"/></svg></svg>',
    );
    expect(rect).toEqual({ x: 10, y: 5, width: 20, height: 10 });
  });

  it("honors a nested viewBox origin", () => {
    const rect = firstRect(
      `${SVG_OPEN}<svg width="10" height="10" viewBox="10 20 10 10">` +
        '<rect x="11" y="21" width="2" height="2"/></svg></svg>',
    );
    expect(rect).toEqual({ x: 1, y: 1, width: 2, height: 2 });
  });

  it("imports a real nested-svg file through the editor .voo path", () => {
    const bytes = readFileSync(
      new URL("../fixtures/roundtrip/nested-viewport.svg", import.meta.url),
    );
    const voo = svgBytesToVooFile(bytes);
    expect(voo.document.width).toBe(240);
    expect(voo.document.height).toBe(160);
    const rects = voo.document.nodes.filter((node) => node.kind === "rect");
    // The embedded 12x8 viewBox is scaled by 10 inside its 120x80 viewport.
    expect(rects.some((node) =>
      node.x === 30 && node.y === 50 && node.width === 20 && node.height === 20,
    )).toBe(true);
    // The plain nested svg only offsets its rect.
    expect(rects.some((node) =>
      node.x === 160 && node.y === 40 && node.width === 40 && node.height === 30,
    )).toBe(true);
    // Nothing from either nested subtree is dropped.
    expect(voo.document.nodes.some((node) =>
      node.kind === "ellipse" && node.x === 90 && node.y === 60,
    )).toBe(true);
  });
});

describe("nested <svg> viewport clipping", () => {
  const doc = (svg) => parseSvgStringToNodes(svg).nodes;

  it("clips overflow of a nested svg viewport", () => {
    const nodes = doc(
      `${SVG_OPEN}<svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10">` +
        '<rect x="8" y="8" width="5" height="5"/></svg></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect).toBeTruthy();
    expect(rect.clipTo).toBeTruthy();
    const clip = nodes.find((node) => node.id === rect.clipTo);
    expect(clip).toMatchObject({ maskBase: true, x: 10, y: 10, width: 40, height: 40 });
  });

  it("does not clip when overflow is visible", () => {
    const nodes = doc(
      `${SVG_OPEN}<svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10" overflow="visible">` +
        '<rect x="8" y="8" width="5" height="5"/></svg></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect.clipTo).toBeFalsy();
  });

  it("maps and clips a <symbol> used with width/height", () => {
    const nodes = doc(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="sym" viewBox="0 0 10 10"><rect x="2" y="2" width="2" height="2"/></symbol>' +
        '<use href="#sym" x="10" y="20" width="50" height="50"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 10);
    expect(rect).toMatchObject({ x: 20, y: 30, width: 10, height: 10 });
    expect(rect.clipTo).toBeTruthy();
    const clip = nodes.find((node) => node.id === rect.clipTo);
    expect(clip).toMatchObject({ maskBase: true, x: 10, y: 20, width: 50, height: 50 });
  });
});

describe("nested <svg> viewport boundaries", () => {
  // Known boundary: only axis-aligned viewports are clipped exactly. A rotated
  // viewport keeps its content unclipped today. it.fails documents that gap and
  // turns red once the exact clip lands, so this record must then be updated.
  it("clips a rotated nested svg viewport exactly", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g transform="rotate(30 50 50)">' +
        '<svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10">' +
        '<rect x="8" y="8" width="5" height="5"/></svg></g></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect).toBeTruthy();
    expect(rect.clipTo).toBeTruthy();
  });
});

describe("nested <svg> rotated viewport clipping", () => {
  it("clips a rotated viewport with a non-rectangular mask", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g transform="rotate(30 50 50)">' +
        '<svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10">' +
        '<rect x="8" y="8" width="5" height="5"/></svg></g></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect).toBeTruthy();
    expect(rect.clipTo).toBeTruthy();
    const clip = nodes.find((node) => node.id === rect.clipTo);
    // The viewport is a rotated square, so the mask is a closed quad.
    expect(clip.kind).toBe("path");
    expect(clip.maskBase).toBe(true);
    expect(clip.points).toHaveLength(4);
  });

  it("lets <use> override a symbol's preserveAspectRatio", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="sym" viewBox="0 0 10 10" preserveAspectRatio="none">' +
        '<rect x="2" y="2" width="2" height="2"/></symbol>' +
        '<use href="#sym" x="0" y="0" width="100" height="50" preserveAspectRatio="xMidYMid meet"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase && node.width === 10);
    expect(rect).toMatchObject({ x: 35, y: 10, width: 10, height: 10 });
  });
});

describe("nested <svg> overflow resolution", () => {
  it("lets the style property win over the overflow attribute", () => {
    const nodes = parseSvgStringToNodes(
      `${SVG_OPEN}<svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10"` +
        ' overflow="visible" style="overflow: hidden">' +
        '<rect x="8" y="8" width="5" height="5"/></svg></svg>',
    ).nodes;
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect.clipTo).toBeTruthy();
  });

  it("does not inherit overflow from a group", () => {
    const nodes = parseSvgStringToNodes(
      `${SVG_OPEN}<g style="overflow: visible"><svg x="10" y="10" width="40" height="40" viewBox="0 0 10 10">` +
        '<rect x="8" y="8" width="5" height="5"/></svg></g></svg>',
    ).nodes;
    const rect = nodes.find((node) => node.kind === "rect" && node.width === 20);
    expect(rect.clipTo).toBeTruthy();
  });
});

describe("<use> of a <symbol>", () => {
  it("inherits fill and stroke from <use>", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s" fill="#ff0000" stroke="#0000ff" stroke-width="2"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect");
    expect(rect.fill).toBe("#ff0000");
    expect(rect.stroke).toBe("#0000ff");
    expect(rect.strokeWidth).toBe(2);
  });

  it("keeps the symbol's own style over the use's", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s" style="fill:#0000ff"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s" fill="#ff0000"/></svg>',
    );
    expect(nodes.find((node) => node.kind === "rect").fill).toBe("#0000ff");
  });

  it("keeps the symbol's own clip-path", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><clipPath id="c"><rect x="0" y="0" width="2" height="2"/></clipPath></defs>' +
        '<symbol id="s" clip-path="url(#c)"><rect x="1" y="1" width="5" height="5"/></symbol>' +
        '<use href="#s"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase);
    expect(rect.clipTo).toBeTruthy();
  });
});

describe("<use> of a <symbol>: transform and opacity", () => {
  it("applies the symbol's own transform", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s" transform="translate(10 10)"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase);
    expect(rect).toMatchObject({ x: 11, y: 11 });
  });

  it("applies the symbol's opacity to its content", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s" opacity="0.5"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s"/></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase);
    expect(rect.opacity).toBeCloseTo(0.5, 5);
  });
});

describe("container opacity composition", () => {
  it("multiplies container opacity into child opacity", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g opacity="0.5"><rect x="1" y="1" width="2" height="2" opacity="0.5"/></g></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase);
    expect(rect.opacity).toBeCloseTo(0.25, 5);
  });

  it("hides a symbol with display:none", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s" display="none"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s"/></svg>',
    );
    expect(nodes.filter((node) => node.kind === "rect" && !node.maskBase)).toHaveLength(0);
  });

  it("hides a symbol with visibility:hidden", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<symbol id="s" visibility="hidden"><rect x="1" y="1" width="2" height="2"/></symbol>' +
        '<use href="#s"/></svg>',
    );
    expect(nodes.filter((node) => node.kind === "rect" && !node.maskBase)).toHaveLength(0);
  });
});

describe("SVG visibility and display", () => {
  const kinds = (svg) => parseSvgStringToNodes(svg).nodes.filter((node) => node.kind === "rect" && !node.maskBase);

  it("lets a child override an ancestor's visibility:hidden", () => {
    expect(kinds(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g visibility="hidden"><rect x="1" y="1" width="2" height="2" visibility="visible"/></g></svg>',
    )).toHaveLength(1);
  });

  it("inherits visibility:hidden into children", () => {
    expect(kinds(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g visibility="hidden"><rect x="1" y="1" width="2" height="2"/></g></svg>',
    )).toHaveLength(0);
  });

  it("drops a group with display:none", () => {
    expect(kinds(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<g display="none"><rect x="1" y="1" width="2" height="2"/></g></svg>',
    )).toHaveLength(0);
  });

  it("drops a shape with display:none", () => {
    expect(kinds(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<rect x="1" y="1" width="2" height="2" display="none"/></svg>',
    )).toHaveLength(0);
  });
});

describe("clipPath units and structure", () => {
  it("maps clipPathUnits=objectBoundingBox onto the element box", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><clipPath id="c" clipPathUnits="objectBoundingBox"><rect width="0.5" height="1"/></clipPath></defs>' +
        '<rect x="10" y="20" width="100" height="50" fill="#ff0000" clip-path="url(#c)"/></svg>',
    );
    const clip = nodes.find((node) => node.maskBase);
    expect(clip).toMatchObject({ x: 10, y: 20, width: 50, height: 50 });
  });

  it("unions multiple clipPath children", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><clipPath id="c"><rect x="0" y="0" width="10" height="10"/><circle cx="30" cy="5" r="5"/></clipPath></defs>' +
        '<rect width="50" height="50" clip-path="url(#c)"/></svg>',
    );
    const clip = nodes.find((node) => node.maskBase);
    expect(clip.kind).toBe("boolean");
    expect(clip.op).toBe("union");
  });

  it("chains a nested clipPath", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><clipPath id="a"><rect width="20" height="20"/></clipPath>' +
        '<clipPath id="b"><rect x="5" y="5" width="30" height="30" clip-path="url(#a)"/></clipPath></defs>' +
        '<rect width="50" height="50" clip-path="url(#b)"/></svg>',
    );
    const inner = nodes.find((node) => node.maskBase && node.clipTo);
    expect(inner).toBeTruthy();
    expect(nodes.find((node) => node.id === inner.clipTo)).toBeTruthy();
  });
});

describe("mask units", () => {
  it("maps maskContentUnits=objectBoundingBox onto the element box", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskContentUnits="objectBoundingBox"><rect width="0.5" height="1" fill="#ffffff"/></mask></defs>' +
        '<rect x="10" y="20" width="100" height="50" fill="#ff0000" mask="url(#m)"/></svg>',
    );
    expect(nodes.find((node) => node.maskBase && node.width === 50)).toMatchObject({ x: 10, y: 20, width: 50, height: 50 });
  });

  it("imports the mask region as its own mask", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="20" height="20">' +
        '<rect width="10" height="10" fill="#ffffff"/></mask></defs>' +
        '<rect width="50" height="50" mask="url(#m)"/></svg>',
    );
    // The region and its content are both masks now.
    const masks = nodes.filter((node) => node.maskBase);
    expect(masks).toHaveLength(2);
    expect(masks.find((node) => node.width === 20)).toBeTruthy();
  });
});

describe("mask region", () => {
  it("imports an explicit mask region and clips the content to it", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="20" height="20">' +
        '<rect width="40" height="40" fill="#ffffff"/></mask></defs>' +
        '<rect width="50" height="50" fill="#ff0000" mask="url(#m)"/></svg>',
    );
    const masks = nodes.filter((node) => node.maskBase);
    expect(masks).toHaveLength(2);
    const region = masks.find((node) => node.width === 20);
    expect(region).toMatchObject({ x: 0, y: 0, width: 20, height: 20 });
    const content = masks.find((node) => node.width === 40);
    expect(content.clipTo).toBe(region.id);
  });
});

describe("default mask region", () => {
  it("imports the default -10% / 120% region around the element box", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m"><rect width="10" height="10" fill="#ffffff"/></mask></defs>' +
        '<rect x="10" y="20" width="100" height="50" fill="#ff0000" mask="url(#m)"/></svg>',
    );
    const region = nodes.find((node) => node.maskBase && node.width === 120);
    expect(region).toMatchObject({ x: 0, y: 15, width: 120, height: 60 });
    expect(nodes.find((node) => node.maskBase && node.width === 10)?.clipTo).toBe(region.id);
  });
});

describe("mask region percentages", () => {
  it("resolves userSpaceOnUse percentages against the viewport", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskUnits="userSpaceOnUse" x="25%" y="25%" width="50%" height="50%">' +
        '<rect width="10" height="10" fill="#ffffff"/></mask></defs>' +
        '<rect x="10" y="10" width="20" height="20" mask="url(#m)"/></svg>',
    );
    const region = nodes.find((node) => node.maskBase && node.width === 100);
    expect(region).toMatchObject({ x: 50, y: 50, width: 100, height: 100 });
  });
});

describe("mask region inside a nested svg", () => {
  it("resolves percentages against the nearest viewport", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskUnits="userSpaceOnUse" x="50%" y="50%" width="50%" height="50%">' +
        '<rect width="10" height="10" fill="#ffffff"/></mask></defs>' +
        '<svg x="0" y="0" width="100" height="100" viewBox="0 0 10 10">' +
        '<rect x="0" y="0" width="4" height="4" mask="url(#m)"/></svg></svg>',
    );
    const region = nodes.find((node) => node.maskBase && node.width === 50);
    // 50% of the 10x10 nested viewBox is (5,5,5,5), scaled 10x into document space.
    expect(region).toMatchObject({ x: 50, y: 50, width: 50, height: 50 });
  });
});

describe("skew transforms", () => {
  it("applies skewX to geometry and to the mask region", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><mask id="m" maskUnits="userSpaceOnUse" x="25%" y="25%" width="50%" height="50%">' +
        '<rect width="200" height="200" fill="#ffffff"/></mask></defs>' +
        '<g transform="skewX(20)"><rect width="100" height="100" mask="url(#m)"/></g></svg>',
    );
    const path = nodes.find((node) => node.maskBase && node.kind === "path");
    expect(path).toBeTruthy();
    expect(path.points).toHaveLength(4);
    // skewX(20): x grows with y, so the quad's top edge is left of its bottom edge.
    const xs = path.points.map((point) => point.x);
    const ys = path.points.map((point) => point.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(50);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(50);
  });
});

describe("rounded clip under skew", () => {
  it("keeps the corner radius and shear instead of squaring the corners", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><clipPath id="c"><rect x="40" y="40" width="80" height="80" rx="20"/></clipPath></defs>' +
        '<g transform="skewX(20)"><rect width="200" height="200" clip-path="url(#c)"/></g></svg>',
    );
    const mask = nodes.find((node) => node.maskBase);
    expect(mask.cornerRadius).toBe(20);
    expect(mask.shear).toBeCloseTo(20, 5);
  });
});

describe("<image> import", () => {
  const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  it("imports an image with its placement, transform and clip", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<defs><clipPath id="c"><rect x="0" y="0" width="10" height="10"/></clipPath></defs>' +
        `<g transform="translate(10 20) skewX(20)"><image href="${dataUrl}" x="5" y="5" width="40" height="30" clip-path="url(#c)"/></g></svg>`,
    );
    const image = nodes.find((node) => node.kind === "image");
    expect(image).toBeTruthy();
    expect(image.src).toBe(dataUrl);
    expect(image.clipTo).toBeTruthy();
    // transform applied: translate then skew, so x is shifted by tan(20)*y.
    expect(image.width).toBeGreaterThan(40);
    expect(image.x).toBeGreaterThan(10);
    expect(image.y).toBeGreaterThan(20);
  });

  it("skips an image with no usable size", () => {
    const { nodes } = parseSvgStringToNodes(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="${dataUrl}" width="0" height="10"/></svg>`,
    );
    expect(nodes.filter((node) => node.kind === "image")).toHaveLength(0);
  });
});

describe("<image> preserveAspectRatio", () => {
  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  it("letterboxes a square image into a wide box by default", () => {
    const { nodes } = parseSvgStringToNodes(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="${tiny}" x="0" y="0" width="100" height="50"/></svg>`,
    );
    const image = nodes.find((node) => node.kind === "image");
    expect(image).toMatchObject({ x: 25, y: 0, width: 50, height: 50 });
  });

  it("stretches when preserveAspectRatio is none", () => {
    const { nodes } = parseSvgStringToNodes(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="${tiny}" x="0" y="0" width="100" height="50" preserveAspectRatio="none"/></svg>`,
    );
    expect(nodes.find((node) => node.kind === "image")).toMatchObject({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe("<image> intrinsic size of other formats", () => {
  const dataUrl = (mime, bytes) => `data:image/${mime};base64,${Buffer.from(bytes).toString("base64")}`;
  const gif = dataUrl("gif", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 8, 0, 4, 0]);
  const jpeg = dataUrl("jpeg", [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x04, 0x00, 0x08, 0x03]);
  const webp = dataUrl("webp", [
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    7, 0, 0, 3, 0, 0,
  ]);
  for (const [name, href, expected] of [
    ["GIF", gif, { x: 0, y: 25, width: 100, height: 50 }],
    ["JPEG", jpeg, { x: 0, y: 25, width: 100, height: 50 }],
    ["WebP", webp, { x: 0, y: 25, width: 100, height: 50 }],
  ]) {
    it(`fits a ${name} by its header size`, () => {
      const { nodes } = parseSvgStringToNodes(
        `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="${href}" x="0" y="0" width="100" height="100"/></svg>`,
      );
      expect(nodes.find((node) => node.kind === "image")).toMatchObject(expected);
    });
  }
});

describe("foreignObject and switch", () => {
  it("keeps the sibling of a foreignObject inside a switch", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<switch><foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
        '<rect x="1" y="2" width="3" height="4" fill="#ff0000"/></switch></svg>',
    );
    const rect = nodes.find((node) => node.kind === "rect");
    expect(rect).toMatchObject({ x: 1, y: 2, width: 3, height: 4 });
  });

  it("ignores a root foreignObject without dropping its siblings", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
        '<rect x="5" y="6" width="7" height="8" fill="#00ff00"/></svg>',
    );
    expect(nodes.find((node) => node.kind === "rect")).toMatchObject({ x: 5, y: 6, width: 7, height: 8 });
  });

  it("does not crash on a switch with no renderable child", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<switch><foreignObject width="10" height="10"></foreignObject></switch></svg>',
    );
    expect(nodes).toEqual([]);
  });
});

describe("switch conditions", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`;
  it("skips a child whose systemLanguage does not match", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<switch><rect systemLanguage="zz" x="1" y="1" width="5" height="5"/>' +
        '<rect systemLanguage="en" x="20" y="2" width="6" height="6"/></switch>'),
      { language: "en" },
    );
    const rects = nodes.filter((node) => node.kind === "rect");
    expect(rects).toHaveLength(1);
    expect(rects[0]).toMatchObject({ x: 20, y: 2 });
  });

  it("accepts a language whose primary tag matches", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<switch><rect systemLanguage="zh-CN" x="3" y="3" width="5" height="5"/></switch>'),
      { language: "zh" },
    );
    expect(nodes.find((node) => node.kind === "rect")).toMatchObject({ x: 3 });
  });

  it("treats requiredFeatures conservatively as supported", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<switch><rect requiredFeatures="http://example.com/unknown" x="7" y="7" width="5" height="5"/></switch>'),
      { language: "en" },
    );
    expect(nodes.find((node) => node.kind === "rect")).toMatchObject({ x: 7 });
  });
});

describe("switch in the real import path", () => {
  it("uses the editor language instead of navigator.language", async () => {
    await loadLocale("zh");
    try {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><switch>' +
        '<rect systemLanguage="en" x="1" y="1" width="5" height="5"/>' +
        '<rect systemLanguage="zh" x="20" y="2" width="6" height="6"/></switch></svg>';
      const voo = svgBytesToVooFile(new TextEncoder().encode(svg));
      const rects = voo.document.nodes.filter((node) => node.kind === "rect");
      expect(rects).toHaveLength(1);
      expect(rects[0]).toMatchObject({ x: 20, y: 2 });
    } finally {
      await loadLocale("en");
    }
  });

  it("keeps a child with requiredExtensions (no registry)", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><switch>' +
        '<rect requiredExtensions="http://example.com/unknown" x="7" y="7" width="5" height="5"/></switch></svg>',
      { language: "en" },
    );
    expect(nodes.find((node) => node.kind === "rect")).toMatchObject({ x: 7 });
  });
});

describe("every SVG entry uses the editor language", () => {
  it("imports an inline HTML svg switch with the editor locale", async () => {
    await loadLocale("zh");
    try {
      const element = {
        tag: "svg",
        attrs: { xmlns: "http://www.w3.org/2000/svg", width: "100", height: "100" },
        children: [
          { tag: "switch", attrs: {}, children: [
            { tag: "rect", attrs: { systemLanguage: "en", x: "1", y: "1", width: "5", height: "5" }, children: [] },
            { tag: "rect", attrs: { systemLanguage: "zh", x: "20", y: "2", width: "6", height: "6" }, children: [] },
          ] },
        ],
      };
      const nodes = importInlineSvg(element, { x: 0, y: 0, width: 100, height: 100 }, null);
      const rects = nodes.filter((node) => node.kind === "rect");
      expect(rects).toHaveLength(1);
      expect(rects[0]).toMatchObject({ x: 20, y: 2 });
    } finally {
      await loadLocale("en");
    }
  });
});

describe("inline HTML svg tags", () => {
  it("imports a <use> that references a <symbol>", () => {
    const element = {
      tag: "svg",
      attrs: { xmlns: "http://www.w3.org/2000/svg", width: "100", height: "100" },
      children: [
        { tag: "symbol", attrs: { id: "sym" }, children: [
          { tag: "rect", attrs: { x: "1", y: "1", width: "4", height: "4", fill: "#ff0000" }, children: [] },
        ] },
        { tag: "use", attrs: { href: "#sym", x: "5", y: "5" }, children: [] },
      ],
    };
    const nodes = importInlineSvg(element, { x: 0, y: 0, width: 100, height: 100 }, null);
    const rect = nodes.find((node) => node.kind === "rect" && !node.maskBase);
    expect(rect).toMatchObject({ x: 6, y: 6, width: 4, height: 4 });
  });
});

describe("inline HTML svg: more tags", () => {
  const inline = (children) => ({
    tag: "svg",
    attrs: { xmlns: "http://www.w3.org/2000/svg", width: "100", height: "100" },
    children,
  });
  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  it("imports an <image>", () => {
    const nodes = importInlineSvg(
      inline([{ tag: "image", attrs: { href: tiny, x: "10", y: "20", width: "30", height: "40" }, children: [] }]),
      { x: 0, y: 0, width: 100, height: 100 },
      null,
    );
    // A 1x1 picture fits the 30x40 box with the default meet: 30x30, centred.
    expect(nodes.find((node) => node.kind === "image")).toMatchObject({ x: 10, y: 25, width: 30, height: 30, src: tiny });
  });

  it("ignores <title> and <desc> without painting them", () => {
    const nodes = importInlineSvg(
      inline([
        { tag: "title", attrs: {}, text: "A title", children: [] },
        { tag: "desc", attrs: {}, text: "A description", children: [] },
        { tag: "rect", attrs: { x: "1", y: "2", width: "3", height: "4", fill: "#ff0000" }, children: [] },
      ]),
      { x: 0, y: 0, width: 100, height: 100 },
      null,
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ kind: "rect", x: 1, y: 2 });
  });

  it("does not paint a <marker> definition", () => {
    const nodes = importInlineSvg(
      inline([
        { tag: "defs", attrs: {}, children: [
          { tag: "marker", attrs: { id: "arrow" }, children: [
            { tag: "path", attrs: { d: "M0 0 L10 5 L0 10 Z", fill: "#00ff00" }, children: [] },
          ] },
        ] },
        { tag: "path", attrs: { d: "M0 0 L50 50", stroke: "#000000", fill: "none", "marker-end": "url(#arrow)" }, children: [] },
      ]),
      { x: 0, y: 0, width: 100, height: 100 },
      null,
    );
    // The referencing path plus the arrow marker it asked for; the marker
    // definition itself is not painted anywhere else.
    const paths = nodes.filter((node) => node.kind === "path");
    expect(paths).toHaveLength(2);
    expect(paths.filter((node) => node.fill === "#00ff00")).toHaveLength(1);
  });
});

describe("markers", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`;
  const marker = '<defs><marker id="a" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto">' +
    '<path d="M0 0 L10 5 L0 10 Z" fill="#ff0000"/></marker></defs>';

  it("draws a marker-end arrow at the path end", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`${marker}<line x1="10" y1="50" x2="90" y2="50" stroke="#000000" marker-end="url(#a)"/>`),
    );
    const markerPaths = nodes.filter((node) => node.kind === "path" && !node.maskBase && node.fill === "#ff0000");
    expect(markerPaths).toHaveLength(1);
    // The tip is refX=10 of a 10-unit viewBox placed at the line end (90,50).
    expect(markerPaths[0]).toMatchObject({ x: 80, y: 45 });
  });

  it("orients the marker along the segment", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`${marker}<line x1="50" y1="10" x2="50" y2="90" stroke="#000000" marker-end="url(#a)"/>`),
    );
    const arrow = nodes.find((node) => node.kind === "path" && !node.maskBase && node.fill === "#ff0000");
    expect(arrow).toBeTruthy();
    // Rotated 90 degrees: the 10x10 arrow now spans x 45..55, y 80..90.
    expect(arrow).toMatchObject({ x: 45, y: 80, width: 10, height: 10 });
  });
});

describe("marker units", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`;
  const marker = '<defs><marker id="a" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto">' +
    '<path d="M0 0 L10 5 L0 10 Z" fill="#ff0000"/></marker></defs>';

  it("scales the marker by the stroke width by default", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`${marker}<line x1="10" y1="50" x2="60" y2="50" stroke="#000000" stroke-width="4" marker-end="url(#a)"/>`),
    );
    const arrow = nodes.find((node) => node.kind === "path" && !node.maskBase && node.fill === "#ff0000");
    expect(arrow).toBeTruthy();
    // 4x the 10x10 arrow, tip at (60,50).
    expect(arrow.width).toBeCloseTo(40, 5);
    expect(arrow.height).toBeCloseTo(40, 5);
    expect(arrow.x).toBeCloseTo(20, 5);
    expect(arrow.y).toBeCloseTo(30, 5);
  });

  it("does not scale when markerUnits is userSpaceOnUse", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`${marker.replace('orient="auto"', 'orient="auto" markerUnits="userSpaceOnUse"')}` +
        '<line x1="10" y1="50" x2="60" y2="50" stroke="#000000" stroke-width="4" marker-end="url(#a)"/>'),
    );
    const arrow = nodes.find((node) => node.kind === "path" && !node.maskBase && node.fill === "#ff0000");
    expect(arrow.width).toBeCloseTo(10, 5);
  });
});

describe("inline HTML svg gradient defs", () => {
  it("resolves a linearGradient fill", () => {
    const element = {
      tag: "svg",
      attrs: { xmlns: "http://www.w3.org/2000/svg", width: "100", height: "100" },
      children: [
        { tag: "defs", attrs: {}, children: [
          { tag: "linearGradient", attrs: { id: "g", x1: "0", y1: "0", x2: "0", y2: "1" }, children: [
            { tag: "stop", attrs: { offset: "0", "stop-color": "#ff0000" }, children: [] },
            { tag: "stop", attrs: { offset: "1", "stop-color": "#0000ff" }, children: [] },
          ] },
        ] },
        { tag: "rect", attrs: { x: "0", y: "0", width: "50", height: "50", fill: "url(#g)" }, children: [] },
      ],
    };
    const nodes = importInlineSvg(element, { x: 0, y: 0, width: 100, height: 100 }, null);
    const rect = nodes.find((node) => node.kind === "rect");
    expect(String(rect.fill)).toMatch(/gradient/i);
  });
});

describe("marker orientation", () => {
  it("rotates before the marker viewBox scale, even when it is non-uniform", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><marker id="m" viewBox="0 0 10 10" markerWidth="20" markerHeight="10" refX="0" refY="0" orient="45" markerUnits="userSpaceOnUse">' +
        '<path d="M0 0 L10 0" fill="#ff0000"/></marker></defs>' +
        '<line x1="10" y1="10" x2="20" y2="10" stroke="#000000" marker-end="url(#m)"/></svg>',
    );
    const arrow = nodes.find((node) => node.kind === "path" && !node.maskBase && node.fill === "#ff0000");
    expect(arrow).toBeTruthy();
    // scale(2,1) then rotate(45): the endpoint is (14.14, 14.14), not (14.14, 7.07).
    expect(arrow.width).toBeCloseTo(14.14, 1);
    expect(arrow.height).toBeCloseTo(14.14, 1);
  });
});

describe("inline HTML svg pattern defs", () => {
  it("does not paint a <pattern> definition as content", () => {
    const element = {
      tag: "svg",
      attrs: { xmlns: "http://www.w3.org/2000/svg", width: "100", height: "100" },
      children: [
        { tag: "defs", attrs: {}, children: [
          { tag: "pattern", attrs: { id: "p", width: "10", height: "10" }, children: [
            { tag: "rect", attrs: { width: "5", height: "5", fill: "#00ff00" }, children: [] },
          ] },
        ] },
        { tag: "rect", attrs: { x: "1", y: "2", width: "3", height: "4", fill: "#ff0000" }, children: [] },
      ],
    };
    const nodes = importInlineSvg(element, { x: 0, y: 0, width: 100, height: 100 }, null);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ kind: "rect", x: 1, y: 2 });
  });
});

describe("pattern fill", () => {
  it("tiles a pattern over a rect", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
        '<rect width="5" height="5" fill="#ff0000"/></pattern></defs>' +
        '<rect x="0" y="0" width="20" height="20" fill="url(#p)"/></svg>',
    );
    const red = nodes.filter((node) => node.fill === "#ff0000" && !node.maskBase);
    expect(red).toHaveLength(4);
    expect(red.map((node) => [node.x, node.y]).sort()).toEqual([[0, 0], [0, 10], [10, 0], [10, 10]]);
    // The tiles are clipped to the shape.
    const mask = nodes.find((node) => node.maskBase);
    expect(mask).toMatchObject({ x: 0, y: 0, width: 20, height: 20 });
    // Each tile clips to the shape through its own tile mask.
    expect(red.every((node) => {
      const tileMask = nodes.find((candidate) => candidate.id === node.clipTo);
      return tileMask?.clipTo === mask.id;
    })).toBe(true);
  });
});

describe("pattern tile clipping", () => {
  it("clips pattern content to its own tile", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
        '<rect x="8" y="0" width="5" height="5" fill="#ff0000"/></pattern></defs>' +
        '<rect x="0" y="0" width="20" height="20" fill="url(#p)"/></svg>',
    );
    const red = nodes.filter((node) => node.fill === "#ff0000" && !node.maskBase);
    expect(red).toHaveLength(4);
    const shapeMask = nodes.find((node) => node.maskBase && node.width === 20 && !node.clipTo);
    for (const child of red) {
      const tileMask = nodes.find((node) => node.id === child.clipTo);
      // Each child is clipped to its tile, and the tile to the shape.
      expect(tileMask).toBeTruthy();
      expect(tileMask.width).toBe(10);
      expect(tileMask.clipTo).toBe(shapeMask.id);
    }
  });
});

describe("pattern tile clipping under skew", () => {
  it("uses the exact parallelogram as the tile mask", () => {
    const { nodes } = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<defs><pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">' +
        '<rect x="0" y="0" width="15" height="5" fill="#ff0000"/></pattern></defs>' +
        '<g transform="skewX(20)"><rect x="0" y="0" width="20" height="20" fill="url(#p)"/></g></svg>',
    );
    const tileMasks = nodes.filter((node) => node.maskBase && node.clipTo);
    expect(tileMasks.length).toBeGreaterThan(0);
    for (const mask of tileMasks) {
      expect(mask.kind).toBe("path");
      expect(mask.points).toHaveLength(4);
    }
  });
});

describe("fill-rule and clip-rule", () => {
  const donut = "M 10 10 L 90 10 L 90 90 L 10 90 Z M 30 30 L 70 30 L 70 70 L 30 70 Z";
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`;

  it("keeps a path's fill-rule", () => {
    expect(parseSvgStringToNodes(svg(`<path d="${donut}" fill-rule="evenodd"/>`)).nodes[0].fillRule).toBe("evenodd");
    expect(parseSvgStringToNodes(svg(`<path d="${donut}" fill-rule="nonzero"/>`)).nodes[0].fillRule).toBe("nonzero");
  });

  it("defaults to nonzero like the SVG spec", () => {
    expect(parseSvgStringToNodes(svg(`<path d="${donut}"/>`)).nodes[0].fillRule).toBe("nonzero");
  });

  it("reads clip-rule from a clipPath child", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`<defs><clipPath id="c"><path d="${donut}" clip-rule="evenodd"/></clipPath></defs>` +
        '<rect width="100" height="100" clip-path="url(#c)"/>'),
    );
    expect(nodes.find((node) => node.maskBase).fillRule).toBe("evenodd");
  });

  it("applies clip-rule to the clip mask", () => {
    const { nodes } = parseSvgStringToNodes(
      svg(`<defs><clipPath id="c" clip-rule="evenodd"><path d="${donut}"/></clipPath></defs>` +
        '<rect width="100" height="100" clip-path="url(#c)"/>'),
    );
    const mask = nodes.find((node) => node.maskBase);
    expect(mask.fillRule).toBe("evenodd");
  });
});

describe("pen path default fill rule", () => {
  it("records the renderer's evenodd default for a plain pen node", async () => {
    const { createPenNode } = await import("../../src/canvas/editor/scene_model.js");
    const node = createPenNode([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], "#000000", 1);
    // No fillRule is stored; the renderer keeps evenodd on purpose (masks and
    // bitmap-backed copies depend on it), while every importer writes its own.
    expect(node.fillRule).toBeUndefined();
  });
});

describe("external <use> targets", () => {
  it("ignores an external use href and warns", () => {
    const result = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<use href="other.svg#icon" x="10" y="10"/></svg>',
    );
    expect(result.nodes).toEqual([]);
    expect(result.warnings).toContain("use-external-href");
  });

  it("warns once per external href and keeps the rest of the drawing", () => {
    const result = parseSvgStringToNodes(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
        '<use href="https://cdn.example.test/icons.svg#a"/>' +
        '<use href="https://cdn.example.test/icons.svg#a"/>' +
        '<rect x="1" y="2" width="3" height="4"/></svg>',
    );
    expect(result.warnings.filter((warning) => warning === "use-external-href")).toHaveLength(1);
    expect(result.nodes.find((node) => node.kind === "rect")).toMatchObject({ x: 1, y: 2 });
  });
});
