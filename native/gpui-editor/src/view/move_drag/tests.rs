use super::*;

fn fixture() -> (History, Vec<String>) {
    let mut document = Document::new(900.0, 700.0);
    let id = document.add(Node::rect(120.0, 120.0, 80.4, 60.7));
    (History::new(document), vec![id])
}

fn press(alt: bool) -> MouseDownEvent {
    MouseDownEvent {
        button: MouseButton::Left, position: point(px(160.0), px(150.0)),
        modifiers: gpui::Modifiers { alt, ..Default::default() }, ..Default::default()
    }
}

fn motion(dx: f32, alt: bool) -> MouseMoveEvent {
    MouseMoveEvent {
        pressed_button: Some(MouseButton::Left), position: point(px(160.0 + dx), px(150.0)),
        modifiers: gpui::Modifiers { alt, control: true, ..Default::default() },
    }
}

/// Document point under the press, for a camera with `zoom` and no pan.
fn anchor(zoom: f32) -> (f32, f32) { (160.0 / zoom, 150.0 / zoom) }

/// Document point under a pointer moved `dx` screen pixels from the press.
fn pointer(dx: f32, zoom: f32) -> (f32, f32) { ((160.0 + dx) / zoom, 150.0 / zoom) }

fn geometry(history: &History) -> Vec<(String, f32, f32, f32, f32)> {
    history.document().nodes.iter().map(|n| (n.id.clone(), n.x, n.y, n.width, n.height)).collect()
}

#[test]
fn alt_click_and_jitter_are_inert_at_any_zoom() {
    for zoom in [0.5, 1.0, 2.0] {
        let (mut history, mut selected) = fixture();
        let before = geometry(&history);
        let mut drag = start(&selected, &press(true), anchor(zoom));
        assert_eq!(geometry(&history), before, "press alone must not duplicate");
        update(&mut drag, &mut history, &mut selected, &motion(3.0, true), pointer(3.0, zoom), zoom, &mut vec![]);
        finish(drag, &mut history, &mut selected, false);
        assert_eq!(geometry(&history), before);
        assert!(!history.undo());
    }
}

#[test]
fn alt_during_move_switches_between_copy_and_source() {
    let (mut history, mut selected) = fixture();
    let source = selected.clone();
    let mut drag = start(&selected, &press(false), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(32.0, false), pointer(32.0, 1.0), 1.0, &mut vec![]);
    assert_eq!(geometry(&history)[0].1, 152.0);
    update(&mut drag, &mut history, &mut selected, &motion(56.0, true), pointer(56.0, 1.0), 1.0, &mut vec![]);
    assert_eq!(history.document().nodes.len(), 2);
    assert_ne!(selected, source);
    assert_eq!(geometry(&history)[0].1, 120.0);
    assert_eq!(geometry(&history)[1].1, 176.0);
    update(&mut drag, &mut history, &mut selected, &motion(64.0, false), pointer(64.0, 1.0), 1.0, &mut vec![]);
    assert_eq!(selected, source);
    assert_eq!(geometry(&history), vec![(source[0].clone(), 184.0, 120.0, 80.4, 60.7)]);
    finish(drag, &mut history, &mut selected, false);
    assert!(history.undo_selected(&mut selected));
    assert_eq!(geometry(&history)[0].1, 120.0);
    assert!(!history.undo());
}

#[test]
fn escape_discards_preview_and_preserves_redo() {
    for alt in [false, true] {
        let (mut history, mut selected) = fixture();
        let source = selected.clone();
        let before = geometry(&history);
        history.commit(|doc| doc.move_nodes(&source.iter().cloned().collect(), 13.0, 0.0)).unwrap();
        let future = geometry(&history);
        assert!(history.undo_selected(&mut selected));
        let mut drag = start(&selected, &press(alt), anchor(1.0));
        update(&mut drag, &mut history, &mut selected, &motion(56.0, alt), pointer(56.0, 1.0), 1.0, &mut vec![]);
        assert_ne!(geometry(&history), before);
        finish(drag, &mut history, &mut selected, true);
        assert_eq!(geometry(&history), before);
        assert_eq!(selected, source);
        assert!(history.redo_selected(&mut selected));
        assert_eq!(geometry(&history), future);
    }
}

#[test]
fn cancelling_alt_does_not_clear_a_pending_redo() {
    let (mut history, mut selected) = fixture();
    history.commit(|doc| doc.move_nodes(&selected.iter().cloned().collect(), 13.0, 0.0)).unwrap();
    let future = geometry(&history);
    assert!(history.undo_selected(&mut selected));
    let mut drag = start(&selected, &press(true), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(56.0, true), pointer(56.0, 1.0), 1.0, &mut vec![]);
    finish(drag, &mut history, &mut selected, true);
    assert!(history.redo_selected(&mut selected));
    assert_eq!(geometry(&history), future);
}

#[test]
fn one_undo_and_redo_restore_geometry_and_selection_identity() {
    let (mut history, mut selected) = fixture();
    let source = selected.clone();
    let before = geometry(&history);
    let mut drag = start(&selected, &press(true), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(56.0, true), pointer(56.0, 1.0), 1.0, &mut vec![]);
    let copies = selected.clone();
    assert_ne!(copies, source);
    finish(drag, &mut history, &mut selected, false);
    let after = geometry(&history);
    assert_eq!(after.len(), 2);
    assert!(history.undo_selected(&mut selected));
    assert_eq!(geometry(&history), before);
    assert_eq!(selected, source);
    assert!(!history.undo());
    assert!(history.redo_selected(&mut selected));
    assert_eq!(geometry(&history), after);
    assert_eq!(selected, copies);
    assert!(!history.redo());
}

#[test]
fn stationary_alt_and_coalesced_release_keep_the_pointer_delta() {
    for zoom in [0.5, 2.0] {
        let (mut history, mut selected) = fixture();
        let source = selected.clone();
        let mut drag = start(&selected, &press(false), anchor(zoom));
        update(&mut drag, &mut history, &mut selected, &motion(56.0, false), pointer(56.0, zoom), zoom, &mut vec![]);
        for alt in [true, true, false, true] {
            let event = gpui::ModifiersChangedEvent { modifiers: motion(0.0, alt).modifiers, ..Default::default() };
            let previous = selected.clone();
            modifiers_changed(&mut drag, &mut history, &mut selected, &event, pointer(56.0, zoom), zoom, &mut vec![]);
            let nodes = &history.document().nodes;
            assert_eq!(nodes.len(), if alt { 2 } else { 1 });
            assert_eq!(nodes.last().unwrap().x, 120.0 + 56.0 / zoom);
            assert_eq!(selected[0], nodes.last().unwrap().id);
            if alt && previous != source { assert_eq!(selected, previous); }
        }
        let up = gpui::MouseUpEvent {
            button: MouseButton::Left, position: motion(64.0, false).position,
            modifiers: motion(64.0, false).modifiers, ..Default::default()
        };
        release(drag, &mut history, &mut selected, &up, pointer(64.0, zoom), zoom);
        assert_eq!(selected, source);
        assert_eq!(geometry(&history), vec![(source[0].clone(), 120.0 + 64.0 / zoom, 120.0, 80.4, 60.7)]);
        assert!(history.undo_selected(&mut selected));
        assert!(!history.undo());
    }
}

#[test]
fn zooming_during_a_drag_keeps_the_grabbed_point_under_the_pointer() {
    let (mut history, mut selected) = fixture();
    let mut drag = start(&selected, &press(false), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(32.0, false), pointer(32.0, 1.0), 1.0, &mut vec![]);
    assert_eq!(geometry(&history)[0].1, 152.0);
    // The camera zooms to 2x anchored at the cursor: the document point under
    // the pointer stays 192. A further 32 screen pixels is then only 16
    // document units, so the layer must end at 120 + 48, not stay at 152.
    update(&mut drag, &mut history, &mut selected, &motion(64.0, false), (208.0, 150.0), 2.0, &mut vec![]);
    assert_eq!(geometry(&history)[0].1, 168.0);
    assert_eq!(geometry(&history)[0].2, 120.0);
}

#[test]
fn panning_during_a_drag_keeps_the_grabbed_point_under_the_pointer() {
    let (mut history, mut selected) = fixture();
    let mut drag = start(&selected, &press(false), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(32.0, false), pointer(32.0, 1.0), 1.0, &mut vec![]);
    assert_eq!(geometry(&history)[0].1, 152.0);
    // The canvas pans 100px to the right under a still pointer, so the
    // pointer now names document x 92 and the grabbed point must follow it.
    update(&mut drag, &mut history, &mut selected, &motion(32.0, false), (92.0, 150.0), 1.0, &mut vec![]);
    assert_eq!(geometry(&history)[0].1, 52.0);
}

#[test]
fn release_after_a_camera_change_uses_the_current_pointer() {
    let (mut history, mut selected) = fixture();
    let mut drag = start(&selected, &press(false), anchor(1.0));
    update(&mut drag, &mut history, &mut selected, &motion(32.0, false), pointer(32.0, 1.0), 1.0, &mut vec![]);
    // Zoom 2x at the cursor, then coalesce the remaining 64 screen pixels
    // into the release at document 224.
    let up = gpui::MouseUpEvent {
        button: MouseButton::Left, position: point(px(256.0), px(150.0)),
        modifiers: gpui::Modifiers::default(), ..Default::default()
    };
    release(drag, &mut history, &mut selected, &up, (224.0, 150.0), 2.0);
    assert_eq!(geometry(&history)[0].1, 184.0);
    assert!(history.undo_selected(&mut selected));
    assert_eq!(geometry(&history)[0].1, 120.0);
    assert!(!history.undo());
}

#[test]
fn nested_multi_copy_keeps_roots_and_rejects_a_locked_descendant_atomically() {
    for locked in [false, true] {
        let mut doc = Document::new(1200.0, 900.0);
        let frame = doc.add(Node::frame(100.0, 100.0, 240.0, 160.0));
        let child = doc.add_to(Node::rect(120.0, 120.0, 80.4, 60.7), &frame).unwrap();
        doc.set_locked(&child, locked).unwrap();
        let peer = doc.add(Node::rect(500.0, 200.0, 48.0, 48.0));
        let mut history = History::new(doc);
        let mut selected = vec![peer, frame];
        let source = selected.clone();
        let before = geometry(&history);
        let mut drag = start(&selected, &press(true), anchor(1.0));
        update(&mut drag, &mut history, &mut selected, &motion(96.0, true), pointer(96.0, 1.0), 1.0, &mut vec![]);
        finish(drag, &mut history, &mut selected, false);
        if locked {
            assert_eq!(geometry(&history), before);
            assert_eq!(selected, source);
            assert!(!history.undo());
            continue;
        }
        let nodes = &history.document().nodes;
        assert_eq!(nodes.len(), 6);
        assert_eq!(nodes[4].parent_id.as_ref(), Some(&nodes[3].id));
        assert_eq!(nodes[4].x - nodes[3].x, 20.0);
        let copies = vec![nodes[3].id.clone(), nodes[5].id.clone()];
        assert_eq!(selected, copies);
        selected.clear();
        assert!(history.undo_selected(&mut selected));
        assert_eq!(selected, source);
        assert_eq!(geometry(&history), before);
        assert!(history.redo_selected(&mut selected));
        assert_eq!(selected, copies);
    }
}

#[test]
fn returning_to_origin_creates_no_history_and_stack_cycle_never_copies() {
    let (mut history, mut selected) = fixture();
    let before = geometry(&history);
    let mut down = press(true);
    down.modifiers.platform = true;
    let mut drag = start(&selected, &down, anchor(1.0));
    for dx in [32.0, 0.0] {
        update(&mut drag, &mut history, &mut selected, &motion(dx, true), pointer(dx, 1.0), 1.0, &mut vec![]);
        assert_eq!(history.document().nodes.len(), 1);
    }
    finish(drag, &mut history, &mut selected, false);
    assert_eq!(geometry(&history), before);
    assert!(!history.undo());
}
