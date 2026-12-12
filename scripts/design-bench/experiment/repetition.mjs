/**
 * Repetition and blinded-review calibration design.
 *
 * Two different levels are kept apart:
 *   - plan-level structural signatures can be computed offline from briefs;
 *   - layout signatures and visual similarity need real renders and are
 *     reported as unavailable (value null) until those artifacts exist.
 *
 * Pairs that share a brand are excluded from repetition analysis because a
 * brand's required visual system is intentional reuse, not accidental
 * template repetition. A calibration denominator counts only completed review
 * items with evidence; unavailable items are excluded and listed, never
 * silently counted as correct.
 */
import { canonicalJson, sha256 } from './canon.mjs';

export const REPETITION_SCHEMA = 'voo.design-bench.experiment.repetition-report.v1';
export const CALIBRATION_VERSION = 'voo.design-bench.repetition-calibration.v1';

export function brandKey(brief) {
  return brief.brand.name;
}

export function compositionFamily(composition) {
  const [head] = String(composition).split('：');
  return head.trim();
}

export function structuralSignature(brief) {
  const frame = brief.deliverable.frame;
  return {
    category: brief.category,
    deliverableKind: brief.deliverable.kind,
    viewport: `${frame.w}x${frame.h}`,
    aspect: Number((frame.w / frame.h).toFixed(4)),
    shotCount: brief.shots?.length ?? 1,
    compositionFamilies: brief.compositions.map(compositionFamily),
    languageCount: brief.languages.length,
    languages: [...brief.languages].sort(),
    assetKinds: [...new Set(brief.assets.map(item => item.kind))].sort(),
    constraintCount: brief.constraints.length,
    brand: brandKey(brief),
  };
}

function signatureFeatures(signature) {
  const features = new Set([
    `category:${signature.category}`,
    `kind:${signature.deliverableKind}`,
    `viewport:${signature.viewport}`,
    `shots:${signature.shotCount}`,
    `langs:${signature.languageCount}`,
    `constraints:${signature.constraintCount}`,
  ]);
  for (const family of signature.compositionFamilies) features.add(`family:${family}`);
  for (const kind of signature.assetKinds) features.add(`asset:${kind}`);
  for (const language of signature.languages) features.add(`lang:${language}`);
  return features;
}

export function jaccard(left, right) {
  const a = left instanceof Set ? left : new Set(left);
  const b = right instanceof Set ? right : new Set(right);
  if (!a.size && !b.size) return 1;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

const bucket = (value, grid = 4) => Math.round(value / grid) * grid;

function edgeBuckets(nodes, field) {
  const counts = new Map();
  for (const node of nodes) {
    const value = node[field];
    if (!Number.isFinite(value)) continue;
    const key = bucket(value);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((left, right) => left[0] - right[0])
    .map(([edge, count]) => ({ edge, count }));
}

/** Pure layout signature for a real editor document; null when no document. */
export function layoutSignature(document) {
  if (!document || !Array.isArray(document.nodes) || document.nodes.length === 0) {
    return { status: 'unavailable', reason: 'missing real render document', value: null };
  }
  const nodes = document.nodes;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const depth = node => {
    let level = 0;
    for (let parent = byId.get(node.parentId); parent; parent = byId.get(parent.parentId)) level++;
    return level;
  };
  const typeCounts = {};
  for (const node of nodes) typeCounts[node.type || node.kind || 'unknown'] = (typeCounts[node.type || node.kind || 'unknown'] || 0) + 1;
  const textNodes = nodes.filter(node => typeof node.text === 'string' && node.text.length > 0);
  const fontSizes = [...new Set(textNodes.map(node => node.fontSize).filter(Number.isFinite))].sort((a, b) => a - b);
  const widths = [...new Set(nodes.map(node => node.width).filter(Number.isFinite).map(value => bucket(value)))].sort((a, b) => a - b);
  const areas = nodes.reduce((sum, node) => sum + Math.max(0, node.width || 0) * Math.max(0, node.height || 0), 0);
  const canvasArea = (document.width || document.frame?.w || 0) * (document.height || document.frame?.h || 0);
  return {
    status: 'available',
    reason: null,
    value: {
      nodeCount: nodes.length,
      typeCounts,
      maxDepth: nodes.reduce((max, node) => Math.max(max, depth(node)), 0),
      textNodeCount: textNodes.length,
      fontSizes,
      leftEdges: edgeBuckets(nodes, 'x'),
      topEdges: edgeBuckets(nodes, 'y'),
      widthBuckets: widths,
      areaCoverage: canvasArea > 0 ? Number((areas / canvasArea).toFixed(4)) : null,
    },
  };
}

export function layoutSimilarity(left, right) {
  if (left?.status !== 'available' || right?.status !== 'available') {
    return { status: 'unavailable', reason: 'requires two real render documents', value: null };
  }
  const a = left.value;
  const b = right.value;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const type of new Set([...Object.keys(a.typeCounts), ...Object.keys(b.typeCounts)])) {
    const countA = a.typeCounts[type] || 0;
    const countB = b.typeCounts[type] || 0;
    dot += countA * countB;
    normA += countA * countA;
    normB += countB * countB;
  }
  const typeCosine = normA && normB ? Number((dot / Math.sqrt(normA * normB)).toFixed(4)) : null;
  const edgeTokens = signature => [
    ...signature.leftEdges.map(item => `lx:${item.edge}`),
    ...signature.topEdges.map(item => `ty:${item.edge}`),
    ...signature.widthBuckets.map(value => `w:${value}`),
  ];
  return {
    status: 'available',
    reason: null,
    value: {
      typeCosine,
      edgeJaccard: jaccard(edgeTokens(a), edgeTokens(b)),
      fontSetJaccard: jaccard(new Set(a.fontSizes), new Set(b.fontSizes)),
      depthDelta: a.maxDepth - b.maxDepth,
      coverageDelta: a.areaCoverage !== null && b.areaCoverage !== null ? Number((a.areaCoverage - b.areaCoverage).toFixed(4)) : null,
    },
  };
}

const isHash64 = value => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);

export function hammingDistance(left, right) {
  if (!isHash64(left) || !isHash64(right)) throw new Error('Hamming distance requires two 64-bit hex hashes');
  let distance = 0;
  for (let index = 0; index < 16; index++) {
    let xor = parseInt(left[index], 16) ^ parseInt(right[index], 16);
    while (xor) { distance += xor & 1; xor >>= 1; }
  }
  return distance;
}

/** Visual similarity needs real render perceptual hashes (64-bit dHash). */
export function visualSimilarity(left, right) {
  if (!isHash64(left) || !isHash64(right)) {
    return { status: 'unavailable', reason: 'requires real render perceptual hashes', value: null };
  }
  const distance = hammingDistance(left, right);
  return { status: 'available', reason: null, value: { hammingDistance: distance, similarity: Number((1 - distance / 64).toFixed(4)) } };
}

function renderProblem(render) {
  if (!render) return 'missing render';
  if (!render.artifactSha256) return 'render has no artifact hash';
  if (!render.blindId) return 'render has no blind id';
  return null;
}

export function buildRepetitionReport({ briefs = [], renders = [], reviews = [] } = {}) {
  const byId = new Map(briefs.map(brief => [brief.id, brief]));
  const signatures = new Map(briefs.map(brief => [brief.id, structuralSignature(brief)]));

  let unrelatedPairs = 0;
  let sameBrandPairs = 0;
  const pairSimilarities = [];
  for (let left = 0; left < briefs.length; left++) {
    for (let right = left + 1; right < briefs.length; right++) {
      if (brandKey(briefs[left]) === brandKey(briefs[right])) {
        sameBrandPairs++;
        continue;
      }
      unrelatedPairs++;
      pairSimilarities.push(jaccard(
        signatureFeatures(signatures.get(briefs[left].id)),
        signatureFeatures(signatures.get(briefs[right].id)),
      ));
    }
  }
  const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

  const templateGroups = new Map();
  for (const brief of briefs) {
    for (const family of signatures.get(brief.id).compositionFamilies) {
      if (!templateGroups.has(family)) templateGroups.set(family, []);
      templateGroups.get(family).push(brief.id);
    }
  }

  const renderById = new Map();
  const renderUnavailable = [];
  for (const render of renders) {
    if (!byId.has(render.briefId)) {
      renderUnavailable.push({ briefId: render.briefId, reason: 'unknown brief' });
      continue;
    }
    const problem = renderProblem(render);
    if (problem) {
      renderUnavailable.push({ briefId: render.briefId, reason: problem });
      continue;
    }
    renderById.set(render.briefId, render);
  }

  const layoutPairs = [];
  const visualPairs = [];
  const renderPairsUnavailable = [];
  for (let left = 0; left < briefs.length; left++) {
    for (let right = left + 1; right < briefs.length; right++) {
      const a = briefs[left];
      const b = briefs[right];
      if (brandKey(a) === brandKey(b)) continue;
      const renderA = renderById.get(a.id);
      const renderB = renderById.get(b.id);
      if (!renderA || !renderB) {
        renderPairsUnavailable.push({ briefIds: [a.id, b.id], reason: 'requires real renders for both briefs' });
        continue;
      }
      layoutPairs.push({ briefIds: [a.id, b.id], ...layoutSimilarity(layoutSignature(renderA.document), layoutSignature(renderB.document)) });
      visualPairs.push({ briefIds: [a.id, b.id], ...visualSimilarity(renderA.perceptualHash, renderB.perceptualHash) });
    }
  }

  const availableLayout = layoutPairs.filter(item => item.status === 'available').map(item => item.value.edgeJaccard);
  const availableVisual = visualPairs.filter(item => item.status === 'available').map(item => item.value.similarity);

  const calibration = reviews.filter(review => review.calibration === true);
  const eligibleCalibration = calibration.filter(review => {
    const pair = Array.isArray(review.briefIds) && review.briefIds.length === 2 ? review.briefIds : [];
    if (pair.length !== 2 || !byId.has(pair[0]) || !byId.has(pair[1])) return false;
    return brandKey(byId.get(pair[0])) !== brandKey(byId.get(pair[1]));
  });
  const excludedCalibration = calibration.length - eligibleCalibration.length;
  const countedCalibration = eligibleCalibration.filter(review =>
    review.complete === true && typeof review.correct === 'boolean' && review.evidence && review.evidence.source && review.evidence.reviewerId);
  const denominator = countedCalibration.length;
  const correct = countedCalibration.filter(review => review.correct).length;

  return {
    schema: REPETITION_SCHEMA,
    calibrationVersion: CALIBRATION_VERSION,
    briefCount: briefs.length,
    brandGroups: [...new Set(briefs.map(brandKey))].sort(),
    pairs: {
      unrelated: unrelatedPairs,
      sameBrandExcluded: sameBrandPairs,
      denominator: unrelatedPairs,
    },
    planStructural: {
      status: 'available',
      meanJaccard: mean(pairSimilarities),
      maxJaccard: pairSimilarities.length ? Math.max(...pairSimilarities) : null,
      highSimilarityPairs: pairSimilarities.filter(value => value >= 0.9).length,
      templateGroups: [...templateGroups.entries()].map(([family, briefIds]) => ({ family, count: briefIds.length, briefIds: briefIds.sort() })),
    },
    realRenders: {
      status: renders.length ? 'partial' : 'unavailable',
      provided: renders.length,
      usable: renderById.size,
      unavailable: renderUnavailable,
      layoutPairs: {
        status: availableLayout.length ? 'available' : 'unavailable',
        measured: availableLayout.length,
        meanEdgeJaccard: mean(availableLayout),
        unavailablePairs: renderPairsUnavailable.length + layoutPairs.filter(item => item.status !== 'available').length,
      },
      visualPairs: {
        status: availableVisual.length ? 'available' : 'unavailable',
        measured: availableVisual.length,
        meanSimilarity: mean(availableVisual),
        unavailablePairs: renderPairsUnavailable.length + visualPairs.filter(item => item.status !== 'available').length,
      },
    },
    calibration: {
      status: denominator ? 'available' : 'unavailable',
      items: calibration.length,
      eligible: eligibleCalibration.length,
      excluded: excludedCalibration,
      denominator,
      correct,
      accuracy: denominator ? Number((correct / denominator).toFixed(4)) : null,
      unavailable: calibration.length - denominator,
      note: 'Accuracy is null until completed calibration reviews with evidence exist; unavailable items are excluded from the denominator, never counted as correct.',
    },
    signatureSample: briefs.slice(0, 3).map(brief => ({ briefId: brief.id, sha256: sha256(canonicalJson(signatures.get(brief.id))) })),
  };
}
