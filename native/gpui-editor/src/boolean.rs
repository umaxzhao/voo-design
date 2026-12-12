//! Polygon boolean operations for the native editor's boolean layers.
//!
//! Operands are flattened closed polygons in document coordinates. Edges from
//! both operands are split at every crossing (and at vertices lying on the
//! other operand's edges), classified by whether their midpoint is inside each
//! operand, then chained back into loops. Results use the even-odd fill rule,
//! so loop orientation never matters.

use std::collections::HashMap;

pub type Point = (f32, f32);
type Polygon = Vec<Point>;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum BoolOp {
    Union,
    Subtract,
    Intersect,
    Exclude,
}

const EPSILON: f32 = 0.01;
const SAMPLE: f32 = 0.05;

#[derive(Clone)]
struct Edge {
    start: Point,
    end: Point,
    from_a: bool,
}

pub fn boolean(a: &[Polygon], b: &[Polygon], operation: BoolOp) -> Vec<Polygon> {
    // Positive winding puts each operand's interior on the left of its edges.
    let a = normalize(a);
    let b = normalize(b);
    let mut edges = Vec::new();
    push_edges(&mut edges, &a, true);
    push_edges(&mut edges, &b, false);
    if edges.is_empty() {
        return Vec::new();
    }
    let edges = split_edges(edges, &a, &b);
    let kept = classify(edges, &a, &b, operation);
    chain(kept)
}

fn signed_area(polygon: &Polygon) -> f32 {
    let mut sum = 0.0;
    for index in 0..polygon.len() {
        let (x1, y1) = polygon[index];
        let (x2, y2) = polygon[(index + 1) % polygon.len()];
        sum += x1 * y2 - x2 * y1;
    }
    sum / 2.0
}

fn normalize(polygons: &[Polygon]) -> Vec<Polygon> {
    polygons.iter().map(|polygon| {
        let mut points = polygon.clone();
        if signed_area(&points) < 0.0 {
            points.reverse();
        }
        points
    }).collect()
}

fn push_edges(edges: &mut Vec<Edge>, polygons: &[Polygon], from_a: bool) {
    for polygon in polygons {
        if polygon.len() < 2 {
            continue;
        }
        for index in 0..polygon.len() {
            let start = polygon[index];
            let end = polygon[(index + 1) % polygon.len()];
            if distance(start, end) > EPSILON {
                edges.push(Edge { start, end, from_a });
            }
        }
    }
}

fn split_edges(edges: Vec<Edge>, a: &[Polygon], b: &[Polygon]) -> Vec<Edge> {
    let mut splits: Vec<Vec<f32>> = vec![vec![0.0, 1.0]; edges.len()];
    for left in 0..edges.len() {
        for right in (left + 1)..edges.len() {
            if edges[left].from_a == edges[right].from_a {
                continue;
            }
            if let Some((t, u)) = segment_intersection(
                edges[left].start, edges[left].end, edges[right].start, edges[right].end)
            {
                splits[left].push(t);
                splits[right].push(u);
            }
        }
    }
    // A vertex of one operand touching the middle of the other's edge is not a
    // crossing, but it still has to split that edge for classification.
    for index in 0..edges.len() {
        let vertices: Vec<Point> = if edges[index].from_a {
            b.iter().flatten().copied().collect()
        } else {
            a.iter().flatten().copied().collect()
        };
        for vertex in vertices {
            if let Some(t) = project_on_segment(vertex, edges[index].start, edges[index].end) {
                if t > 1e-4 && t < 1.0 - 1e-4 {
                    splits[index].push(t);
                }
            }
        }
    }
    let mut result = Vec::new();
    for (edge, mut ts) in edges.into_iter().zip(splits) {
        ts.sort_by(|left, right| left.partial_cmp(right).unwrap_or(std::cmp::Ordering::Equal));
        ts.dedup_by(|left, right| (*left - *right).abs() < 1e-4);
        for pair in ts.windows(2) {
            let start = lerp(edge.start, edge.end, pair[0]);
            let end = lerp(edge.start, edge.end, pair[1]);
            if distance(start, end) > EPSILON / 2.0 {
                result.push(Edge { start, end, from_a: edge.from_a });
            }
        }
    }
    result
}

fn classify(edges: Vec<Edge>, a: &[Polygon], b: &[Polygon], operation: BoolOp) -> Vec<(Point, Point)> {
    let mut kept: Vec<(Point, Point)> = Vec::new();
    for edge in edges {
        let midpoint = (
            (edge.start.0 + edge.end.0) / 2.0,
            (edge.start.1 + edge.end.1) / 2.0,
        );
        // Sample both sides instead of the edge itself: an edge lying on the
        // other operand's boundary has an ambiguous midpoint. With positive
        // winding the owner's interior is on the left.
        let (dx, dy) = (edge.end.0 - edge.start.0, edge.end.1 - edge.start.1);
        let length = (dx * dx + dy * dy).sqrt().max(1e-6);
        let normal = (-dy / length * SAMPLE, dx / length * SAMPLE);
        let left = (midpoint.0 + normal.0, midpoint.1 + normal.1);
        let right = (midpoint.0 - normal.0, midpoint.1 - normal.1);
        let other = if edge.from_a { b } else { a };
        let other_left = point_in_polygons(left, other);
        let other_right = point_in_polygons(right, other);
        // The owner's left side is inside the operand, its right side outside.
        let (left_state, right_state) = match operation {
            BoolOp::Union => (true, other_right),
            BoolOp::Intersect => (other_left, false),
            BoolOp::Subtract if edge.from_a => (!other_left, false),
            BoolOp::Subtract => (false, other_right),
            BoolOp::Exclude => (!other_left, other_right),
        };
        if left_state != right_state && !kept.iter().any(|(start, end)| {
            (distance(*start, edge.start) < EPSILON && distance(*end, edge.end) < EPSILON)
                || (distance(*start, edge.end) < EPSILON && distance(*end, edge.start) < EPSILON)
        }) {
            kept.push((edge.start, edge.end));
        }
    }
    kept
}

/// Join kept segments into closed loops ignoring their direction. The result
/// is painted with the even-odd rule, so orientation carries no meaning.
fn chain(segments: Vec<(Point, Point)>) -> Vec<Polygon> {
    let key = |point: Point| ((point.0 / EPSILON).round() as i64, (point.1 / EPSILON).round() as i64);
    let mut buckets: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (index, (start, end)) in segments.iter().enumerate() {
        buckets.entry(key(*start)).or_default().push(index);
        buckets.entry(key(*end)).or_default().push(index);
    }
    let mut used = vec![false; segments.len()];
    let mut loops: Vec<Polygon> = Vec::new();
    for start_index in 0..segments.len() {
        if used[start_index] {
            continue;
        }
        used[start_index] = true;
        let first = segments[start_index].0;
        let mut current = segments[start_index].1;
        let mut chain_points = vec![first];
        let mut guard = 0;
        while key(current) != key(first) {
            guard += 1;
            if guard > segments.len() + 1 {
                break;
            }
            let Some(candidates) = buckets.get(&key(current)) else { break };
            let Some(&next) = candidates.iter().find(|candidate| !used[**candidate]) else { break };
            used[next] = true;
            chain_points.push(current);
            let (start, end) = segments[next];
            current = if distance(start, current) < EPSILON { end } else { start };
        }
        if key(current) == key(first) && chain_points.len() >= 3 {
            loops.push(chain_points);
        }
    }
    loops
}

pub fn point_in_polygons(point: Point, polygons: &[Polygon]) -> bool {
    let mut inside = false;
    for polygon in polygons {
        if polygon.len() < 3 {
            continue;
        }
        let mut previous = polygon.len() - 1;
        for index in 0..polygon.len() {
            let (xi, yi) = polygon[index];
            let (xj, yj) = polygon[previous];
            if (yi > point.1) != (yj > point.1)
                && point.0 < (xj - xi) * (point.1 - yi) / (yj - yi) + xi
            {
                inside = !inside;
            }
            previous = index;
        }
    }
    inside
}

/// Non-zero winding containment, matching Core Graphics' default path fill.
/// `point_in_polygons` is the even-odd rule instead.
pub fn point_in_polygons_nonzero(point: Point, polygons: &[Polygon]) -> bool {
    let mut winding = 0i32;
    for polygon in polygons {
        if polygon.len() < 3 {
            continue;
        }
        let mut previous = polygon.len() - 1;
        for index in 0..polygon.len() {
            let (xi, yi) = polygon[index];
            let (xj, yj) = polygon[previous];
            let upward = yj <= point.1 && yi > point.1;
            let downward = yi <= point.1 && yj > point.1;
            if upward || downward {
                let side = (xi - xj) * (point.1 - yj) - (point.0 - xj) * (yi - yj);
                if upward && side > 0.0 { winding += 1; }
                if downward && side < 0.0 { winding -= 1; }
            }
            previous = index;
        }
    }
    winding != 0
}

#[cfg(test)]
pub fn area(polygon: &Polygon) -> f32 {
    let mut sum = 0.0;
    for index in 0..polygon.len() {
        let (x1, y1) = polygon[index];
        let (x2, y2) = polygon[(index + 1) % polygon.len()];
        sum += x1 * y2 - x2 * y1;
    }
    (sum / 2.0).abs()
}

fn distance(a: Point, b: Point) -> f32 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

fn lerp(a: Point, b: Point, t: f32) -> Point {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

fn segment_intersection(p1: Point, p2: Point, p3: Point, p4: Point) -> Option<(f32, f32)> {
    let d1 = (p2.0 - p1.0, p2.1 - p1.1);
    let d2 = (p4.0 - p3.0, p4.1 - p3.1);
    let denominator = d1.0 * d2.1 - d1.1 * d2.0;
    if denominator.abs() < 1e-9 {
        return None;
    }
    let t = ((p3.0 - p1.0) * d2.1 - (p3.1 - p1.1) * d2.0) / denominator;
    let u = ((p3.0 - p1.0) * d1.1 - (p3.1 - p1.1) * d1.0) / denominator;
    if (-1e-4..=1.0 + 1e-4).contains(&t) && (-1e-4..=1.0 + 1e-4).contains(&u) {
        Some((t.clamp(0.0, 1.0), u.clamp(0.0, 1.0)))
    } else {
        None
    }
}

fn project_on_segment(point: Point, start: Point, end: Point) -> Option<f32> {
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    let length_squared = dx * dx + dy * dy;
    if length_squared < 1e-12 {
        return None;
    }
    let t = ((point.0 - start.0) * dx + (point.1 - start.1) * dy) / length_squared;
    if !(-1e-4..=1.0 + 1e-4).contains(&t) {
        return None;
    }
    let closest = (start.0 + dx * t, start.1 + dy * t);
    (distance(closest, point) <= EPSILON).then_some(t.clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f32, y: f32, width: f32, height: f32) -> Polygon {
        vec![(x, y), (x + width, y), (x + width, y + height), (x, y + height)]
    }

    fn total_area(polygons: &[Polygon]) -> f32 {
        polygons.iter().map(area).sum()
    }

    #[test]
    fn overlapping_rectangles_combine_with_every_operation() {
        let a = vec![rect(0.0, 0.0, 10.0, 10.0)];
        let b = vec![rect(5.0, 0.0, 10.0, 10.0)];
        let union = boolean(&a, &b, BoolOp::Union);
        assert!((total_area(&union) - 150.0).abs() < 0.5, "{union:?}");
        let intersect = boolean(&a, &b, BoolOp::Intersect);
        assert!((total_area(&intersect) - 50.0).abs() < 0.5, "{intersect:?}");
        let subtract = boolean(&a, &b, BoolOp::Subtract);
        assert!((total_area(&subtract) - 50.0).abs() < 0.5, "{subtract:?}");
        let exclude = boolean(&a, &b, BoolOp::Exclude);
        assert!((total_area(&exclude) - 100.0).abs() < 0.5, "{exclude:?}");
    }

    #[test]
    fn disjoint_rectangles_keep_both_loops() {
        let a = vec![rect(0.0, 0.0, 10.0, 10.0)];
        let b = vec![rect(20.0, 0.0, 10.0, 10.0)];
        let union = boolean(&a, &b, BoolOp::Union);
        assert_eq!(union.len(), 2);
        assert!((total_area(&union) - 200.0).abs() < 0.5);
        assert!(boolean(&a, &b, BoolOp::Intersect).is_empty());
    }

    #[test]
    fn containment_forms_a_hole_for_subtract() {
        let a = vec![rect(0.0, 0.0, 20.0, 20.0)];
        let b = vec![rect(5.0, 5.0, 10.0, 10.0)];
        let result = boolean(&a, &b, BoolOp::Subtract);
        assert_eq!(result.len(), 2);
        // Even-odd: the outer square minus the inner square.
        let outer = result.iter().max_by(|x, y| area(x).partial_cmp(&area(y)).unwrap()).unwrap();
        assert!((area(outer) - 400.0).abs() < 0.5);
        assert!((total_area(&result) - 500.0).abs() < 0.5);
        assert!(point_in_polygons((2.0, 2.0), &result));
        assert!(!point_in_polygons((10.0, 10.0), &result));
    }
}
