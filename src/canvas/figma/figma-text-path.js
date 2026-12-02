import { decodeFigmaVectorNetwork } from "./figma-vector.js";
import { parseFigmaPathContours, closeContour } from "./figma-path-nodes.js";
import { buildPathCurveSegments, buildArcLengthLUT } from "../editor/text_on_path.js";

/** Map the saved segment and cubic parameter to the existing arc-distance control. */
export function editableFigmaTextPath(raw, blobs, align) {
  const start = raw.textPathStart;
  if (!Number.isFinite(start?.tValue) || start.tValue < 0 || start.tValue > 1) return null;
  const marker = { segment: 0 };
  const geometry = decodeFigmaVectorNetwork(raw, blobs, marker);
  if (!geometry) return null;
  const contours = parseFigmaPathContours(geometry);
  if (contours.length !== 1) return null;
  const { closed } = contours[0], points = closeContour(contours[0], false);
  const segments = buildPathCurveSegments(points, closed);
  if (!segments[marker.segment]) return null;
  const steps = 32;
  const { totalLength, samples } = buildArcLengthLUT(segments, steps);
  if (!(totalLength > 0)) return null;
  const position = (marker.segment + start.tValue) * steps;
  const before = samples[Math.floor(position)].distance, after = samples[Math.ceil(position)].distance;
  const anchor = before + (after - before) * (position % 1);
  const reverse = start.forward === false;
  const alignOrigin = align === "center" ? totalLength / 2 : align === "right" ? totalLength : 0;
  const startOffset = (reverse ? totalLength - anchor : anchor) - alignOrigin;
  if (startOffset < -500 || startOffset > 2000) return null;
  return { points, closed, reverse, startOffset, side: "top", coordinateSpace: "local" };
}
