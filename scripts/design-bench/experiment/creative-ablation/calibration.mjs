/**
 * Structural diversity calibration for the ablation runner.
 *
 * It reuses `layoutSignature` / `layoutSimilarity` from the existing experiment
 * harness and feeds them known fixtures: an exact duplicate, a near duplicate
 * (same geometry, different copy and one 2px width change inside the same
 * bucket) and an unrelated mobile layout. The threshold is calibrated on these
 * known labels; it measures structure only and makes no visual-quality claim.
 */
import { layoutSignature, layoutSimilarity } from '../repetition.mjs';
import { sha256 } from '../canon.mjs';

export const DUPLICATE_THRESHOLD = Object.freeze({ edgeJaccard: 0.8, typeCosine: 0.9 });

const baseDocument = () => ({
  width: 1000,
  height: 800,
  nodes: [
    { id: 'root', type: 'frame', x: 0, y: 0, width: 1000, height: 800 },
    { id: 'nav', type: 'frame', parentId: 'root', x: 48, y: 32, width: 904, height: 64 },
    { id: 'title', type: 'text', parentId: 'root', x: 48, y: 144, width: 520, height: 72, text: '标题', fontSize: 64 },
    { id: 'body', type: 'text', parentId: 'root', x: 48, y: 240, width: 420, height: 24, text: '正文', fontSize: 16 },
    { id: 'cta', type: 'rect', parentId: 'root', x: 48, y: 296, width: 160, height: 48 },
    { id: 'hero', type: 'rect', parentId: 'root', x: 600, y: 144, width: 352, height: 280 },
    { id: 'rule', type: 'rect', parentId: 'root', x: 48, y: 360, width: 904, height: 1 },
  ],
});

const nearDuplicateDocument = () => {
  const document = baseDocument();
  document.nodes = document.nodes.map(node => {
    if (node.id === 'title') return { ...node, text: '另一个标题' };
    if (node.id === 'hero') return { ...node, width: 350 };
    return node;
  });
  return document;
};

const unrelatedDocument = () => ({
  width: 390,
  height: 844,
  nodes: [
    { id: 'screen', type: 'frame', x: 0, y: 0, width: 390, height: 844 },
    { id: 'status', type: 'text', parentId: 'screen', x: 20, y: 16, width: 80, height: 12, text: '9:41', fontSize: 11 },
    { id: 'hero', type: 'image', parentId: 'screen', x: 20, y: 64, width: 350, height: 220 },
    { id: 'h1', type: 'text', parentId: 'screen', x: 20, y: 304, width: 300, height: 34, text: '标题', fontSize: 28 },
    { id: 'p', type: 'text', parentId: 'screen', x: 20, y: 348, width: 330, height: 44, text: '说明', fontSize: 14 },
    { id: 'tab', type: 'frame', parentId: 'screen', x: 0, y: 780, width: 390, height: 64 },
    { id: 'fab', type: 'ellipse', parentId: 'tab', x: 160, y: 792, width: 56, height: 40 },
  ],
});

export function classifyLayout(similarity) {
  if (similarity?.status !== 'available') return 'unavailable';
  const { edgeJaccard, typeCosine } = similarity.value;
  const duplicate = edgeJaccard >= DUPLICATE_THRESHOLD.edgeJaccard
    && (typeCosine === null || typeCosine >= DUPLICATE_THRESHOLD.typeCosine);
  return duplicate ? 'duplicate' : 'distinct';
}

const summarize = similarity => similarity.status === 'available'
  ? { status: similarity.status, edgeJaccard: similarity.value.edgeJaccard, typeCosine: similarity.value.typeCosine, fontSetJaccard: similarity.value.fontSetJaccard }
  : { status: similarity.status, value: similarity.value, reason: similarity.reason };

export function runCalibration() {
  const base = layoutSignature(baseDocument());
  const near = layoutSignature(nearDuplicateDocument());
  const unrelated = layoutSignature(unrelatedDocument());
  const exactSimilarity = layoutSimilarity(base, base);
  const nearSimilarity = layoutSimilarity(base, near);
  const unrelatedSimilarity = layoutSimilarity(base, unrelated);
  const missingSimilarity = layoutSimilarity(layoutSignature(null), base);

  const cases = [
    { id: 'exact-duplicate', expected: 'duplicate', actual: classifyLayout(exactSimilarity), similarity: summarize(exactSimilarity) },
    { id: 'near-duplicate-same-geometry', expected: 'duplicate', actual: classifyLayout(nearSimilarity), similarity: summarize(nearSimilarity) },
    { id: 'unrelated-mobile-layout', expected: 'distinct', actual: classifyLayout(unrelatedSimilarity), similarity: summarize(unrelatedSimilarity) },
    { id: 'missing-document', expected: 'unavailable', actual: classifyLayout(missingSimilarity), similarity: summarize(missingSimilarity) },
  ];
  return {
    ok: cases.every(item => item.expected === item.actual) && base.status === 'available',
    thresholds: DUPLICATE_THRESHOLD,
    fixtureHashes: {
      base: sha256(baseDocument()),
      near: sha256(nearDuplicateDocument()),
      unrelated: sha256(unrelatedDocument()),
    },
    cases,
    notes: [
      'Known duplicate and unrelated fixtures calibrate the structural metric only.',
      'No render or visual-quality judgement exists for these fixtures.',
    ],
  };
}
