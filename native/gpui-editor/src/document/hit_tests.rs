use super::*;
use std::{cell::Cell, hint::black_box, time::Instant};

thread_local! { static CANDIDATES: Cell<usize> = const { Cell::new(0) }; }

// Count entries into eligibility checks, including repeated visits across passes.
pub(super) fn candidate() {
    CANDIDATES.set(CANDIDATES.get() + 1);
}

#[derive(Clone, Copy, Debug)]
enum Query {
    Point,
    Stack,
    Rect,
}

const QUERIES: [Query; 3] = [Query::Point, Query::Stack, Query::Rect];

// Baseline rotated marquee transformed each corner independently.
fn original_intersection(n: &Node, left: f32, top: f32, right: f32, bottom: f32) -> bool {
    if !n.visible || n.opacity <= 0.0 {
        return false;
    }
    if n.rotation() == 0.0 {
        return n.x <= right && n.x + n.width >= left && n.y <= bottom && n.y + n.height >= top;
    }
    let corners = [
        n.to_local(left, top),
        n.to_local(right, top),
        n.to_local(right, bottom),
        n.to_local(left, bottom),
    ];
    let min_x = corners.iter().map(|p| p.0).fold(f32::INFINITY, f32::min);
    let max_x = corners
        .iter()
        .map(|p| p.0)
        .fold(f32::NEG_INFINITY, f32::max);
    let min_y = corners.iter().map(|p| p.1).fold(f32::INFINITY, f32::min);
    let max_y = corners
        .iter()
        .map(|p| p.1)
        .fold(f32::NEG_INFINITY, f32::max);
    max_x >= n.x && min_x <= n.x + n.width && max_y >= n.y && min_y <= n.y + n.height
}

// Keep the original predicate order and separate ancestor walks as an oracle.
fn query(d: &Document, q: Query, x: f32, y: f32, size: f32, baseline: bool) -> Vec<String> {
    let (x1, y1) = (x + size, y + size);
    if !baseline {
        return match q {
            Query::Point => d.hit_test(x, y).map(|n| n.id.clone()).into_iter().collect(),
            Query::Stack => d.hit_stack(x, y),
            Query::Rect => d.nodes_in_rect(x, y, x1, y1),
        };
    }
    let eligible = |n: &Node| {
        candidate();
        !d.is_mask_related(n) && !d.is_locked(n)
    };
    let visible = |n: &Node| {
        let mut parent = n.parent_id.as_deref();
        let mut visited = HashSet::new();
        while let Some(id) = parent {
            if !visited.insert(id) {
                return false;
            }
            let Some(p) = d.nodes.iter().find(|p| p.id == id) else {
                return false;
            };
            if !p.visible || p.opacity <= 0. || (p.is_frame && !p.contains(x, y)) {
                return false;
            }
            parent = p.parent_id.as_deref();
        }
        true
    };
    let inside = |n: &Node| n.contains(x, y) && visible(n);
    let rev = || d.nodes.iter().rev();
    match q {
        Query::Point => rev()
            .find(|n| eligible(n) && n.kind != "group" && inside(n))
            .or_else(|| rev().find(|n| eligible(n) && n.is_frame && inside(n)))
            .map(|n| n.id.clone())
            .into_iter()
            .collect(),
        Query::Stack => rev()
            .filter(|n| n.kind != "group" && eligible(n) && inside(n))
            .chain(rev().filter(|n| n.is_frame && eligible(n) && inside(n)))
            .map(|n| n.id.clone())
            .collect(),
        Query::Rect => d
            .nodes
            .iter()
            .filter(|n| {
                n.visible
                    && n.opacity > 0.0
                    && {
                        candidate();
                        !d.is_locked(n)
                    }
                    && original_intersection(n, x.min(x1), y.min(y1), x.max(x1), y.max(y1))
            })
            .map(|n| n.id.clone())
            .collect(),
    }
}

fn scene(kind: &str, count: usize) -> Document {
    let mut d = Document::new(8192., 8192.);
    let mut seed = 0x52ab_89c1u32;
    for i in 0..count {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let nested = matches!(kind, "nested" | "dense");
        let step = if matches!(kind, "overlap" | "dense") {
            1.
        } else {
            104.
        };
        let x = (i % 50) as f32 * step;
        let y = (i / 50) as f32 * step;
        let mut n = if nested && i % 10 == 0 {
            Node::frame(x, y, 940., 72.)
        } else {
            Node::rect(x, y, 80., 64.)
        };
        n.id = format!("rect-{i:032x}");
        if nested && i % 10 != 0 {
            if i % 10 == 1 {
                n.kind = "group".into();
            }
            n.parent_id = Some(d.nodes[i - i % 10 + usize::from(i % 10 != 1)].id.clone());
        }
        n.visible = seed % 11 != 0;
        if seed % 29 == 0 {
            n.opacity = 0.;
        }
        if seed % 13 == 0 {
            n.extra.insert("locked".into(), true.into());
        }
        if seed % 17 == 0 {
            n.extra.insert("isMask".into(), true.into());
        }
        if seed % 3 == 0 {
            n.extra.insert("rotation".into(), (seed % 360).into());
        }
        d.nodes.push(n);
    }
    d
}

fn compare(d: &Document) {
    for i in 0..80 {
        let n = &d.nodes[(i * 37) % d.nodes.len()];
        let tolerance = 0.25 / [0.125, 1., 8.][i % 3];
        for (x, y, size) in [
            (n.x, n.y, 0.),
            (n.x + n.width, n.y + n.height, -96.),
            (n.x - tolerance, n.y + 32., tolerance),
            (n.x + 40., n.y + 32., 512.),
        ] {
            for q in QUERIES {
                assert_eq!(
                    query(d, q, x, y, size, false),
                    query(d, q, x, y, size, true),
                    "{q:?} {x} {y}"
                );
            }
        }
    }
}

#[test]
fn picking_matches_linear_scans() {
    for kind in ["spread", "overlap", "nested", "dense"] {
        compare(&scene(kind, 120));
    }
    let mut d = scene("nested", 40);
    d.nodes[0].extra.insert("isMask".into(), true.into());
    d.nodes[11].extra.insert("locked".into(), true.into());
    d.nodes[20].visible = false;
    d.nodes[31].parent_id = Some(d.nodes[32].id.clone());
    d.nodes[33].parent_id = Some("missing".into());
    compare(&d);
}

#[test]
fn misses_skip_ancestor_checks() {
    let mut d = scene("nested", 400);
    d.nodes[2].visible = true;
    d.nodes[2].opacity = 1.;
    for q in QUERIES {
        CANDIDATES.set(0);
        assert!(query(&d, q, -256., -256., 128., false).is_empty());
        assert_eq!(CANDIDATES.get(), 0);
        query(&d, q, 248., 32., 128., false);
        assert!((1..=6).contains(&CANDIDATES.get()));
    }
}

#[test]
fn picking_tracks_history() {
    let mut h = History::new(scene("nested", 20));
    let n = Node::rect(0., 0., 80., 64.);
    let id = n.id.clone();
    h.commit(|d| {
        d.add(n);
        Ok(())
    })
    .unwrap();
    compare(h.document());
    h.commit(|d| d.move_nodes(&HashSet::from([id.clone()]), 104., 0.))
        .unwrap();
    compare(h.document());
    h.commit(|d| d.remove_subtree(&id)).unwrap();
    compare(h.document());
    for _ in 0..3 {
        assert!(h.undo());
        compare(h.document());
    }
    for _ in 0..3 {
        assert!(h.redo());
        compare(h.document());
    }
}

#[test]
#[ignore = "cargo test --release hit_query_profile -- --ignored --nocapture"]
fn hit_query_profile() {
    for kind in ["spread", "overlap", "nested", "dense"] {
        for count in [400, 1000, 5000] {
            let d = scene(kind, count);
            for q in QUERIES {
                let mut samples = [Vec::new(), Vec::new()];
                let mut counts = [0; 2];
                for i in 0..=40 {
                    let n = &d.nodes[i * 7919 % count];
                    let x = if i % 4 == 0 { -256. } else { n.x + 40. };
                    let y = n.y + 32.;
                    let mut previous = None;
                    for j in [i % 2, 1 - i % 2] {
                        CANDIDATES.set(0);
                        let start = Instant::now();
                        let result = black_box(query(&d, q, x, y, 128., j == 0));
                        let elapsed = start.elapsed().as_nanos();
                        if i > 0 {
                            samples[j].push(elapsed);
                            counts[j] += CANDIDATES.get();
                        }
                        if let Some(other) = previous {
                            assert_eq!(result, other);
                        }
                        previous = Some(result);
                    }
                }
                for (j, times) in samples.iter_mut().enumerate() {
                    times.sort_unstable();
                    println!(
                        "{kind} {count} {q:?} {j} {} {} {}",
                        counts[j] as f64 / 40.,
                        times[19],
                        times[37]
                    );
                }
            }
        }
    }
}

// The reference oracle above is the pre-#182 algorithm: it knows neither
// `clipTo` nor a disabled frame clip. These expectations deliberately differ
// from it and pin the #196 semantics the joint implementation keeps.
#[test]
fn clip_semantics_deliberately_extend_the_reference_oracle() {
    fn point(d: &Document, x: f32, y: f32) -> (Vec<String>, Vec<String>) {
        (query(d, Query::Point, x, y, 0., true), query(d, Query::Point, x, y, 0., false))
    }

    // A clipping mask only covers the shape it paints.
    let mut d = Document::new(200., 200.);
    let mut base = Node::rect(10., 10., 40., 40.);
    base.extra.insert("cornerRadius".into(), 20.into());
    base.extra.insert("isMask".into(), true.into());
    let base = d.add(base);
    let clipped = d.add(Node::rect(0., 0., 100., 100.));
    d.set_clip_to(&clipped, Some(&base)).unwrap();
    let (old, new) = point(&d, 11., 11.);
    assert_eq!(old, vec![clipped.clone()], "oracle ignores the mask shape");
    assert!(new.is_empty(), "the rounded corner is transparent: {new:?}");
    assert_eq!(point(&d, 30., 30.).1, vec![clipped.clone()]);

    // A frame with clipping disabled does not hide its children.
    let mut d = Document::new(200., 200.);
    let mut frame = Node::frame(0., 0., 60., 60.);
    frame.extra.insert("clipContent".into(), false.into());
    let frame = d.add(frame);
    let mut base = Node::rect(10., 10., 80., 80.);
    base.extra.insert("isMask".into(), true.into());
    let base = d.add_to(base, &frame).unwrap();
    let clipped = d.add_to(Node::rect(0., 0., 100., 100.), &frame).unwrap();
    d.set_clip_to(&clipped, Some(&base)).unwrap();
    let (old, new) = point(&d, 70., 70.);
    assert!(old.is_empty(), "oracle clips at the frame box");
    assert_eq!(new, vec![clipped.clone()], "clipContent=false does not clip");

    // Missing and cyclic clipTo references cover nothing.
    let mut d = Document::new(100., 100.);
    let clipped = d.add(Node::rect(0., 0., 100., 100.));
    // A loaded document can name a container that no longer exists.
    d.nodes.iter_mut().find(|node| node.id == clipped).unwrap()
        .extra.insert("clipTo".into(), Value::String("missing".into()));
    assert!(point(&d, 50., 50.).1.is_empty());
    let mut loop_a = Node::rect(0., 0., 100., 100.);
    loop_a.extra.insert("isMask".into(), true.into());
    let loop_a = d.add(loop_a);
    let mut loop_b = Node::rect(0., 0., 100., 100.);
    loop_b.extra.insert("isMask".into(), true.into());
    let loop_b = d.add(loop_b);
    // Cycle written past the validating setter, as a corrupt file could hold.
    for (node, container) in [(&loop_a, &loop_b), (&loop_b, &loop_a), (&clipped, &loop_a)] {
        d.nodes.iter_mut().find(|candidate| candidate.id == *node).unwrap()
            .extra.insert("clipTo".into(), Value::String(container.clone()));
    }
    assert!(point(&d, 50., 50.).1.is_empty());
}
