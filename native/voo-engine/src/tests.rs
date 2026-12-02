use super::*;

fn apply(scene: &mut Scene, ops: &[f32]) {
    scene.reserve_ops(ops.len() / 7);
    scene.ops.copy_from_slice(ops);
    scene.apply(ops.len() / 7);
}

#[test]
fn overlapping_nodes_respect_z_order_and_removal() {
    let mut scene = Scene::new();
    apply(
        &mut scene,
        &[1., 0., 0., 0., 50., 50., 1., 1., 1., 0., 0., 50., 50., 2.],
    );
    assert_eq!(scene.hit_test(20., 20.), 1);
    apply(&mut scene, &[0., 1., 0., 0., 0., 0., 0.]);
    assert_eq!(scene.hit_test(20., 20.), 0);
    assert_eq!(scene.hit_test(60., 60.), -1);
}

#[test]
fn translation_updates_cells_and_preserves_draw_transform() {
    let mut scene = Scene::new();
    apply(&mut scene, &[1., 0., 0., 0., 20., 20., 0.]);
    apply(&mut scene, &[2., 0., 300., -300., 0., 0., 0.]);
    assert_eq!(scene.hit_test(10., 10.), -1);
    assert_eq!(scene.hit_test(310., -290.), 0);
    assert_eq!(scene.draw_list(300., -300., 320., -280.), 1);
    assert_eq!(scene.transforms, vec![1., 0., 0., 1., 300., -300.]);
}

#[test]
fn large_bounds_and_negative_cells_remain_queryable() {
    let mut scene = Scene::new();
    apply(
        &mut scene,
        &[1., 0., -100000., -100000., 100000., 100000., 0.],
    );
    assert_eq!(scene.hit_test(-50000., -50000.), 0);
    assert_eq!(scene.query(-200000., -200000., 200000., 200000.), 1);
    apply(&mut scene, &[0., 0., 0., 0., 0., 0., 0.]);
    assert_eq!(scene.query(-200000., -200000., 200000., 200000.), 0);
}

#[test]
fn dirty_regions_include_old_and_new_bounds_and_reset_on_read() {
    let mut scene = Scene::new();
    apply(&mut scene, &[1., 0., 0., 0., 20., 20., 0.]);
    assert_eq!(scene.take_tiles(), vec![1]);
    scene.take_dirty();
    apply(&mut scene, &[2., 0., 600., 0., 0., 0., 0.]);
    assert_eq!(scene.take_dirty(), vec![0., 0., 620., 20.]);
    assert!(scene.take_dirty().is_empty());
    assert_eq!(scene.take_tiles(), vec![0, 0, 0, 1, 0]);
    assert_eq!(scene.take_tiles(), vec![0]);
    scene.tile_bucket(1);
    assert_eq!(scene.take_tiles(), vec![1]);
}

#[test]
fn queries_deduplicate_spanning_nodes_preserve_ties_and_reuse_output() {
    let mut scene = Scene::new();
    // Two overlapping nodes span multiple cells. The third uses the large-object bucket.
    apply(
        &mut scene,
        &[
            1., 5., -300., -300., 300., 300., 3., 1., 1., -200., -200., 299., 299., 3., 1., 7.,
            -30000., -30000., 30000., 30000., 1.,
        ],
    );
    scene.query(-256., -256., 256., 256.);
    assert_eq!(scene.out, vec![7, 1, 5]);
    let capacity = scene.out.capacity();
    scene.query(301., 0., 301., 0.);
    assert_eq!(scene.out, vec![7]);
    assert_eq!(scene.out.capacity(), capacity);
    // Simulate wrap after billions of queries in a long-running editor.
    scene.query_epoch = u32::MAX;
    scene.query(-100000., -100000., 100000., 100000.);
    assert_eq!(scene.out, vec![7, 1, 5]);
}

#[test]
fn membership_tracks_same_cell_motion_removal_and_large_slot_reuse() {
    let mut scene = Scene::new();
    apply(&mut scene, &[1., 0., 15., 15., 20., 20., 3.]);
    scene.take_dirty();
    apply(&mut scene, &[2., 0., 20., 20., 0., 0., 0.]);
    assert_eq!(scene.hit_test(16., 16.), -1);
    assert_eq!(scene.hit_test(35., 35.), 0);
    assert_eq!(scene.take_dirty(), vec![15., 15., 40., 40.]);
    apply(&mut scene, &[1., 0., -1e6, -1e6, 1e6, 1e6, 4.]);
    assert!(scene.grid.is_empty());
    assert_eq!(scene.hit_test(-500., 200.), 0);
    apply(&mut scene, &[1., 0., 1024., 1024., 1025., 1025., 1.]);
    assert!(scene.large.is_empty());
    assert_eq!(scene.hit_test(-500., 200.), -1);
    apply(&mut scene, &[0., 0., 0., 0., 0., 0., 0.]);
    assert!(scene.grid.is_empty());
    apply(&mut scene, &[1., 0., -5., -5., -2., -2., 2.]);
    assert_eq!(scene.hit_test(-2., -2.), 0);
    assert_eq!(scene.hit_test(1024., 1024.), -1);
}

#[test]
fn subpixel_drag_preserves_bounds_and_dirty_extents_at_large_coordinates() {
    for sign in [-1., 1.] {
        let mut scene = Scene::new();
        let start = sign * 1_000_000.;
        apply(&mut scene, &[1., 0., start, 0., start + 30., 10., 0.]);
        scene.take_dirty();
        for _ in 0..300 {
            apply(&mut scene, &[2., 0., sign * 0.02, 0., 0., 0., 0.]);
        }
        let leading_edge = if sign > 0. {
            f64::from(start) + 35.9
        } else {
            f64::from(start) - 5.9
        };
        assert_eq!(scene.hit_test(leading_edge, 5.), 0);
        let exact = f64::from(start) + 300. * f64::from(sign * 0.02);
        let dirty = scene.take_dirty();
        assert!(f64::from(dirty[0]) <= exact.min(start.into()));
        assert!(f64::from(dirty[2]) >= exact.max(start.into()) + 30.);
    }
}
