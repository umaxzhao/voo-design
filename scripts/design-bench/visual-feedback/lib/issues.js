/**
 * Deterministic document checks for the visual-feedback prototype.
 *
 * Two layers are kept separate on purpose:
 *  - `lintIssues` wraps the product's own design linter (the deterministic
 *    check the editor already ships);
 *  - `overflowIssues` / `overlapPairs` are the prototype's geometry checks,
 *    which can be compared against what the rendered pixels actually show.
 * Nothing here reads an image; that lives in pixels.js.
 */

import { lintDesign } from "../../../../src/canvas/agent/design_quality/lint.js";

export const OVERFLOW_TOLERANCE = 1;

const kind = node => node?.kind ?? node?.type;
const area = node => Math.max(0, Number(node?.width) || 0) * Math.max(0, Number(node?.height) || 0);
const bounds = node => ({
  x: Number(node?.x) || 0,
  y: Number(node?.y) || 0,
  width: Math.max(0, Number(node?.width) || 0),
  height: Math.max(0, Number(node?.height) || 0),
});
const contains = (outer, inner) =>
  inner.x >= outer.x && inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;
const intersects = (a, b) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
  Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);

export function nodeMap(doc) {
  return new Map((doc?.nodes ?? []).filter(Boolean).map(node => [node.id, node]));
}

export function ancestryOf(doc) {
  const byId = nodeMap(doc);
  const parents = new Map((doc?.nodes ?? []).map(node => [node.id, node.parentId ?? null]));
  return node => {
    const chain = [];
    const seen = new Set([node.id]);
    let id = parents.get(node.id);
    while (byId.has(id) && !seen.has(id)) {
      seen.add(id);
      const parent = byId.get(id);
      chain.push(parent);
      id = parents.get(parent.id);
    }
    return chain;
  };
}

export function hasAncestor(doc, node, ancestorId) {
  return ancestryOf(doc)(node).some(parent => parent.id === ancestorId);
}

function childrenOf(doc) {
  const children = new Map();
  for (const node of doc?.nodes ?? []) {
    const parent = node.parentId ?? null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(node);
  }
  return children;
}

export function isContainer(node, children = new Map()) {
  return ["group", "frame", "region", "boolean"].includes(kind(node)) || (children.get(node?.id)?.length ?? 0) > 0;
}

/** Child boxes that extend past their parent's box by more than the tolerance. */
export function overflowIssues(doc, { tolerance = OVERFLOW_TOLERANCE } = {}) {
  const byId = nodeMap(doc);
  const children = childrenOf(doc);
  const issues = [];
  for (const node of doc?.nodes ?? []) {
    const parent = byId.get(node.parentId);
    if (!parent || !isContainer(parent, children)) continue;
    const child = bounds(node);
    const outer = bounds(parent);
    const amounts = {
      left: outer.x - child.x,
      top: outer.y - child.y,
      right: child.x + child.width - (outer.x + outer.width),
      bottom: child.y + child.height - (outer.y + outer.height),
    };
    const overhang = Math.max(...Object.values(amounts));
    if (overhang <= tolerance) continue;
    issues.push({
      rule: "overflow",
      severity: "error",
      nodeIds: [node.id, parent.id],
      message: `Child extends ${Math.round(overhang * 10) / 10}px outside its parent bounds.`,
      overhang: Math.round(overhang * 10) / 10,
      edges: Object.fromEntries(Object.entries(amounts).filter(([, amount]) => amount > tolerance).map(([edge, amount]) => [edge, Math.round(amount * 10) / 10])),
    });
  }
  return issues;
}

/**
 * Geometric overlap pairs, independent of the linter's container shortcut.
 * `intentional` comes from the fixture's declared overlay list; a text layer on
 * top of its own background is `layered-text`; everything else is `unexpected`.
 */
export function overlapPairs(doc, { intentionalOverlaps = [] } = {}) {
  const nodes = (doc?.nodes ?? []).filter(node => node && node.visible !== false);
  const parents = ancestryOf(doc);
  const declared = new Map();
  for (const entry of intentionalOverlaps) {
    const key = [entry.a, entry.b].sort().join("|");
    declared.set(key, entry);
  }
  const isSelfOrDescendant = (node, ancestorId) =>
    node.id === ancestorId || parents(node).some(parent => parent.id === ancestorId);
  const pairs = [];
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const boxA = bounds(a);
      const boxB = bounds(b);
      if (area(a) <= 0 || area(b) <= 0 || !intersects(boxA, boxB)) continue;
      const related = parents(a).some(parent => parent.id === b.id) || parents(b).some(parent => parent.id === a.id);
      const key = [a.id, b.id].sort().join("|");
      let declaration = declared.get(key) ?? null;
      if (!declaration) {
        declaration = intentionalOverlaps.find(entry =>
          (isSelfOrDescendant(a, entry.a) && isSelfOrDescendant(b, entry.b)) ||
          (isSelfOrDescendant(a, entry.b) && isSelfOrDescendant(b, entry.a))) ?? null;
      }
      const textA = kind(a) === "text";
      const textB = kind(b) === "text";
      const layeredText = !related && ((textA && contains(boxB, boxA)) || (textB && contains(boxA, boxB)));
      const classification = declaration ? "intentional" : related ? "structural" : layeredText ? "layered-text" : "unexpected";
      pairs.push({
        a: a.id,
        b: b.id,
        names: [a.name ?? null, b.name ?? null],
        area: Math.max(0, Math.min(boxA.x + boxA.width, boxB.x + boxB.width) - Math.max(boxA.x, boxB.x)) *
          Math.max(0, Math.min(boxA.y + boxA.height, boxB.y + boxB.height) - Math.max(boxA.y, boxB.y)),
        classification,
        declaredReason: declaration?.reason ?? null,
        topmost: i > j ? a.id : b.id,
      });
    }
  }
  return pairs.sort((left, right) => right.area - left.area);
}

/** The product linter's issues, reduced to comparable records. */
export function lintIssues(doc) {
  const result = lintDesign(doc);
  return {
    score: result.score,
    issues: result.issues.map(issue => ({
      rule: issue.rule,
      severity: issue.severity,
      nodeIds: [...(issue.nodeIds ?? [])].sort(),
      message: issue.message,
    })),
    metrics: result.metrics,
  };
}

const issueKey = issue => `${issue.rule}:${[...(issue.nodeIds ?? [])].sort().join(",")}`;

/** Agreement / disagreement between the linter and the prototype's own checks. */
export function compareIssueSets(deterministic, geometric) {
  const det = new Map(deterministic.map(issue => [issueKey(issue), issue]));
  const geo = new Map(geometric.map(issue => [issueKey(issue), issue]));
  return {
    agreed: [...det.keys()].filter(key => geo.has(key)),
    deterministicOnly: [...det.keys()].filter(key => !geo.has(key)),
    geometricOnly: [...geo.keys()].filter(key => !det.has(key)),
  };
}

/** Nodes near a target: siblings, ancestors and boxes within `radius` px. */
export function nearbyNodes(doc, targetId, { radius = 120 } = {}) {
  const byId = nodeMap(doc);
  const target = byId.get(targetId);
  if (!target) return [];
  const targetBox = bounds(target);
  const ancestors = new Set(ancestryOf(doc)(target).map(node => node.id));
  return (doc?.nodes ?? [])
    .filter(node => node.id !== targetId)
    .map(node => {
      const box = bounds(node);
      const dx = Math.max(0, Math.max(targetBox.x - (box.x + box.width), box.x - (targetBox.x + targetBox.width)));
      const dy = Math.max(0, Math.max(targetBox.y - (box.y + box.height), box.y - (targetBox.y + targetBox.height)));
      const distance = Math.hypot(dx, dy);
      const relationship = ancestors.has(node.id) ? "ancestor" : node.parentId === target.parentId ? "sibling" : node.parentId === targetId ? "child" : "nearby";
      return { id: node.id, name: node.name ?? null, distance: Math.round(distance * 10) / 10, relationship };
    })
    .filter(entry => entry.distance <= radius || entry.relationship === "ancestor" || entry.relationship === "child")
    .sort((left, right) => left.distance - right.distance)
    .slice(0, 12);
}

/** Measured text records used for the bounds / wrap / overflow audit. */
export function textMetrics(doc) {
  return (doc?.nodes ?? [])
    .filter(node => kind(node) === "text")
    .map(node => {
      const parent = nodeMap(doc).get(node.parentId) ?? null;
      const box = bounds(node);
      const lineHeight = (Number(node.fontSize) || 16) * (Number(node.lineHeight) || 1.25);
      const parentBox = parent ? bounds(parent) : null;
      return {
        id: node.id,
        name: node.name ?? null,
        text: node.text ?? "",
        fontSize: Number(node.fontSize) || null,
        boxWidth: Number(node.boxWidth) || 0,
        width: Math.round(box.width * 10) / 10,
        height: Math.round(box.height * 10) / 10,
        estimatedLines: lineHeight > 0 ? Math.max(1, Math.round(box.height / lineHeight)) : 1,
        measured: box.width > 0 && box.height > 0,
        wrapped: Number(node.boxWidth) > 0 && box.height > lineHeight * 1.5,
        overflowsParent: Boolean(parentBox) && (
          box.x + box.width > parentBox.x + parentBox.width + OVERFLOW_TOLERANCE ||
          box.y + box.height > parentBox.y + parentBox.height + OVERFLOW_TOLERANCE
        ),
        parentId: parent?.id ?? null,
      };
    });
}
