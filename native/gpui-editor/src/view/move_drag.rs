use super::*;

const DRAG_SLOP_PX: f32 = 4.0;

pub(super) struct MoveState {
    pub(super) activation: Option<gpui::Subscription>,
    source: Vec<String>,
    allow_copy: bool,
    copying: bool,
    applied: (f32, f32),
    /// Document point under the pointer at press time. Keeping it lets the
    /// drag follow the pointer through a zoom or pan instead of mistaking the
    /// new camera for pointer motion.
    anchor: (f32, f32),
}

pub(super) fn start(selected: &[String], event: &MouseDownEvent, anchor: (f32, f32)) -> Drag {
    Drag {
        mode: DragMode::Move(MoveState {
            activation: None,
            source: selected.to_vec(),
            // The Alt+Cmd/Ctrl press belongs to hit-stack cycling.
            allow_copy: !(event.modifiers.platform || event.modifiers.control),
            copying: false,
            applied: (0.0, 0.0),
            anchor,
        }),
        start: event.position,
        last: event.position,
        snapshot: None,
        guides: Vec::new(),
        spacings: Vec::new(),
        additive: false,
        moved: false,
    }
}

/// `pointer` is the pointer position in document space under the current
/// camera. The slop stays in screen pixels, so it is compared on the screen
/// delta before the camera can change the document delta.
pub(super) fn update(drag: &mut Drag, history: &mut History, selected: &mut Vec<String>,
    event: &MouseMoveEvent, pointer: (f32, f32), zoom: f32, measures: &mut Vec<MeasureGuide>) {
    let DragMode::Move(state) = &mut drag.mode else { return };
    drag.last = event.position;
    let delta = event.position - drag.start;
    let (screen_x, screen_y) = (f32::from(delta.x), f32::from(delta.y));
    if !drag.moved && screen_x.hypot(screen_y) < DRAG_SLOP_PX { return; }
    let (x, y) = (pointer.0 - state.anchor.0, pointer.1 - state.anchor.1);
    // A click or small tremor should not clone a large document.
    let original = drag.snapshot.get_or_insert_with(|| history.document().clone());

    // Only a mode change needs a fresh document. Ordinary motion keeps the same
    // preview IDs and subtracts the applied snap, not the last pointer delta.
    let copying = state.allow_copy && event.modifiers.alt;
    if copying != state.copying {
        if drag.moved {
            *history.document_mut() = original.clone();
            selected.clone_from(&state.source);
        }
        state.applied = (0.0, 0.0);
        state.copying = false;
        drag.moved = false;
        drag.guides.clear();
        drag.spacings.clear();
        measures.clear();
        if copying {
            let roots = original.selection_roots(&state.source.iter().cloned().collect());
            let Ok(copies) = history.document_mut().duplicate_subtrees(&roots) else { return };
            *selected = history.document().nodes.iter().filter(|n| copies.contains(&n.id))
                .map(|n| n.id.clone()).collect();
            state.copying = true;
        }
    }

    let ids = selected.iter().cloned().collect();
    let document = history.document();
    let roots = document.selection_roots(&ids);
    let grid = if event.modifiers.control || event.modifiers.platform { 0.0 } else { 8.0 };
    let snap = document.snap_move_to_grid(&ids, x - state.applied.0,
        y - state.applied.1, 6.0 / zoom, grid);
    if history.document_mut().move_nodes(&roots, snap.dx, snap.dy).is_err() {
        // A locked descendant can reject translation after the copy succeeded.
        *history.document_mut() = original.clone();
        selected.clone_from(&state.source);
        state.copying = false;
        state.applied = (0.0, 0.0);
        drag.moved = false;
        return;
    }
    state.applied.0 += snap.dx;
    state.applied.1 += snap.dy;
    drag.guides = snap.guides;
    drag.spacings = snap.spacings;
    drag.moved = true;
    *measures = if event.modifiers.alt {
        let document = history.document();
        roots_box(document, &roots).and_then(|selection| {
            document.nodes.iter()
                .filter(|node| node.visible && !roots.contains(&node.id))
                .min_by(|a, b| box_gap(selection, node_box(a))
                    .total_cmp(&box_gap(selection, node_box(b))))
                .map(|node| crate::document::measure_gaps(selection, node_box(node)))
        }).unwrap_or_default()
    } else {
        Vec::new()
    };
}

pub(super) fn modifiers_changed(drag: &mut Drag, history: &mut History, selected: &mut Vec<String>,
    event: &gpui::ModifiersChangedEvent, pointer: (f32, f32), zoom: f32, measures: &mut Vec<MeasureGuide>) {
    let motion = MouseMoveEvent {
        position: drag.last, pressed_button: Some(MouseButton::Left), modifiers: event.modifiers,
    };
    update(drag, history, selected, &motion, pointer, zoom, measures);
}

// A platform can coalesce the last motion or modifier transition with mouse-up.
pub(super) fn release(mut drag: Drag, history: &mut History, selected: &mut Vec<String>,
    event: &gpui::MouseUpEvent, pointer: (f32, f32), zoom: f32) {
    let DragMode::Move(state) = &drag.mode else { return };
    if event.position != drag.last || state.copying != (state.allow_copy && event.modifiers.alt) {
        let motion = MouseMoveEvent {
            position: event.position, pressed_button: Some(MouseButton::Left), modifiers: event.modifiers,
        };
        update(&mut drag, history, selected, &motion, pointer, zoom, &mut Vec::new());
    }
    finish(drag, history, selected, false);
}

pub(super) fn finish(drag: Drag, history: &mut History, selected: &mut Vec<String>, cancel: bool) {
    let Some(original) = drag.snapshot else { return };
    if let DragMode::Move(state) = drag.mode {
        if cancel || !drag.moved || (!state.copying && state.applied == (0.0, 0.0)) {
            *history.document_mut() = original;
            *selected = state.source;
        } else {
            history.commit_move(original, state.source, selected);
        }
    }
}

#[cfg(test)]
mod tests;
